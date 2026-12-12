// Ana veri uç noktalarının mock sunucu davranışı (spec §3.15–§3.17, VITE_USE_MOCK=true).
// Gerçek arka uçta tek veritabanı işleminde yapılan adımları taklit eder (spec §4.6, I2):
//   doğrulama (R8) → kayıt → türetilmiş değerler (ROP, kullanılabilir saat, yük) →
//   eşik kontrolü (düşük stok / kapasite uyarısı) → BEKLEMEDE siparişlerin yeniden kontrolü (spec §4.5).
// Fonksiyonlar mockDb.update() içinde çağrılır; hata fırlatılırsa hiçbir değişiklik kaydedilmez.
//
// Silme ve kilit kuralları [Karar, spec §1.3 "Ana veri silme ➖", §6 madde 11 netleşene kadar]:
//   - Stok hareketi, siparişi veya ürün ağacı bağlantısı olan kalem silinemez; kodu, birimi, türü ve
//     açılış bakiyesi değiştirilemez (stok defteri yalnızca eklemeyle düzeltilir, H1). Pasife alınabilir.
//   - Siparişi veya üretim kaydı olan makine silinemez, kodu değiştirilemez; pasife alınabilir.
//   - Kapasite tüketen siparişi olan makine-hafta kaydı silinemez.
import { LOAD_EXCLUDED, computeCapacityCells, mockWeeksOf, type MockDbState } from '../data/mockDb'
import type {
  BomLine,
  Item,
  ItemInput,
  ItemMasterRow,
  ItemUsage,
  Machine,
  MachineInput,
  MachineMasterRow,
  MachineUsage,
  ShiftCalendar,
  ShiftCalendarCreateInput,
  ShiftCalendarRow,
} from '../types/erp'
import { isCountUnit } from '../utils/format'
import { ApiRequestError } from './apiClient'
import { computeEoq, computeRop } from './domainRules'
import { recheckOnHoldOrders, updateCapacityAlert } from './mockOrderBackend'
import { balanceOf, updateLowStockAlert } from './mockStockBackend'

type FieldErrors = Record<string, string>

function fail(errors: FieldErrors, message?: string): never {
  throw new ApiRequestError(422, message ?? Object.values(errors)[0] ?? 'Girilen bilgilerde hata var.', errors)
}

function conflict(message: string): never {
  throw new ApiRequestError(409, message)
}

function notFound(message: string): never {
  throw new ApiRequestError(404, message)
}

function byCode(a: string, b: string): number {
  return a.localeCompare(b, 'tr', { numeric: true })
}

// ---- Ortak sınırlar (ön yüz formu da aynı değerleri kullanır) ----

export const MASTER_LIMITS = {
  itemCode: /^[A-Z0-9][A-Z0-9_-]{1,19}$/,
  machineCode: /^[A-Z][A-Z0-9_-]{0,11}$/,
  nameMax: 120,
  maxWeeklyHours: 168,
  maxWeek: 104,
} as const

// ---- Kalemler ----

export function itemUsage(state: Readonly<MockDbState>, itemCode: string): ItemUsage {
  const products = new Set(state.bom.filter((line) => line.materialCode === itemCode).map((line) => line.productCode))
  return {
    txCount: state.stockTxs.filter((tx) => tx.itemCode === itemCode).length,
    orderCount: state.orders.filter((order) => order.productCode === itemCode).length,
    usedInBomCount: products.size,
  }
}

function isItemInUse(usage: ItemUsage): boolean {
  return usage.txCount > 0 || usage.orderCount > 0 || usage.usedInBomCount > 0
}

export function toItemMasterRow(state: Readonly<MockDbState>, item: Item): ItemMasterRow {
  const usage = itemUsage(state, item.itemCode)
  return {
    ...item,
    itemType: item.itemType ?? 'malzeme',
    active: item.active !== false,
    eoq: computeEoq({
      avgDailyDemand: item.avgDailyDemand,
      unit: item.unit,
      orderCost: item.orderCost,
      holdingCostPerYear: item.holdingCostPerYear,
    }),
    usage,
    inUse: isItemInUse(usage),
    bom: state.bom.filter((line) => line.productCode === item.itemCode).map((line) => ({ ...line })),
  }
}

export function listItemRows(state: Readonly<MockDbState>): ItemMasterRow[] {
  return state.items.map((item) => toItemMasterRow(state, item)).sort((a, b) => byCode(a.itemCode, b.itemCode))
}

function validateItem(state: MockDbState, input: ItemInput, original?: Item): void {
  const errors: FieldErrors = {}
  const code = input.itemCode.trim()

  if (!code) errors.itemCode = 'Kalem kodunu girin, ör. ITM011.'
  else if (!MASTER_LIMITS.itemCode.test(code)) {
    errors.itemCode = 'Kod 2–20 karakter olmalı; yalnızca büyük harf, rakam, "-" ve "_" kullanın.'
  } else if (code !== original?.itemCode && state.items.some((item) => item.itemCode === code)) {
    errors.itemCode = `${code} kodu başka bir kalemde kullanılıyor. Benzersiz bir kod girin.`
  }

  if (!input.name.trim()) errors.name = 'Kalem adını girin.'
  else if (input.name.trim().length > MASTER_LIMITS.nameMax) errors.name = `Ad en fazla ${MASTER_LIMITS.nameMax} karakter olabilir.`

  if (!input.unit.trim()) errors.unit = 'Birimi seçin.'

  if (!Number.isFinite(input.openingBalance) || input.openingBalance < 0) {
    errors.openingBalance = 'Açılış bakiyesi 0 veya daha büyük olmalı.'
  } else if (isCountUnit(input.unit) && !Number.isInteger(input.openingBalance)) {
    errors.openingBalance = 'Adet biriminde açılış bakiyesi tam sayı olmalı.'
  }
  if (!Number.isFinite(input.avgDailyDemand) || input.avgDailyDemand < 0) {
    errors.avgDailyDemand = 'Günlük ortalama talep 0 veya daha büyük olmalı.'
  }
  if (!Number.isFinite(input.demandStdDev) || input.demandStdDev < 0) {
    errors.demandStdDev = 'Talep standart sapması 0 veya daha büyük olmalı.'
  }
  if (!Number.isFinite(input.leadTimeDays) || input.leadTimeDays <= 0) {
    errors.leadTimeDays = "Tedarik süresi 0'dan büyük olmalı (gün)."
  }
  if (!Number.isFinite(input.serviceLevel) || input.serviceLevel <= 0.5 || input.serviceLevel >= 1) {
    errors.serviceLevel = 'Listeden bir hizmet düzeyi seçin.'
  }
  for (const key of ['unitCost', 'orderCost', 'holdingCostPerYear'] as const) {
    const value = input[key]
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) errors[key] = 'Değer 0 veya daha büyük olmalı.'
  }
  if (input.holdingCostPerYear === 0) errors.holdingCostPerYear = "Elde tutma maliyeti boş bırakılmalı veya 0'dan büyük olmalı."

  if (input.itemType === 'mamul') {
    if (input.bom.length === 0) {
      errors.bom = 'Mamul için en az bir bileşen ekleyin (tek seviyeli ürün ağacı, Kural M).'
    } else {
      const seen = new Set<string>()
      input.bom.forEach((line, index) => {
        const material = state.items.find((item) => item.itemCode === line.materialCode)
        if (!line.materialCode) errors[`bom.${index}.materialCode`] = 'Bileşen kalemini seçin.'
        else if (!material || line.materialCode === code) errors[`bom.${index}.materialCode`] = 'Tanımlı bir hammadde seçin.'
        else if (material.itemType === 'mamul') errors[`bom.${index}.materialCode`] = `${material.itemCode} bir mamul; bileşen yalnızca hammadde olabilir.`
        else if (seen.has(line.materialCode)) errors[`bom.${index}.materialCode`] = 'Bu bileşen listede zaten var.'
        seen.add(line.materialCode)
        if (!Number.isFinite(line.qtyPerUnit) || line.qtyPerUnit <= 0) {
          errors[`bom.${index}.qtyPerUnit`] = "Birim tüketim 0'dan büyük olmalı."
        }
      })
    }
  }

  if (original) {
    const usage = itemUsage(state, original.itemCode)
    if (isItemInUse(usage)) {
      const locked = 'Bu kalemin stok hareketi, siparişi veya ürün ağacı bağlantısı var; bu alan değiştirilemez.'
      if (code !== original.itemCode) errors.itemCode = locked
      if (input.unit !== original.unit) errors.unit = locked
      if ((original.itemType ?? 'malzeme') !== input.itemType) errors.itemType = locked
      if (input.openingBalance !== original.openingBalance) errors.openingBalance = locked
    }
  }

  if (Object.keys(errors).length > 0) fail(errors)
}

function bomLinesFor(productCode: string, input: ItemInput): BomLine[] {
  if (input.itemType !== 'mamul') return []
  return input.bom.map((line) => ({ productCode, materialCode: line.materialCode, qtyPerUnit: line.qtyPerUnit }))
}

function buildItem(input: ItemInput): Item {
  const item: Item = {
    itemCode: input.itemCode.trim(),
    name: input.name.trim(),
    unit: input.unit,
    itemType: input.itemType,
    openingBalance: input.openingBalance,
    avgDailyDemand: input.avgDailyDemand,
    demandStdDev: input.demandStdDev,
    leadTimeDays: input.leadTimeDays,
    serviceLevel: input.serviceLevel,
    rop: 0,
    active: input.active,
    ...(input.unitCost !== undefined && { unitCost: input.unitCost }),
    ...(input.orderCost !== undefined && { orderCost: input.orderCost }),
    ...(input.holdingCostPerYear !== undefined && { holdingCostPerYear: input.holdingCostPerYear }),
  }
  item.rop = computeRop(item)
  return item
}

/** `POST /api/items` */
export function applyCreateItem(state: MockDbState, input: ItemInput, at: string): ItemMasterRow {
  validateItem(state, input)
  const item = buildItem(input)
  state.items.push(item)
  state.bom.push(...bomLinesFor(item.itemCode, input))
  // Açılış bakiyesi ROP'ta veya altındaysa ilk eşik geçişi uyarısı oluşur (spec §4.2).
  updateLowStockAlert(state, item, balanceOf(state, item.itemCode), at)
  return toItemMasterRow(state, item)
}

/** `PUT /api/items/{code}`: ROP yeniden hesaplanır, eşik geçişi ve bekleyen siparişler yeniden kontrol edilir. */
export function applyUpdateItem(state: MockDbState, originalCode: string, input: ItemInput, at: string): ItemMasterRow {
  const index = state.items.findIndex((item) => item.itemCode === originalCode)
  if (index < 0) notFound(`${originalCode} kodlu kalem bulunamadı. Listeyi yenileyip yeniden deneyin.`)
  const original = state.items[index]
  validateItem(state, input, original)

  const item = buildItem(input)
  state.items[index] = item
  state.bom = state.bom.filter((line) => line.productCode !== originalCode)
  state.bom.push(...bomLinesFor(item.itemCode, input))
  if (item.itemCode !== originalCode) {
    const openAlert = state.lowStockAlertByItem[originalCode]
    delete state.lowStockAlertByItem[originalCode]
    if (openAlert) state.lowStockAlertByItem[item.itemCode] = openAlert
    for (const alert of state.alerts) if (alert.itemCode === originalCode) alert.itemCode = item.itemCode
  }

  updateLowStockAlert(state, item, balanceOf(state, item.itemCode), at)
  // ROP veya ürün ağacı değişti: BEKLEMEDE siparişlerde M yeniden kontrol edilir.
  recheckOnHoldOrders(state, at)
  return toItemMasterRow(state, item)
}

/** `DELETE /api/items/{code}`: yalnızca hiçbir kayıtla bağlantısı olmayan kalem silinir. */
export function applyDeleteItem(state: MockDbState, itemCode: string): void {
  const item = state.items.find((candidate) => candidate.itemCode === itemCode)
  if (!item) notFound(`${itemCode} kodlu kalem bulunamadı. Listeyi yenileyip yeniden deneyin.`)
  if (isItemInUse(itemUsage(state, itemCode))) {
    conflict(`${itemCode} stok hareketi, sipariş veya ürün ağacında kullanıldığı için silinemez. Kalemi pasife alabilirsiniz.`)
  }
  state.items = state.items.filter((candidate) => candidate.itemCode !== itemCode)
  state.bom = state.bom.filter((line) => line.productCode !== itemCode)
  state.alerts = state.alerts.filter((alert) => alert.itemCode !== itemCode)
  delete state.lowStockAlertByItem[itemCode]
}

// ---- Makineler ----

const CLOSED_ORDER_STATUSES = new Set(['TESLIM_EDILDI', 'IPTAL'])

export function machineUsage(state: Readonly<MockDbState>, machineCode: string): MachineUsage {
  const orders = state.orders.filter((order) => order.machineCode === machineCode)
  return {
    orderCount: orders.length,
    openOrderCount: orders.filter((order) => !CLOSED_ORDER_STATUSES.has(order.status)).length,
    productionRecordCount: state.productionRecords.filter((record) => record.machineCode === machineCode).length,
    calendarEntryCount: state.shiftCalendar.filter((entry) => entry.machineCode === machineCode).length,
    productCodes: [...new Set(orders.map((order) => order.productCode))].sort(byCode),
  }
}

function isMachineInUse(usage: MachineUsage): boolean {
  return usage.orderCount > 0 || usage.productionRecordCount > 0
}

export function toMachineMasterRow(state: Readonly<MockDbState>, machine: Machine): MachineMasterRow {
  const usage = machineUsage(state, machine.machineCode)
  return {
    ...machine,
    active: machine.active !== false,
    defaultWeeklyHours: machine.defaultWeeklyHours ?? 80,
    usage,
    inUse: isMachineInUse(usage),
  }
}

export function listMachineRows(state: Readonly<MockDbState>): MachineMasterRow[] {
  return state.machines
    .map((machine) => toMachineMasterRow(state, machine))
    .sort((a, b) => byCode(a.machineCode, b.machineCode))
}

function validateMachine(state: MockDbState, input: MachineInput, original?: Machine): void {
  const errors: FieldErrors = {}
  const code = input.machineCode.trim()
  if (!code) errors.machineCode = 'Makine kodunu girin, ör. M6.'
  else if (!MASTER_LIMITS.machineCode.test(code)) {
    errors.machineCode = 'Kod harfle başlamalı, en fazla 12 karakter olmalı; yalnızca büyük harf, rakam, "-" ve "_" kullanın.'
  } else if (code !== original?.machineCode && state.machines.some((machine) => machine.machineCode === code)) {
    errors.machineCode = `${code} kodu başka bir makinede kullanılıyor. Benzersiz bir kod girin.`
  }
  if (!input.name.trim()) errors.name = 'Makine adını girin.'
  else if (input.name.trim().length > MASTER_LIMITS.nameMax) errors.name = `Ad en fazla ${MASTER_LIMITS.nameMax} karakter olabilir.`
  if (!Number.isFinite(input.idealCycleTimeMin) || input.idealCycleTimeMin <= 0) {
    errors.idealCycleTimeMin = "İdeal çevrim süresi 0'dan büyük olmalı (dk/adet)."
  }
  if (!Number.isFinite(input.processTimeHoursPerUnit) || input.processTimeHoursPerUnit <= 0) {
    errors.processTimeHoursPerUnit = "Planlanmış işlem süresi 0'dan büyük olmalı (saat/adet)."
  }
  if (
    !Number.isFinite(input.defaultWeeklyHours) ||
    input.defaultWeeklyHours <= 0 ||
    input.defaultWeeklyHours > MASTER_LIMITS.maxWeeklyHours
  ) {
    errors.defaultWeeklyHours = `Haftalık planlı saat 0'dan büyük ve en fazla ${MASTER_LIMITS.maxWeeklyHours} olmalı.`
  }
  if (original && code !== original.machineCode && isMachineInUse(machineUsage(state, original.machineCode))) {
    errors.machineCode = 'Bu makinenin siparişi veya üretim kaydı var; kod değiştirilemez.'
  }
  if (Object.keys(errors).length > 0) fail(errors)
}

function buildMachine(input: MachineInput): Machine {
  return {
    machineCode: input.machineCode.trim(),
    name: input.name.trim(),
    idealCycleTimeMin: input.idealCycleTimeMin,
    processTimeHoursPerUnit: input.processTimeHoursPerUnit,
    defaultWeeklyHours: input.defaultWeeklyHours,
    active: input.active,
  }
}

function refreshCapacityAlerts(state: MockDbState, machineCode: string, at: string, weeks?: readonly number[]): void {
  for (const entry of state.shiftCalendar) {
    if (entry.machineCode !== machineCode || (weeks && !weeks.includes(entry.week))) continue
    updateCapacityAlert(state, entry.machineCode, entry.week, at)
  }
}

export interface MachineCreateResult {
  machine: MachineMasterRow
  /** Varsayılan saatle oluşturulan takvim kaydı sayısı. */
  calendarEntriesCreated: number
}

/**
 * `POST` makine. Vardiya takviminde tanımlı her hafta için varsayılan planlı saatle (duruş 0) kayıt
 * açılır; makine Kapasite ısı haritasında hemen görünür.
 */
export function applyCreateMachine(state: MockDbState, input: MachineInput): MachineCreateResult {
  validateMachine(state, input)
  const machine = buildMachine(input)
  state.machines.push(machine)
  const weeks = mockWeeksOf(state)
  for (const week of weeks) {
    state.shiftCalendar.push({
      machineCode: machine.machineCode,
      week: week.week,
      plannedHours: machine.defaultWeeklyHours ?? 80,
      plannedDowntimeHours: 0,
    })
  }
  return { machine: toMachineMasterRow(state, machine), calendarEntriesCreated: weeks.length }
}

/** `PUT` makine: işlem süresi değişirse yük yeniden hesaplanır, kapasite uyarıları ve bekleyen siparişler kontrol edilir. */
export function applyUpdateMachine(state: MockDbState, originalCode: string, input: MachineInput, at: string): MachineMasterRow {
  const index = state.machines.findIndex((machine) => machine.machineCode === originalCode)
  if (index < 0) notFound(`${originalCode} kodlu makine bulunamadı. Listeyi yenileyip yeniden deneyin.`)
  validateMachine(state, input, state.machines[index])
  const machine = buildMachine(input)
  state.machines[index] = machine
  if (machine.machineCode !== originalCode) {
    for (const entry of state.shiftCalendar) if (entry.machineCode === originalCode) entry.machineCode = machine.machineCode
    for (const alert of state.alerts) if (alert.machineCode === originalCode) alert.machineCode = machine.machineCode
  }
  refreshCapacityAlerts(state, machine.machineCode, at)
  recheckOnHoldOrders(state, at)
  return toMachineMasterRow(state, machine)
}

/** `DELETE` makine: siparişi veya üretim kaydı yoksa makine ve takvim kayıtları silinir. */
export function applyDeleteMachine(state: MockDbState, machineCode: string): void {
  if (!state.machines.some((machine) => machine.machineCode === machineCode)) {
    notFound(`${machineCode} kodlu makine bulunamadı. Listeyi yenileyip yeniden deneyin.`)
  }
  if (isMachineInUse(machineUsage(state, machineCode))) {
    conflict(`${machineCode} sipariş veya üretim kaydında kullanıldığı için silinemez. Makineyi pasife alabilirsiniz.`)
  }
  state.machines = state.machines.filter((machine) => machine.machineCode !== machineCode)
  state.shiftCalendar = state.shiftCalendar.filter((entry) => entry.machineCode !== machineCode)
  state.alerts = state.alerts.filter((alert) => alert.machineCode !== machineCode)
}

// ---- Vardiya takvimi ----

function loadOrderCount(state: Readonly<MockDbState>, machineCode: string, week: number): number {
  return state.orders.filter(
    (order) => order.machineCode === machineCode && order.week === week && !LOAD_EXCLUDED.has(order.status),
  ).length
}

export function listShiftCalendarRows(state: Readonly<MockDbState>): ShiftCalendarRow[] {
  return computeCapacityCells(state as MockDbState)
    .map((cell) => ({
      machineCode: cell.machineCode,
      week: cell.week,
      plannedHours: cell.plannedHours,
      plannedDowntimeHours: cell.plannedDowntimeHours,
      machineName: cell.machineName,
      weekStart: cell.weekStart,
      weekEnd: cell.weekEnd,
      availableHours: cell.availableHours,
      requiredHours: cell.requiredHours,
      loadPct: cell.notComputable ? ('hesaplanamaz' as const) : cell.loadPct,
      status: cell.notComputable ? ('hesaplanamaz' as const) : cell.status,
      orderCount: loadOrderCount(state, cell.machineCode, cell.week),
    }))
    .sort((a, b) => byCode(a.machineCode, b.machineCode) || a.week - b.week)
}

function validateHours(errors: FieldErrors, plannedHours: number, downtime: number): void {
  if (!Number.isFinite(plannedHours) || plannedHours <= 0 || plannedHours > MASTER_LIMITS.maxWeeklyHours) {
    errors.plannedHours = `Planlı saat 0'dan büyük ve en fazla ${MASTER_LIMITS.maxWeeklyHours} olmalı.`
  }
  if (!Number.isFinite(downtime) || downtime < 0) errors.plannedDowntimeHours = 'Planlı duruş 0 veya daha büyük olmalı.'
  else if (Number.isFinite(plannedHours) && downtime > plannedHours) {
    errors.plannedDowntimeHours = 'Planlı duruş, planlı saatten büyük olamaz.'
  }
}

export interface ShiftCreateResult {
  created: ShiftCalendar[]
  /** Tüm makineler seçildiğinde o hafta zaten tanımlı olduğu için atlanan makineler. */
  skippedMachineCodes: string[]
}

/** `POST /api/shift-calendar`: tek makine veya tüm aktif makineler için hafta ekler. */
export function applyCreateShiftEntries(state: MockDbState, input: ShiftCalendarCreateInput, at: string): ShiftCreateResult {
  const errors: FieldErrors = {}
  if (!Number.isInteger(input.week) || input.week < 1 || input.week > MASTER_LIMITS.maxWeek) {
    errors.week = `Hafta 1 ile ${MASTER_LIMITS.maxWeek} arasında bir tam sayı olmalı.`
  }
  let targets: Machine[] = []
  if (input.machineCode) {
    const machine = state.machines.find((m) => m.machineCode === input.machineCode)
    if (!machine) errors.machineCode = 'Tanımlı bir makine seçin.'
    else {
      targets = [machine]
      if (state.shiftCalendar.some((e) => e.machineCode === machine.machineCode && e.week === input.week)) {
        errors.week = `${machine.machineCode} için ${input.week}. hafta zaten tanımlı. Mevcut kaydı düzenleyin.`
      }
    }
  } else {
    targets = state.machines.filter((machine) => machine.active !== false)
    if (targets.length === 0) errors.machineCode = 'Aktif makine yok. Önce bir makine tanımlayın veya etkinleştirin.'
  }
  if (targets.length === 1) {
    validateHours(errors, input.plannedHours ?? targets[0].defaultWeeklyHours ?? 80, input.plannedDowntimeHours)
  }
  if (targets.length > 1) {
    if (input.plannedHours !== null) validateHours(errors, input.plannedHours, input.plannedDowntimeHours)
    else if (!Number.isFinite(input.plannedDowntimeHours) || input.plannedDowntimeHours < 0) {
      errors.plannedDowntimeHours = 'Planlı duruş 0 veya daha büyük olmalı.'
    } else {
      const tooShort = targets.find((m) => input.plannedDowntimeHours > (m.defaultWeeklyHours ?? 80))
      if (tooShort) errors.plannedDowntimeHours = `Planlı duruş, ${tooShort.machineCode} varsayılan planlı saatinden büyük olamaz.`
    }
  }
  if (Object.keys(errors).length > 0) fail(errors)

  const created: ShiftCalendar[] = []
  const skippedMachineCodes: string[] = []
  for (const machine of targets) {
    if (state.shiftCalendar.some((e) => e.machineCode === machine.machineCode && e.week === input.week)) {
      skippedMachineCodes.push(machine.machineCode)
      continue
    }
    const entry: ShiftCalendar = {
      machineCode: machine.machineCode,
      week: input.week,
      plannedHours: input.plannedHours ?? machine.defaultWeeklyHours ?? 80,
      plannedDowntimeHours: input.plannedDowntimeHours,
    }
    state.shiftCalendar.push(entry)
    created.push({ ...entry })
  }
  if (created.length === 0) {
    fail({ week: `${input.week}. hafta tüm aktif makineler için zaten tanımlı. Mevcut kayıtları düzenleyin.` })
  }
  recheckOnHoldOrders(state, at)
  return { created, skippedMachineCodes }
}

/** `PUT /api/shift-calendar/{machine}/{week}`: planlı saat ve duruş güncellenir, yük ve uyarılar yeniden hesaplanır. */
export function applyUpdateShiftEntry(state: MockDbState, entry: ShiftCalendar, at: string): ShiftCalendarRow {
  const existing = state.shiftCalendar.find((e) => e.machineCode === entry.machineCode && e.week === entry.week)
  if (!existing) notFound(`${entry.machineCode} için ${entry.week}. hafta kaydı bulunamadı. Listeyi yenileyip yeniden deneyin.`)
  const errors: FieldErrors = {}
  validateHours(errors, entry.plannedHours, entry.plannedDowntimeHours)
  if (Object.keys(errors).length > 0) fail(errors)
  existing.plannedHours = entry.plannedHours
  existing.plannedDowntimeHours = entry.plannedDowntimeHours
  refreshCapacityAlerts(state, entry.machineCode, at, [entry.week])
  recheckOnHoldOrders(state, at)
  const row = listShiftCalendarRows(state).find((r) => r.machineCode === entry.machineCode && r.week === entry.week)
  if (!row) notFound('Kayıt güncellendi ancak yeniden okunamadı. Listeyi yenileyin.')
  return row
}

/** `DELETE /api/shift-calendar/{machine}/{week}`: kapasite tüketen siparişi olan kayıt silinemez. */
export function applyDeleteShiftEntry(state: MockDbState, machineCode: string, week: number): void {
  const exists = state.shiftCalendar.some((e) => e.machineCode === machineCode && e.week === week)
  if (!exists) notFound(`${machineCode} için ${week}. hafta kaydı bulunamadı. Listeyi yenileyip yeniden deneyin.`)
  const orders = loadOrderCount(state, machineCode, week)
  if (orders > 0) {
    conflict(`${machineCode} ${week}. haftada ${orders} sipariş planlı; kayıt silinemez. Planlı saati veya duruşu düzenleyin.`)
  }
  state.shiftCalendar = state.shiftCalendar.filter((e) => !(e.machineCode === machineCode && e.week === week))
}

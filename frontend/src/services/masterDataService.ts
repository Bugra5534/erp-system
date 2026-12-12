// Ana veri servisi (spec §3.15 Kalemler · §3.16 Makineler · §3.17 Vardiya Takvimi).
// ROP, kullanılabilir saat ve yük sunucuda hesaplanır; formdaki önizleme yalnızca bilgi amaçlıdır
// ve kesin değer kayıt yanıtından gelir (spec §1.1).
//   VITE_USE_MOCK=true  → mock sunucu (src/services/mockMasterDataBackend.ts). Her kayıt revizyonu artırır:
//                          Stok, Kapasite, KPI ve Pano ekranları yeni ROP / işlem süresi / planlı saatle hesaplanır.
//   VITE_USE_MOCK=false → Laravel. Uç noktalar API sözleşmesinde netleşecek (spec §6 madde 1, 11):
//       Kalemler        GET/POST /api/items · PUT/DELETE /api/items/{code} · GET /api/bom
//       Makineler       GET/POST /api/master/machines · PUT/DELETE /api/master/machines/{code}
//                       (GET /api/machines makine-hafta yükünü döndürür; liste uç noktası yoksa ondan türetilir)
//       Vardiya takvimi GET /api/machines (v_machine_week_load: planlı saat, duruş, yük) ·
//                       POST /api/shift-calendar · PUT/DELETE /api/shift-calendar/{machine}/{week}
import { USE_MOCK } from '../config'
import { mockDb, mockWeek } from '../data/mockDb'
import type {
  ItemInput,
  ItemMasterRow,
  ItemRopPreview,
  MachineInput,
  MachineMasterRow,
  ShiftCalendar,
  ShiftCalendarCreateInput,
  ShiftCalendarRow,
  ShiftLoadPreview,
} from '../types/erp'
import { apiDelete, apiGetList, apiPost, apiPut, isMissingEndpoint } from './apiClient'
import { listCapacityCells } from './capacityService'
import { bumpRevision } from './dataRevision'
import {
  DEFAULT_THRESHOLDS,
  capacityStatusOf,
  computeEoq,
  computeLoadPct,
  computeRop,
  zForServiceLevel,
} from './domainRules'
import {
  itemCodeIndex,
  mapBomLine,
  mapItem,
  mapItemUsageHints,
  mapMachine,
  mapStockTx,
  toApiItemRequest,
  toApiMachineRequest,
  toApiShiftCalendarRequest,
} from './mappers'
import {
  applyCreateItem,
  applyCreateMachine,
  applyCreateShiftEntries,
  applyDeleteItem,
  applyDeleteMachine,
  applyDeleteShiftEntry,
  applyUpdateItem,
  applyUpdateMachine,
  applyUpdateShiftEntry,
  listItemRows,
  listMachineRows,
  listShiftCalendarRows,
  type MachineCreateResult,
  type ShiftCreateResult,
} from './mockMasterDataBackend'

export { MASTER_LIMITS } from './mockMasterDataBackend'

const MOCK_LATENCY_MS = 300
const MACHINES_ENDPOINT = '/master/machines'
const SHIFT_CALENDAR_ENDPOINT = '/shift-calendar'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function byCode(a: string, b: string): number {
  return a.localeCompare(b, 'tr', { numeric: true })
}

/** Hizmet düzeyi seçenekleri (spec §3.15: varsayılan %95 → z = 1,65). */
export const SERVICE_LEVEL_OPTIONS: readonly { value: number; z: number }[] = [
  { value: 0.9, z: zForServiceLevel(0.9) },
  { value: 0.95, z: zForServiceLevel(0.95) },
  { value: 0.975, z: zForServiceLevel(0.975) },
  { value: 0.99, z: zForServiceLevel(0.99) },
]

/** Hizmet düzeyinin z değeri (%95 → 1,65); tablo ve CSV gösterimi için. */
export function zValueFor(serviceLevel: number): number {
  return zForServiceLevel(serviceLevel)
}

/** Birim listesi (API: kesin liste, spec §6 madde 7). */
export const ITEM_UNITS: readonly string[] = ['adet', 'kg', 'm', 'm²', 'lt']

// ---- Önizlemeler (kaydetmeden önce) ----

/** ROP = d · L + z · σd · √L ve EOQ = √(2DS/H) önizlemesi; kayıtta sunucu yeniden hesaplar. */
export function previewItemRop(input: {
  avgDailyDemand: number
  demandStdDev: number
  leadTimeDays: number
  serviceLevel: number
  unit: string
  orderCost?: number
  holdingCostPerYear?: number
}): ItemRopPreview {
  return {
    rop: computeRop(input),
    z: zForServiceLevel(input.serviceLevel),
    eoq: computeEoq(input),
  }
}

/** Kullanılabilir saat = planlı − duruş; yük = gereken ÷ kullanılabilir (spec §4.1). */
export function previewShiftLoad(requiredHours: number, plannedHours: number, downtimeHours: number): ShiftLoadPreview {
  const availableHours = Math.max(0, plannedHours - downtimeHours)
  const loadPct = computeLoadPct(requiredHours, availableHours)
  const thresholds = USE_MOCK ? mockDb.get().thresholds : DEFAULT_THRESHOLDS
  return {
    availableHours,
    loadPct,
    status: loadPct === 'hesaplanamaz' ? 'hesaplanamaz' : capacityStatusOf(loadPct, thresholds),
  }
}

// ---- Kalemler ----

/** Kalemler ekranı: ana veri + EOQ + bağlantılar + ürün ağacı. */
export async function listItemMasterRows(): Promise<ItemMasterRow[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return listItemRows(mockDb.get())
  }
  const [itemsRes, bomRes, txRes] = await Promise.all([
    apiGetList('/items'),
    apiGetList('/bom').catch((error: unknown) => (isMissingEndpoint(error) ? null : Promise.reject(error))),
    apiGetList('/stock-tx').catch(() => null),
  ])
  const codeById = itemCodeIndex(itemsRes.data)
  const bom = (bomRes?.data ?? []).map((raw) => mapBomLine(raw, codeById))
  const txCounts = new Map<string, number>()
  for (const raw of txRes?.data ?? []) {
    const code = mapStockTx(raw).itemCode
    txCounts.set(code, (txCounts.get(code) ?? 0) + 1)
  }

  return itemsRes.data
    .map((raw): ItemMasterRow => {
      const item = mapItem(raw)
      const hints = mapItemUsageHints(raw)
      const usage = {
        txCount: hints.txCount ?? txCounts.get(item.itemCode) ?? 0,
        orderCount: hints.orderCount ?? 0,
        usedInBomCount:
          hints.usedInBomCount ?? new Set(bom.filter((l) => l.materialCode === item.itemCode).map((l) => l.productCode)).size,
      }
      return {
        ...item,
        itemType: item.itemType ?? 'malzeme',
        active: item.active !== false,
        eoq: computeEoq(item),
        usage,
        inUse: hints.inUse ?? (usage.txCount > 0 || usage.orderCount > 0 || usage.usedInBomCount > 0),
        bom: bom.filter((line) => line.productCode === item.itemCode),
      }
    })
    .sort((a, b) => byCode(a.itemCode, b.itemCode))
}

export async function createItem(input: ItemInput): Promise<void> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    mockDb.update((draft) => applyCreateItem(draft, input, new Date().toISOString()))
    return
  }
  await apiPost('/items', toApiItemRequest(input))
  bumpRevision()
}

export async function updateItem(originalCode: string, input: ItemInput): Promise<void> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    mockDb.update((draft) => applyUpdateItem(draft, originalCode, input, new Date().toISOString()))
    return
  }
  await apiPut(`/items/${encodeURIComponent(originalCode)}`, toApiItemRequest(input))
  bumpRevision()
}

export async function deleteItem(itemCode: string): Promise<void> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    mockDb.update((draft) => applyDeleteItem(draft, itemCode))
    return
  }
  await apiDelete(`/items/${encodeURIComponent(itemCode)}`)
  bumpRevision()
}

// ---- Makineler ----

export async function listMachineMasterRows(): Promise<MachineMasterRow[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return listMachineRows(mockDb.get())
  }
  try {
    const { data } = await apiGetList(MACHINES_ENDPOINT)
    return data
      .map((raw): MachineMasterRow => {
        const machine = mapMachine(raw)
        const hints = mapItemUsageHints(raw)
        const orderCount = hints.orderCount ?? 0
        return {
          ...machine,
          active: machine.active !== false,
          defaultWeeklyHours: machine.defaultWeeklyHours ?? 80,
          usage: {
            orderCount,
            openOrderCount: orderCount,
            productionRecordCount: 0,
            calendarEntryCount: 0,
            productCodes: [],
          },
          inUse: hints.inUse ?? orderCount > 0,
        }
      })
      .sort((a, b) => byCode(a.machineCode, b.machineCode))
  } catch (error) {
    if (!isMissingEndpoint(error)) throw error
  }
  // Liste uç noktası yoksa makine-hafta yükü satırlarından türetilir (çevrim süreleri bilinmez).
  const cells = await listCapacityCells()
  const byMachine = new Map<string, MachineMasterRow>()
  for (const cell of cells) {
    const row = byMachine.get(cell.machineCode)
    if (row) {
      row.usage.calendarEntryCount += 1
      continue
    }
    byMachine.set(cell.machineCode, {
      machineCode: cell.machineCode,
      name: cell.machineName ?? cell.machineCode,
      idealCycleTimeMin: 0,
      processTimeHoursPerUnit: 0,
      defaultWeeklyHours: cell.plannedHours,
      active: true,
      usage: { orderCount: 0, openOrderCount: 0, productionRecordCount: 0, calendarEntryCount: 1, productCodes: [] },
      inUse: true,
    })
  }
  return [...byMachine.values()].sort((a, b) => byCode(a.machineCode, b.machineCode))
}

export async function createMachine(input: MachineInput): Promise<{ calendarEntriesCreated: number }> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    const result: MachineCreateResult = mockDb.update((draft) => applyCreateMachine(draft, input))
    return { calendarEntriesCreated: result.calendarEntriesCreated }
  }
  await apiPost(MACHINES_ENDPOINT, toApiMachineRequest(input))
  bumpRevision()
  return { calendarEntriesCreated: 0 }
}

export async function updateMachine(originalCode: string, input: MachineInput): Promise<void> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    mockDb.update((draft) => applyUpdateMachine(draft, originalCode, input, new Date().toISOString()))
    return
  }
  await apiPut(`${MACHINES_ENDPOINT}/${encodeURIComponent(originalCode)}`, toApiMachineRequest(input))
  bumpRevision()
}

export async function deleteMachine(machineCode: string): Promise<void> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    mockDb.update((draft) => applyDeleteMachine(draft, machineCode))
    return
  }
  await apiDelete(`${MACHINES_ENDPOINT}/${encodeURIComponent(machineCode)}`)
  bumpRevision()
}

// ---- Vardiya takvimi ----

/** Makine × hafta kayıtları + kullanılabilir saat + güncel yük; makine, sonra hafta sırasıyla. */
export async function listShiftCalendar(): Promise<ShiftCalendarRow[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return listShiftCalendarRows(mockDb.get())
  }
  const cells = await listCapacityCells()
  return cells
    .map((cell): ShiftCalendarRow => ({
      machineCode: cell.machineCode,
      week: cell.week,
      plannedHours: cell.plannedHours,
      plannedDowntimeHours: cell.plannedDowntimeHours,
      machineName: cell.machineName,
      weekStart: cell.weekStart,
      weekEnd: cell.weekEnd,
      availableHours: cell.availableHours,
      requiredHours: cell.requiredHours,
      loadPct: cell.notComputable ? 'hesaplanamaz' : cell.loadPct,
      status: cell.notComputable ? 'hesaplanamaz' : cell.status,
      // Sipariş sayısı bu görünümde yok: gereken saat varsa kayıt kullanımda kabul edilir (silme sunucuda da denetlenir).
      orderCount: cell.requiredHours > 0 ? 1 : 0,
    }))
    .sort((a, b) => byCode(a.machineCode, b.machineCode) || a.week - b.week)
}

/** Hafta numarasının tarih aralığı (mock); API'de sunucu yanıtından gelir. */
export function weekRange(week: number): { start: string; end: string } | null {
  if (!USE_MOCK) return null
  const { start, end } = mockWeek(week)
  return { start, end }
}

export async function createShiftEntries(input: ShiftCalendarCreateInput): Promise<ShiftCreateResult> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.update((draft) => applyCreateShiftEntries(draft, input, new Date().toISOString()))
  }
  await apiPost(SHIFT_CALENDAR_ENDPOINT, {
    machine_code: input.machineCode,
    all_active_machines: input.machineCode === null,
    week: input.week,
    planned_hours: input.plannedHours,
    planned_downtime_hours: input.plannedDowntimeHours,
  })
  bumpRevision()
  return { created: [], skippedMachineCodes: [] }
}

export async function updateShiftEntry(entry: ShiftCalendar): Promise<void> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    mockDb.update((draft) => applyUpdateShiftEntry(draft, entry, new Date().toISOString()))
    return
  }
  await apiPut(
    `${SHIFT_CALENDAR_ENDPOINT}/${encodeURIComponent(entry.machineCode)}/${entry.week}`,
    toApiShiftCalendarRequest(entry),
  )
  bumpRevision()
}

export async function deleteShiftEntry(machineCode: string, week: number): Promise<void> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    mockDb.update((draft) => applyDeleteShiftEntry(draft, machineCode, week))
    return
  }
  await apiDelete(`${SHIFT_CALENDAR_ENDPOINT}/${encodeURIComponent(machineCode)}/${week}`)
  bumpRevision()
}

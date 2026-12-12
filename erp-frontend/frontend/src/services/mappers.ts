// Laravel `SqlServerService` çıktısını ön yüz tiplerine (src/types/erp.ts) dönüştürür.
// SQL Server sürücüsü değerleri çoğunlukla metin döndürür:
//   - "NULL" veya boş metin → null
//   - "60.82" gibi sayısal metinler → number
//   - "2026-12-12 14:03:22.000" → ISO 8601
//   - snake_case sütun adları → camelCase
//   - İngilizce enum kodları → spec'teki Türkçe kodlar
// Sütun adları API sözleşmesinde kesinleşecek (spec §6); her alan için bilinen aday adlar denenir.
import {
  DECISION_RESULT_STATUS,
  KPI_FORMULAS,
  KPI_LABELS,
  KPI_ORDER,
  KPI_UNITS,
  ROLES,
  type Alert,
  type AlertLevel,
  type AlertType,
  type BomLine,
  type ItemInput,
  type Machine,
  type MachineInput,
  type ShiftCalendar,
  type CapacityCell,
  type CapacityStatus,
  type DashboardResponse,
  type Item,
  type ItemType,
  type KpiCard,
  type KpiKey,
  type KpiOverview,
  type KpiValue,
  type MachineKpiRow,
  type ManagerDecision,
  type ManagerDecisionRequest,
  type Order,
  type OrderCapacityCheck,
  type OrderEvaluation,
  type OrderMaterialCheck,
  type OrderRequest,
  type OrderRow,
  type OrderStatus,
  type OrderTransition,
  type ProductionRecord,
  type ProductionRecordRequest,
  type ProductionRecordResult,
  type QualityFlaggedOrder,
  type Role,
  type StockBalance,
  type StockStatus,
  type StockTx,
  type StockTxKind,
  type StockTxPreview,
  type StockTxRequest,
  type StockTxResult,
  type StockTxRow,
} from '../types/erp'
import {
  DEFAULT_THRESHOLDS,
  aggregateOee,
  capacityStatusOf,
  compareBelowRop,
  computeEoq,
  computeLoadPct,
  computeOee,
  computeScrapRatePct,
  computeUtilizationPct,
  directionOf,
  lowStockAlertMessage,
  roundTo,
  scrapRateKpi,
  stockStatusOf,
  weightedMeanPct,
} from './domainRules'
import { buildEvaluation, evaluationFromFlags } from './orderRules'

export type RawRow = Record<string, unknown>

// ---- İlkel dönüşümler ----

/** `null`, `undefined`, "NULL", "null" ve boş/boşluk metin → true */
export function isNullish(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' || trimmed.toUpperCase() === 'NULL'
  }
  return false
}

export function toNullableString(value: unknown): string | null {
  if (isNullish(value)) return null
  return String(value).trim()
}

const NUMERIC = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

/** Sayı veya sayısal metin → number. "1234,5" (virgüllü) de kabul edilir. */
export function toNullableNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (isNullish(value) || typeof value !== 'string') return null
  let text = value.trim()
  if (!NUMERIC.test(text) && /^[+-]?\d+,\d+$/.test(text)) text = text.replace(',', '.')
  if (!NUMERIC.test(text)) return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

export function toNumber(value: unknown, fallback = 0): number {
  return toNullableNumber(value) ?? fallback
}

export function toBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  const text = toNullableString(value)?.toLowerCase()
  return text === '1' || text === 'true' || text === 'yes'
}

const SQL_DATETIME = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/** "2026-12-12 14:03:22.000" → "2026-12-12T14:03:22" (saat dilimi varsa korunur). */
export function toIsoDateTime(value: unknown): string | null {
  const text = toNullableString(value)
  if (!text) return null
  if (DATE_ONLY.test(text)) return text
  const match = SQL_DATETIME.exec(text)
  if (match) return `${match[1]}T${match[2]}${match[3] ?? ''}`
  return text
}

/** "2026-12-12 00:00:00.000" → "2026-12-12" */
export function toIsoDate(value: unknown): string | null {
  const iso = toIsoDateTime(value)
  return iso ? iso.slice(0, 10) : null
}

export function snakeToCamel(key: string): string {
  return key.replace(/[_-]+([a-zA-Z0-9])/g, (_, char: string) => char.toUpperCase())
}

export function camelToSnake(key: string): string {
  return key.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`)
}

/** Anahtarları camelCase yapar ve "NULL"/boş metinleri null'a çevirir (sığ). */
export function normalizeRow(raw: unknown): RawRow {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const row: RawRow = {}
  for (const [key, value] of Object.entries(raw)) {
    row[snakeToCamel(key)] = isNullish(value) ? null : value
  }
  return row
}

/** Aday alan adlarından ilk dolu olanı döndürür (camelCase). */
function pick(row: RawRow, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = row[key]
    if (value !== null && value !== undefined) return value
  }
  return null
}

// ---- Enum eşlemeleri (API ⇄ ön yüz) ----

function invert<K extends string, V extends string>(map: Record<K, V>): Record<V, K> {
  return Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k])) as Record<V, K>
}

/**
 * İngilizce API kodunu ön yüz koduna çevirir. Arka uç zaten ön yüz kodunu
 * gönderiyorsa olduğu gibi kabul edilir. Bilinmeyen değer → null.
 */
function fromApiEnum<T extends string>(map: Record<string, T>, value: unknown): T | null {
  const text = toNullableString(value)
  if (!text) return null
  const mapped = map[text.toUpperCase()]
  if (mapped) return mapped
  return (Object.values(map) as string[]).includes(text) ? (text as T) : null
}

export const ITEM_TYPE_FROM_API: Record<string, ItemType> = {
  RAW: 'malzeme',
  FINISHED: 'mamul',
}
export const ITEM_TYPE_TO_API = invert(ITEM_TYPE_FROM_API)

export const ORDER_STATUS_FROM_API: Record<string, OrderStatus> = {
  PENDING_DECISION: 'KARAR_BEKLIYOR',
  APPROVED: 'ONAYLANDI',
  ON_HOLD: 'BEKLEMEDE',
  CANCELLED: 'IPTAL',
  RELEASED: 'URETIME_VERILDI',
  IN_PRODUCTION: 'URETIMDE',
  IN_STOCK: 'STOKTA',
  DELIVERED: 'TESLIM_EDILDI',
}
export const ORDER_STATUS_TO_API = invert(ORDER_STATUS_FROM_API)

/** NOT_COMPUTABLE: kullanılabilir saat yok → "Hesaplanamaz" badge'i (R18). */
export type MappedCapacityStatus = CapacityStatus | 'hesaplanamaz'

export const CAPACITY_STATUS_FROM_API: Record<string, MappedCapacityStatus> = {
  OK: 'normal',
  WARNING: 'yuk_uyarisi',
  OVERLOAD: 'asiri_yuk',
  NOT_COMPUTABLE: 'hesaplanamaz',
}

export const ROLE_FROM_API: Record<string, Role> = {
  MANAGER: 'yonetici',
  PLANNER: 'planlamaci',
  CLERK: 'depo_sorumlusu',
  SUPERVISOR: 'vardiya_amiri',
}
export const ROLE_TO_API = invert(ROLE_FROM_API)

/** v_stock_status.status için bilinen yazımlar. */
export const STOCK_STATUS_FROM_API: Record<string, StockStatus> = {
  OK: 'normal',
  NORMAL: 'normal',
  LOW: 'dusuk_stok',
  LOW_STOCK: 'dusuk_stok',
  WARNING: 'dusuk_stok',
  CRITICAL: 'kritik',
  OUT_OF_STOCK: 'kritik',
}

/** API: kesin liste (spec §6 madde 5). Tek yerden değiştirilecek biçimde tutulur. */
export const STOCK_TX_KIND_FROM_API: Record<string, StockTxKind> = {
  RECEIPT: 'giris',
  IN: 'giris',
  ISSUE: 'cikis',
  OUT: 'cikis',
  FINISHED_RECEIPT: 'mamul_girisi',
  FINISHED_IN: 'mamul_girisi',
  DELIVERY: 'teslim',
  REVERSAL: 'ters_kayit',
}
export const STOCK_TX_KIND_TO_API: Record<StockTxKind, string> = {
  giris: 'RECEIPT',
  cikis: 'ISSUE',
  mamul_girisi: 'FINISHED_RECEIPT',
  teslim: 'DELIVERY',
  ters_kayit: 'REVERSAL',
}

export const ALERT_TYPE_FROM_API: Record<string, AlertType> = {
  LOW_STOCK: 'dusuk_stok',
  REORDER: 'dusuk_stok',
  REORDER_POINT: 'dusuk_stok',
  ROP: 'dusuk_stok',
  STOCK: 'dusuk_stok',
  CAPACITY: 'kapasite',
  OVERLOAD: 'kapasite',
  LOAD: 'kapasite',
  QUALITY: 'kalite',
  SCRAP: 'kalite',
}
export const ALERT_LEVEL_FROM_API: Record<string, AlertLevel> = {
  WARNING: 'uyari',
  WARN: 'uyari',
  LOW: 'uyari',
  MEDIUM: 'uyari',
  CRITICAL: 'kritik',
  HIGH: 'kritik',
}
/** v_open_alerts.status: NEW → görülmemiş, SEEN → görüldü. */
export const ALERT_STATUS_FROM_API: Record<string, boolean> = {
  NEW: false,
  OPEN: false,
  UNSEEN: false,
  SEEN: true,
  ACKNOWLEDGED: true,
}

export function mapItemType(value: unknown): ItemType | undefined {
  return fromApiEnum(ITEM_TYPE_FROM_API, value) ?? undefined
}
export function mapOrderStatus(value: unknown): OrderStatus | null {
  return fromApiEnum(ORDER_STATUS_FROM_API, value)
}
export function mapCapacityStatus(value: unknown): MappedCapacityStatus {
  return fromApiEnum(CAPACITY_STATUS_FROM_API, value) ?? 'hesaplanamaz'
}
export function mapRole(value: unknown): Role | null {
  const role = fromApiEnum(ROLE_FROM_API, value)
  return role && ROLES.includes(role) ? role : null
}
export function mapStockStatus(value: unknown): StockStatus | null {
  return fromApiEnum(STOCK_STATUS_FROM_API, value)
}
export function mapStockTxKind(value: unknown): StockTxKind | null {
  return fromApiEnum(STOCK_TX_KIND_FROM_API, value)
}

// ---- Satır eşleyiciler ----

/** `GET /api/items` satırı → Item */
export function mapItem(raw: unknown): Item {
  const row = normalizeRow(raw)
  return {
    itemCode: toNullableString(pick(row, 'itemCode', 'code')) ?? '',
    name: toNullableString(pick(row, 'itemName', 'name')) ?? '',
    unit: toNullableString(pick(row, 'unit', 'unitName')) ?? '',
    openingBalance: toNumber(pick(row, 'openingBalance')),
    avgDailyDemand: toNumber(pick(row, 'avgDailyDemand', 'dailyDemand')),
    demandStdDev: toNumber(pick(row, 'demandStdDev', 'demandStddev', 'sigmaD')),
    leadTimeDays: toNumber(pick(row, 'leadTimeDays', 'leadTime')),
    serviceLevel: toNumber(pick(row, 'serviceLevel'), 0.95),
    rop: toNumber(pick(row, 'rop', 'reorderPoint')),
    itemType: mapItemType(pick(row, 'itemType', 'type')),
    unitCost: toNullableNumber(pick(row, 'unitCost', 'unitValue')) ?? undefined,
    orderCost: toNullableNumber(pick(row, 'orderCost')) ?? undefined,
    holdingCostPerYear: toNullableNumber(pick(row, 'holdingCost', 'holdingCostPerYear')) ?? undefined,
    active: mapActive(row),
  }
}

/** `is_active` / `active` (0/1, bool) veya `status` (ACTIVE / PASSIVE / INACTIVE). Bilinmiyorsa aktif. */
function mapActive(row: RawRow): boolean {
  const flag = pick(row, 'isActive', 'active')
  if (flag !== null) return toBoolean(flag)
  const status = toNullableString(pick(row, 'status', 'recordStatus'))?.toUpperCase()
  if (status === 'PASSIVE' || status === 'INACTIVE' || status === 'PASIF') return false
  return true
}

/** Kalemin bağlantı sayıları (sunucu gönderirse): `tx_count`, `order_count`, `in_use` … */
export function mapItemUsageHints(raw: unknown): {
  txCount: number | null
  orderCount: number | null
  usedInBomCount: number | null
  inUse: boolean | null
} {
  const row = normalizeRow(raw)
  const inUse = pick(row, 'inUse', 'hasMovements', 'hasTransactions', 'isUsed')
  return {
    txCount: toNullableNumber(pick(row, 'txCount', 'transactionCount', 'movementCount')),
    orderCount: toNullableNumber(pick(row, 'orderCount')),
    usedInBomCount: toNullableNumber(pick(row, 'usedInBomCount', 'bomUsageCount')),
    inUse: inUse === null ? null : toBoolean(inUse),
  }
}

/** `GET /api/bom` satırı → BomLine (ürün/malzeme kodu veya sayısal id). */
export function mapBomLine(raw: unknown, itemCodeById: ReadonlyMap<string, string> = new Map()): BomLine {
  const row = normalizeRow(raw)
  const product = toNullableString(pick(row, 'productCode', 'productItemCode', 'parentCode', 'productItemId')) ?? ''
  const material = toNullableString(pick(row, 'materialCode', 'componentCode', 'materialItemCode', 'materialItemId')) ?? ''
  return {
    productCode: itemCodeById.get(product) ?? product,
    materialCode: itemCodeById.get(material) ?? material,
    qtyPerUnit: toNumber(pick(row, 'qtyPerUnit', 'quantityPerUnit', 'qty', 'quantity')),
  }
}

/** Ön yüz isteği → Laravel gövdesi. `rop` gönderilmez; sunucu hesaplar (spec §1.1). */
export function toApiItemRequest(input: ItemInput) {
  return {
    item_code: input.itemCode,
    item_name: input.name,
    unit: input.unit,
    item_type: ITEM_TYPE_TO_API[input.itemType],
    opening_balance: input.openingBalance,
    avg_daily_demand: input.avgDailyDemand,
    demand_std_dev: input.demandStdDev,
    lead_time_days: input.leadTimeDays,
    service_level: input.serviceLevel,
    unit_cost: input.unitCost ?? null,
    order_cost: input.orderCost ?? null,
    holding_cost: input.holdingCostPerYear ?? null,
    is_active: input.active,
    bom: input.itemType === 'mamul'
      ? input.bom.map((line) => ({ material_code: line.materialCode, qty_per_unit: line.qtyPerUnit }))
      : [],
  }
}

/** Makine ana verisi satırı → Machine. */
export function mapMachine(raw: unknown): Machine {
  const row = normalizeRow(raw)
  return {
    machineCode: toNullableString(pick(row, 'machineCode', 'code', 'machine')) ?? '',
    name: toNullableString(pick(row, 'machineName', 'name')) ?? '',
    idealCycleTimeMin: toNumber(pick(row, 'idealCycleTimeMin', 'idealCycleMin', 'idealCycleTime')),
    processTimeHoursPerUnit: toNumber(
      pick(row, 'processTimeHoursPerUnit', 'processTimeHours', 'plannedProcessHours', 'processHoursPerUnit'),
    ),
    defaultWeeklyHours:
      toNullableNumber(pick(row, 'defaultWeeklyHours', 'defaultPlannedHours', 'weeklyPlannedHours')) ?? undefined,
    active: mapActive(row),
  }
}

export function toApiMachineRequest(input: MachineInput) {
  return {
    machine_code: input.machineCode,
    machine_name: input.name,
    ideal_cycle_time_min: input.idealCycleTimeMin,
    process_time_hours_per_unit: input.processTimeHoursPerUnit,
    default_weekly_hours: input.defaultWeeklyHours,
    is_active: input.active,
  }
}

/** Vardiya takvimi satırı → ShiftCalendar. */
export function mapShiftCalendar(raw: unknown): ShiftCalendar {
  const row = normalizeRow(raw)
  return {
    machineCode: toNullableString(pick(row, 'machineCode', 'machine', 'code')) ?? '',
    week: toNumber(pick(row, 'week', 'weekId', 'plannedWeekId', 'weekNo', 'weekNumber', 'isoWeek')),
    plannedHours: toNumber(pick(row, 'plannedHours', 'plannedHrs', 'plannedTimeHours')),
    plannedDowntimeHours: toNumber(
      pick(row, 'plannedDowntimeHours', 'plannedDowntime', 'downtimeHours', 'plannedDowntimeHrs'),
    ),
  }
}

export function toApiShiftCalendarRequest(entry: ShiftCalendar) {
  return {
    machine_code: entry.machineCode,
    week: entry.week,
    planned_hours: entry.plannedHours,
    planned_downtime_hours: entry.plannedDowntimeHours,
  }
}

/**
 * `v_stock_status` satırı → StockBalance. Görünümde olmayan ad/birim/EOQ alanları
 * kalem ana verisinden tamamlanır; durum sütunu yoksa spec §4.2 kuralıyla türetilir.
 */
export function mapStockStatusRow(raw: unknown, item?: Item): StockBalance {
  const row = normalizeRow(raw)
  const itemCode = toNullableString(pick(row, 'itemCode', 'code')) ?? item?.itemCode ?? ''
  const unit = toNullableString(pick(row, 'unit', 'unitName')) ?? item?.unit ?? ''
  const balance = toNumber(pick(row, 'balance', 'currentBalance', 'stockBalance', 'qtyOnHand'))
  const rop = toNullableNumber(pick(row, 'rop', 'reorderPoint')) ?? item?.rop ?? 0
  const status =
    mapStockStatus(pick(row, 'status', 'stockStatus', 'ropStatus')) ?? stockStatusOf(balance, rop)

  const apiEoq = toNullableNumber(pick(row, 'eoq', 'suggestedOrderQty', 'suggestedQty'))
  const fallbackEoq = item
    ? computeEoq({
        avgDailyDemand: item.avgDailyDemand,
        unit,
        orderCost: item.orderCost,
        holdingCostPerYear: item.holdingCostPerYear,
      })
    : undefined

  return {
    itemCode,
    name: toNullableString(pick(row, 'itemName', 'name')) ?? item?.name ?? itemCode,
    unit,
    balance,
    rop,
    status,
    // EOQ yalnızca bakiye ≤ ROP iken gösterilir (spec §3.3, R15)
    suggestedOrderQty: status === 'normal' ? undefined : (apiEoq ?? fallbackEoq),
    lastTxBy: toNullableString(pick(row, 'lastTxBy', 'lastTransactionBy', 'lastUser')) ?? undefined,
    lastTxAt:
      toIsoDateTime(pick(row, 'lastTxAt', 'lastTransactionAt', 'lastTxDate')) ?? undefined,
    itemType: mapItemType(pick(row, 'itemType', 'type')) ?? item?.itemType,
    alertAt: toIsoDateTime(pick(row, 'alertAt', 'lastAlertAt')) ?? undefined,
  }
}

/** `GET /api/stock` + `GET /api/items` → StockBalance[] */
export function mapStockRows(rows: readonly unknown[], items: readonly Item[]): StockBalance[] {
  const byCode = new Map(items.map((item) => [item.itemCode, item]))
  return rows.map((raw) => {
    const code = toNullableString(pick(normalizeRow(raw), 'itemCode', 'code')) ?? ''
    return mapStockStatusRow(raw, byCode.get(code))
  })
}

export function mapStockTx(raw: unknown): StockTx {
  const row = normalizeRow(raw)
  return {
    id: toNullableString(pick(row, 'id', 'txId')) ?? '',
    itemCode: toNullableString(pick(row, 'itemCode', 'code')) ?? '',
    qty: Math.abs(toNumber(pick(row, 'qty', 'quantity'))),
    kind: mapStockTxKind(pick(row, 'kind', 'txType', 'type')) ?? 'giris',
    date: toIsoDate(pick(row, 'date', 'txDate')) ?? '',
    orderId: toNullableString(pick(row, 'orderId', 'orderNo')) ?? undefined,
    deliveredAt: toIsoDate(pick(row, 'deliveredAt')) ?? undefined,
    reversesTxId: toNullableString(pick(row, 'reversesTxId', 'reversalOf')) ?? undefined,
    createdBy: toNullableString(pick(row, 'createdBy', 'userName', 'username')) ?? '',
    createdAt: toIsoDateTime(pick(row, 'createdAt')) ?? '',
  }
}

/**
 * İşlem defteri satırları. Yön: önce `direction`/`sign` sütunu, sonra işaretli miktar,
 * en son işlem türü (ters kayıtta düzelttiği kaydın tersi).
 */
export function mapStockTxRows(rows: readonly unknown[], items: readonly Item[]): StockTxRow[] {
  const byCode = new Map(items.map((item) => [item.itemCode, item]))
  const txs = rows.map((raw) => {
    const row = normalizeRow(raw)
    const tx = mapStockTx(raw)
    const explicit = toNullableNumber(pick(row, 'direction', 'sign'))
    const signedQty = toNullableNumber(pick(row, 'qty', 'quantity'))
    return {
      tx,
      row,
      explicit: explicit === null ? null : explicit < 0 ? -1 : 1,
      negative: signedQty !== null && signedQty < 0,
    }
  })
  const byId = new Map(txs.map((entry) => [entry.tx.id, entry.tx]))
  const reversedBy = new Map<string, string>()
  for (const { tx } of txs) if (tx.reversesTxId) reversedBy.set(tx.reversesTxId, tx.id)

  return txs.map(({ tx, row, explicit, negative }) => {
    const item = byCode.get(tx.itemCode)
    const direction =
      explicit ??
      (negative ? -1 : directionOf(tx.kind, tx.reversesTxId ? byId.get(tx.reversesTxId)?.kind : undefined))
    return {
      ...tx,
      itemName: toNullableString(pick(row, 'itemName', 'name')) ?? item?.name ?? tx.itemCode,
      unit: toNullableString(pick(row, 'unit')) ?? item?.unit ?? '',
      direction: direction as 1 | -1,
      reversedByTxId: reversedBy.get(tx.id),
    }
  })
}

/**
 * `GET /api/alerts` (`v_open_alerts`) satırı → Alert. Bilinen sütunlar:
 *   `alert_id`, `alert_type` (LOW_STOCK…), `severity` (WARNING/CRITICAL), `status` (NEW/SEEN),
 *   `item_code`, `item_name`, `unit`, `balance_at_raise`, `rop_at_raise`, `suggested_qty`,
 *   `machine_code`, `week`, `order_no`, `message`, `raised_at`, `seen_at`, `seen_by`.
 * Görüldü bilgisi: `status` → `seen`/`is_seen` → `seen_at` doluluğu. Düzey yoksa düşük stokta
 * oluşma anı bakiyesinden türetilir (bakiye 0 → kritik, spec §4.2). Mesaj yoksa alanlardan üretilir.
 */
export function mapAlert(raw: unknown): Alert {
  const row = normalizeRow(raw)
  const type = fromApiEnum(ALERT_TYPE_FROM_API, pick(row, 'alertType', 'type', 'kind')) ?? 'dusuk_stok'
  const balanceAtRaise = toNullableNumber(pick(row, 'balanceAtRaise', 'balance', 'currentBalance')) ?? undefined
  const ropAtRaise = toNullableNumber(pick(row, 'ropAtRaise', 'rop', 'reorderPoint')) ?? undefined
  const seenAt = toIsoDateTime(pick(row, 'seenAt', 'acknowledgedAt')) ?? undefined
  const statusText = toNullableString(pick(row, 'status', 'alertStatus'))?.toUpperCase()
  const statusSeen = statusText !== undefined ? ALERT_STATUS_FROM_API[statusText] : undefined
  const seenFlag = pick(row, 'seen', 'isSeen')
  const seen = statusSeen ?? (seenFlag !== null ? toBoolean(seenFlag) : seenAt !== undefined)
  const level =
    fromApiEnum(ALERT_LEVEL_FROM_API, pick(row, 'severity', 'level', 'alertLevel')) ??
    (type === 'dusuk_stok' && balanceAtRaise !== undefined && balanceAtRaise <= 0 ? 'kritik' : 'uyari')
  const itemCode = toNullableString(pick(row, 'itemCode')) ?? undefined
  const itemName = toNullableString(pick(row, 'itemName')) ?? undefined
  const unit = toNullableString(pick(row, 'unit', 'unitName')) ?? undefined
  const machineCode = toNullableString(pick(row, 'machineCode')) ?? undefined
  const week = toNullableNumber(pick(row, 'week', 'weekNo')) ?? undefined
  const orderId = toNullableString(pick(row, 'orderNo', 'orderId', 'productionOrderNo')) ?? undefined

  let message = toNullableString(pick(row, 'message', 'alertMessage', 'description')) ?? ''
  if (!message && type === 'dusuk_stok' && itemCode && balanceAtRaise !== undefined && ropAtRaise !== undefined) {
    message = lowStockAlertMessage({ itemCode, name: itemName ?? '', unit: unit ?? '', balance: balanceAtRaise, rop: ropAtRaise })
  } else if (!message && type === 'kapasite' && machineCode) {
    message = `${machineCode}${week !== undefined ? ` ${week}. hafta` : ''} kapasite yükü eşiği aştı.`
  } else if (!message && orderId) {
    message = `${orderId} fire oranı eşiği aştı.`
  }

  return {
    id: toNullableString(pick(row, 'alertId', 'id')) ?? '',
    type,
    level,
    itemCode,
    machineCode,
    week,
    orderId,
    message,
    createdAt: toIsoDateTime(pick(row, 'raisedAt', 'createdAt', 'alertAt')) ?? '',
    seen,
    seenBy: toNullableString(pick(row, 'seenBy', 'seenByUser', 'acknowledgedBy')) ?? undefined,
    seenAt,
    balanceAtRaise,
    ropAtRaise,
    suggestedQty: toNullableNumber(pick(row, 'suggestedQty', 'suggestedOrderQty', 'eoq')) ?? undefined,
    unit,
    itemName,
    machineName: toNullableString(pick(row, 'machineName')) ?? undefined,
  }
}

/**
 * Sipariş satırı → Order. `GET /api/production-orders` (Laravel) ve eski `/api/orders` biçimini kabul eder:
 *   - durum: `status_code` (tablo sütunu) veya `status`; İngilizce kod (PENDING_DECISION…) → spec Türkçe kodu
 *   - ürün: `product_code` · `product_item_code` · `product_item_id` (sayısal id ise servis kalem koduna çevirir)
 *   - sipariş no: `order_no` varsa o, yoksa `id`
 * Bilinmeyen durum değeri ONAYLANDI kabul edilmez: KARAR_BEKLIYOR'a düşürülür ki yönetici görsün.
 */
export function mapOrder(raw: unknown): Order {
  const row = normalizeRow(raw)
  return {
    id: toNullableString(pick(row, 'orderNo', 'orderCode', 'productionOrderNo', 'id', 'orderId')) ?? '',
    productCode:
      toNullableString(pick(row, 'productCode', 'productItemCode', 'itemCode', 'productItemId', 'productId')) ?? '',
    qty: toNumber(pick(row, 'qty', 'quantity', 'plannedQty', 'orderQty')),
    dueDate: toIsoDate(pick(row, 'dueDate', 'deliveryDate', 'dueAt')) ?? '',
    machineCode: toNullableString(pick(row, 'machineCode', 'machine', 'machineId')) ?? '',
    week: toNumber(pick(row, 'week', 'plannedWeek', 'plannedWeekId', 'weekId', 'weekNo', 'weekNumber')),
    status: mapOrderStatus(pick(row, 'statusCode', 'status', 'orderStatus')) ?? 'KARAR_BEKLIYOR',
    flags: {
      dueDateRisk: toBoolean(pick(row, 'dueDateRisk', 'flagDueDate', 'flagV', 'dueDateFlag')),
      materialShort: toBoolean(pick(row, 'materialShort', 'flagMaterialShort', 'flagM', 'materialFlag')),
      capacityWarning: toBoolean(pick(row, 'capacityWarning', 'flagCapacityWarning')),
      overload: toBoolean(pick(row, 'overload', 'flagOverload', 'flagC', 'capacityFlag')),
      qualityFlag: toBoolean(pick(row, 'qualityFlag', 'flagQuality', 'flagQ')),
    },
    deliveredAt: toIsoDate(pick(row, 'deliveredAt', 'deliveryDateActual')) ?? undefined,
  }
}

/** Sipariş satırını tamamlamak için gereken ana veri (API modunda servis doldurur). */
export interface OrderMapContext {
  items: readonly Item[]
  /** Ham kalem satırlarındaki sayısal id → kalem kodu (`product_item_id` çözümü). */
  itemCodeById: ReadonlyMap<string, string>
  machines: readonly { machineCode: string; name: string }[]
  weeks: readonly { week: number; start?: string; end?: string }[]
}

/** Ham `/api/items` satırlarından id → kalem kodu eşlemesi. */
export function itemCodeIndex(rows: readonly unknown[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const raw of rows) {
    const row = normalizeRow(raw)
    const id = toNullableString(pick(row, 'id', 'itemId'))
    const code = toNullableString(pick(row, 'itemCode', 'code'))
    if (id && code) map.set(id, code)
  }
  return map
}

/** `GET /api/production-orders` satırı → OrderRow (ürün adı, makine adı, hafta tarihleri, son geçiş). */
export function mapProductionOrderRow(raw: unknown, ctx: OrderMapContext): OrderRow {
  const row = normalizeRow(raw)
  const order = mapOrder(raw)
  const productCode = ctx.itemCodeById.get(order.productCode) ?? order.productCode
  const item = ctx.items.find((i) => i.itemCode === productCode)
  const week = ctx.weeks.find((w) => w.week === order.week)
  const apiId = toNullableString(pick(row, 'id'))
  const lastAt = toIsoDateTime(pick(row, 'lastTransitionAt', 'statusChangedAt', 'updatedAt'))
  return {
    ...order,
    productCode,
    productName: toNullableString(pick(row, 'productName', 'itemName')) ?? item?.name ?? productCode,
    unit: toNullableString(pick(row, 'unit', 'unitName')) ?? item?.unit ?? 'adet',
    machineName:
      toNullableString(pick(row, 'machineName')) ??
      ctx.machines.find((m) => m.machineCode === order.machineCode)?.name,
    weekStart: toIsoDate(pick(row, 'weekStart', 'weekStartDate', 'startDate')) ?? week?.start,
    weekEnd: toIsoDate(pick(row, 'weekEnd', 'weekEndDate', 'endDate')) ?? week?.end,
    lastTransition: lastAt
      ? {
          to: order.status,
          byUser: toNullableString(pick(row, 'lastTransitionBy', 'statusChangedBy', 'updatedBy')) ?? '',
          at: lastAt,
          reason: toNullableString(pick(row, 'lastTransitionReason', 'statusReason', 'decisionReason')) ?? undefined,
        }
      : undefined,
    createdBy: toNullableString(pick(row, 'createdBy', 'userName')) ?? undefined,
    createdAt: toIsoDateTime(pick(row, 'createdAt')) ?? undefined,
    ...(apiId && apiId !== order.id && { apiId }),
  }
}

/** Durum geçiş kaydı satırı → OrderTransition (spec §3.7 "Durum Geçiş Kaydı"). */
export function mapOrderTransition(raw: unknown, orderId: string): OrderTransition {
  const row = normalizeRow(raw)
  return {
    orderId: toNullableString(pick(row, 'orderNo', 'orderId')) ?? orderId,
    from: mapOrderStatus(pick(row, 'fromStatusCode', 'fromStatus', 'from')),
    to: mapOrderStatus(pick(row, 'toStatusCode', 'toStatus', 'to', 'statusCode', 'status')) ?? 'KARAR_BEKLIYOR',
    byUser: toNullableString(pick(row, 'byUser', 'changedBy', 'userName', 'createdBy')) ?? '',
    at: toIsoDateTime(pick(row, 'at', 'changedAt', 'createdAt')) ?? '',
    reason: toNullableString(pick(row, 'reason', 'note', 'comment')) ?? undefined,
  }
}

/**
 * `POST /api/production-orders/preview` (dry-run) yanıtı → OrderEvaluation. Sunucu kural ayrıntısı
 * (`materials`, `capacity`) gönderirse gerekçe onlardan, yalnızca bayrak gönderirse bayraklardan üretilir.
 */
export function mapOrderEvaluation(raw: unknown, request: OrderRequest, ctx: OrderMapContext): OrderEvaluation {
  const row = normalizeRow(raw)
  const week = ctx.weeks.find((w) => w.week === request.week)
  const materialsRaw = asArray(pick(row, 'materials', 'materialChecks'))
  const capacityRaw = pick(row, 'capacity', 'capacityCheck')
  if (materialsRaw || capacityRaw) {
    const materials = (materialsRaw ?? []).map((m): OrderMaterialCheck => {
      const r = normalizeRow(m)
      const requiredQty = toNumber(pick(r, 'requiredQty', 'required'))
      const freeQty = toNumber(pick(r, 'freeQty', 'freeStock', 'available', 'balance'))
      const rop = toNumber(pick(r, 'rop'))
      const materialCode = toNullableString(pick(r, 'materialCode', 'itemCode')) ?? ''
      const item = ctx.items.find((i) => i.itemCode === materialCode)
      return {
        materialCode,
        materialName: toNullableString(pick(r, 'materialName', 'itemName')) ?? item?.name ?? materialCode,
        unit: toNullableString(pick(r, 'unit')) ?? item?.unit ?? '',
        requiredQty,
        freeQty,
        rop,
        short: toNullableString(pick(r, 'short')) !== null ? toBoolean(pick(r, 'short')) : requiredQty > freeQty,
        reachesRop: requiredQty <= freeQty && freeQty - requiredQty <= rop,
      }
    })
    let capacity: OrderCapacityCheck | null = null
    if (capacityRaw) {
      const c = normalizeRow(capacityRaw)
      const availableHours = toNumber(pick(c, 'availableHours'))
      const baseRequiredHours = toNumber(pick(c, 'baseRequiredHours', 'currentRequiredHours', 'requiredHours'))
      const addedHours = toNumber(pick(c, 'addedHours', 'orderHours'))
      const baseLoadPct = toNullableNumber(pick(c, 'baseLoadPct', 'currentLoadPct'))
      const newLoadPct = toNullableNumber(pick(c, 'newLoadPct', 'loadPct'))
      const newLoad = newLoadPct !== null ? roundTo(newLoadPct, 1) : computeLoadPct(baseRequiredHours + addedHours, availableHours)
      capacity = {
        machineCode: request.machineCode,
        week: request.week,
        availableHours,
        baseRequiredHours,
        addedHours,
        baseLoadPct: baseLoadPct !== null ? roundTo(baseLoadPct, 1) : computeLoadPct(baseRequiredHours, availableHours),
        newLoadPct: newLoad,
        status: newLoad === 'hesaplanamaz' ? 'hesaplanamaz' : capacityStatusOf(newLoad, DEFAULT_THRESHOLDS),
      }
    }
    return buildEvaluation({
      dueDate: request.dueDate,
      week: request.week,
      weekStart: week?.start,
      weekEnd: week?.end,
      materials,
      capacity,
    })
  }
  const flagsSource = normalizeRow(pick(row, 'flags'))
  const order = mapOrder({ ...(raw as object), ...flagsSource, ...request })
  return evaluationFromFlags(order, { start: week?.start, end: week?.end })
}

/** Ön yüz isteği → Laravel gövdesi. `productItemId`: ürün kaleminin sayısal id'si biliniyorsa. */
export function toApiOrderRequest(request: OrderRequest, productItemId?: string) {
  return {
    product_item_id: productItemId ?? request.productCode,
    product_code: request.productCode,
    qty: request.qty,
    due_date: request.dueDate,
    machine_code: request.machineCode,
    week: request.week,
    planned_week_id: request.week,
  }
}

export const DECISION_TO_API: Record<ManagerDecision, string> = {
  onayla: 'APPROVE',
  tasi: 'MOVE',
  beklet: 'HOLD',
  reddet: 'CANCEL',
}

export function toApiDecisionRequest(request: ManagerDecisionRequest) {
  return {
    decision: DECISION_TO_API[request.decision],
    target_status: ORDER_STATUS_TO_API[DECISION_RESULT_STATUS[request.decision]],
    reason: request.reason.trim() || null,
    new_week: request.newWeek ?? null,
    new_machine_code: request.newMachineCode ?? null,
  }
}

export function mapStockTxPreview(raw: unknown): StockTxPreview {
  const row = normalizeRow(raw)
  const rop = toNumber(pick(row, 'rop', 'reorderPoint'))
  const currentBalance = toNumber(pick(row, 'currentBalance', 'balance'))
  const newBalance = toNumber(pick(row, 'newBalance'))
  return {
    itemCode: toNullableString(pick(row, 'itemCode')) ?? '',
    unit: toNullableString(pick(row, 'unit')) ?? '',
    rop,
    currentBalance,
    newBalance,
    currentStatus: mapStockStatus(pick(row, 'currentStatus')) ?? stockStatusOf(currentBalance, rop),
    newStatus: mapStockStatus(pick(row, 'newStatus')) ?? stockStatusOf(newBalance, rop),
  }
}

/** `POST /api/stock-tx` yanıtı `{ newBalance, alert, tx? }` → StockTxResult */
export function mapStockTxResult(raw: unknown, request: StockTxRequest, item?: Item): StockTxResult {
  const row = normalizeRow(raw)
  const newBalance = toNumber(pick(row, 'newBalance', 'balance'))
  const rop = toNullableNumber(pick(row, 'rop')) ?? item?.rop ?? 0
  const alertRaw = pick(row, 'alert')
  const alert = alertRaw ? mapAlert(alertRaw) : null
  const txRaw = pick(row, 'tx', 'transaction')
  const tx: StockTx = txRaw
    ? mapStockTx(txRaw)
    : { ...request, id: toNullableString(pick(row, 'id', 'txId')) ?? '', createdBy: '', createdAt: '' }
  return {
    newBalance,
    alert,
    tx,
    unit: toNullableString(pick(row, 'unit')) ?? item?.unit ?? '',
    rop,
    status: mapStockStatus(pick(row, 'status')) ?? stockStatusOf(newBalance, rop),
    alertChange: alert ? (toNullableString(pick(row, 'alertChange')) === 'escalated' ? 'escalated' : 'created') : null,
  }
}

/** Ön yüz isteği → Laravel gövdesi (snake_case + İngilizce enum). */
export function toApiStockTxRequest(request: StockTxRequest & { reversesTxId?: string }) {
  return {
    item_code: request.itemCode,
    qty: request.qty,
    kind: STOCK_TX_KIND_TO_API[request.kind],
    date: request.date,
    order_id: request.orderId ?? null,
    delivered_at: request.deliveredAt ?? null,
    reverses_tx_id: request.reversesTxId ?? null,
  }
}

// ---- Kapasite ----

/**
 * `GET /api/machines` (`v_machine_week_load`) satırı → CapacityCell (spec §3.9, §5).
 * - Kullanılabilir saat yoksa planlı saat − planlı duruş (spec §4.1)
 * - Yük % yoksa gereken ÷ kullanılabilir; `load_ratio` (0–1) gelirse yüzdeye çevrilir
 * - Durum yoksa spec §4.2 eşikleriyle türetilir; NOT_COMPUTABLE → `notComputable` (R18)
 */
export function mapMachineWeekLoadRow(
  raw: unknown,
  thresholds: Pick<typeof DEFAULT_THRESHOLDS, 'capacityWarnPct' | 'capacityCriticalPct'> = DEFAULT_THRESHOLDS,
): CapacityCell {
  const row = normalizeRow(raw)
  const plannedHours = toNumber(pick(row, 'plannedHours', 'plannedHrs', 'plannedTimeHours'))
  const plannedDowntimeHours = toNumber(
    pick(row, 'plannedDowntimeHours', 'plannedDowntime', 'downtimeHours', 'plannedDowntimeHrs'),
  )
  const availableHours =
    toNullableNumber(pick(row, 'availableHours', 'availableHrs', 'capacityHours')) ??
    roundTo(plannedHours - plannedDowntimeHours, 2)
  const requiredHours = toNumber(pick(row, 'requiredHours', 'requiredHrs', 'loadHours', 'demandHours'))

  const apiPct = toNullableNumber(pick(row, 'loadPct', 'loadPercent', 'loadPercentage', 'utilizationPct'))
  const apiRatio = toNullableNumber(pick(row, 'loadRatio'))
  const load =
    apiPct !== null
      ? roundTo(apiPct, 1)
      : apiRatio !== null
        ? roundTo(apiRatio * 100, 1)
        : computeLoadPct(requiredHours, availableHours)

  const apiStatus = fromApiEnum(CAPACITY_STATUS_FROM_API, pick(row, 'status', 'loadStatus', 'capacityStatus'))
  const notComputable = load === 'hesaplanamaz' || apiStatus === 'hesaplanamaz'
  const loadPct = load === 'hesaplanamaz' ? 0 : load
  const status: CapacityStatus =
    apiStatus && apiStatus !== 'hesaplanamaz' ? apiStatus : capacityStatusOf(loadPct, thresholds)

  return {
    machineCode: toNullableString(pick(row, 'machineCode', 'machine', 'code')) ?? '',
    week: toNumber(pick(row, 'week', 'weekId', 'plannedWeekId', 'weekNo', 'weekNumber', 'isoWeek')),
    plannedHours,
    plannedDowntimeHours,
    availableHours,
    requiredHours,
    loadPct,
    status,
    machineName: toNullableString(pick(row, 'machineName', 'name')) ?? undefined,
    weekStart: toIsoDate(pick(row, 'weekStart', 'weekStartDate', 'startDate')) ?? undefined,
    weekEnd: toIsoDate(pick(row, 'weekEnd', 'weekEndDate', 'endDate')) ?? undefined,
    ...(notComputable && { notComputable: true }),
  }
}

/** `GET /api/machines` → CapacityCell[] (makine, sonra hafta sırasıyla). */
export function mapMachineWeekLoad(rows: readonly unknown[]): CapacityCell[] {
  return rows
    .map((raw) => mapMachineWeekLoadRow(raw))
    .filter((cell) => cell.machineCode !== '')
    .sort((a, b) => a.machineCode.localeCompare(b.machineCode, 'tr', { numeric: true }) || a.week - b.week)
}

// ---- Üretim ----

/** `GET /api/production-records` satırı → ProductionRecord. Operatör alanı okunmaz (H8). */
export function mapProductionRecord(raw: unknown): ProductionRecord {
  const row = normalizeRow(raw)
  const totalUnits = toNumber(pick(row, 'totalUnits', 'totalQty', 'totalCount'))
  const goodUnits = toNumber(pick(row, 'goodUnits', 'goodQty', 'goodCount'))
  const apiScrapPct = toNullableNumber(pick(row, 'scrapRatePct', 'scrapPct', 'scrapPercent'))
  const apiScrapRatio = toNullableNumber(pick(row, 'scrapRatio'))
  return {
    id: toNullableString(pick(row, 'id', 'recordId', 'productionId')) ?? '',
    machineCode: toNullableString(pick(row, 'machineCode', 'machine')) ?? '',
    date: toIsoDate(pick(row, 'date', 'productionDate', 'recordDate')) ?? '',
    runTimeMin: toNumber(pick(row, 'runTimeMin', 'runTimeMinutes', 'runTime')),
    totalUnits,
    goodUnits,
    downtimeMin: toNullableNumber(pick(row, 'downtimeMin', 'downtimeMinutes', 'downtime')) ?? undefined,
    orderId: toNullableString(pick(row, 'orderId', 'orderNo')) ?? undefined,
    scrapUnits: toNullableNumber(pick(row, 'scrapUnits', 'scrapQty')) ?? totalUnits - goodUnits,
    scrapRatePct:
      apiScrapPct !== null
        ? roundTo(apiScrapPct, 1)
        : apiScrapRatio !== null
          ? roundTo(apiScrapRatio * 100, 1)
          : computeScrapRatePct(totalUnits, goodUnits),
    createdBy: toNullableString(pick(row, 'createdBy', 'userName', 'username')) ?? '',
    createdAt: toIsoDateTime(pick(row, 'createdAt')) ?? '',
  }
}

/** `POST /api/production-records` yanıtı `{ record?, alert?, order_scrap_rate_pct? }` → sonuç. */
export function mapProductionRecordResult(raw: unknown, request: ProductionRecordRequest): ProductionRecordResult {
  const row = normalizeRow(raw)
  const recordRaw = pick(row, 'record', 'productionRecord')
  const record = recordRaw ? mapProductionRecord(recordRaw) : mapProductionRecord({ ...request, ...(raw as object) })
  const alertRaw = pick(row, 'alert', 'qualityAlert')
  const alert = alertRaw ? mapAlert(alertRaw) : null
  return {
    record,
    qualityAlert: alert,
    alertChange: alert ? (toNullableString(pick(row, 'alertChange')) === 'escalated' ? 'escalated' : 'created') : null,
    orderScrapRatePct: toNullableNumber(pick(row, 'orderScrapRatePct', 'orderScrapPct')) ?? undefined,
    qualityFlagAdded: toBoolean(pick(row, 'qualityFlagAdded', 'qualityFlag')),
    ...orderStatusChangeOf(row),
  }
}

/** Yanıtta `order_status_from` / `order_status` varsa ilk üretim kaydıyla oluşan sipariş geçişi. */
function orderStatusChangeOf(row: RawRow): Pick<ProductionRecordResult, 'orderStatusChange'> {
  const to = mapOrderStatus(pick(row, 'orderStatusCode', 'orderStatus', 'newOrderStatus'))
  const from = mapOrderStatus(pick(row, 'orderStatusFrom', 'previousOrderStatus'))
  return to && from && to !== from ? { orderStatusChange: { from, to } } : {}
}

/** Ön yüz isteği → Laravel gövdesi (snake_case). Operatör kimliği gönderilmez (H8). */
export function toApiProductionRecordRequest(request: ProductionRecordRequest) {
  return {
    machine_code: request.machineCode,
    date: request.date,
    run_time_min: request.runTimeMin,
    total_units: request.totalUnits,
    good_units: request.goodUnits,
    downtime_min: request.downtimeMin ?? null,
    order_id: request.orderId ?? null,
  }
}

// ---- KPI ----
// Kaynaklar:
//   - GET /api/oee        → v_oee_components (hazır): makine (veya makine-hafta) başına süreler, adetler,
//                           A / P / Q / OEE bileşenleri
//   - GET /api/kpi        → v_kpi_machine_week (ileride): yukarıdakine ek kullanım oranı + tesis kartları
//   - GET /api/dashboard  → DashboardResponse (ileride)
// Oran sütunları: `_pct` / `_percent` soneki → yüzde (72.3); soneksiz veya `_ratio` → oran (0.723).
// `NOT_COMPUTABLE` durumu, eksik veya sayısal olmayan değer → 'hesaplanamaz' (R18).
// Operatör alanları (operator, operator_id, operator_name…) hiçbir eşleyicide okunmaz (H8).

const NOT_COMPUTABLE_CODES = new Set(['NOT_COMPUTABLE', 'NOT_CALCULABLE', 'HESAPLANAMAZ', 'N/A', 'NA'])

function isNotComputable(value: unknown): boolean {
  const text = toNullableString(value)
  return text !== null && NOT_COMPUTABLE_CODES.has(text.toUpperCase())
}

/**
 * Yüzde KPI değeri: önce `<ad>Pct`/`<ad>Percent` (yüzde), sonra `<ad>`/`<ad>Ratio` (oran × 100).
 * Hiçbiri sayısal değilse null (çağıran yedek türetmeye geçer).
 */
function pickPct(row: RawRow, ...names: string[]): KpiValue | null {
  for (const name of names) {
    for (const key of [`${name}Pct`, `${name}Percent`, `${name}Percentage`]) {
      if (isNotComputable(row[key])) return 'hesaplanamaz'
      const pct = toNullableNumber(row[key])
      if (pct !== null) return roundTo(pct, 1)
    }
    for (const key of [name, `${name}Ratio`]) {
      if (isNotComputable(row[key])) return 'hesaplanamaz'
      const ratio = toNullableNumber(row[key])
      if (ratio !== null) return roundTo(ratio * 100, 1)
    }
  }
  return null
}

/** Ön yüz KPI kodları ⇄ olası API kodları. */
export const KPI_KEY_FROM_API: Record<string, KpiKey> = {
  OEE: 'oee',
  UTILIZATION: 'kullanim_orani',
  UTILIZATION_RATE: 'kullanim_orani',
  SCRAP_RATE: 'fire_orani',
  SCRAP: 'fire_orani',
  STOCK_TURNOVER: 'stok_devir_hizi',
  INVENTORY_TURNOVER: 'stok_devir_hizi',
  ON_TIME_DELIVERY: 'zamaninda_teslim',
  OTD: 'zamaninda_teslim',
}

export function mapKpiKey(value: unknown): KpiKey | null {
  return fromApiEnum(KPI_KEY_FROM_API, value)
}

/** Tekil KPI değeri: sayı → number; NOT_COMPUTABLE / eksik → 'hesaplanamaz'. */
export function mapKpiValue(value: unknown, digits = 1): KpiValue {
  if (isNotComputable(value)) return 'hesaplanamaz'
  const number = toNullableNumber(value)
  return number === null ? 'hesaplanamaz' : roundTo(number, digits)
}

type MachineKpiWeekRow = MachineKpiRow & { week?: number; downtimeMin?: number }

/**
 * `v_oee_components` / `v_kpi_machine_week` satırı → MachineKpiRow (+ hafta).
 * Bileşen sütunları yoksa süre ve adetlerden spec §4.1 ile türetilir. Satır durumu
 * NOT_COMPUTABLE ise tüm oranlar 'hesaplanamaz'.
 */
export function mapMachineKpiRow(raw: unknown): MachineKpiWeekRow {
  const row = normalizeRow(raw)
  const plannedMin = toNumber(
    pick(row, 'plannedMin', 'plannedMinutes', 'plannedProductionMin', 'plannedProductionMinutes', 'plannedTimeMin'),
  )
  const runTimeMin = toNumber(pick(row, 'runTimeMin', 'runTimeMinutes', 'operatingMin', 'operatingTimeMin', 'runTime'))
  const idealCycleTimeMin = toNumber(pick(row, 'idealCycleTimeMin', 'idealCycleMin', 'idealCycleTime'))
  const totalUnits = toNumber(pick(row, 'totalUnits', 'totalQty', 'totalCount'))
  const goodUnits = toNumber(pick(row, 'goodUnits', 'goodQty', 'goodCount'))
  const downtimeMin = toNullableNumber(pick(row, 'downtimeMin', 'downtimeMinutes')) ?? undefined
  const derived = computeOee({ plannedMin, runTimeMin, idealCycleTimeMin, totalUnits, goodUnits })
  const rowNotComputable = isNotComputable(pick(row, 'status', 'kpiStatus', 'oeeStatus'))

  const value = (api: KpiValue | null, fallback: KpiValue): KpiValue =>
    rowNotComputable ? 'hesaplanamaz' : (api ?? fallback)

  return {
    machineCode: toNullableString(pick(row, 'machineCode', 'machine', 'code')) ?? '',
    machineName: toNullableString(pick(row, 'machineName', 'name')) ?? undefined,
    week: toNullableNumber(pick(row, 'week', 'weekNo', 'weekNumber', 'isoWeek')) ?? undefined,
    plannedMin,
    runTimeMin,
    idealCycleTimeMin,
    totalUnits,
    goodUnits,
    downtimeMin,
    availabilityPct: value(pickPct(row, 'availability'), derived.availabilityPct),
    performancePct: value(pickPct(row, 'performance'), derived.performancePct),
    qualityPct: value(pickPct(row, 'quality'), derived.qualityPct),
    oeePct: value(pickPct(row, 'oee'), derived.oeePct),
    utilizationPct: value(
      pickPct(row, 'utilization', 'utilisation', 'usageRate'),
      downtimeMin !== undefined && totalUnits > 0
        ? computeUtilizationPct(runTimeMin - downtimeMin, plannedMin)
        : 'hesaplanamaz',
    ),
  }
}

/**
 * Makine-hafta satırlarını döneme toplar: makine başına süreler ve adetler toplanır, oranlar
 * toplamlardan yeniden hesaplanır (kullanım oranı planlı süreyle ağırlıklı). Makine başına tek satır
 * gelirse sunucunun oranları olduğu gibi kullanılır. Makine koduna göre sıralı döner.
 */
export function aggregateMachineKpiRows(rows: readonly MachineKpiWeekRow[]): MachineKpiRow[] {
  const groups = new Map<string, MachineKpiWeekRow[]>()
  for (const row of rows) {
    if (!row.machineCode) continue
    const list = groups.get(row.machineCode) ?? []
    list.push(row)
    groups.set(row.machineCode, list)
  }

  const result: MachineKpiRow[] = []
  for (const [machineCode, list] of groups) {
    if (list.length === 1) {
      const single = list[0]
      result.push({
        machineCode,
        machineName: single.machineName,
        plannedMin: single.plannedMin,
        runTimeMin: single.runTimeMin,
        idealCycleTimeMin: single.idealCycleTimeMin,
        totalUnits: single.totalUnits,
        goodUnits: single.goodUnits,
        availabilityPct: single.availabilityPct,
        performancePct: single.performancePct,
        qualityPct: single.qualityPct,
        oeePct: single.oeePct,
        utilizationPct: single.utilizationPct,
      })
      continue
    }
    const totals = aggregateOee(list).totals
    const plannedMin = roundTo(list.reduce((sum, r) => sum + r.plannedMin, 0), 1)
    const runTimeMin = roundTo(list.reduce((sum, r) => sum + r.runTimeMin, 0), 1)
    const totalUnits = list.reduce((sum, r) => sum + r.totalUnits, 0)
    const goodUnits = list.reduce((sum, r) => sum + r.goodUnits, 0)
    const idealCycleTimeMin =
      totals.totalUnits > 0 ? roundTo(totals.idealRunMin / totals.totalUnits, 3) : (list[0]?.idealCycleTimeMin ?? 0)
    const oee = computeOee({ plannedMin, runTimeMin, idealCycleTimeMin, totalUnits, goodUnits })
    result.push({
      machineCode,
      machineName: list.find((r) => r.machineName)?.machineName,
      plannedMin,
      runTimeMin,
      idealCycleTimeMin,
      totalUnits,
      goodUnits,
      ...oee,
      utilizationPct: weightedMeanPct(list.map((r) => ({ value: r.utilizationPct, weight: r.plannedMin }))),
    })
  }
  return result.sort((a, b) => a.machineCode.localeCompare(b.machineCode, 'tr', { numeric: true }))
}

export interface KpiPeriodArg {
  from: string
  to: string
}

function emptyKpiCard(key: KpiKey, period: KpiPeriodArg, lastUpdated: string): KpiCard {
  return {
    key,
    label: KPI_LABELS[key],
    value: 'hesaplanamaz',
    unit: KPI_UNITS[key],
    formula: KPI_FORMULAS[key],
    period: { from: period.from, to: period.to },
    lastUpdated,
    ...(key === 'oee' && {
      components: { availability: 'hesaplanamaz', performance: 'hesaplanamaz', quality: 'hesaplanamaz' },
    }),
  }
}

/** `kpis[]` öğesi → KpiCard. Anahtar tanınmazsa null. */
export function mapKpiCard(raw: unknown, period: KpiPeriodArg, dataAsOf: string): KpiCard | null {
  const row = normalizeRow(raw)
  const key = mapKpiKey(pick(row, 'key', 'code', 'kpi', 'kpiKey'))
  if (!key) return null
  const unit = KPI_UNITS[key]
  const digits = unit === 'kez' ? 2 : 1
  const status = pick(row, 'status', 'kpiStatus')
  const rawValue = unit === '%' ? (pickPct(row, 'value') ?? 'hesaplanamaz') : mapKpiValue(pick(row, 'value'), digits)
  const card: KpiCard = {
    key,
    label: KPI_LABELS[key],
    value: isNotComputable(status) ? 'hesaplanamaz' : rawValue,
    unit,
    formula: toNullableString(pick(row, 'formula')) ?? KPI_FORMULAS[key],
    period: {
      from: toIsoDate(pick(row, 'periodFrom', 'from')) ?? period.from,
      to: toIsoDate(pick(row, 'periodTo', 'to')) ?? period.to,
    },
    lastUpdated: toIsoDateTime(pick(row, 'lastUpdated', 'updatedAt', 'dataAsOf')) ?? dataAsOf,
  }
  if (key === 'oee') {
    const components = normalizeRow(pick(row, 'components'))
    const source = Object.keys(components).length > 0 ? components : row
    const notComputable = card.value === 'hesaplanamaz' && isNotComputable(status)
    card.components = {
      availability: notComputable ? 'hesaplanamaz' : (pickPct(source, 'availability') ?? 'hesaplanamaz'),
      performance: notComputable ? 'hesaplanamaz' : (pickPct(source, 'performance') ?? 'hesaplanamaz'),
      quality: notComputable ? 'hesaplanamaz' : (pickPct(source, 'quality') ?? 'hesaplanamaz'),
    }
  }
  return card
}

/**
 * Makine satırlarından türetilebilen tesis kartları (OEE, kullanım, fire). Stok devir hızı ve
 * zamanında teslim makine verisinden türetilemez: `extra` ile gelmezse 'hesaplanamaz' (R18).
 */
export function deriveKpiCards(
  machines: readonly MachineKpiRow[],
  period: KpiPeriodArg,
  dataAsOf: string,
  extra: readonly KpiCard[] = [],
): KpiCard[] {
  const oee = aggregateOee(machines)
  const derived: Partial<Record<KpiKey, KpiCard>> = {
    oee: {
      ...emptyKpiCard('oee', period, dataAsOf),
      value: oee.oeePct,
      components: { availability: oee.availabilityPct, performance: oee.performancePct, quality: oee.qualityPct },
    },
    kullanim_orani: {
      ...emptyKpiCard('kullanim_orani', period, dataAsOf),
      value: weightedMeanPct(machines.map((m) => ({ value: m.utilizationPct, weight: m.plannedMin }))),
    },
    fire_orani: {
      ...emptyKpiCard('fire_orani', period, dataAsOf),
      value: scrapRateKpi(oee.totals.totalUnits, oee.totals.goodUnits),
    },
  }
  return KPI_ORDER.map(
    (key) => extra.find((card) => card.key === key) ?? derived[key] ?? emptyKpiCard(key, period, dataAsOf),
  )
}

/** Kart listesini 5 KPI'ya tamamlar (spec sırası); eksik kart 'hesaplanamaz'. */
export function mapKpiCards(rows: readonly unknown[], period: KpiPeriodArg, dataAsOf: string): KpiCard[] {
  const cards = rows.map((raw) => mapKpiCard(raw, period, dataAsOf)).filter((c): c is KpiCard => c !== null)
  return KPI_ORDER.map((key) => cards.find((card) => card.key === key) ?? emptyKpiCard(key, period, dataAsOf))
}

function asArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null
}

function dataAsOfOf(row: RawRow): string {
  return toIsoDateTime(pick(row, 'dataAsOf', 'lastUpdated', 'generatedAt')) ?? new Date().toISOString()
}

/** `GET /api/oee` (v_oee_components) satırları → KpiOverview. Stok devir hızı / OTD 'hesaplanamaz'. */
export function mapOeeResponse(rows: readonly unknown[], period: KpiPeriodArg): KpiOverview {
  const dataAsOf = new Date().toISOString()
  const machines = aggregateMachineKpiRows(rows.map(mapMachineKpiRow))
  return { cards: deriveKpiCards(machines, period, dataAsOf), machines, period, dataAsOf }
}

/**
 * `GET /api/kpi` yanıtı → KpiOverview. Kabul edilen biçimler:
 *   - `[ {machine_code, week, …}, … ]`: yalnızca v_kpi_machine_week satırları
 *   - `{ kpis|cards: [...], machines|rows: [...], data_as_of }`
 * Gelmeyen kartlar makine satırlarından türetilir, türetilemeyenler 'hesaplanamaz'.
 */
export function mapKpiResponse(raw: unknown, period: KpiPeriodArg): KpiOverview {
  const list = asArray(raw)
  if (list) return mapOeeResponse(list, period)
  const row = normalizeRow(raw)
  const dataAsOf = dataAsOfOf(row)
  const machines = aggregateMachineKpiRows(
    (asArray(pick(row, 'machines', 'rows', 'machineRows')) ?? []).map(mapMachineKpiRow),
  )
  const cardRows = asArray(pick(row, 'kpis', 'cards')) ?? []
  const apiCards = cardRows.map((c) => mapKpiCard(c, period, dataAsOf)).filter((c): c is KpiCard => c !== null)
  return { cards: deriveKpiCards(machines, period, dataAsOf, apiCards), machines, period, dataAsOf }
}

// ---- Pano ----

export function mapQualityFlaggedOrder(raw: unknown): QualityFlaggedOrder {
  const row = normalizeRow(raw)
  const order = mapOrder(raw)
  const producedUnits = toNullableNumber(pick(row, 'producedUnits', 'totalUnits', 'producedQty'))
  const scrapUnits = toNullableNumber(pick(row, 'scrapUnits', 'scrapQty'))
  const scrapPct = pickPct(row, 'scrapRate', 'scrap')
  return {
    ...order,
    flags: { ...order.flags, qualityFlag: true },
    producedUnits: producedUnits ?? undefined,
    scrapUnits: scrapUnits ?? undefined,
    scrapRatePct: typeof scrapPct === 'number' ? scrapPct : undefined,
  }
}

/**
 * `GET /api/dashboard` → DashboardResponse. Sunucunun rolü gereği göndermediği bölüm
 * tanımsız kalır (spec §6 madde 14); ekran ayrıca rolüne göre gizler.
 */
export function mapDashboardResponse(raw: unknown, period: KpiPeriodArg): DashboardResponse {
  const row = normalizeRow(raw)
  const dataAsOf = dataAsOfOf(row)
  const result: DashboardResponse = { dataAsOf }

  const stockRaw = pick(row, 'stock')
  if (stockRaw) {
    const stock = normalizeRow(stockRaw)
    result.stock = {
      belowRop: (asArray(pick(stock, 'belowRop', 'items', 'rows')) ?? [])
        .map((r) => mapStockStatusRow(r))
        .filter((r) => r.status !== 'normal')
        .sort(compareBelowRop),
      activeAlertCount: toNumber(pick(stock, 'activeAlertCount', 'alertCount', 'unseenAlertCount')),
    }
  }

  const capacityRaw = pick(row, 'capacity')
  if (capacityRaw) {
    const capacity = normalizeRow(capacityRaw)
    result.capacity = {
      cells: mapMachineWeekLoad(asArray(pick(capacity, 'cells', 'rows')) ?? []),
      peakMachineCode: toNullableString(pick(capacity, 'peakMachineCode', 'peakMachine')) ?? '',
      activeAlertCount: toNullableNumber(pick(capacity, 'activeAlertCount', 'alertCount')) ?? undefined,
    }
  }

  const kpis = asArray(pick(row, 'kpis', 'kpiCards'))
  if (kpis) result.kpis = mapKpiCards(kpis, period, dataAsOf)

  const flagged = asArray(pick(row, 'qualityFlaggedOrders', 'qualityOrders'))
  if (flagged) result.qualityFlaggedOrders = flagged.map(mapQualityFlaggedOrder)

  return result
}

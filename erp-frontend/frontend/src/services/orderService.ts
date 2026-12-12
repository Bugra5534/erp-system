// Sipariş modülü servisi (spec §3.7, §3.8, §4.5). Ekranlar yalnızca bu fonksiyonları çağırır.
//   VITE_USE_MOCK=true  → mock sunucu (src/services/mockOrderBackend.ts + src/data/mockDb.ts). Yazmalar
//                          mockDb.update() ile atomik; revizyon artar → Pano, Kapasite, KPI, Stok ekranları yenilenir.
//   VITE_USE_MOCK=false → Laravel: GET/POST /api/production-orders …
//   Arka uçtaki `?status=` hatası nedeniyle durum filtresi istemcide uygulanır (bkz. orderLookup.ts).
// Uç nokta adları API sözleşmesinde kesinleşecek (spec §6 madde 1).
import { USE_MOCK } from '../config'
import { mockDb, mockWeek } from '../data/mockDb'
import type {
  CapacityCell,
  CapacityWeek,
  DecisionQueueRow,
  Item,
  MachineOption,
  ManagerDecisionRequest,
  Order,
  OrderCreateResult,
  OrderDetail,
  OrderEvaluation,
  OrderReleaseResult,
  OrderRequest,
  OrderRow,
  OrderStatus,
  OrderTransition,
} from '../types/erp'
import { MANAGER_DECISION_LABELS, ORDER_STATUS_LABELS } from '../types/erp'
import { DECIDABLE_STATUSES } from '../types/erp'
import { todayIso } from '../utils/format'
import { ApiRequestError, apiGetList, apiPost, isMissingEndpoint } from './apiClient'
import { listCapacityCells, machinesOf, weeksOf } from './capacityService'
import { bumpRevision } from './dataRevision'
import { computeScrapRatePct } from './domainRules'
import {
  itemCodeIndex,
  mapItem,
  mapOrder,
  mapOrderEvaluation,
  mapOrderTransition,
  mapProductionOrderRow,
  toApiDecisionRequest,
  toApiOrderRequest,
  type OrderMapContext,
} from './mappers'
import {
  applyCreateOrder,
  applyDecision,
  applyRelease,
  buildOrderDetail,
  listDecisionRows,
  listOrderRows,
  previewOrder,
} from './mockOrderBackend'
import { buildEvaluation, checkDueDate, evaluationFromFlags, flagCount } from './orderRules'
import { ORDERS_ENDPOINT, statusQuery } from './orderLookup'
import { listProductionRecords } from './productionService'
import { listStockTxs } from './stockService'

const MOCK_LATENCY_MS = 300
const MOCK_PREVIEW_LATENCY_MS = 150

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ---- Sıralama ----

/** Açık işler önce: karar → bekleyen → onaylı → üretim akışı; kapanmışlar (teslim/iptal) en sonda. */
const STATUS_PRIORITY: Record<OrderStatus, number> = {
  KARAR_BEKLIYOR: 0,
  BEKLEMEDE: 1,
  ONAYLANDI: 2,
  URETIME_VERILDI: 3,
  URETIMDE: 4,
  STOKTA: 5,
  TESLIM_EDILDI: 6,
  IPTAL: 7,
}

const CLOSED: ReadonlySet<OrderStatus> = new Set(['TESLIM_EDILDI', 'IPTAL'])

/** Liste sırası: açık siparişler en yakın teslim tarihi önce; kapanmışlar en yeni teslim tarihi önce. */
export function compareOrderRows(a: Order, b: Order): number {
  const closedA = CLOSED.has(a.status)
  const closedB = CLOSED.has(b.status)
  if (closedA !== closedB) return closedA ? 1 : -1
  if (closedA) return b.dueDate.localeCompare(a.dueDate) || b.id.localeCompare(a.id, 'tr', { numeric: true })
  return (
    a.dueDate.localeCompare(b.dueDate) ||
    STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] ||
    a.id.localeCompare(b.id, 'tr', { numeric: true })
  )
}

export type DecisionSort = 'teslim' | 'bayrak'

/** Karar önceliği (spec §3.8): en yakın teslim tarihi veya en çok bayrak üstte; eşitlikte diğeri. */
export function compareDecisionRows(sort: DecisionSort) {
  return (a: Order, b: Order): number => {
    const byDue = a.dueDate.localeCompare(b.dueDate)
    const byFlags = flagCount(b.flags) - flagCount(a.flags)
    return (sort === 'teslim' ? byDue || byFlags : byFlags || byDue) || a.id.localeCompare(b.id, 'tr', { numeric: true })
  }
}

// ---- API bağlamı (ürün adı, makine, hafta tarihleri) ----

interface ApiContext extends OrderMapContext {
  cells: CapacityCell[]
}

async function loadApiContext(): Promise<ApiContext> {
  const [itemsRaw, cells] = await Promise.all([
    apiGetList('/items').then(({ data }) => data),
    listCapacityCells().catch(() => [] as CapacityCell[]),
  ])
  return {
    items: itemsRaw.map(mapItem),
    itemCodeById: itemCodeIndex(itemsRaw),
    machines: machinesOf(cells),
    weeks: weeksOf(cells),
    cells,
  }
}

/** Ham sipariş listesi; durum filtresi istemcide (bkz. dosya başı notu). */
async function fetchOrderRows(ctx: ApiContext, statuses?: readonly OrderStatus[]): Promise<OrderRow[]> {
  const { data } = await apiGetList(ORDERS_ENDPOINT, statusQuery(statuses))
  const rows = data.map((raw) => mapProductionOrderRow(raw, ctx)).filter((row) => row.id !== '')
  return statuses ? rows.filter((row) => statuses.includes(row.status)) : rows
}

function weekDates(ctx: Pick<OrderMapContext, 'weeks'>, week: number) {
  const found = ctx.weeks.find((w) => w.week === week)
  return { start: found?.start, end: found?.end }
}

function apiEvaluation(row: OrderRow, ctx: ApiContext): OrderEvaluation {
  const cell = ctx.cells.find((c) => c.machineCode === row.machineCode && c.week === row.week)
  return evaluationFromFlags(
    row,
    { start: row.weekStart, end: row.weekEnd },
    cell && {
      loadPct: cell.notComputable ? 'hesaplanamaz' : cell.loadPct,
      availableHours: cell.availableHours,
      requiredHours: cell.requiredHours,
    },
  )
}

// ---- Okuma ----

export interface OrderListFilter {
  /** Verilirse yalnızca bu durumlar döner (istemci tarafında süzülür). */
  statuses?: readonly OrderStatus[]
}

/** Sipariş Listesi (spec §3.7): ürün adı ve son geçişiyle, liste sırasında. */
export async function listOrders(filter: OrderListFilter = {}): Promise<OrderRow[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    const rows = listOrderRows(mockDb.get())
    return (filter.statuses ? rows.filter((row) => filter.statuses!.includes(row.status)) : rows).sort(compareOrderRows)
  }
  const ctx = await loadApiContext()
  return (await fetchOrderRows(ctx, filter.statuses)).sort(compareOrderRows)
}

export { listOrdersByStatus } from './orderLookup'

/** Karar Bekleyenler (spec §3.8): KARAR_BEKLIYOR + BEKLEMEDE, güncel V/M/C gerekçesiyle. */
export async function listDecisionQueue(): Promise<DecisionQueueRow[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return listDecisionRows(mockDb.get())
  }
  const ctx = await loadApiContext()
  const rows = await fetchOrderRows(ctx, DECIDABLE_STATUSES)
  return rows.map((row) => ({ ...row, evaluation: apiEvaluation(row, ctx) }))
}

/** Sipariş Detayı (spec §3.7). Bulunamazsa null. */
export async function getOrderDetail(orderId: string): Promise<OrderDetail | null> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return buildOrderDetail(mockDb.get(), orderId)
  }
  const ctx = await loadApiContext()
  const rows = await fetchOrderRows(ctx)
  const order = rows.find((row) => row.id === orderId || row.apiId === orderId)
  if (!order) return null

  const key = encodeURIComponent(order.apiId ?? order.id)
  const [transitions, records, txs] = await Promise.all([
    apiGetList(`${ORDERS_ENDPOINT}/${key}/transitions`)
      .then(({ data }) => data.map((raw) => mapOrderTransition(raw, order.id)))
      .catch((error: unknown): OrderTransition[] => {
        if (isMissingEndpoint(error)) return []
        throw error
      }),
    listProductionRecords({}),
    listStockTxs({}),
  ])
  const productionRecords = records
    .filter((r) => r.orderId === order.id)
    .sort((a, b) => a.date.localeCompare(b.date))
  const stockTxs = txs.filter((tx) => tx.orderId === order.id).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  const totalUnits = productionRecords.reduce((sum, r) => sum + r.totalUnits, 0)
  const goodUnits = productionRecords.reduce((sum, r) => sum + r.goodUnits, 0)
  const sumKind = (kind: string) => stockTxs.filter((tx) => tx.kind === kind).reduce((sum, tx) => sum + tx.qty, 0)
  const open = order.status === 'KARAR_BEKLIYOR' || order.status === 'BEKLEMEDE' || order.status === 'ONAYLANDI'

  return {
    order,
    transitions: transitions.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    productionRecords,
    production: {
      totalUnits,
      goodUnits,
      scrapUnits: totalUnits - goodUnits,
      scrapRatePct: productionRecords.length > 0 ? computeScrapRatePct(totalUnits, goodUnits) : null,
    },
    stockTxs,
    stock: {
      receivedQty: sumKind('mamul_girisi'),
      deliveredQty: sumKind('teslim'),
      materialIssuedTxCount: stockTxs.filter((tx) => tx.kind === 'cikis').length,
    },
    evaluation: open ? apiEvaluation(order, ctx) : null,
  }
}

// ---- Yeni sipariş formu ----

export interface OrderFormOptions {
  /** Mamul ürünler (sipariş yalnızca mamule girilir). */
  products: Item[]
  machines: MachineOption[]
  /** Vardiya takviminde tanımlı haftalar, tarihleriyle. */
  weeks: CapacityWeek[]
}

export async function getOrderFormOptions(): Promise<OrderFormOptions> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    const db = mockDb.get()
    const weekNumbers = new Set(db.shiftCalendar.map((s) => s.week))
    return {
      products: db.items
        .filter((item) => item.itemType === 'mamul' && item.active !== false)
        .map((item) => ({ ...item })),
      machines: db.machines
        .filter((machine) => machine.active !== false)
        .map(({ machineCode, name }) => ({ machineCode, name })),
      weeks: [...weekNumbers].sort((a, b) => a - b).map((week) => ({ ...mockWeek(week) })),
    }
  }
  const ctx = await loadApiContext()
  // Kalem tipi gelmiyorsa (spec §6.7) tüm kalemler listelenir; sunucu malzemeyi reddeder.
  const products = ctx.items.some((item) => item.itemType) ? ctx.items.filter((item) => item.itemType === 'mamul') : [...ctx.items]
  return { products, machines: [...ctx.machines], weeks: [...ctx.weeks] }
}

/**
 * Kaydetmeden önce V/M/C ön kontrolü (dry-run): hangi bayrakların tetikleneceği ve siparişin
 * ONAYLANDI mı KARAR_BEKLIYOR mu açılacağı. Geçersiz istekte alan hatalarıyla `ApiRequestError`.
 */
export async function precheckOrder(request: OrderRequest): Promise<OrderEvaluation> {
  if (USE_MOCK) {
    await delay(MOCK_PREVIEW_LATENCY_MS)
    return previewOrder(mockDb.get(), request, new Date().toISOString())
  }
  const ctx = await loadApiContext()
  try {
    return mapOrderEvaluation(await apiPost(`${ORDERS_ENDPOINT}/preview`, toApiOrderRequest(request, productItemIdOf(ctx, request))), request, ctx)
  } catch (error) {
    if (!isMissingEndpoint(error)) throw error
  }
  return partialPrecheck(request, ctx)
}

/**
 * Ön kontrol uç noktası yokken: V hafta tarihlerinden; C yalnızca makine-hafta zaten %100'ü aşıyorsa
 * kesin (sipariş yükü artırır); M kayıtta sunucudan gelir.
 */
function partialPrecheck(request: OrderRequest, ctx: ApiContext): OrderEvaluation {
  const week = weekDates(ctx, request.week)
  const cell = ctx.cells.find((c) => c.machineCode === request.machineCode && c.week === request.week)
  const alreadyOver = cell && !cell.notComputable && cell.status === 'asiri_yuk'
  const evaluation = buildEvaluation({
    dueDate: request.dueDate,
    week: request.week,
    weekStart: week.start,
    weekEnd: week.end,
    materials: [],
    capacity: alreadyOver
      ? {
          machineCode: request.machineCode,
          week: request.week,
          availableHours: cell.availableHours,
          baseRequiredHours: cell.requiredHours,
          addedHours: 0,
          baseLoadPct: cell.loadPct,
          newLoadPct: cell.loadPct,
          status: 'asiri_yuk',
        }
      : null,
    complete: false,
  })
  return evaluation
}

function productItemIdOf(ctx: OrderMapContext, request: OrderRequest): string | undefined {
  for (const [id, code] of ctx.itemCodeById) if (code === request.productCode) return id
  return undefined
}

/** Formdaki termin kontrolü için istemci tarafı V önizlemesi (hafta tarihleri biliniyorsa). */
export function previewDueDate(request: Pick<OrderRequest, 'dueDate' | 'week'>, weeks: readonly CapacityWeek[]) {
  const week = weeks.find((w) => w.week === request.week)
  return checkDueDate({ dueDate: request.dueDate, week: request.week, weekStart: week?.start, weekEnd: week?.end })
}

// ---- Yazma ----

/**
 * `POST /api/production-orders`: V/M/C kontrolü + kayıt. Hiç bayrak yoksa ONAYLANDI, en az biri varsa
 * KARAR_BEKLIYOR (spec §3.7). `actor` yalnızca mock modunda yazılır; gerçek API oturumdan alır.
 */
export async function createOrder(request: OrderRequest, actor: string): Promise<OrderCreateResult> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.update(
      (draft) => applyCreateOrder(draft, request, { actor, at: new Date().toISOString() }),
      ({ order }) => ({
        user: actor,
        module: 'siparis',
        action: 'ekleme',
        entity: 'Sipariş',
        entityId: order.id,
        summary: `${order.productCode} × ${order.qty}, ${order.machineCode} ${order.week}. hafta → ${ORDER_STATUS_LABELS[order.status]}.`,
      }),
    )
  }
  const ctx = await loadApiContext()
  const raw = await apiPost(ORDERS_ENDPOINT, toApiOrderRequest(request, productItemIdOf(ctx, request)))
  bumpRevision()
  const row = mapProductionOrderRow(raw, ctx)
  const order: Order = row.id ? row : { ...request, id: '', status: 'KARAR_BEKLIYOR', flags: mapOrder(raw).flags }
  const week = weekDates(ctx, request.week)
  return { order, evaluation: evaluationFromFlags({ ...request, flags: order.flags }, week) }
}

/** Yönetici kararı (spec §3.8): Onayla → ONAYLANDI · Beklet → BEKLEMEDE · Reddet → İPTAL. */
export async function decideOrder(
  request: ManagerDecisionRequest,
  actor: string,
  apiId?: string,
): Promise<Order> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.update(
      (draft) => applyDecision(draft, request, { actor, at: new Date().toISOString() }),
      (order) => ({
        user: actor,
        module: 'siparis',
        action: 'karar',
        entity: 'Sipariş',
        entityId: order.id,
        summary: `Karar: ${MANAGER_DECISION_LABELS[request.decision]} → ${ORDER_STATUS_LABELS[order.status]}.`,
        reason: request.reason.trim() || undefined,
      }),
    )
  }
  let targetApiId = apiId?.trim() || ''
  if (!/^\d+$/.test(targetApiId)) {
    if (/^\d+$/.test(request.orderId.trim())) {
      targetApiId = request.orderId.trim()
    } else {
      const list = await apiGetList(ORDERS_ENDPOINT)
      const matched = list.data.find((item) => {
        if (!item || typeof item !== 'object') return false
        const rec = item as Record<string, unknown>
        const no = String(rec.order_no ?? rec.orderNo ?? '').trim()
        return no === request.orderId.trim() && (rec.order_id ?? rec.id) !== undefined
      }) as Record<string, unknown> | undefined
      if (matched) {
        targetApiId = String(matched.order_id ?? matched.id).trim()
      }
    }
  }
  const normalizedRequest: ManagerDecisionRequest = {
    ...request,
    reason: request.reason.trim() || (request.decision === 'onayla' ? 'Yönetici onayı verildi.' : request.reason),
  }
  const raw = await apiPost(
    `${ORDERS_ENDPOINT}/${encodeURIComponent(targetApiId || request.orderId)}/decision`,
    toApiDecisionRequest(normalizedRequest),
  )
  bumpRevision()
  return mapOrder(raw)
}

/** Üretime Ver (spec §3.7): ONAYLANDI → ÜRETİME VERİLDİ, malzemeler stok çıkışıyla düşülür. */
export async function releaseOrder(
  orderId: string,
  actor: string,
  options: { apiId?: string; note?: string } = {},
): Promise<OrderReleaseResult> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.update(
      (draft) => applyRelease(draft, orderId, { actor, at: new Date().toISOString(), note: options.note }),
      ({ order, issues }) => ({
        user: actor,
        module: 'siparis',
        action: 'guncelleme',
        entity: 'Sipariş',
        entityId: order.id,
        summary: `Üretime verildi; ${issues.length} malzeme çıkışı${issues.length > 0 ? ` (${issues.map((i) => i.txId).join(', ')})` : ''}.`,
        reason: options.note?.trim() || undefined,
      }),
    )
  }
  const raw = await apiPost(`${ORDERS_ENDPOINT}/${encodeURIComponent(options.apiId ?? orderId)}/release`, {
    note: options.note?.trim() || null,
    date: todayIso(),
  })
  bumpRevision()
  const order = mapOrder(raw)
  if (!order.id) throw new ApiRequestError(200, 'Sipariş üretime verildi ancak sunucu yanıtı okunamadı. Listeyi yenileyin.')
  return { order, issues: [] }
}

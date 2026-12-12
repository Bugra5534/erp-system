// Stok uç noktalarının mock sunucu davranışı (VITE_USE_MOCK=true).
// Gerçek arka uçta tek veritabanı işleminde yapılan adımları taklit eder (spec §4.6, I2):
//   doğrulama (Kural V) → kayıt (yalnızca ekleme) → bakiye → ROP durumu → eşik geçişi uyarısı.
// Fonksiyonlar verilen durum nesnesi üzerinde çalışır; mockDb.update() içinde çağrılınca
// hata fırlatılırsa hiçbir değişiklik kaydedilmez. Tohum verisi de aynı fonksiyonlardan geçer.
import type { MockDbState } from '../data/mockDb'
import type {
  Alert,
  AlertChange,
  Item,
  Order,
  OrderStatus,
  StockBalance,
  StockTx,
  StockTxDirection,
  StockTxFilter,
  StockTxKind,
  StockTxPreview,
  StockTxRequest,
  StockTxResult,
  StockTxRow,
} from '../types/erp'
import { STOCK_TX_KIND_LABELS } from '../types/erp'
import { formatDate, formatQuantityWithUnit, isCountUnit, toIsoDate } from '../utils/format'
import { ApiRequestError } from './apiClient'
import {
  computeEoq,
  directionOf,
  lowStockAlertMessage,
  roundTo,
  stockStatusOf,
} from './domainRules'

export type MockStockTxRequest = StockTxRequest & { reversesTxId?: string }

/** Ters kayıt dışındaki işlemlerde sipariş gerektiren türler ve siparişin beklenen durumu. */
export const ORDER_STATUS_FOR_KIND: Partial<Record<StockTxKind, OrderStatus>> = {
  mamul_girisi: 'URETIMDE',
  teslim: 'STOKTA',
}

const ORDER_STATUS_AFTER_KIND: Partial<Record<StockTxKind, OrderStatus>> = {
  mamul_girisi: 'STOKTA',
  teslim: 'TESLIM_EDILDI',
}

function nextId(state: MockDbState, kind: keyof MockDbState['seq'], prefix: string): string {
  state.seq[kind] += 1
  return `${prefix}-${String(state.seq[kind]).padStart(4, '0')}`
}

function byCreatedAt(a: { createdAt: string }, b: { createdAt: string }): number {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt)
}

export function findItem(state: MockDbState, itemCode: string): Item | undefined {
  return state.items.find((item) => item.itemCode === itemCode)
}

function directionOfTx(state: MockDbState, tx: StockTx): StockTxDirection {
  const reversed = tx.reversesTxId
    ? state.stockTxs.find((candidate) => candidate.id === tx.reversesTxId)
    : undefined
  return directionOf(tx.kind, reversed?.kind)
}

/** R1: açılış bakiyesi + girişler − çıkışlar. */
export function balanceOf(state: MockDbState, itemCode: string): number {
  const item = findItem(state, itemCode)
  if (!item) return 0
  let balance = item.openingBalance
  for (const tx of state.stockTxs) {
    if (tx.itemCode === itemCode) balance += directionOfTx(state, tx) * tx.qty
  }
  return roundTo(balance, 2)
}

function lastTxOf(state: MockDbState, itemCode: string): StockTx | undefined {
  let last: StockTx | undefined
  for (const tx of state.stockTxs) {
    if (tx.itemCode === itemCode && (!last || byCreatedAt(tx, last) > 0)) last = tx
  }
  return last
}

function openLowStockAlert(state: MockDbState, itemCode: string): Alert | undefined {
  const id = state.lowStockAlertByItem[itemCode]
  return id ? state.alerts.find((alert) => alert.id === id) : undefined
}

export function toStockBalance(state: MockDbState, item: Item): StockBalance {
  const balance = balanceOf(state, item.itemCode)
  const status = stockStatusOf(balance, item.rop)
  const last = lastTxOf(state, item.itemCode)
  return {
    itemCode: item.itemCode,
    name: item.name,
    unit: item.unit,
    balance,
    rop: item.rop,
    status,
    suggestedOrderQty:
      status === 'normal'
        ? undefined
        : computeEoq({
            avgDailyDemand: item.avgDailyDemand,
            unit: item.unit,
            orderCost: item.orderCost,
            holdingCostPerYear: item.holdingCostPerYear,
          }),
    lastTxBy: last?.createdBy,
    lastTxAt: last?.createdAt,
    itemType: item.itemType,
    alertAt: status === 'normal' ? undefined : openLowStockAlert(state, item.itemCode)?.createdAt,
  }
}

export function listTxRows(state: MockDbState, filter: StockTxFilter = {}): StockTxRow[] {
  const query = filter.itemQuery?.trim().toLocaleLowerCase('tr-TR') ?? ''
  const reversedBy = new Map<string, string>()
  for (const tx of state.stockTxs) if (tx.reversesTxId) reversedBy.set(tx.reversesTxId, tx.id)

  const rows: StockTxRow[] = []
  for (const tx of state.stockTxs) {
    if (filter.from && tx.date < filter.from) continue
    if (filter.to && tx.date > filter.to) continue
    if (filter.kind && tx.kind !== filter.kind) continue
    const item = findItem(state, tx.itemCode)
    const name = item?.name ?? tx.itemCode
    if (
      query &&
      !tx.itemCode.toLocaleLowerCase('tr-TR').includes(query) &&
      !name.toLocaleLowerCase('tr-TR').includes(query)
    ) {
      continue
    }
    rows.push({
      ...tx,
      itemName: name,
      unit: item?.unit ?? '',
      direction: directionOfTx(state, tx),
      reversedByTxId: reversedBy.get(tx.id),
    })
  }
  return rows.sort((a, b) => byCreatedAt(b, a))
}

// ---- Doğrulama (Kural V, R8) ----

type FieldErrors = Partial<Record<'kind' | 'itemCode' | 'qty' | 'date' | 'orderId' | 'deliveredAt', string>>

function fail(fieldErrors: FieldErrors, message?: string): never {
  const fields = fieldErrors as Record<string, string>
  throw new ApiRequestError(
    422,
    message ?? Object.values(fields)[0] ?? 'Girilen bilgilerde hata var.',
    fields,
  )
}

interface ValidatedTx {
  item: Item
  order?: Order
  reversed?: StockTx
  direction: StockTxDirection
  currentBalance: number
  newBalance: number
}

function validateStockTx(state: MockDbState, req: MockStockTxRequest, now: string, seed: boolean): ValidatedTx {
  const today = toIsoDate(new Date(now))
  const errors: FieldErrors = {}

  let reversed: StockTx | undefined
  if (req.kind === 'ters_kayit') {
    reversed = state.stockTxs.find((tx) => tx.id === req.reversesTxId)
    if (!reversed) fail({}, 'Düzeltilecek stok işlemi bulunamadı. İşlem defterini yenileyip yeniden deneyin.')
    if (reversed.kind === 'ters_kayit') fail({}, 'Ters kayıt satırları yeniden ters kayıtla düzeltilemez.')
    const existing = state.stockTxs.find((tx) => tx.reversesTxId === reversed!.id)
    if (existing) fail({}, `${reversed.id} için ${existing.id} numaralı ters kayıt zaten alınmış.`)
  }

  const item = findItem(state, reversed?.itemCode ?? req.itemCode)
  if (!item) errors.itemCode = 'Tanımlı olmayan kalem. Listeden bir kalem seçin.'

  const qty = reversed?.qty ?? req.qty
  if (!Number.isFinite(qty) || qty <= 0) errors.qty = "Miktar 0'dan büyük olmalı."
  else if (item && isCountUnit(item.unit) && !Number.isInteger(qty)) {
    errors.qty = 'Bu kalem adetle sayılır; miktarı tam sayı girin.'
  }

  if (!req.date) errors.date = 'İşlem tarihini girin.'
  else if (req.date > today) errors.date = 'İşlem tarihi gelecekte olamaz.'

  let order: Order | undefined
  const expectedStatus = ORDER_STATUS_FOR_KIND[req.kind]
  if (expectedStatus) {
    if (item && item.itemType !== 'mamul') {
      errors.itemCode = `${STOCK_TX_KIND_LABELS[req.kind]} yalnızca mamul kalemler için yapılabilir.`
    }
    order = state.orders.find((candidate) => candidate.id === req.orderId)
    if (!req.orderId) errors.orderId = 'Siparişi seçin.'
    else if (!order) errors.orderId = 'Seçilen sipariş bulunamadı.'
    else if (!seed && order.status !== expectedStatus) {
      errors.orderId = `Sipariş ${order.id} bu işlem için uygun durumda değil.`
    } else if (item && order.productCode !== item.itemCode) {
      errors.itemCode = `Sipariş ${order.id} ürünü ${order.productCode}; kalem siparişle aynı olmalı.`
    }
  }
  if (req.kind === 'teslim') {
    if (!req.deliveredAt) errors.deliveredAt = 'Teslim tarihini girin.'
    else if (req.deliveredAt > today) errors.deliveredAt = 'Teslim tarihi gelecekte olamaz.'
  }

  if (Object.keys(errors).length > 0 || !item) fail(errors)

  const direction = directionOf(req.kind, reversed?.kind)
  const currentBalance = balanceOf(state, item.itemCode)
  const newBalance = roundTo(currentBalance + direction * qty, 2)
  if (newBalance < 0) {
    const current = formatQuantityWithUnit(currentBalance, item.unit)
    fail(
      req.kind === 'ters_kayit' ? {} : { qty: `Yetersiz bakiye: mevcut ${current}. Miktar bakiyeyi aşamaz.` },
      req.kind === 'ters_kayit'
        ? `Ters kayıt bakiyeyi eksiye düşürür (mevcut ${current}). Önce ilgili giriş kaydını yapın.`
        : undefined,
    )
  }
  return { item, order, reversed, direction, currentBalance, newBalance }
}

/** Kaydetmeden önce "Mevcut bakiye → Yeni bakiye" (spec §3.4). Veriyi değiştirmez. */
export function previewStockTx(state: MockDbState, req: MockStockTxRequest, now: string): StockTxPreview {
  const { item, currentBalance, newBalance } = validateStockTx(state, req, now, false)
  return {
    itemCode: item.itemCode,
    unit: item.unit,
    rop: item.rop,
    currentBalance,
    newBalance,
    currentStatus: stockStatusOf(currentBalance, item.rop),
    newStatus: stockStatusOf(newBalance, item.rop),
  }
}

/** Uyarının oluştuğu andaki bakiye, ROP ve önerilen miktar (v_open_alerts: balance_at_raise …). */
function raiseSnapshot(item: Item, balance: number): Pick<Alert, 'balanceAtRaise' | 'ropAtRaise' | 'suggestedQty' | 'unit'> {
  return {
    balanceAtRaise: balance,
    ropAtRaise: item.rop,
    suggestedQty: computeEoq({
      avgDailyDemand: item.avgDailyDemand,
      unit: item.unit,
      orderCost: item.orderCost,
      holdingCostPerYear: item.holdingCostPerYear,
    }),
    unit: item.unit,
  }
}

/**
 * Eşik geçişi başına tek düşük stok uyarısı (spec §4.2, R3):
 * - bakiye ROP üstünden ROP'a/altına inince yeni uyarı (bakiye 0 ise kritik)
 * - açık geçiş sürerken bakiye 0'a inerse aynı uyarı kritik düzeye yükseltilir (yeni uyarı yok)
 * - bakiye ROP üstüne çıkınca geçiş kapanır; uyarı listede kalır
 */
export function updateLowStockAlert(
  state: MockDbState,
  item: Item,
  newBalance: number,
  at: string,
): { alert: Alert | null; change: AlertChange | null } {
  const open = openLowStockAlert(state, item.itemCode)
  if (newBalance > item.rop) {
    if (open) delete state.lowStockAlertByItem[item.itemCode]
    return { alert: null, change: null }
  }
  const message = lowStockAlertMessage({ ...item, balance: newBalance })
  if (!open) {
    const alert: Alert = {
      id: nextId(state, 'alert', 'UY'),
      type: 'dusuk_stok',
      level: newBalance <= 0 ? 'kritik' : 'uyari',
      itemCode: item.itemCode,
      message,
      createdAt: at,
      seen: false,
      ...raiseSnapshot(item, newBalance),
    }
    state.alerts.push(alert)
    state.lowStockAlertByItem[item.itemCode] = alert.id
    return { alert: { ...alert }, change: 'created' }
  }
  if (newBalance <= 0 && open.level === 'uyari') {
    open.level = 'kritik'
    open.message = message
    Object.assign(open, raiseSnapshot(item, newBalance))
    open.seen = false
    open.seenBy = undefined
    open.seenAt = undefined
    return { alert: { ...open }, change: 'escalated' }
  }
  return { alert: null, change: null }
}

function applyOrderEffects(state: MockDbState, tx: StockTx, order: Order, actor: string, at: string) {
  const next = ORDER_STATUS_AFTER_KIND[tx.kind]
  if (!next) return
  const reason =
    tx.kind === 'teslim'
      ? `Teslim kaydı ${tx.id} (${formatDate(tx.deliveredAt ?? tx.date)})`
      : `Mamul girişi ${tx.id}: ${formatQuantityWithUnit(tx.qty, 'adet')} sağlam adet`
  state.orderTransitions.push({ orderId: order.id, from: order.status, to: next, byUser: actor, at, reason })
  order.status = next
  if (tx.kind === 'teslim') order.deliveredAt = tx.deliveredAt
}

export interface ApplyOptions {
  actor: string
  /** Kayıt zamanı (ISO 8601). */
  createdAt: string
  /** Tohum verisi: sipariş durum kontrolü ve sipariş geçişi atlanır. */
  seed?: boolean
}

/** `POST /api/stock-tx` — kayıt + bakiye + uyarı kontrolü tek adımda. */
export function applyStockTx(
  state: MockDbState,
  req: MockStockTxRequest,
  { actor, createdAt, seed = false }: ApplyOptions,
): StockTxResult {
  const { item, order, reversed, newBalance } = validateStockTx(state, req, createdAt, seed)
  const tx: StockTx = {
    id: nextId(state, 'tx', 'SI'),
    itemCode: item.itemCode,
    qty: reversed?.qty ?? req.qty,
    kind: req.kind,
    date: req.date,
    orderId: req.kind === 'ters_kayit' ? reversed?.orderId : req.orderId,
    deliveredAt: req.kind === 'teslim' ? req.deliveredAt : undefined,
    reversesTxId: reversed?.id,
    createdBy: actor,
    createdAt,
  }
  state.stockTxs.push(tx)
  if (order && !seed) applyOrderEffects(state, tx, order, actor, createdAt)
  const { alert, change } = updateLowStockAlert(state, item, newBalance, createdAt)
  return {
    newBalance,
    alert,
    alertChange: change,
    tx: { ...tx },
    unit: item.unit,
    rop: item.rop,
    status: stockStatusOf(newBalance, item.rop),
  }
}

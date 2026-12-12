// Sipariş uç noktalarının mock sunucu davranışı (VITE_USE_MOCK=true). spec §3.7, §3.8, §4.5.
// Gerçek arka uçta tek veritabanı işleminde yapılan adımları taklit eder (spec §4.6, I2):
//   doğrulama (Kural V, R8) → V/M/C değerlendirmesi → kayıt + durum geçişi → kapasite uyarısı
//   → BEKLEMEDE siparişlerin yeniden kontrolü.
// mockDb.update() içinde çağrılır; hata fırlatılırsa hiçbir değişiklik kaydedilmez.
import { LOAD_EXCLUDED, SYSTEM_ACTOR, mockWeek, type MockDbState } from '../data/mockDb'
import {
  DECIDABLE_STATUSES,
  DECISION_RESULT_STATUS,
  ORDER_RULE_LABELS,
  ORDER_STATUS_LABELS,
  type Alert,
  type DecisionQueueRow,
  type ManagerDecisionRequest,
  type MaterialIssue,
  type Order,
  type OrderCapacityCheck,
  type OrderCreateResult,
  type OrderDetail,
  type OrderEvaluation,
  type OrderMaterialCheck,
  type OrderReleaseResult,
  type OrderRequest,
  type OrderRow,
  type OrderStatus,
  type OrderTransition,
} from '../types/erp'
import { formatDecimal, formatPercent, formatQuantityWithUnit, isCountUnit, toIsoDate } from '../utils/format'
import { ApiRequestError } from './apiClient'
import { computeLoadPct, computeScrapRatePct, roundTo } from './domainRules'
import { applyStockTx, balanceOf, findItem } from './mockStockBackend'
import { buildEvaluation, capacityStatusFor } from './orderRules'

// ---- Yardımcılar ----

type OrderFieldKey = keyof OrderRequest | 'reason'
type FieldErrors = Partial<Record<OrderFieldKey, string>>

function fail(errors: FieldErrors, message?: string): never {
  const fields = errors as Record<string, string>
  throw new ApiRequestError(422, message ?? Object.values(fields)[0] ?? 'Girilen bilgilerde hata var.', fields)
}

function nextOrderId(state: MockDbState, createdAt: string): string {
  state.seq.order += 1
  return `SP-${createdAt.slice(0, 4)}-${String(state.seq.order).padStart(4, '0')}`
}

function nextAlertId(state: MockDbState): string {
  state.seq.alert += 1
  return `UY-${String(state.seq.alert).padStart(4, '0')}`
}

function weekOf(week: number) {
  return mockWeek(week)
}

function findOrder(state: MockDbState, orderId: string): Order {
  const order = state.orders.find((o) => o.id === orderId)
  if (!order) throw new ApiRequestError(404, `${orderId} numaralı sipariş bulunamadı. Listeyi yenileyip yeniden deneyin.`)
  return order
}

function pushTransition(state: MockDbState, order: Order, to: OrderStatus, byUser: string, at: string, reason?: string) {
  state.orderTransitions.push({ orderId: order.id, from: order.status, to, byUser, at, ...(reason && { reason }) })
  order.status = to
}

// ---- Kural girdileri (sunucu hesabı taklidi) ----

/** Kural M: ürün ağacı satırları × miktar; serbest stok = güncel bakiye (API'de kesinleşecek). */
function materialChecks(state: MockDbState, productCode: string, qty: number): OrderMaterialCheck[] {
  return state.bom
    .filter((line) => line.productCode === productCode)
    .map((line) => {
      const material = findItem(state, line.materialCode)
      const unit = material?.unit ?? ''
      const raw = qty * line.qtyPerUnit
      const requiredQty = isCountUnit(unit) ? Math.ceil(raw - 1e-9) : roundTo(raw, 2)
      const freeQty = balanceOf(state, line.materialCode)
      const rop = material?.rop ?? 0
      const short = requiredQty > freeQty
      return {
        materialCode: line.materialCode,
        materialName: material?.name ?? line.materialCode,
        unit,
        requiredQty,
        freeQty,
        rop,
        short,
        reachesRop: !short && roundTo(freeQty - requiredQty, 2) <= rop,
      }
    })
}

/** Makine-haftanın gereken saati; iptal/bekleyen siparişler ve `excludeOrderId` hariç. */
function requiredHoursOf(state: MockDbState, machineCode: string, week: number, excludeOrderId?: string): number {
  const machine = state.machines.find((m) => m.machineCode === machineCode)
  const perUnit = machine?.processTimeHoursPerUnit ?? 0
  return roundTo(
    state.orders
      .filter(
        (o) =>
          o.machineCode === machineCode && o.week === week && o.id !== excludeOrderId && !LOAD_EXCLUDED.has(o.status),
      )
      .reduce((sum, o) => sum + o.qty * perUnit, 0),
    2,
  )
}

/** Kural C: bu sipariş olmadan ve bu siparişle makine-hafta yükü. */
function capacityCheck(
  state: MockDbState,
  machineCode: string,
  week: number,
  qty: number,
  excludeOrderId?: string,
): OrderCapacityCheck | null {
  const entry = state.shiftCalendar.find((s) => s.machineCode === machineCode && s.week === week)
  const machine = state.machines.find((m) => m.machineCode === machineCode)
  if (!entry || !machine) return null
  const availableHours = entry.plannedHours - entry.plannedDowntimeHours
  const baseRequiredHours = requiredHoursOf(state, machineCode, week, excludeOrderId)
  const addedHours = roundTo(qty * machine.processTimeHoursPerUnit, 2)
  const newLoadPct = computeLoadPct(baseRequiredHours + addedHours, availableHours)
  return {
    machineCode,
    week,
    availableHours,
    baseRequiredHours,
    addedHours,
    baseLoadPct: computeLoadPct(baseRequiredHours, availableHours),
    newLoadPct,
    status: capacityStatusFor(newLoadPct, state.thresholds),
  }
}

/** Siparişin (veya istek taslağının) V/M/C değerlendirmesi. Kayıtlı sipariş kendi yükünden hariç tutulur. */
export function evaluateOrder(state: MockDbState, req: OrderRequest, excludeOrderId?: string): OrderEvaluation {
  const week = weekOf(req.week)
  return buildEvaluation({
    dueDate: req.dueDate,
    week: req.week,
    weekStart: week?.start,
    weekEnd: week?.end,
    materials: materialChecks(state, req.productCode, req.qty),
    capacity: capacityCheck(state, req.machineCode, req.week, req.qty, excludeOrderId),
  })
}

// ---- Doğrulama (Kural V, R8) ----

function validateRequest(state: MockDbState, req: OrderRequest, now: string): void {
  const today = toIsoDate(new Date(now))
  const errors: FieldErrors = {}

  const product = findItem(state, req.productCode)
  if (!req.productCode) errors.productCode = 'Mamul ürünü seçin.'
  else if (!product) errors.productCode = 'Tanımlı olmayan ürün. Listeden bir mamul seçin.'
  else if (product.itemType !== 'mamul') errors.productCode = `${product.itemCode} bir malzeme; siparişe yalnızca mamul ürün girilir.`
  else if (product.active === false) errors.productCode = `${product.itemCode} pasif; siparişe yalnızca aktif ürün girilir.`

  if (!Number.isFinite(req.qty) || req.qty <= 0) errors.qty = "Miktar 0'dan büyük olmalı."
  else if (!Number.isInteger(req.qty)) errors.qty = 'Miktar tam sayı olmalı.'

  if (!req.dueDate) errors.dueDate = 'Teslim tarihini girin.'
  else if (req.dueDate < today) errors.dueDate = 'Teslim tarihi geçmişte olamaz.'

  const machine = state.machines.find((m) => m.machineCode === req.machineCode)
  if (!machine) {
    errors.machineCode = 'Tanımlı olmayan makine. Listeden bir makine seçin.'
  } else if (machine.active === false) {
    errors.machineCode = `${machine.machineCode} pasif; aktif bir makine seçin.`
  }

  const week = weekOf(req.week)
  if (!week || !state.shiftCalendar.some((s) => s.week === req.week && s.machineCode === req.machineCode)) {
    errors.week = errors.machineCode
      ? 'Vardiya takviminde tanımlı bir hafta seçin.'
      : `${req.machineCode} için vardiya takviminde ${req.week}. hafta tanımlı değil.`
  } else if (week.end < today) {
    errors.week = `${req.week}. hafta geçmişte kaldı; içinde bulunulan veya sonraki bir hafta seçin.`
  }

  if (Object.keys(errors).length > 0) fail(errors)
}

/** Kaydetmeden önce V/M/C ön kontrolü (dry-run). Veriyi değiştirmez. */
export function previewOrder(state: MockDbState, req: OrderRequest, now: string): OrderEvaluation {
  validateRequest(state, req, now)
  return evaluateOrder(state, req)
}

// ---- Kapasite uyarısı (spec §4.2: eşik geçişi başına tek uyarı) ----

export function updateCapacityAlert(state: MockDbState, machineCode: string, week: number, at: string): void {
  const cap = capacityCheck(state, machineCode, week, 0)
  if (!cap || cap.status === 'hesaplanamaz' || cap.status === 'normal' || cap.newLoadPct === 'hesaplanamaz') return
  const level: Alert['level'] = cap.status === 'asiri_yuk' ? 'kritik' : 'uyari'
  const message = `${machineCode} ${week}. hafta yükü ${formatPercent(cap.newLoadPct)} (${formatDecimal(cap.baseRequiredHours)} / ${formatDecimal(cap.availableHours)} saat).`
  const existing = state.alerts.find((a) => a.type === 'kapasite' && a.machineCode === machineCode && a.week === week)
  if (!existing) {
    state.alerts.push({ id: nextAlertId(state), type: 'kapasite', level, machineCode, week, message, createdAt: at, seen: false })
  } else if (level === 'kritik' && existing.level === 'uyari') {
    Object.assign(existing, { level, message, seen: false, seenBy: undefined, seenAt: undefined })
  }
}

// ---- Yazma ----

export interface OrderActionOptions {
  actor: string
  at: string
}

function ruleSummary(evaluation: OrderEvaluation): string {
  const failed = (['V', 'M', 'C'] as const).filter((rule) => evaluation.checks[rule].outcome === 'basarisiz')
  if (failed.length === 0) return 'V, M ve C kontrolleri geçti; sipariş otomatik onaylandı.'
  return `Yönetici kararı gerekli. ${failed.map((rule) => `${rule} ${ORDER_RULE_LABELS[rule]}: ${evaluation.checks[rule].summary}`).join(' ')}`
}

/** `POST /api/production-orders` — doğrulama + V/M/C + kayıt (spec §4.5 ilk üç satır). */
export function applyCreateOrder(state: MockDbState, req: OrderRequest, { actor, at }: OrderActionOptions): OrderCreateResult {
  validateRequest(state, req, at)
  const evaluation = evaluateOrder(state, req)
  const order: Order = {
    id: nextOrderId(state, at),
    productCode: req.productCode,
    qty: req.qty,
    dueDate: req.dueDate,
    machineCode: req.machineCode,
    week: req.week,
    status: evaluation.resultingStatus,
    flags: { ...evaluation.flags },
  }
  state.orders.push(order)
  // Sistem, siparişi giren kullanıcı adına açar (spec §4.5 "Sistem (planlamacı adına)").
  state.orderTransitions.push({ orderId: order.id, from: null, to: order.status, byUser: actor, at, reason: ruleSummary(evaluation) })
  updateCapacityAlert(state, order.machineCode, order.week, at)
  return { order: { ...order, flags: { ...order.flags } }, evaluation }
}

/** `POST /api/production-orders/{id}/decision` — Onayla / Beklet / Reddet (spec §3.8, §4.5). */
export function applyDecision(state: MockDbState, req: ManagerDecisionRequest, { actor, at }: OrderActionOptions): Order {
  const order = findOrder(state, req.orderId)
  if (!DECIDABLE_STATUSES.includes(order.status)) {
    fail({}, `Sipariş ${order.id} ${ORDER_STATUS_LABELS[order.status]} durumunda; yalnızca Karar Bekliyor veya Beklemede siparişlere karar verilebilir.`)
  }
  if (req.decision === 'tasi') fail({}, 'Başka hafta veya makineye taşıma bu sürümde desteklenmiyor. Siparişi bekletin veya iptal edip yeniden girin.')
  const reason = req.reason.trim()
  if ((req.decision === 'beklet' || req.decision === 'reddet') && !reason) {
    fail({ reason: req.decision === 'beklet' ? 'Bekletme gerekçesini yazın.' : 'İptal gerekçesini yazın.' })
  }
  if (req.decision === 'beklet' && order.status === 'BEKLEMEDE') {
    fail({}, `Sipariş ${order.id} zaten beklemede. Onaylayın veya iptal edin.`)
  }
  const wasOnHold = order.status === 'BEKLEMEDE'
  pushTransition(state, order, DECISION_RESULT_STATUS[req.decision], actor, at, reason || undefined)

  if (req.decision === 'onayla' && wasOnHold) {
    // Bekleyen sipariş onaylanınca yeniden kapasite tüketir.
    updateCapacityAlert(state, order.machineCode, order.week, at)
  } else if (req.decision !== 'onayla') {
    // Bekletilen/iptal edilen sipariş kapasiteyi boşaltır: bekleyenler yeniden kontrol edilir.
    recheckOnHoldOrders(state, at, order.id)
  }
  return { ...order, flags: { ...order.flags } }
}

/**
 * `POST /api/production-orders/{id}/release` — ONAYLANDI → ÜRETİME VERİLDİ; ürün ağacındaki malzemeler
 * stok çıkışıyla düşülür (spec §3.7). Malzemelerden biri yetmezse hiçbir çıkış yapılmaz.
 */
export function applyRelease(
  state: MockDbState,
  orderId: string,
  { actor, at, note }: OrderActionOptions & { note?: string },
): OrderReleaseResult {
  const order = findOrder(state, orderId)
  if (order.status !== 'ONAYLANDI') {
    fail({}, `Sipariş ${order.id} ${ORDER_STATUS_LABELS[order.status]} durumunda; yalnızca Onaylandı siparişler üretime verilebilir.`)
  }
  const materials = materialChecks(state, order.productCode, order.qty)
  const short = materials.filter((m) => m.short)
  if (short.length > 0) {
    const list = short
      .map((m) => `${m.materialCode} (gereken ${formatQuantityWithUnit(m.requiredQty, m.unit)}, mevcut ${formatQuantityWithUnit(m.freeQty, m.unit)})`)
      .join(', ')
    fail({}, `Malzeme stoğu yetersiz: ${list}. Malzeme girişi yapıldıktan sonra üretime verin.`)
  }

  const date = toIsoDate(new Date(at))
  const issues: MaterialIssue[] = materials.map((m) => {
    const result = applyStockTx(
      state,
      { itemCode: m.materialCode, qty: m.requiredQty, kind: 'cikis', date, orderId: order.id },
      { actor, createdAt: at },
    )
    return {
      txId: result.tx.id,
      materialCode: m.materialCode,
      materialName: m.materialName,
      unit: m.unit,
      qty: m.requiredQty,
      newBalance: result.newBalance,
      alert: result.alert,
    }
  })
  const issuedText = issues.length > 0 ? `Malzeme çıkışı: ${issues.map((i) => i.txId).join(', ')}.` : 'Ürün ağacında malzeme yok.'
  pushTransition(state, order, 'URETIME_VERILDI', actor, at, [note?.trim(), issuedText].filter(Boolean).join(' '))
  // Malzeme çıkışı serbest stoğu azaltır; bekleyenler yeniden kontrol edilir (M yeniden sağlanmaz ama tutarlılık için).
  recheckOnHoldOrders(state, at)
  return { order: { ...order, flags: { ...order.flags } }, issues }
}

/**
 * BEKLEMEDE → KARAR_BEKLIYOR [Karar]: stok veya kapasite değişince M ve C yeniden sağlanmışsa sipariş
 * tekrar yönetici kuyruğuna döner (otomatik onay yok). Stok işlemi ve sipariş kararlarından sonra çağrılır.
 * Dönen değer: kuyruğa dönen sipariş numaraları.
 */
export function recheckOnHoldOrders(state: MockDbState, at: string, skipOrderId?: string): string[] {
  const moved: string[] = []
  for (const order of state.orders) {
    if (order.status !== 'BEKLEMEDE' || order.id === skipOrderId) continue
    const evaluation = evaluateOrder(state, order, order.id)
    if (evaluation.checks.M.outcome === 'basarisiz' || evaluation.checks.C.outcome === 'basarisiz') continue
    order.flags.materialShort = false
    order.flags.overload = false
    order.flags.capacityWarning = evaluation.flags.capacityWarning
    pushTransition(
      state,
      order,
      'KARAR_BEKLIYOR',
      SYSTEM_ACTOR,
      at,
      `Stok veya kapasite değişti; malzeme (M) ve kapasite (C) yeniden sağlandı. ${evaluation.checks.C.summary} Yönetici kararı bekleniyor.`,
    )
    moved.push(order.id)
  }
  return moved
}

// ---- Okuma ----

function transitionsByOrder(state: MockDbState): Map<string, OrderTransition[]> {
  const map = new Map<string, OrderTransition[]>()
  for (const t of state.orderTransitions) {
    const list = map.get(t.orderId)
    if (list) list.push(t)
    else map.set(t.orderId, [t])
  }
  return map
}

function toRow(state: MockDbState, order: Order, transitions: readonly OrderTransition[] = []): OrderRow {
  const product = findItem(state, order.productCode)
  const machine = state.machines.find((m) => m.machineCode === order.machineCode)
  const week = weekOf(order.week)
  const first = transitions[0]
  const last = transitions[transitions.length - 1]
  return {
    ...order,
    flags: { ...order.flags },
    productName: product?.name ?? order.productCode,
    unit: product?.unit ?? 'adet',
    machineName: machine?.name,
    weekStart: week?.start,
    weekEnd: week?.end,
    lastTransition: last && { to: last.to, byUser: last.byUser, at: last.at, reason: last.reason },
    createdBy: first?.byUser,
    createdAt: first?.at,
  }
}

/** Sipariş Listesi satırları (spec §3.7), son geçişiyle. */
export function listOrderRows(state: MockDbState): OrderRow[] {
  const byOrder = transitionsByOrder(state)
  return state.orders.map((order) => toRow(state, order, byOrder.get(order.id)))
}

/** Karar Bekleyenler (spec §3.8): KARAR_BEKLIYOR ve BEKLEMEDE siparişler + güncel V/M/C gerekçesi. */
export function listDecisionRows(state: MockDbState): DecisionQueueRow[] {
  const byOrder = transitionsByOrder(state)
  return state.orders
    .filter((order) => DECIDABLE_STATUSES.includes(order.status))
    .map((order) => ({ ...toRow(state, order, byOrder.get(order.id)), evaluation: decisionEvaluation(state, order) }))
}

/**
 * Kayıtlı siparişin güncel kural durumu. Değerlendirme o anki stok/kapasiteyle yapılır; siparişin
 * açılışta aldığı bayrak (ör. termin) sonradan düzelse bile kaydedildiği hâliyle gösterilir.
 */
function decisionEvaluation(state: MockDbState, order: Order): OrderEvaluation {
  const evaluation = evaluateOrder(state, order, order.id)
  return { ...evaluation, flags: { ...evaluation.flags, qualityFlag: order.flags.qualityFlag } }
}

const EVALUATED_STATUSES: readonly OrderStatus[] = ['KARAR_BEKLIYOR', 'BEKLEMEDE', 'ONAYLANDI']

/** Sipariş Detayı (spec §3.7). Bulunamazsa null. */
export function buildOrderDetail(state: MockDbState, orderId: string): OrderDetail | null {
  const order = state.orders.find((o) => o.id === orderId)
  if (!order) return null
  const transitions = state.orderTransitions
    .filter((t) => t.orderId === orderId)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((t) => ({ ...t }))
  const productionRecords = state.productionRecords
    .filter((r) => r.orderId === orderId)
    .sort((a, b) => a.date.localeCompare(b.date) || Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((r) => ({ ...r }))
  const totalUnits = productionRecords.reduce((sum, r) => sum + r.totalUnits, 0)
  const goodUnits = productionRecords.reduce((sum, r) => sum + r.goodUnits, 0)
  const stockTxs = state.stockTxs
    .filter((tx) => tx.orderId === orderId)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((tx) => ({ ...tx }))
  const sumKind = (kind: string) => stockTxs.filter((tx) => tx.kind === kind).reduce((sum, tx) => sum + tx.qty, 0)

  return {
    order: toRow(state, order, transitions),
    transitions,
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
    evaluation: EVALUATED_STATUSES.includes(order.status) ? decisionEvaluation(state, order) : null,
  }
}

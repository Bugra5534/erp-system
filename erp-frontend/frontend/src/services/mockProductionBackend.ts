// Üretim kaydı uç noktalarının mock sunucu davranışı (VITE_USE_MOCK=true).
// Gerçek arka uçta tek veritabanı işleminde yapılan adımları taklit eder (spec §4.6, I2):
//   doğrulama (Kural V, R8) → kayıt → hurda/fire hesabı → Kural Q (Kalite İşareti + kalite uyarısı).
// mockDb.update() içinde çağrılır; hata fırlatılırsa hiçbir değişiklik kaydedilmez.
// Operatör kimliği istenmez ve saklanmaz (H8): kayıtta yalnızca kaydeden kullanıcı ve zaman tutulur.
import type { MockDbState } from '../data/mockDb'
import { ORDER_STATUS_LABELS } from '../types/erp'
import type {
  Alert,
  AlertChange,
  OrderStatus,
  ProductionRecord,
  ProductionRecordFilter,
  ProductionRecordRequest,
  ProductionRecordResult,
} from '../types/erp'
import { formatInteger, formatPercent, toIsoDate } from '../utils/format'
import { ApiRequestError } from './apiClient'
import { computeScrapRatePct, scrapLevelOf } from './domainRules'

/**
 * Üretim kaydına bağlanabilen sipariş durumları (spec §3.10 [Karar], §4.5): üretime verilmiş
 * siparişin ilk üretim kaydı onu ÜRETİMDE'ye geçirir; sonraki kayıtlar ÜRETİMDE iken girilir.
 */
export const PRODUCTION_ORDER_STATUSES: readonly OrderStatus[] = ['URETIME_VERILDI', 'URETIMDE']

type FieldKey = 'machineCode' | 'date' | 'runTimeMin' | 'totalUnits' | 'goodUnits' | 'downtimeMin' | 'orderId'
type FieldErrors = Partial<Record<FieldKey, string>>

function fail(errors: FieldErrors): never {
  const fields = errors as Record<string, string>
  throw new ApiRequestError(422, Object.values(fields)[0] ?? 'Girilen bilgilerde hata var.', fields)
}

function nextId(state: MockDbState, kind: keyof MockDbState['seq'], prefix: string): string {
  state.seq[kind] += 1
  return `${prefix}-${String(state.seq[kind]).padStart(4, '0')}`
}

function isNonNegative(value: number | undefined): boolean {
  return value !== undefined && Number.isFinite(value) && value >= 0
}

function validate(state: MockDbState, req: ProductionRecordRequest, now: string): void {
  const errors: FieldErrors = {}
  const today = toIsoDate(new Date(now))

  if (!state.machines.some((m) => m.machineCode === req.machineCode)) {
    errors.machineCode = 'Tanımlı olmayan makine. Listeden bir makine seçin.'
  }
  if (!req.date) errors.date = 'Üretim tarihini girin.'
  else if (req.date > today) errors.date = 'Üretim tarihi gelecekte olamaz.'

  if (!isNonNegative(req.runTimeMin)) errors.runTimeMin = 'Çalışma süresi 0 veya daha büyük olmalı.'
  if (!Number.isInteger(req.totalUnits) || req.totalUnits < 0) {
    errors.totalUnits = 'Toplam adet 0 veya daha büyük bir tam sayı olmalı.'
  }
  if (!Number.isInteger(req.goodUnits) || req.goodUnits < 0) {
    errors.goodUnits = 'Sağlam adet 0 veya daha büyük bir tam sayı olmalı.'
  } else if (!errors.totalUnits && req.goodUnits > req.totalUnits) {
    errors.goodUnits = `Sağlam adet toplam adetten (${formatInteger(req.totalUnits)}) büyük olamaz.`
  }
  if (req.downtimeMin !== undefined && !isNonNegative(req.downtimeMin)) {
    errors.downtimeMin = 'Duruş süresi 0 veya daha büyük olmalı.'
  }

  if (req.orderId) {
    const order = state.orders.find((o) => o.id === req.orderId)
    if (!order) errors.orderId = 'Seçilen sipariş bulunamadı.'
    else if (!PRODUCTION_ORDER_STATUSES.includes(order.status)) {
      errors.orderId = `Sipariş ${order.id} ${ORDER_STATUS_LABELS[order.status]} durumunda; yalnızca Üretime Verildi veya Üretimde siparişler seçilebilir.`
    } else if (order.machineCode !== req.machineCode) {
      errors.orderId = `Sipariş ${order.id} ${order.machineCode} makinesine planlı; makineyi kontrol edin.`
    }
  }

  if (Object.keys(errors).length > 0) fail(errors)
}

/**
 * Kural Q (spec §4.2): siparişin toplam fire oranı > %5 → Kalite İşareti; durum değişmez.
 * Sipariş başına tek kalite uyarısı; oran kritik eşiği (> %10) aşınca aynı uyarı yükseltilir.
 */
function applyQualityRule(
  state: MockDbState,
  orderId: string,
  at: string,
): Pick<ProductionRecordResult, 'qualityAlert' | 'alertChange' | 'orderScrapRatePct' | 'qualityFlagAdded'> {
  const order = state.orders.find((o) => o.id === orderId)
  const records = state.productionRecords.filter((r) => r.orderId === orderId)
  const total = records.reduce((sum, r) => sum + r.totalUnits, 0)
  const good = records.reduce((sum, r) => sum + r.goodUnits, 0)
  const pct = computeScrapRatePct(total, good)
  const level = scrapLevelOf(pct, state.thresholds)
  const none = { qualityAlert: null, alertChange: null, orderScrapRatePct: pct, qualityFlagAdded: false }
  if (!order || level === 'normal') return none

  const qualityFlagAdded = !order.flags.qualityFlag
  order.flags.qualityFlag = true

  const message = `${orderId} fire oranı ${formatPercent(pct)} (${formatInteger(total - good)} / ${formatInteger(total)} adet).`
  const existing = state.alerts.find((a) => a.type === 'kalite' && a.orderId === orderId)
  let alert: Alert | null = null
  let change: AlertChange | null = null
  if (!existing) {
    alert = {
      id: nextId(state, 'alert', 'UY'),
      type: 'kalite',
      level: level === 'kritik' ? 'kritik' : 'uyari',
      machineCode: order.machineCode,
      orderId,
      message,
      createdAt: at,
      seen: false,
    }
    state.alerts.push(alert)
    change = 'created'
  } else if (level === 'kritik' && existing.level === 'uyari') {
    existing.level = 'kritik'
    existing.message = message
    existing.seen = false
    existing.seenBy = undefined
    existing.seenAt = undefined
    alert = existing
    change = 'escalated'
  }
  return { qualityAlert: alert ? { ...alert } : null, alertChange: change, orderScrapRatePct: pct, qualityFlagAdded }
}

export interface ApplyProductionOptions {
  actor: string
  createdAt: string
}

/** `POST /api/production-records` — doğrulama + kayıt + Kural Q tek adımda. */
export function applyProductionRecord(
  state: MockDbState,
  req: ProductionRecordRequest,
  { actor, createdAt }: ApplyProductionOptions,
): ProductionRecordResult {
  validate(state, req, createdAt)
  const record: ProductionRecord = {
    id: nextId(state, 'production', 'UK'),
    machineCode: req.machineCode,
    date: req.date,
    runTimeMin: req.runTimeMin,
    totalUnits: req.totalUnits,
    goodUnits: req.goodUnits,
    downtimeMin: req.downtimeMin,
    orderId: req.orderId || undefined,
    scrapUnits: req.totalUnits - req.goodUnits,
    scrapRatePct: computeScrapRatePct(req.totalUnits, req.goodUnits),
    createdBy: actor,
    createdAt,
  }
  state.productionRecords.push(record)
  const orderStatusChange = record.orderId ? startProduction(state, record, actor, createdAt) : undefined
  const quality = record.orderId
    ? applyQualityRule(state, record.orderId, createdAt)
    : { qualityAlert: null, alertChange: null, qualityFlagAdded: false }
  return { record: { ...record }, ...quality, ...(orderStatusChange && { orderStatusChange }) }
}

/** ÜRETİME VERİLDİ → ÜRETİMDE: siparişin ilk üretim kaydı (spec §4.5, Vardiya Amiri). */
function startProduction(
  state: MockDbState,
  record: ProductionRecord,
  actor: string,
  at: string,
): ProductionRecordResult['orderStatusChange'] {
  const order = state.orders.find((o) => o.id === record.orderId)
  if (!order || order.status !== 'URETIME_VERILDI') return undefined
  state.orderTransitions.push({
    orderId: order.id,
    from: 'URETIME_VERILDI',
    to: 'URETIMDE',
    byUser: actor,
    at,
    reason: `İlk üretim kaydı ${record.id}`,
  })
  order.status = 'URETIMDE'
  return { from: 'URETIME_VERILDI', to: 'URETIMDE' }
}

/** Üretim Kayıtları: en yeni üretim tarihi önce, aynı günde son kaydedilen önce. */
export function listProductionRows(state: MockDbState, filter: ProductionRecordFilter = {}): ProductionRecord[] {
  return state.productionRecords
    .filter(
      (r) =>
        (!filter.from || r.date >= filter.from) &&
        (!filter.to || r.date <= filter.to) &&
        (!filter.machineCode || r.machineCode === filter.machineCode),
    )
    .map((r) => ({ ...r }))
    .sort((a, b) => b.date.localeCompare(a.date) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

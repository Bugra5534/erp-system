// KPI ve pano uç noktalarının mock sunucu davranışı (VITE_USE_MOCK=true).
// Gerçek sistemde bu hesaplar YALNIZCA sunucuda yapılır (spec §4.1); burada `GET /api/kpi`
// (v_kpi_machine_week) ve `GET /api/dashboard` yanıtları mock depodan seçili döneme göre üretilir.
//
// Dönem kuralları (API sözleşmesinde netleşecek, spec §6 madde 10):
//   - Planlı süre: vardiya takvimindeki (planlı saat − planlı duruş), haftanın dönem içinde kalan
//     iş günü (Pzt–Cum) oranında. §4.1 referans döneminde M1 için 18.180 dk.
//   - Üretim: tarihi dönem içinde olan üretim kayıtları.
//   - Dönemde üretim kaydı olmayan makinenin oranları "hesaplanamaz" (R18).
// Operatör kimliği hiçbir satıra yazılmaz (H8): üretim kayıtlarından yalnızca süre ve adetler okunur.
import type { MockDbState } from '../data/mockDb'
import type {
  AlertType,
  KpiCard,
  KpiKey,
  KpiOverview,
  KpiValue,
  MachineKpiRow,
  OrderStatus,
  QualityFlaggedOrder,
  StockTx,
} from '../types/erp'
import { KPI_FORMULAS, KPI_LABELS, KPI_ORDER, KPI_UNITS } from '../types/erp'
import { todayIso } from '../utils/format'
import {
  aggregateOee,
  computeOee,
  computeOtd,
  computeScrapRatePct,
  computeStockTurnover,
  computeUtilizationPct,
  directionOf,
  roundTo,
  scrapRateKpi,
  weightedMeanPct,
} from './domainRules'

export interface KpiPeriod {
  from: string // yyyy-aa-gg
  to: string
}

const WORKDAYS_PER_WEEK = 5

function utcDay(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** [from, to] aralığındaki Pazartesi–Cuma gün sayısı (uçlar dahil). */
function workdaysBetween(from: string, to: string): number {
  if (from > to) return 0
  let count = 0
  const end = utcDay(to)
  for (const day = utcDay(from); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    const weekday = day.getUTCDay()
    if (weekday !== 0 && weekday !== 6) count += 1
  }
  return count
}

/** Haftanın dönem içinde kalan iş günü oranı (0–1). Hafta tarihleri yoksa 0. */
function weekShareInPeriod(start: string | undefined, end: string | undefined, period: KpiPeriod): number {
  if (!start || !end) return 0
  const from = start > period.from ? start : period.from
  const to = end < period.to ? end : period.to
  return Math.min(workdaysBetween(from, to) / WORKDAYS_PER_WEEK, 1)
}

// ---- Makine satırları ----

interface MachineTotals {
  plannedMin: number
  runTimeMin: number
  downtimeMin: number
  totalUnits: number
  goodUnits: number
}

/** Makine bazlı KPI satırları (spec §3.11 makine tablosu), makine koduna göre sıralı. */
export function computeMachineKpiRows(
  state: Readonly<MockDbState>,
  period: KpiPeriod,
  weeks: readonly { week: number; start: string; end: string }[],
): MachineKpiRow[] {
  const totals = new Map<string, MachineTotals>()
  const totalsOf = (code: string) => {
    let entry = totals.get(code)
    if (!entry) {
      entry = { plannedMin: 0, runTimeMin: 0, downtimeMin: 0, totalUnits: 0, goodUnits: 0 }
      totals.set(code, entry)
    }
    return entry
  }

  for (const entry of state.shiftCalendar) {
    const week = weeks.find((w) => w.week === entry.week)
    const share = weekShareInPeriod(week?.start, week?.end, period)
    if (share > 0) {
      totalsOf(entry.machineCode).plannedMin += (entry.plannedHours - entry.plannedDowntimeHours) * 60 * share
    }
  }

  for (const record of state.productionRecords) {
    if (record.date < period.from || record.date > period.to) continue
    const entry = totalsOf(record.machineCode)
    entry.runTimeMin += record.runTimeMin
    entry.downtimeMin += record.downtimeMin ?? 0
    entry.totalUnits += record.totalUnits
    entry.goodUnits += record.goodUnits
  }

  return state.machines
    .map((machine): MachineKpiRow => {
      const t = totals.get(machine.machineCode) ?? {
        plannedMin: 0,
        runTimeMin: 0,
        downtimeMin: 0,
        totalUnits: 0,
        goodUnits: 0,
      }
      const plannedMin = roundTo(t.plannedMin, 1)
      const runTimeMin = roundTo(t.runTimeMin, 1)
      const oee = computeOee({
        plannedMin,
        runTimeMin,
        idealCycleTimeMin: machine.idealCycleTimeMin,
        totalUnits: t.totalUnits,
        goodUnits: t.goodUnits,
      })
      const hasProduction = runTimeMin > 0 && t.totalUnits > 0
      return {
        machineCode: machine.machineCode,
        machineName: machine.name,
        plannedMin,
        runTimeMin,
        idealCycleTimeMin: machine.idealCycleTimeMin,
        totalUnits: t.totalUnits,
        goodUnits: t.goodUnits,
        ...oee,
        utilizationPct: hasProduction
          ? computeUtilizationPct(runTimeMin - t.downtimeMin, plannedMin)
          : 'hesaplanamaz',
      }
    })
    .sort((a, b) => a.machineCode.localeCompare(b.machineCode, 'tr', { numeric: true }))
}

// ---- Stok devir hızı ----

function txDirection(state: Readonly<MockDbState>, tx: StockTx): 1 | -1 {
  const reversed = tx.reversesTxId ? state.stockTxs.find((t) => t.id === tx.reversesTxId) : undefined
  return directionOf(tx.kind, reversed?.kind)
}

/** Tüketim: çıkış + teslim; bunları düzelten ters kayıtlar tüketimden düşülür. */
function consumptionSign(state: Readonly<MockDbState>, tx: StockTx): number {
  if (tx.kind === 'cikis' || tx.kind === 'teslim') return 1
  if (tx.kind === 'ters_kayit') {
    const reversed = state.stockTxs.find((t) => t.id === tx.reversesTxId)
    if (reversed && (reversed.kind === 'cikis' || reversed.kind === 'teslim')) return -1
  }
  return 0
}

/**
 * Stok devir hızı = dönem tüketim değeri ÷ ((açılış + kapanış envanter değeri) ÷ 2).
 * Değer = miktar × birim değer; birim değeri tanımsız kalemler hesaba girmez (spec §6 madde 7).
 */
function computeTurnover(state: Readonly<MockDbState>, period: KpiPeriod): KpiValue {
  // Henüz başlamamış dönemde tüketim verisi yoktur; 0 yerine "hesaplanamaz" (R18).
  if (period.from > todayIso()) return 'hesaplanamaz'
  let consumption = 0
  let opening = 0
  let closing = 0
  let valued = 0
  for (const item of state.items) {
    if (!item.unitCost || item.unitCost <= 0) continue
    valued += 1
    let openingQty = item.openingBalance
    let closingQty = item.openingBalance
    let consumedQty = 0
    for (const tx of state.stockTxs) {
      if (tx.itemCode !== item.itemCode || tx.date > period.to) continue
      const delta = txDirection(state, tx) * tx.qty
      closingQty += delta
      if (tx.date < period.from) openingQty += delta
      else consumedQty += consumptionSign(state, tx) * tx.qty
    }
    consumption += consumedQty * item.unitCost
    opening += Math.max(openingQty, 0) * item.unitCost
    closing += Math.max(closingQty, 0) * item.unitCost
  }
  if (valued === 0) return 'hesaplanamaz'
  return computeStockTurnover(consumption, opening, closing)
}

// ---- Zamanında teslim ----

const CLOSED_STATUSES: ReadonlySet<OrderStatus> = new Set(['TESLIM_EDILDI', 'IPTAL'])

/** OTD (spec §4.1); açık siparişin gecikmesi bugüne kadar değerlendirilir. */
function computeOnTimeDelivery(state: Readonly<MockDbState>, period: KpiPeriod): KpiValue {
  const today = todayIso()
  const to = period.to < today ? period.to : today
  if (period.from > to) return 'hesaplanamaz'
  return computeOtd(
    state.orders.map((order) => ({
      dueDate: order.dueDate,
      deliveredAt: order.deliveredAt,
      isOpen: !CLOSED_STATUSES.has(order.status),
    })),
    period.from,
    to,
  )
}

// ---- Kartlar ----

function card(key: KpiKey, value: KpiValue, period: KpiPeriod, lastUpdated: string): KpiCard {
  return {
    key,
    label: KPI_LABELS[key],
    value,
    unit: KPI_UNITS[key],
    formula: KPI_FORMULAS[key],
    period: { from: period.from, to: period.to },
    lastUpdated,
  }
}

/**
 * Tesis geneli 5 KPI kartı. OEE bileşenleri makine toplamlarından yeniden hesaplanır
 * (yüzde ortalaması alınmaz); kullanım oranı planlı süreyle ağırlıklıdır.
 */
export function computeKpiCards(
  state: Readonly<MockDbState>,
  period: KpiPeriod,
  machines: readonly MachineKpiRow[],
  now: string,
): KpiCard[] {
  const oee = aggregateOee(machines)
  const utilization = weightedMeanPct(machines.map((m) => ({ value: m.utilizationPct, weight: m.plannedMin })))
  const values: Record<KpiKey, KpiValue> = {
    oee: oee.oeePct,
    kullanim_orani: utilization,
    fire_orani: scrapRateKpi(oee.totals.totalUnits, oee.totals.goodUnits),
    stok_devir_hizi: computeTurnover(state, period),
    zamaninda_teslim: computeOnTimeDelivery(state, period),
  }
  return KPI_ORDER.map((key) => {
    const result = card(key, values[key], period, now)
    if (key === 'oee') {
      result.components = {
        availability: oee.availabilityPct,
        performance: oee.performancePct,
        quality: oee.qualityPct,
      }
    }
    return result
  })
}

export function computeKpiOverview(
  state: Readonly<MockDbState>,
  period: KpiPeriod,
  weeks: readonly { week: number; start: string; end: string }[],
  now: string,
): KpiOverview {
  const machines = computeMachineKpiRows(state, period, weeks)
  return {
    cards: computeKpiCards(state, period, machines, now),
    machines,
    period: { from: period.from, to: period.to },
    dataAsOf: now,
  }
}

// ---- Pano ekleri ----

/**
 * Kalite işareti çıkan siparişler (Kural Q, fire > %5): dönemde üretim kaydı olanlar.
 * Fire oranı siparişe bağlı tüm üretim kayıtlarının toplamıdır. Yüksek fire önce.
 */
export function computeQualityFlaggedOrders(state: Readonly<MockDbState>, period: KpiPeriod): QualityFlaggedOrder[] {
  return state.orders
    .filter((order) => order.flags.qualityFlag)
    .flatMap((order): QualityFlaggedOrder[] => {
      const records = state.productionRecords.filter((r) => r.orderId === order.id)
      if (!records.some((r) => r.date >= period.from && r.date <= period.to)) return []
      const producedUnits = records.reduce((sum, r) => sum + r.totalUnits, 0)
      const goodUnits = records.reduce((sum, r) => sum + r.goodUnits, 0)
      return [
        {
          ...order,
          flags: { ...order.flags },
          producedUnits,
          scrapUnits: producedUnits - goodUnits,
          scrapRatePct: computeScrapRatePct(producedUnits, goodUnits),
        },
      ]
    })
    .sort((a, b) => (b.scrapRatePct ?? 0) - (a.scrapRatePct ?? 0) || a.id.localeCompare(b.id, 'tr'))
}

/** Görülmemiş aktif uyarı sayısı (güncel durum; dönemden bağımsız). */
export function countUnseenAlerts(state: Readonly<MockDbState>, types: readonly AlertType[]): number {
  return state.alerts.filter((alert) => !alert.seen && types.includes(alert.type)).length
}

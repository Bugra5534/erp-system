// spec §4.1 hesapları ve §4.2 eşik kuralları — saf fonksiyonlar.
// Gerçek sistemde bu hesaplar YALNIZCA sunucuda yapılır (Ö2 §6.1, §8.2). Bu modülü kullananlar:
//   - mock sunucu (src/data/mockDb.ts tohumları, src/services/stockService.ts mock dalı)
//   - mappers.ts: arka uç bir alanı göndermediğinde yedek türetme
// UI bileşenleri bu modülü doğrudan kullanmaz.
import type {
  CapacityStatus,
  KpiValue,
  ScrapLevel,
  StockStatus,
  StockTxDirection,
  StockTxKind,
  ThresholdParams,
} from '../types/erp'
import { formatQuantityWithUnit, formatRop, isCountUnit } from '../utils/format'

/**
 * spec §4.2 varsayılan eşikleri (Eşik Parametreleri ekranı, §3.18). Sunucu yanıtında eşik
 * veya durum alanı yoksa yedek türetmede kullanılır; mock depo da bu değerlerle tohumlanır.
 */
export const DEFAULT_THRESHOLDS: ThresholdParams = {
  capacityWarnPct: 85,
  capacityCriticalPct: 100,
  scrapWarnPct: 5,
  scrapCriticalPct: 10,
  defaultServiceLevel: 0.95,
}

export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round((value + Number.EPSILON) * factor) / factor
}

// ---- Stok ----

/** Hizmet düzeyi → z (tek kuyruklu normal dağılım). %95 → 1,65 (Ö2 R2). */
const Z_TABLE: readonly (readonly [number, number])[] = [
  [0.9, 1.28],
  [0.95, 1.65],
  [0.975, 1.96],
  [0.99, 2.33],
]

export function zForServiceLevel(serviceLevel: number): number {
  let best = Z_TABLE[1]
  for (const entry of Z_TABLE) {
    if (Math.abs(entry[0] - serviceLevel) < Math.abs(best[0] - serviceLevel)) best = entry
  }
  return best[1]
}

export interface RopInput {
  avgDailyDemand: number // d, birim/gün
  demandStdDev: number // σd
  leadTimeDays: number // L, gün
  serviceLevel: number
}

/** ROP = d · L + z · σd · √L (2 ondalık). ITM001: 7,71 · 7 + 1,65 · 1,57 · √7 = 60,82 */
export function computeRop({ avgDailyDemand, demandStdDev, leadTimeDays, serviceLevel }: RopInput) {
  const z = zForServiceLevel(serviceLevel)
  return roundTo(avgDailyDemand * leadTimeDays + z * demandStdDev * Math.sqrt(leadTimeDays), 2)
}

export interface EoqInput {
  avgDailyDemand: number
  unit: string
  orderCost?: number // S
  holdingCostPerYear?: number // H
}

/** Yıllık talep varsayımı: D = d × 365 (EOQ girdileri API'de netleşecek, spec §6.7). */
const DAYS_PER_YEAR = 365

/** EOQ = √(2DS/H). Adet birimlerinde yukarı yuvarlanır, diğerlerinde 2 ondalık. */
export function computeEoq({ avgDailyDemand, unit, orderCost, holdingCostPerYear }: EoqInput) {
  if (!orderCost || !holdingCostPerYear || avgDailyDemand <= 0) return undefined
  const eoq = Math.sqrt((2 * avgDailyDemand * DAYS_PER_YEAR * orderCost) / holdingCostPerYear)
  return isCountUnit(unit) ? Math.ceil(eoq) : roundTo(eoq, 2)
}

/** spec §4.2: kritik `bakiye ≤ 0`, düşük stok `0 < bakiye ≤ ROP`, aksi halde normal. */
export function stockStatusOf(balance: number, rop: number): StockStatus {
  if (balance <= 0) return 'kritik'
  if (balance <= rop) return 'dusuk_stok'
  return 'normal'
}

/** Düşük stok uyarısı metni (sunucunun üreteceği mesajın mock karşılığı). */
export function lowStockAlertMessage(p: {
  itemCode: string
  name: string
  unit: string
  balance: number
  rop: number
}): string {
  const rop = `${formatRop(p.rop)} ${p.unit}`
  if (p.balance <= 0) return `${p.itemCode} ${p.name}: stok tükendi (bakiye 0 ${p.unit}, ROP ${rop}).`
  return `${p.itemCode} ${p.name}: bakiye ${formatQuantityWithUnit(p.balance, p.unit)}, ROP (${rop}) seviyesinde veya altında.`
}

/** Kritik önce, sonra bakiye/ROP oranı artan (spec §3.6). */
export function compareBelowRop(
  a: { status: StockStatus; balance: number; rop: number; itemCode: string },
  b: { status: StockStatus; balance: number; rop: number; itemCode: string },
): number {
  const critical = Number(b.status === 'kritik') - Number(a.status === 'kritik')
  if (critical !== 0) return critical
  const ratio = (x: typeof a) => (x.rop > 0 ? x.balance / x.rop : 0)
  return ratio(a) - ratio(b) || a.itemCode.localeCompare(b.itemCode, 'tr')
}

const KIND_DIRECTIONS: Record<Exclude<StockTxKind, 'ters_kayit'>, StockTxDirection> = {
  giris: 1,
  mamul_girisi: 1,
  cikis: -1,
  teslim: -1,
}

/** Hareketin bakiyeye etkisi. Ters kayıt, düzelttiği kaydın tersidir. */
export function directionOf(kind: StockTxKind, reversedKind?: StockTxKind): StockTxDirection {
  if (kind === 'ters_kayit') {
    if (!reversedKind || reversedKind === 'ters_kayit') return 1
    return KIND_DIRECTIONS[reversedKind] === 1 ? -1 : 1
  }
  return KIND_DIRECTIONS[kind]
}

// ---- Kapasite ----

/** Yük % = gereken saat ÷ kullanılabilir saat (1 ondalık). M3 4. hafta: 84,81 ÷ 80 = %106,0 */
export function computeLoadPct(requiredHours: number, availableHours: number): KpiValue {
  if (availableHours <= 0) return 'hesaplanamaz'
  return roundTo((requiredHours / availableHours) * 100, 1)
}

export function capacityStatusOf(
  loadPct: number,
  thresholds: Pick<ThresholdParams, 'capacityWarnPct' | 'capacityCriticalPct'>,
): CapacityStatus {
  if (loadPct > thresholds.capacityCriticalPct) return 'asiri_yuk'
  if (loadPct >= thresholds.capacityWarnPct) return 'yuk_uyarisi'
  return 'normal'
}

// ---- KPI ----

export interface OeeInput {
  plannedMin: number
  runTimeMin: number
  idealCycleTimeMin: number
  totalUnits: number
  goodUnits: number
}

export interface OeeResult {
  availabilityPct: KpiValue
  performancePct: KpiValue
  qualityPct: KpiValue
  oeePct: KpiValue
}

/**
 * OEE = Kullanılabilirlik × Performans × Kalite (Ö1 §3.1). Eksik veride "hesaplanamaz" (R18).
 * M1: 15.337,8 / 18.180 · (1,393 × 9.670) / 15.337,8 · 9.436 / 9.670 → %84,4 · %87,8 · %97,6 → %72,3
 */
export function computeOee(input: OeeInput): OeeResult {
  const { plannedMin, runTimeMin, idealCycleTimeMin, totalUnits, goodUnits } = input
  if (plannedMin <= 0 || runTimeMin <= 0 || totalUnits <= 0) {
    return {
      availabilityPct: 'hesaplanamaz',
      performancePct: 'hesaplanamaz',
      qualityPct: 'hesaplanamaz',
      oeePct: 'hesaplanamaz',
    }
  }
  const a = runTimeMin / plannedMin
  const p = (idealCycleTimeMin * totalUnits) / runTimeMin
  const q = goodUnits / totalUnits
  return {
    availabilityPct: roundTo(a * 100, 1),
    performancePct: roundTo(p * 100, 1),
    qualityPct: roundTo(q * 100, 1),
    oeePct: roundTo(a * p * q * 100, 1),
  }
}

/** Toplanabilir OEE girdileri; ideal çevrim yerine ideal üretim süresi (ideal çevrim × toplam adet). */
export interface OeeTotals {
  plannedMin: number
  runTimeMin: number
  idealRunMin: number
  totalUnits: number
  goodUnits: number
}

/**
 * Birden çok makinenin (veya makine-haftanın) OEE'si: süreler ve adetler toplanıp oranlar
 * yeniden hesaplanır; yüzdelerin ortalaması alınmaz. Üretimi olmayan satırlar (veri eksik)
 * toplama girmez. Hiç veri yoksa tüm bileşenler "hesaplanamaz" (R18).
 */
export function aggregateOee(rows: readonly OeeInput[]): OeeResult & { totals: OeeTotals } {
  const totals: OeeTotals = { plannedMin: 0, runTimeMin: 0, idealRunMin: 0, totalUnits: 0, goodUnits: 0 }
  for (const row of rows) {
    if (row.plannedMin <= 0 || row.runTimeMin <= 0 || row.totalUnits <= 0) continue
    totals.plannedMin += row.plannedMin
    totals.runTimeMin += row.runTimeMin
    totals.idealRunMin += row.idealCycleTimeMin * row.totalUnits
    totals.totalUnits += row.totalUnits
    totals.goodUnits += row.goodUnits
  }
  const result = computeOee({
    plannedMin: totals.plannedMin,
    runTimeMin: totals.runTimeMin,
    idealCycleTimeMin: totals.totalUnits > 0 ? totals.idealRunMin / totals.totalUnits : 0,
    totalUnits: totals.totalUnits,
    goodUnits: totals.goodUnits,
  })
  return { ...result, totals }
}

/**
 * Kullanım oranı = üretim süresi ÷ planlanmış zaman (planlı duruş hariç) (Ö1 §3.1).
 * Mock varsayımı (spec §6 madde 9 netleşene kadar): üretim süresi = çalışma süresi − kayıtlı duruş.
 */
export function computeUtilizationPct(productionMin: number, plannedNetMin: number): KpiValue {
  if (plannedNetMin <= 0 || productionMin <= 0) return 'hesaplanamaz'
  return roundTo((productionMin / plannedNetMin) * 100, 1)
}

/** Ağırlıklı ortalama (ör. makine-hafta kullanım oranları → dönem); geçerli değer yoksa "hesaplanamaz". */
export function weightedMeanPct(entries: readonly { value: KpiValue; weight: number }[]): KpiValue {
  let sum = 0
  let weight = 0
  for (const entry of entries) {
    if (entry.value === 'hesaplanamaz' || entry.weight <= 0) continue
    sum += entry.value * entry.weight
    weight += entry.weight
  }
  return weight > 0 ? roundTo(sum / weight, 1) : 'hesaplanamaz'
}

/** Stok devir hızı = tüketim değeri ÷ ortalama envanter değeri (2 ondalık, "kez"). */
export function computeStockTurnover(
  consumptionValue: number,
  openingValue: number,
  closingValue: number,
): KpiValue {
  const average = (openingValue + closingValue) / 2
  if (average <= 0) return 'hesaplanamaz'
  return roundTo(consumptionValue / average, 2)
}

/** Fire oranı KPI'sı: toplam adet yoksa "hesaplanamaz" (R18). */
export function scrapRateKpi(totalUnits: number, goodUnits: number): KpiValue {
  return totalUnits > 0 ? computeScrapRatePct(totalUnits, goodUnits) : 'hesaplanamaz'
}

/** Fire % = hurda ÷ toplam (1 ondalık). */
export function computeScrapRatePct(totalUnits: number, goodUnits: number): number {
  if (totalUnits <= 0) return 0
  return roundTo(((totalUnits - goodUnits) / totalUnits) * 100, 1)
}

/** spec §4.2 kalite eşikleri: uyarı fire > %5, kritik fire > %10. */
export function scrapLevelOf(
  scrapRatePct: number,
  thresholds: Pick<ThresholdParams, 'scrapWarnPct' | 'scrapCriticalPct'>,
): ScrapLevel {
  if (scrapRatePct > thresholds.scrapCriticalPct) return 'kritik'
  if (scrapRatePct > thresholds.scrapWarnPct) return 'uyari'
  return 'normal'
}

export interface OtdOrder {
  dueDate: string // yyyy-aa-gg
  deliveredAt?: string // yyyy-aa-gg
  isOpen: boolean // teslim edilmemiş ve iptal değil
}

/**
 * Zamanında teslim = termininde/önce teslim edilen ÷ (dönemde teslim edilen + açık kalan gecikmiş).
 * Örnek: 89 ÷ 110 = %80,9
 */
export function computeOtd(orders: readonly OtdOrder[], from: string, to: string): KpiValue {
  let onTime = 0
  let total = 0
  for (const order of orders) {
    if (order.deliveredAt) {
      if (order.deliveredAt < from || order.deliveredAt > to) continue
      total += 1
      if (order.deliveredAt <= order.dueDate) onTime += 1
    } else if (order.isOpen && order.dueDate >= from && order.dueDate < to) {
      total += 1 // açık kalan gecikmiş sipariş: paydaya dahil, zamanında sayılmaz
    }
  }
  if (total === 0) return 'hesaplanamaz'
  return roundTo((onTime / total) * 100, 1)
}

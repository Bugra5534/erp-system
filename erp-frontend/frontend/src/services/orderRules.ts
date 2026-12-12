// Sipariş kuralları V (Termin) · M (Malzeme) · C (Kapasite) — spec §3.7, §4.2, §4.5.
// Saf fonksiyonlar: kural sonucunu ve ekranda gösterilen gerekçe metnini üretir.
// Kullananlar:
//   - mock sunucu (mockOrderBackend.ts): sipariş girişi, ön kontrol, BEKLEMEDE yeniden kontrolü
//   - orderService.ts API dalı: sunucu yalnızca bayrak döndürdüğünde gerekçeyi bayraktan türetmek
// Hesabın kendisi (yük, serbest stok) sunucuya aittir; burada yalnızca sonuç yorumlanır.
import {
  BLOCKING_ORDER_FLAGS,
  ORDER_FLAG_ORDER,
  type CapacityStatus,
  type KpiValue,
  type Order,
  type OrderCapacityCheck,
  type OrderEvaluation,
  type OrderFlag,
  type OrderMaterialCheck,
  type OrderRuleCheck,
  type ThresholdParams,
} from '../types/erp'
import { formatDate, formatDecimal, formatPercent, formatQuantityWithUnit } from '../utils/format'
import { DEFAULT_THRESHOLDS, capacityStatusOf } from './domainRules'

type CapacityThresholds = Pick<ThresholdParams, 'capacityWarnPct' | 'capacityCriticalPct'>

function loadText(value: KpiValue): string {
  return value === 'hesaplanamaz' ? 'hesaplanamaz' : formatPercent(value)
}

// ---- V: Termin ----

export interface DueDateInput {
  dueDate: string // yyyy-aa-gg
  week: number
  weekStart?: string
  weekEnd?: string
}

/**
 * V Termin [Karar 12.12.2026]: teslim tarihi planlı haftanın ilk gününden önceyse sipariş zamanında
 * yetişemez → bayrak (KARAR_BEKLIYOR). Hafta içindeyse uyarı (onayı engellemez).
 * Geçmiş teslim tarihi ayrıca alan doğrulamasıyla reddedilir (spec §4.3).
 */
export function checkDueDate({ dueDate, week, weekStart, weekEnd }: DueDateInput): OrderRuleCheck {
  if (!weekStart || !weekEnd) {
    return { rule: 'V', outcome: 'bilinmiyor', summary: `${week}. haftanın tarihleri bilinmiyor; termin kontrolü kayıtta yapılır.` }
  }
  const range = `${formatDate(weekStart)}–${formatDate(weekEnd)}`
  if (dueDate < weekStart) {
    return {
      rule: 'V',
      outcome: 'basarisiz',
      summary: `Teslim tarihi ${formatDate(dueDate)}, planlı ${week}. haftanın başlangıcından (${formatDate(weekStart)}) önce.`,
    }
  }
  if (dueDate < weekEnd) {
    return {
      rule: 'V',
      outcome: 'uyari',
      summary: `Teslim tarihi ${formatDate(dueDate)} planlı ${week}. haftanın (${range}) içinde; üretim hafta sonuna kalırsa gecikebilir.`,
    }
  }
  return {
    rule: 'V',
    outcome: 'gecti',
    summary: `Teslim tarihi ${formatDate(dueDate)}, planlı ${week}. hafta (${range}) bittikten sonra.`,
  }
}

// ---- M: Malzeme ----

function materialLine(m: OrderMaterialCheck): string {
  return `${m.materialCode} ${m.materialName}: gereken ${formatQuantityWithUnit(m.requiredQty, m.unit)}, serbest stok ${formatQuantityWithUnit(m.freeQty, m.unit)}`
}

/** M Malzeme: ürün ağacındaki herhangi bir malzemenin serbest stoğu yetmezse bayrak. */
export function checkMaterials(materials: readonly OrderMaterialCheck[]): OrderRuleCheck {
  if (materials.length === 0) {
    return { rule: 'M', outcome: 'gecti', summary: 'Ürün ağacında malzeme tanımlı değil; malzeme kontrolü gerekmiyor.' }
  }
  const short = materials.filter((m) => m.short)
  if (short.length > 0) {
    const more = short.length > 1 ? ` (+${short.length - 1} malzeme daha)` : ''
    return { rule: 'M', outcome: 'basarisiz', summary: `${materialLine(short[0])}${more}.` }
  }
  const low = materials.filter((m) => m.reachesRop)
  if (low.length > 0) {
    return {
      rule: 'M',
      outcome: 'uyari',
      summary: `Malzeme yeterli; ${low.map((m) => m.materialCode).join(', ')} bakiyesi ROP seviyesine veya altına iner (düşük stok uyarısı).`,
    }
  }
  return { rule: 'M', outcome: 'gecti', summary: `${materials.length} malzemenin tümü serbest stokta yeterli.` }
}

// ---- C: Kapasite ----

export function capacityStatusFor(load: KpiValue, thresholds: CapacityThresholds): CapacityStatus | 'hesaplanamaz' {
  return load === 'hesaplanamaz' ? 'hesaplanamaz' : capacityStatusOf(load, thresholds)
}

/** C Kapasite: yük > %100 bayrak (KARAR_BEKLIYOR); %85–100 Yük Uyarısı, onayı engellemez. */
export function checkCapacity(capacity: OrderCapacityCheck | null): OrderRuleCheck {
  if (!capacity) {
    return { rule: 'C', outcome: 'bilinmiyor', summary: 'Makine-hafta yükü bilinmiyor; kapasite kontrolü kayıtta yapılır.' }
  }
  const { machineCode, week, baseLoadPct, newLoadPct, availableHours, baseRequiredHours, addedHours, status } = capacity
  if (status === 'hesaplanamaz') {
    return {
      rule: 'C',
      outcome: 'basarisiz',
      summary: `${machineCode} ${week}. haftada kullanılabilir saat yok; yük hesaplanamaz.`,
    }
  }
  const hours = `${formatDecimal(baseRequiredHours + addedHours)} / ${formatDecimal(availableHours)} saat`
  const summary = `${machineCode} ${week}. hafta yükü ${loadText(baseLoadPct)} → ${loadText(newLoadPct)} (${hours}).`
  if (status === 'asiri_yuk') return { rule: 'C', outcome: 'basarisiz', summary }
  if (status === 'yuk_uyarisi') return { rule: 'C', outcome: 'uyari', summary }
  return { rule: 'C', outcome: 'gecti', summary }
}

// ---- Değerlendirme ----

export interface EvaluationInput extends DueDateInput {
  materials: OrderMaterialCheck[]
  capacity: OrderCapacityCheck | null
  /** false: M ve C sonucu bilinmiyor (ön kontrol uç noktası yok). */
  complete?: boolean
}

/** Üç kuralın sonucu + bayraklar + açılış durumu (hiç bayrak yoksa ONAYLANDI). */
export function buildEvaluation(input: EvaluationInput): OrderEvaluation {
  const V = checkDueDate(input)
  const M = input.complete === false ? unknownCheck('M') : checkMaterials(input.materials)
  const C = input.complete === false && !input.capacity ? unknownCheck('C') : checkCapacity(input.capacity)
  const flags: Order['flags'] = {
    dueDateRisk: V.outcome === 'basarisiz',
    materialShort: M.outcome === 'basarisiz',
    overload: C.outcome === 'basarisiz',
    capacityWarning: C.outcome === 'uyari',
    qualityFlag: false,
  }
  return {
    checks: { V, M, C },
    flags,
    resultingStatus: hasBlockingFlag(flags) ? 'KARAR_BEKLIYOR' : 'ONAYLANDI',
    materials: input.materials,
    capacity: input.capacity,
    weekStart: input.weekStart,
    weekEnd: input.weekEnd,
    complete: input.complete !== false,
  }
}

function unknownCheck(rule: 'M' | 'C'): OrderRuleCheck {
  return {
    rule,
    outcome: 'bilinmiyor',
    summary:
      rule === 'M'
        ? 'Malzeme kontrolü kayıt sırasında sunucuda yapılır.'
        : 'Kapasite kontrolü kayıt sırasında sunucuda yapılır.',
  }
}

/**
 * Sunucu yalnızca bayrak döndürdüğünde (API) gerekçe bayraklardan ve bilinen güncel yükten türetilir.
 * `capacity` verilirse C satırında güncel makine-hafta yükü gösterilir.
 */
export function evaluationFromFlags(
  order: Pick<Order, 'flags' | 'dueDate' | 'week' | 'machineCode'>,
  week: { start?: string; end?: string },
  currentLoad?: { loadPct: KpiValue; availableHours: number; requiredHours: number },
  thresholds: CapacityThresholds = DEFAULT_THRESHOLDS,
): OrderEvaluation {
  const V = order.flags.dueDateRisk
    ? { ...checkDueDate({ dueDate: order.dueDate, week: order.week, weekStart: week.start, weekEnd: week.end }), outcome: 'basarisiz' as const }
    : checkDueDate({ dueDate: order.dueDate, week: order.week, weekStart: week.start, weekEnd: week.end })
  const M: OrderRuleCheck = order.flags.materialShort
    ? { rule: 'M', outcome: 'basarisiz', summary: 'Sunucu kontrolünde en az bir malzemenin serbest stoğu yetersiz.' }
    : { rule: 'M', outcome: 'gecti', summary: 'Sunucu kontrolünde malzemeler yeterli.' }
  const loadSummary = currentLoad
    ? `${order.machineCode} ${order.week}. hafta güncel yükü ${loadText(currentLoad.loadPct)} (${formatDecimal(currentLoad.requiredHours)} / ${formatDecimal(currentLoad.availableHours)} saat).`
    : `${order.machineCode} ${order.week}. hafta yükü bilinmiyor.`
  const currentStatus = currentLoad ? capacityStatusFor(currentLoad.loadPct, thresholds) : null
  const C: OrderRuleCheck =
    order.flags.overload || currentStatus === 'asiri_yuk'
      ? { rule: 'C', outcome: 'basarisiz', summary: loadSummary }
      : order.flags.capacityWarning || currentStatus === 'yuk_uyarisi'
        ? { rule: 'C', outcome: 'uyari', summary: loadSummary }
        : { rule: 'C', outcome: currentLoad ? 'gecti' : 'bilinmiyor', summary: loadSummary }
  return {
    checks: { V, M, C },
    flags: { ...order.flags },
    resultingStatus: hasBlockingFlag(order.flags) ? 'KARAR_BEKLIYOR' : 'ONAYLANDI',
    materials: [],
    capacity: null,
    weekStart: week.start,
    weekEnd: week.end,
    complete: false,
  }
}

// ---- Bayrak yardımcıları ----

export function hasBlockingFlag(flags: Order['flags']): boolean {
  return BLOCKING_ORDER_FLAGS.some((flag) => flags[flag])
}

/** Siparişte açık bayraklar, gösterim sırasıyla (V → M → C → Kalite). */
export function activeFlags(flags: Order['flags']): OrderFlag[] {
  return ORDER_FLAG_ORDER.filter((flag) => flags[flag])
}

/** Karar önceliği için engelleyici bayrak + Kalite İşareti sayısı (Yük Uyarısı sayılmaz). */
export function flagCount(flags: Order['flags']): number {
  return BLOCKING_ORDER_FLAGS.filter((flag) => flags[flag]).length + (flags.qualityFlag ? 1 : 0)
}

export const NO_ORDER_FLAGS: Order['flags'] = {
  dueDateRisk: false,
  materialShort: false,
  capacityWarning: false,
  overload: false,
  qualityFlag: false,
}

// Biçim kuralları: docs/erp-spec.md §3 "Ortak UI kuralları".
// Ondalık virgül, binlik ayırıcı nokta, tarih gg.aa.yyyy (tr-TR).
// - Yüzdeler 1 ondalık (%72,3)
// - ROP ve stok devir hızı 2 ondalık (60,82)
// - Adetler tam sayı; ondalıklı birimlerde (kg, m…) en fazla 2 ondalık

import { NOT_CALCULABLE_LABEL, type KpiValue } from '../types/erp'

// ---- Tarih ----

const dateFormatter = new Intl.DateTimeFormat('tr-TR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const dateTimeFormatter = new Intl.DateTimeFormat('tr-TR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

/** "2026-12-12" yerel tarih olarak, diğer ISO dizeleri Date olarak çözülür. */
export function parseIso(iso: string): Date {
  const match = DATE_ONLY.exec(iso)
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Date(iso)
}

/** Date → "yyyy-aa-gg" (yerel saat). `<input type="date">` değerleri için. */
export function toIsoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Bugünün tarihi "yyyy-aa-gg" (yerel saat). */
export function todayIso(): string {
  return toIsoDate(new Date())
}

/** gg.aa.yyyy */
export function formatDate(iso: string): string {
  return dateFormatter.format(parseIso(iso))
}

/** gg.aa.yyyy ss:dd */
export function formatDateTime(iso: string): string {
  return dateTimeFormatter.format(parseIso(iso))
}

// ---- Sayı ----

const integerFormatter = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })
const fixed2Formatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const upTo2Formatter = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 })
const percentFormatter = new Intl.NumberFormat('tr-TR', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

/** Adetler: tam sayı (9.670). */
export function formatInteger(value: number): string {
  return integerFormatter.format(value)
}

/** Tam 2 ondalık (60,82). */
export function formatFixed2(value: number): string {
  return fixed2Formatter.format(value)
}

/** ROP: her zaman 2 ondalık (spec §3.3, R2). */
export function formatRop(value: number): string {
  return formatFixed2(value)
}

/** En fazla 2 ondalık (18,5 · 141,7). */
export function formatDecimal(value: number): string {
  return upTo2Formatter.format(value)
}

const thresholdFormatter = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 })

/** Eşik yüzdesi: tam sayıysa ondalıksız (85 → "%85"), değilse 1 ondalık (87.5 → "%87,5"). */
export function formatThresholdPct(pct: number): string {
  return `%${thresholdFormatter.format(pct)}`
}

/** Yüzde değeri (ör. 72.3) → "%72,3". */
export function formatPercent(pct: number): string {
  return percentFormatter.format(pct / 100)
}

const minutesFormatter = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 })

/** Dakika süreleri: en fazla 1 ondalık (15.337,8). */
export function formatMinutes(value: number): string {
  return minutesFormatter.format(value)
}

const cycleTimeFormatter = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 })

/** İdeal çevrim süresi (dk/adet): en fazla 3 ondalık (1,393; spec §4.1). */
export function formatCycleTime(value: number): string {
  return cycleTimeFormatter.format(value)
}

/**
 * KPI değeri (spec §3 biçim kuralları): yüzde 1 ondalık "%72,3", stok devir hızı 2 ondalık
 * "2,13 kez". Eksik veride "Hesaplanamaz" (R18); ekran ve CSV aynı metni kullanır.
 */
export function formatKpiValue(value: KpiValue, unit: '%' | 'kez'): string {
  if (value === 'hesaplanamaz') return NOT_CALCULABLE_LABEL
  return unit === '%' ? formatPercent(value) : `${formatFixed2(value)} kez`
}

// ---- Miktar + birim ----

/** Tam sayı olarak sayılan birimler. API birim listesi netleşince genişletilir (spec §6.7). */
const COUNT_UNITS = new Set(['adet'])

export function isCountUnit(unit: string): boolean {
  return COUNT_UNITS.has(unit.toLocaleLowerCase('tr-TR'))
}

/** Adet birimlerinde tam sayı, diğer birimlerde en fazla 2 ondalık. */
export function formatQuantity(value: number, unit: string): string {
  return isCountUnit(unit) ? formatInteger(value) : formatDecimal(value)
}

/** "48 adet" · "18,5 kg" */
export function formatQuantityWithUnit(value: number, unit: string): string {
  return `${formatQuantity(value, unit)} ${unit}`
}

/** Stok hareketinin yönüyle: "+25 adet" · "−12,5 kg" (eksi işareti U+2212). */
export function formatSignedQuantity(value: number, unit: string, direction: 1 | -1): string {
  return `${direction === 1 ? '+' : '−'}${formatQuantityWithUnit(value, unit)}`
}

// ---- Giriş ayrıştırma ----

const DECIMAL_INPUT = /^\d+(?:[.,]\d{1,2})?$/

/**
 * Formdaki sayı metnini çözer: "12,5" ve "12.5" kabul edilir, en fazla 2 ondalık.
 * Geçersizse `null`.
 */
export function parseDecimalInput(text: string): number | null {
  const trimmed = text.trim()
  if (!DECIMAL_INPUT.test(trimmed)) return null
  return Number(trimmed.replace(',', '.'))
}

const INTEGER_INPUT = /^\d+$/

/** Adet alanları: yalnızca rakam (tam sayı ≥ 0). Geçersizse `null`. */
export function parseIntegerInput(text: string): number | null {
  const trimmed = text.trim()
  if (!INTEGER_INPUT.test(trimmed)) return null
  return Number(trimmed)
}

/**
 * Ana veri formlarındaki sayı metni: "1,393" ve "1.393" kabul edilir (binlik ayırıcı yok),
 * en fazla `maxFractionDigits` ondalık. 0 verilirse yalnızca tam sayı. Geçersizse `null`.
 */
export function parseNumberInput(text: string, maxFractionDigits = 2): number | null {
  const trimmed = text.trim()
  const pattern =
    maxFractionDigits > 0 ? new RegExp(`^\\d+(?:[.,]\\d{1,${maxFractionDigits}})?$`) : /^\d+$/
  if (!pattern.test(trimmed)) return null
  return Number(trimmed.replace(',', '.'))
}

/** Kayıtlı sayıyı düzenleme alanına yazar: 7.71 → "7,71"; tanımsız → "". */
export function toNumberInput(value: number | undefined | null): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return ''
  return String(value).replace('.', ',')
}

/** Hizmet düzeyi: 0.95 → "%95" · 0.975 → "%97,5" */
export function formatServiceLevel(value: number): string {
  return `%${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(value * 100)}`
}

const processTimeFormatter = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 4 })

/** Planlanmış işlem süresi (saat/adet): en fazla 4 ondalık (0,0257). */
export function formatProcessTime(value: number): string {
  return processTimeFormatter.format(value)
}

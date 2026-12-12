// Biçim kuralları: docs/erp-spec.md §3 "Ortak UI kuralları".
// Ondalık virgül, binlik ayırıcı nokta, tarih gg.aa.yyyy (tr-TR).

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
function parseIso(iso: string): Date {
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

/** gg.aa.yyyy */
export function formatDate(iso: string): string {
  return dateFormatter.format(parseIso(iso))
}

/** gg.aa.yyyy ss:dd */
export function formatDateTime(iso: string): string {
  return dateTimeFormatter.format(parseIso(iso))
}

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

/** ROP ve stok devir hızı: tam 2 ondalık (60,82). */
export function formatFixed2(value: number): string {
  return fixed2Formatter.format(value)
}

/** Ondalıklı birimler (kg, m…): en fazla 2 ondalık. */
export function formatQuantity(value: number): string {
  return upTo2Formatter.format(value)
}

/** Yüzde değeri (ör. 72.3) → "%72,3". */
export function formatPercent(pct: number): string {
  return percentFormatter.format(pct / 100)
}

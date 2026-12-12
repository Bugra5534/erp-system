// CSV dışa aktarma (R12): değerler ekrandaki biçimle birebir aynı yazılır.
// Ayırıcı ";" — tr-TR Excel ondalık virgül kullandığı için liste ayırıcısı noktalı virgüldür
// (spec §3.13 ";" veya "," kabul eder). UTF-8 BOM, Türkçe karakterlerin Excel'de doğru açılmasını sağlar.

export interface CsvColumn<T> {
  header: string
  /** Hücre değeri; ekrandaki biçimlendirilmiş metinle aynı olmalıdır. */
  value: (row: T) => string
}

const SEPARATOR = ';'

function escapeCell(value: string): string {
  if (/[";\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

export function toCsv<T>(columns: readonly CsvColumn<T>[], rows: readonly T[]): string {
  const lines = [
    columns.map((column) => escapeCell(column.header)).join(SEPARATOR),
    ...rows.map((row) => columns.map((column) => escapeCell(column.value(row))).join(SEPARATOR)),
  ]
  return lines.join('\r\n')
}

/** "stok-bakiyeleri" → "stok-bakiyeleri-2026-12-12.csv" */
export function csvFileName(base: string, date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${base}-${y}-${m}-${d}.csv`
}

export function downloadCsv<T>(
  fileBase: string,
  columns: readonly CsvColumn<T>[],
  rows: readonly T[],
): void {
  const blob = new Blob(['﻿', toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = csvFileName(fileBase)
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Bazı tarayıcılar indirmeyi tıklamadan sonra başlatır; URL'yi hemen iptal etme.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

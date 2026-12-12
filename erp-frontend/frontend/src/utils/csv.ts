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

/** Metni CSV dosyası olarak indirir (UTF-8 BOM ile; sunucudan gelen CSV ve şablonlar için). */
export function downloadCsvText(fileName: string, text: string): void {
  const blob = new Blob([text.startsWith('﻿') ? '' : '﻿', text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ---- İçe aktarma: ayrıştırma (spec §3.13, I3) ----

export interface ParsedCsvRecord {
  /** Kaydın dosyadaki başlangıç satırı (1 = başlık satırı). */
  line: number
  cells: string[]
}

export interface ParsedCsv {
  separator: ';' | ','
  headers: string[]
  records: ParsedCsvRecord[]
}

/** Başlık satırında tırnak dışındaki ";" ve "," sayısına göre ayırıcıyı seçer (spec §3.13: ikisi de kabul). */
function detectSeparator(text: string): ';' | ',' {
  let semicolons = 0
  let commas = 0
  let quoted = false
  for (const char of text) {
    if (char === '"') quoted = !quoted
    else if (!quoted && (char === '\n' || char === '\r')) break
    else if (!quoted && char === ';') semicolons += 1
    else if (!quoted && char === ',') commas += 1
  }
  return semicolons >= commas ? ';' : ','
}

/**
 * RFC 4180 uyumlu ayrıştırma: tırnaklı alanlar, kaçışlı tırnak ("") ve alan içi satır sonu desteklenir.
 * UTF-8 BOM atılır; tamamen boş satırlar kayıt sayılmaz ama satır numaraları dosyadakiyle aynı kalır.
 */
export function parseCsv(input: string): ParsedCsv {
  const text = input.replace(/^\uFEFF/, '')
  const separator = detectSeparator(text)
  const rows: ParsedCsvRecord[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let recordLine = 1

  const endRecord = () => {
    cells.push(cell)
    if (cells.some((value) => value.trim() !== '')) rows.push({ line: recordLine, cells: cells.map((value) => value.trim()) })
    cells = []
    cell = ''
  }

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (char === '"') {
        quoted = false
      } else {
        if (char === '\n') line += 1
        cell += char
      }
      continue
    }
    if (char === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (char === separator) {
      cells.push(cell)
      cell = ''
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      endRecord()
      line += 1
      recordLine = line
    } else {
      cell += char
    }
  }
  if (cell !== '' || cells.length > 0) endRecord()

  const [header, ...records] = rows
  return { separator, headers: header?.cells ?? [], records }
}

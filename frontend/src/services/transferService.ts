// Veri aktarımı servisi (spec §3.13 CSV İçe Aktarma · §3.14 Rapor Dışa Aktarma).
//   İçe aktarma: dosya istemcide satır satır ayrıştırılır ve doğrulanır (önizleme); kayıtta sunucu
//   aynı kuralları yeniden uygular (R8). Kayıt tek işlemdir: bir satır reddedilirse hiçbir şey yazılmaz.
//     VITE_USE_MOCK=true  → mock depo; satırlar ana veri / stok mock uçlarından geçer, revizyon artar,
//                            denetim kaydına "İçe Aktarma" düşer ve oturum boyunca geri alınabilir (H6).
//     VITE_USE_MOCK=false → POST /api/import { type, file_name, rows } · POST /api/import/{id}/undo
//   Dışa aktarma: GET /api/export?table=&from=&to= (CSV metni). Uç nokta yoksa ekran tablolarıyla aynı
//   sütun ve biçimle istemcide üretilir (R12: değerler ekrandakiyle %100 aynı).
// CSV şablonları API sözleşmesinde kesinleşecek (spec §6 madde 6); sütunlar sabittir.
import { API_BASE_URL, USE_MOCK } from '../config'
import { mockDb, type MockDbState } from '../data/mockDb'
import {
  IMPORT_TARGET_LABELS,
  type ImportFieldErrorList,
  type ImportRecord,
  type ImportResult,
  type ImportTarget,
  type ItemInput,
  type MachineInput,
  type StockTxKind,
} from '../types/erp'
import { downloadCsvText, parseCsv, type ParsedCsv } from '../utils/csv'
import { formatDecimal, formatServiceLevel, isCountUnit, todayIso } from '../utils/format'
import { currentThresholds } from './adminService'
import { ApiRequestError, apiGetList, apiPost, errorMessage, isMissingEndpoint } from './apiClient'
import { bumpRevision } from './dataRevision'
import { roundTo, zForServiceLevel } from './domainRules'
import { listMachineMasterRows, listShiftCalendar, MASTER_LIMITS } from './masterDataService'
import {
  applyCreateItem,
  applyCreateMachine,
  applyCreateShiftEntries,
  applyDeleteItem,
  applyDeleteMachine,
  applyDeleteShiftEntry,
} from './mockMasterDataBackend'
import { recheckOnHoldOrders } from './mockOrderBackend'
import { applyStockTx } from './mockStockBackend'
import { getSessionActor } from './sessionActor'
import { listItems, listStockBalances } from './stockService'

const MOCK_LATENCY_MS = 400

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ============================================================================
// Şablonlar
// ============================================================================

/** Dosya sınırları (H11): 1 MB, 5.000 veri satırı; 1.000 satır ≤ 30 s hedefi (R11). */
export const IMPORT_LIMITS = { maxBytes: 1024 * 1024, maxRows: 5000 } as const

export interface ImportColumn {
  key: string
  header: string
  required: boolean
  /** Biçim ve kural özeti; şablon açıklamasında ve hata mesajlarında kullanılır. */
  hint: string
}

export interface ImportTargetDef {
  target: ImportTarget
  label: string
  description: string
  /** Denetim kaydındaki varlık adı. */
  entity: string
  columns: readonly ImportColumn[]
  /** Şablondaki örnek satırlar (sütun sırasıyla). */
  exampleRows: readonly (readonly string[])[]
}

export const IMPORT_TARGETS: readonly ImportTargetDef[] = [
  {
    target: 'kalemler',
    label: IMPORT_TARGET_LABELS.kalemler,
    description: 'Yeni hammadde kalemleri. Mamuller ürün ağacıyla birlikte Kalemler ekranından tanımlanır.',
    entity: 'Kalem',
    columns: [
      { key: 'itemCode', header: 'Kalem Kodu', required: true, hint: 'Benzersiz; büyük harf, rakam, - ve _ (ör. ITM011)' },
      { key: 'name', header: 'Kalem Adı', required: true, hint: 'En fazla 120 karakter' },
      { key: 'unit', header: 'Birim', required: true, hint: 'adet, kg, m, m², lt' },
      { key: 'openingBalance', header: 'Açılış Bakiyesi', required: true, hint: '≥ 0; adet biriminde tam sayı' },
      { key: 'avgDailyDemand', header: 'Günlük Ortalama Talep', required: true, hint: '≥ 0, birim/gün' },
      { key: 'demandStdDev', header: 'Talep Standart Sapması', required: true, hint: '≥ 0 (σd)' },
      { key: 'leadTimeDays', header: 'Tedarik Süresi (gün)', required: true, hint: '> 0' },
      { key: 'serviceLevel', header: 'Hizmet Düzeyi (%)', required: false, hint: '90, 95, 97,5 veya 99; boşsa varsayılan' },
      { key: 'unitCost', header: 'Birim Değer (TL)', required: false, hint: '≥ 0; stok devir hızı için' },
    ],
    exampleRows: [
      ['ITM011', 'Paslanmaz Sac 1,5 mm', 'adet', '120', '4,5', '1,2', '9', '95', '2.150'],
      ['ITM012', 'Epoksi Astar', 'kg', '35,5', '1,8', '0,4', '6', '', '410'],
    ],
  },
  {
    target: 'makineler',
    label: IMPORT_TARGET_LABELS.makineler,
    description: 'Yeni makineler. Her makine için takvimdeki haftalara varsayılan planlı saatle kayıt açılır.',
    entity: 'Makine',
    columns: [
      { key: 'machineCode', header: 'Makine Kodu', required: true, hint: 'Benzersiz; harfle başlar (ör. M6)' },
      { key: 'name', header: 'Makine Adı', required: true, hint: 'En fazla 120 karakter' },
      { key: 'idealCycleTimeMin', header: 'İdeal Çevrim Süresi (dk/adet)', required: true, hint: '> 0' },
      { key: 'processTimeHoursPerUnit', header: 'Planlanmış İşlem Süresi (saat/adet)', required: true, hint: '> 0' },
      { key: 'defaultWeeklyHours', header: 'Haftalık Planlı Saat', required: false, hint: '0–168; boşsa 80' },
    ],
    exampleRows: [
      ['M6', 'Lazer Markalama', '0,45', '0,009', '80'],
      ['M7', 'Paketleme Hattı', '0,3', '0,006', ''],
    ],
  },
  {
    target: 'vardiya_takvimi',
    label: IMPORT_TARGET_LABELS.vardiya_takvimi,
    description: 'Makine × hafta planlı saat ve planlı duruş. Mevcut makine-hafta kayıtları değiştirilmez.',
    entity: 'Vardiya Takvimi',
    columns: [
      { key: 'machineCode', header: 'Makine Kodu', required: true, hint: 'Tanımlı makine (ör. M1)' },
      { key: 'week', header: 'Hafta', required: true, hint: `1–${MASTER_LIMITS.maxWeek} tam sayı` },
      { key: 'plannedHours', header: 'Planlı Saat', required: true, hint: '0–168 (ör. 5 gün × 2 vardiya × 8 = 80)' },
      { key: 'plannedDowntimeHours', header: 'Planlı Duruş (saat)', required: true, hint: '≥ 0 ve ≤ planlı saat' },
    ],
    exampleRows: [
      ['M1', '7', '80', '4'],
      ['M2', '7', '80', '6'],
    ],
  },
  {
    target: 'stok_hareketleri',
    label: IMPORT_TARGET_LABELS.stok_hareketleri,
    description: 'Hammadde ve mamul için Giriş / Çıkış hareketleri. Mamul girişi ve teslim sipariş bağlantısı gerektirdiği için ekrandan girilir.',
    entity: 'Stok İşlemi',
    columns: [
      { key: 'date', header: 'Tarih', required: true, hint: 'gg.aa.yyyy; gelecekte olamaz' },
      { key: 'itemCode', header: 'Kalem Kodu', required: true, hint: 'Tanımlı ve aktif kalem' },
      { key: 'kind', header: 'İşlem Türü', required: true, hint: 'Giriş veya Çıkış' },
      { key: 'qty', header: 'Miktar', required: true, hint: '> 0; adet biriminde tam sayı; çıkış bakiyeyi aşamaz' },
    ],
    exampleRows: [
      ['10.12.2026', 'ITM003', 'Giriş', '200'],
      ['11.12.2026', 'ITM004', 'Çıkış', '2,5'],
    ],
  },
]

export function importTargetDef(target: ImportTarget): ImportTargetDef {
  const def = IMPORT_TARGETS.find((candidate) => candidate.target === target)
  if (!def) throw new Error(`Bilinmeyen içe aktarma hedefi: ${target}`)
  return def
}

/** Örnek CSV şablonu: başlık satırı + örnek satırlar, ";" ayırıcı, UTF-8 BOM. */
export function downloadImportTemplate(target: ImportTarget): void {
  const def = importTargetDef(target)
  const escape = (value: string) => (/[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
  const lines = [def.columns.map((c) => escape(c.header)), ...def.exampleRows.map((row) => row.map(escape))]
  downloadCsvText(`sablon-${target.replace('_', '-')}.csv`, lines.map((cells) => cells.join(';')).join('\r\n'))
}

// ============================================================================
// Doğrulama
// ============================================================================

/** Ayrıştırılmış değer: "1.234,5" → 1234.5 · "7,71" → 7.71 · "7.5" → 7.5 (ondalık virgül esastır, spec §3). */
export function parseCsvNumber(text: string): number | null {
  let value = text.trim().replace(/\s/g, '')
  if (!value) return null
  if (value.includes(',')) value = value.replace(/\./g, '').replace(',', '.')
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(value)) value = value.replace(/\./g, '')
  if (!/^-?\d+(\.\d+)?$/.test(value)) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** "gg.aa.yyyy" (veya ISO "yyyy-aa-gg") → "yyyy-aa-gg"; geçersiz tarihte null. */
export function parseCsvDate(text: string): string | null {
  const value = text.trim()
  const tr = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(value)
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  const parts = tr ? [tr[3], tr[2], tr[1]] : iso ? [iso[1], iso[2], iso[3]] : null
  if (!parts) return null
  const [y, m, d] = parts.map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  return date.toISOString().slice(0, 10)
}

const KIND_FROM_TEXT: Record<string, Extract<StockTxKind, 'giris' | 'cikis'>> = {
  giriş: 'giris',
  giris: 'giris',
  cikis: 'cikis',
  çıkış: 'cikis',
  çikiş: 'cikis',
}

const SERVICE_LEVELS = [0.9, 0.95, 0.975, 0.99]
const ITEM_UNIT_LIST = ['adet', 'kg', 'm', 'm²', 'lt']

/** Doğrulama için mevcut kayıtlar (servislerden okunur; sunucu kayıtta yeniden denetler). */
export interface ImportContext {
  items: ReadonlyMap<string, { unit: string; balance: number; active: boolean }>
  machines: ReadonlySet<string>
  calendarKeys: ReadonlySet<string>
}

export async function loadImportContext(target: ImportTarget): Promise<ImportContext> {
  const needsItems = target === 'kalemler' || target === 'stok_hareketleri'
  const needsMachines = target === 'makineler' || target === 'vardiya_takvimi'
  const [items, balances, machines, calendar] = await Promise.all([
    needsItems ? listItems() : Promise.resolve([]),
    target === 'stok_hareketleri' ? listStockBalances() : Promise.resolve([]),
    needsMachines ? listMachineMasterRows() : Promise.resolve([]),
    target === 'vardiya_takvimi' ? listShiftCalendar() : Promise.resolve([]),
  ])
  const balanceByCode = new Map(balances.map((b) => [b.itemCode, b.balance]))
  return {
    items: new Map(items.map((item) => [item.itemCode, { unit: item.unit, balance: balanceByCode.get(item.itemCode) ?? 0, active: item.active !== false }])),
    machines: new Set(machines.map((m) => m.machineCode)),
    calendarKeys: new Set(calendar.map((e) => `${e.machineCode}#${e.week}`)),
  }
}

export interface ImportRowPreview {
  /** Dosyadaki satır numarası (1 = başlık). */
  row: number
  values: Record<string, string>
  errors: ImportFieldErrorList
}

export interface ImportPreviewResult {
  target: ImportTarget
  fileName: string
  separator: ';' | ','
  headers: string[]
  /** Dosya düzeyindeki hatalar (biçim, başlık, boyut): varsa hiçbir satır içe aktarılamaz. */
  fileErrors: string[]
  rows: ImportRowPreview[]
  totalRows: number
  validRows: number
}

interface FileState {
  keys: Set<string>
  balances: Map<string, number>
}

type RowCheck = (values: Record<string, string>, ctx: ImportContext, state: FileState) => ImportFieldErrorList

function requireNumber(
  errors: ImportFieldErrorList,
  values: Record<string, string>,
  key: string,
  header: string,
  rule: { min?: number; minExclusive?: number; max?: number; integer?: boolean; optional?: boolean },
): number | null {
  const raw = values[key] ?? ''
  if (!raw.trim()) {
    if (!rule.optional) errors.push({ field: header, message: `${header} boş olamaz.` })
    return null
  }
  const value = parseCsvNumber(raw)
  if (value === null) {
    errors.push({ field: header, message: `"${raw}" sayı değil. Ondalık için virgül kullanın (ör. 7,5).` })
    return null
  }
  if (rule.integer && !Number.isInteger(value)) errors.push({ field: header, message: `${header} tam sayı olmalı.` })
  else if (rule.minExclusive !== undefined && value <= rule.minExclusive) {
    errors.push({ field: header, message: `${header} ${formatDecimal(rule.minExclusive)} değerinden büyük olmalı.` })
  } else if (rule.min !== undefined && value < rule.min) {
    errors.push({ field: header, message: `${header} en az ${formatDecimal(rule.min)} olmalı.` })
  } else if (rule.max !== undefined && value > rule.max) {
    errors.push({ field: header, message: `${header} en fazla ${formatDecimal(rule.max)} olabilir.` })
  }
  return value
}

const ROW_CHECKS: Record<ImportTarget, RowCheck> = {
  kalemler(values, ctx, state) {
    const errors: ImportFieldErrorList = []
    const code = (values.itemCode ?? '').trim().toUpperCase()
    if (!code) errors.push({ field: 'Kalem Kodu', message: 'Kalem kodu boş olamaz.' })
    else if (!MASTER_LIMITS.itemCode.test(code)) errors.push({ field: 'Kalem Kodu', message: `"${code}" geçersiz; 2–20 karakter, büyük harf, rakam, - ve _ kullanın.` })
    else if (ctx.items.has(code)) errors.push({ field: 'Kalem Kodu', message: `${code} zaten tanımlı. Mevcut kalemi Kalemler ekranından düzenleyin.` })
    else if (state.keys.has(code)) errors.push({ field: 'Kalem Kodu', message: `${code} dosyada birden fazla satırda var.` })
    if (code) state.keys.add(code)
    const name = (values.name ?? '').trim()
    if (!name) errors.push({ field: 'Kalem Adı', message: 'Kalem adı boş olamaz.' })
    else if (name.length > MASTER_LIMITS.nameMax) errors.push({ field: 'Kalem Adı', message: `Ad en fazla ${MASTER_LIMITS.nameMax} karakter olabilir.` })
    const unit = (values.unit ?? '').trim().toLocaleLowerCase('tr-TR')
    if (!ITEM_UNIT_LIST.includes(unit)) errors.push({ field: 'Birim', message: `"${values.unit ?? ''}" geçersiz birim; ${ITEM_UNIT_LIST.join(', ')} kullanın.` })
    requireNumber(errors, values, 'openingBalance', 'Açılış Bakiyesi', { min: 0, integer: isCountUnit(unit) })
    requireNumber(errors, values, 'avgDailyDemand', 'Günlük Ortalama Talep', { min: 0 })
    requireNumber(errors, values, 'demandStdDev', 'Talep Standart Sapması', { min: 0 })
    requireNumber(errors, values, 'leadTimeDays', 'Tedarik Süresi (gün)', { minExclusive: 0 })
    const level = requireNumber(errors, values, 'serviceLevel', 'Hizmet Düzeyi (%)', { optional: true })
    if (level !== null && !SERVICE_LEVELS.includes(roundTo(level / 100, 3))) {
      errors.push({ field: 'Hizmet Düzeyi (%)', message: 'Hizmet düzeyi 90, 95, 97,5 veya 99 olmalı.' })
    }
    requireNumber(errors, values, 'unitCost', 'Birim Değer (TL)', { min: 0, optional: true })
    return errors
  },
  makineler(values, ctx, state) {
    const errors: ImportFieldErrorList = []
    const code = (values.machineCode ?? '').trim().toUpperCase()
    if (!code) errors.push({ field: 'Makine Kodu', message: 'Makine kodu boş olamaz.' })
    else if (!MASTER_LIMITS.machineCode.test(code)) errors.push({ field: 'Makine Kodu', message: `"${code}" geçersiz; harfle başlamalı, en fazla 12 karakter.` })
    else if (ctx.machines.has(code)) errors.push({ field: 'Makine Kodu', message: `${code} zaten tanımlı. Mevcut makineyi Makineler ekranından düzenleyin.` })
    else if (state.keys.has(code)) errors.push({ field: 'Makine Kodu', message: `${code} dosyada birden fazla satırda var.` })
    if (code) state.keys.add(code)
    const name = (values.name ?? '').trim()
    if (!name) errors.push({ field: 'Makine Adı', message: 'Makine adı boş olamaz.' })
    else if (name.length > MASTER_LIMITS.nameMax) errors.push({ field: 'Makine Adı', message: `Ad en fazla ${MASTER_LIMITS.nameMax} karakter olabilir.` })
    requireNumber(errors, values, 'idealCycleTimeMin', 'İdeal Çevrim Süresi (dk/adet)', { minExclusive: 0 })
    requireNumber(errors, values, 'processTimeHoursPerUnit', 'Planlanmış İşlem Süresi (saat/adet)', { minExclusive: 0 })
    requireNumber(errors, values, 'defaultWeeklyHours', 'Haftalık Planlı Saat', { minExclusive: 0, max: MASTER_LIMITS.maxWeeklyHours, optional: true })
    return errors
  },
  vardiya_takvimi(values, ctx, state) {
    const errors: ImportFieldErrorList = []
    const code = (values.machineCode ?? '').trim().toUpperCase()
    if (!code) errors.push({ field: 'Makine Kodu', message: 'Makine kodu boş olamaz.' })
    else if (!ctx.machines.has(code)) errors.push({ field: 'Makine Kodu', message: `${code} tanımlı bir makine değil. Önce makineyi tanımlayın.` })
    const week = requireNumber(errors, values, 'week', 'Hafta', { min: 1, max: MASTER_LIMITS.maxWeek, integer: true })
    const planned = requireNumber(errors, values, 'plannedHours', 'Planlı Saat', { min: 0, max: MASTER_LIMITS.maxWeeklyHours })
    const downtime = requireNumber(errors, values, 'plannedDowntimeHours', 'Planlı Duruş (saat)', { min: 0 })
    if (planned !== null && downtime !== null && downtime > planned) {
      errors.push({ field: 'Planlı Duruş (saat)', message: 'Planlı duruş planlı saatten büyük olamaz.' })
    }
    if (code && week !== null) {
      const key = `${code}#${week}`
      if (ctx.calendarKeys.has(key)) errors.push({ field: 'Hafta', message: `${code} için ${week}. hafta zaten tanımlı (makine + hafta benzersiz).` })
      else if (state.keys.has(key)) errors.push({ field: 'Hafta', message: `${code} ${week}. hafta dosyada birden fazla satırda var.` })
      state.keys.add(key)
    }
    return errors
  },
  stok_hareketleri(values, ctx, state) {
    const errors: ImportFieldErrorList = []
    const dateText = values.date ?? ''
    const date = parseCsvDate(dateText)
    if (!dateText.trim()) errors.push({ field: 'Tarih', message: 'Tarih boş olamaz.' })
    else if (!date) errors.push({ field: 'Tarih', message: `"${dateText}" geçersiz tarih; gg.aa.yyyy biçiminde girin.` })
    else if (date > todayIso()) errors.push({ field: 'Tarih', message: 'İşlem tarihi gelecekte olamaz.' })
    const code = (values.itemCode ?? '').trim().toUpperCase()
    const item = ctx.items.get(code)
    if (!code) errors.push({ field: 'Kalem Kodu', message: 'Kalem kodu boş olamaz.' })
    else if (!item) errors.push({ field: 'Kalem Kodu', message: `${code} tanımlı bir kalem değil.` })
    else if (!item.active) errors.push({ field: 'Kalem Kodu', message: `${code} pasif; pasif kaleme stok işlemi girilemez.` })
    const kindText = (values.kind ?? '').trim().toLocaleLowerCase('tr-TR')
    const kind = KIND_FROM_TEXT[kindText]
    if (!kind) errors.push({ field: 'İşlem Türü', message: `"${values.kind ?? ''}" geçersiz; Giriş veya Çıkış yazın.` })
    const qty = requireNumber(errors, values, 'qty', 'Miktar', { minExclusive: 0, integer: item ? isCountUnit(item.unit) : false })
    // Dosya sırasıyla işlenir: çıkış, önceki satırlardan sonraki bakiyeyi aşamaz.
    if (item && kind && qty !== null && errors.length === 0) {
      const current = state.balances.get(code) ?? item.balance
      const next = roundTo(current + (kind === 'giris' ? qty : -qty), 2)
      if (next < 0) {
        errors.push({ field: 'Miktar', message: `Yetersiz bakiye: bu satırdan önce ${formatDecimal(current)} ${item.unit}. Çıkış bakiyeyi aşamaz.` })
      } else {
        state.balances.set(code, next)
      }
    }
    return errors
  },
}

function normalizeHeader(header: string): string {
  return header.trim().toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ')
}

/** Ayrıştırılmış dosyayı şablona göre doğrular. Satır numaraları dosyadakiyle aynıdır. */
export function validateImport(target: ImportTarget, fileName: string, parsed: ParsedCsv, ctx: ImportContext): ImportPreviewResult {
  const def = importTargetDef(target)
  const fileErrors: string[] = []
  const index = new Map(parsed.headers.map((header, i) => [normalizeHeader(header), i]))
  const missing = def.columns.filter((c) => c.required && !index.has(normalizeHeader(c.header)))
  if (parsed.headers.length === 0) fileErrors.push('Dosya boş. Başlık satırı ve en az bir veri satırı olmalı.')
  else if (missing.length > 0) {
    fileErrors.push(`Zorunlu sütun eksik: ${missing.map((c) => c.header).join(', ')}. Örnek şablondaki başlıkları kullanın.`)
  }
  const unknown = parsed.headers.filter((h) => h && !def.columns.some((c) => normalizeHeader(c.header) === normalizeHeader(h)))
  if (parsed.headers.length > 0 && unknown.length > 0 && missing.length > 0) {
    fileErrors.push(`Tanınmayan sütun: ${unknown.join(', ')}. Doğru veri türünü seçtiğinizden emin olun.`)
  }
  if (parsed.records.length === 0 && parsed.headers.length > 0) fileErrors.push('Dosyada veri satırı yok.')
  if (parsed.records.length > IMPORT_LIMITS.maxRows) {
    fileErrors.push(`Dosyada ${parsed.records.length} satır var; tek seferde en fazla ${IMPORT_LIMITS.maxRows} satır içe aktarılabilir.`)
  }

  const state: FileState = { keys: new Set(), balances: new Map() }
  const rows: ImportRowPreview[] =
    fileErrors.length > 0
      ? []
      : parsed.records.map((record) => {
          const values: Record<string, string> = {}
          for (const column of def.columns) {
            const i = index.get(normalizeHeader(column.header))
            values[column.key] = i === undefined ? '' : (record.cells[i] ?? '')
          }
          const errors = record.cells.length > parsed.headers.length
            ? [{ message: `Satırda ${record.cells.length} hücre var, başlıkta ${parsed.headers.length}. Ayırıcıyı veya tırnakları kontrol edin.` }]
            : ROW_CHECKS[target](values, ctx, state)
          return { row: record.line, values, errors }
        })

  return {
    target,
    fileName,
    separator: parsed.separator,
    headers: parsed.headers,
    fileErrors,
    rows,
    totalRows: rows.length,
    validRows: rows.filter((r) => r.errors.length === 0).length,
  }
}

/** Dosya seçildiğinde: boyut/biçim denetimi → okuma → ayrıştırma → satır satır doğrulama. */
export async function previewImportFile(target: ImportTarget, file: File, ctx: ImportContext): Promise<ImportPreviewResult> {
  const base = { target, fileName: file.name, separator: ';' as const, headers: [], rows: [], totalRows: 0, validRows: 0 }
  if (!/\.(csv|txt)$/i.test(file.name)) {
    return { ...base, fileErrors: ['Yalnızca .csv uzantılı dosyalar içe aktarılabilir. Excel dosyasını "CSV UTF-8" olarak kaydedin.'] }
  }
  if (file.size > IMPORT_LIMITS.maxBytes) {
    return { ...base, fileErrors: [`Dosya ${formatDecimal(file.size / 1024 / 1024)} MB; en fazla 1 MB yüklenebilir. Dosyayı bölüp parça parça aktarın.`] }
  }
  const text = await file.text()
  if (text.includes('�')) {
    return { ...base, fileErrors: ['Dosya UTF-8 değil (Türkçe karakterler okunamadı). Excel\'de "CSV UTF-8 (virgülle ayrılmış)" olarak kaydedin.'] }
  }
  return validateImport(target, file.name, parseCsv(text), ctx)
}

// ============================================================================
// Kayıt ve geri alma
// ============================================================================

function num(values: Record<string, string>, key: string): number | undefined {
  return parseCsvNumber(values[key] ?? '') ?? undefined
}

function toItemInput(values: Record<string, string>): ItemInput {
  const level = num(values, 'serviceLevel')
  return {
    itemCode: values.itemCode.trim().toUpperCase(),
    name: values.name.trim(),
    unit: values.unit.trim().toLocaleLowerCase('tr-TR'),
    itemType: 'malzeme',
    openingBalance: num(values, 'openingBalance') ?? 0,
    avgDailyDemand: num(values, 'avgDailyDemand') ?? 0,
    demandStdDev: num(values, 'demandStdDev') ?? 0,
    leadTimeDays: num(values, 'leadTimeDays') ?? 0,
    serviceLevel: level !== undefined ? roundTo(level / 100, 3) : currentThresholds().defaultServiceLevel,
    unitCost: num(values, 'unitCost'),
    active: true,
    bom: [],
  }
}

function toMachineInput(values: Record<string, string>): MachineInput {
  return {
    machineCode: values.machineCode.trim().toUpperCase(),
    name: values.name.trim(),
    idealCycleTimeMin: num(values, 'idealCycleTimeMin') ?? 0,
    processTimeHoursPerUnit: num(values, 'processTimeHoursPerUnit') ?? 0,
    defaultWeeklyHours: num(values, 'defaultWeeklyHours') ?? 80,
    active: true,
  }
}

/** Bir satırı mock uçtan geçirir; oluşturulan kaydın anahtarını döndürür. */
function applyRow(state: MockDbState, target: ImportTarget, values: Record<string, string>, actor: string, at: string): string {
  switch (target) {
    case 'kalemler':
      return applyCreateItem(state, toItemInput(values), at).itemCode
    case 'makineler':
      return applyCreateMachine(state, toMachineInput(values)).machine.machineCode
    case 'vardiya_takvimi': {
      const machineCode = values.machineCode.trim().toUpperCase()
      const week = num(values, 'week') ?? 0
      applyCreateShiftEntries(
        state,
        { machineCode, week, plannedHours: num(values, 'plannedHours') ?? 0, plannedDowntimeHours: num(values, 'plannedDowntimeHours') ?? 0 },
        at,
      )
      return `${machineCode}#${week}`
    }
    case 'stok_hareketleri': {
      const kind = KIND_FROM_TEXT[values.kind.trim().toLocaleLowerCase('tr-TR')]
      return applyStockTx(
        state,
        { itemCode: values.itemCode.trim().toUpperCase(), qty: num(values, 'qty') ?? 0, kind, date: parseCsvDate(values.date) ?? '' },
        { actor, createdAt: at },
      ).tx.id
    }
  }
}

export interface ImportCommitResult extends ImportResult {
  /** Mock modunda bu oturumda geri alınabilir. */
  undoable: boolean
}

/**
 * `POST /api/import`: yalnızca önizlemede geçerli olan satırlar gönderilir. Kayıt tek işlemdir; sunucu
 * bir satırı reddederse (ör. arada başka bir kullanıcı aynı kodu ekledi) hiçbir satır yazılmaz ve hata
 * satır numarasıyla döner.
 */
export async function commitImport(preview: ImportPreviewResult): Promise<ImportCommitResult> {
  const valid = preview.rows.filter((r) => r.errors.length === 0)
  if (preview.fileErrors.length > 0 || valid.length === 0) {
    throw new ApiRequestError(422, 'İçe aktarılacak geçerli satır yok. Hataları düzeltip dosyayı yeniden seçin.')
  }
  const skipped = preview.rows.filter((r) => r.errors.length > 0).flatMap((r) => r.errors.map((e) => ({ row: r.row, ...e })))
  const def = importTargetDef(preview.target)

  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    const actor = getSessionActor()?.username ?? 'sistem'
    return mockDb.update(
      (draft) => {
        const at = new Date().toISOString()
        const createdKeys: string[] = []
        for (const row of valid) {
          try {
            createdKeys.push(applyRow(draft, preview.target, row.values, actor, at))
          } catch (error) {
            throw new ApiRequestError(422, `Satır ${row.row} kaydedilemedi: ${errorMessage(error)} Hiçbir satır içe aktarılmadı.`)
          }
        }
        if (preview.target === 'stok_hareketleri') recheckOnHoldOrders(draft, at)
        draft.seq.import += 1
        const record: ImportRecord = {
          importId: `IA-${String(draft.seq.import).padStart(4, '0')}`,
          target: preview.target,
          fileName: preview.fileName,
          acceptedRows: createdKeys.length,
          createdBy: actor,
          createdAt: at,
          createdKeys,
        }
        draft.imports.push(record)
        return { importId: record.importId, acceptedRows: record.acceptedRows, errors: skipped, undoable: true }
      },
      (result) => ({
        user: actor,
        module: 'aktarim',
        action: 'ice_aktarma',
        entity: def.entity,
        entityId: result.importId,
        summary: `${preview.fileName}: ${result.acceptedRows} ${def.label.toLocaleLowerCase('tr-TR')} satırı içe aktarıldı${skipped.length > 0 ? `, ${new Set(skipped.map((e) => e.row)).size} hatalı satır atlandı` : ''}.`,
      }),
    )
  }

  const raw = await apiPost('/import', {
    type: preview.target,
    file_name: preview.fileName,
    rows: valid.map((r) => ({ row: r.row, ...r.values })),
  })
  bumpRevision()
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    importId: String(body.import_id ?? body.importId ?? ''),
    acceptedRows: Number(body.accepted_rows ?? body.acceptedRows ?? valid.length),
    errors: skipped,
    undoable: Boolean(body.import_id ?? body.importId),
  }
}

/** Son içe aktarmalar, en yeni önce. API: `GET /api/import` (yoksa boş liste). */
export async function listImports(): Promise<ImportRecord[]> {
  if (USE_MOCK) {
    await delay(150)
    return [...mockDb.get().imports].reverse().map((record) => ({ ...record }))
  }
  try {
    const { data } = await apiGetList('/import')
    return data.map((raw) => {
      const row = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
      return {
        importId: String(row.import_id ?? row.id ?? ''),
        target: (String(row.type ?? 'kalemler') as ImportTarget),
        fileName: String(row.file_name ?? ''),
        acceptedRows: Number(row.accepted_rows ?? 0),
        createdBy: String(row.created_by ?? ''),
        createdAt: String(row.created_at ?? ''),
        createdKeys: [],
        undoneAt: row.undone_at ? String(row.undone_at) : undefined,
      }
    })
  } catch (error) {
    if (isMissingEndpoint(error)) return []
    throw error
  }
}

/** Geri alınacak kayıtların açıklaması (onay diyaloğu). */
export function undoDescription(target: ImportTarget): string {
  return target === 'stok_hareketleri'
    ? 'Stok defteri yalnızca eklemeyle düzeltilir (H1): içe aktarılan her hareket için ters kayıt oluşturulur.'
    : 'İçe aktarılan kayıtlar silinir. Bu arada sipariş, stok hareketi veya üretim kaydında kullanılan kayıt varsa geri alma yapılmaz.'
}

/** `POST /api/import/{id}/undo` (H6). */
export async function undoImport(importId: string): Promise<{ undoneRows: number }> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    const actor = getSessionActor()?.username ?? 'sistem'
    let target: ImportTarget = 'kalemler'
    return mockDb.update(
      (draft) => {
        const record = draft.imports.find((r) => r.importId === importId)
        if (!record) throw new ApiRequestError(404, `${importId} içe aktarması bulunamadı.`)
        if (record.undoneAt) throw new ApiRequestError(409, `${importId} zaten geri alınmış.`)
        target = record.target
        const at = new Date().toISOString()
        for (const key of [...record.createdKeys].reverse()) {
          if (record.target === 'kalemler') applyDeleteItem(draft, key)
          else if (record.target === 'makineler') applyDeleteMachine(draft, key)
          else if (record.target === 'vardiya_takvimi') {
            const [machineCode, week] = key.split('#')
            applyDeleteShiftEntry(draft, machineCode, Number(week))
          } else {
            const tx = draft.stockTxs.find((candidate) => candidate.id === key)
            if (!tx) continue
            if (draft.stockTxs.some((candidate) => candidate.reversesTxId === key)) continue
            applyStockTx(
              draft,
              { itemCode: tx.itemCode, qty: tx.qty, kind: 'ters_kayit', date: todayIso(), reversesTxId: key },
              { actor, createdAt: at },
            )
          }
        }
        if (record.target === 'stok_hareketleri') recheckOnHoldOrders(draft, at)
        record.undoneAt = at
        return { undoneRows: record.createdKeys.length }
      },
      (result) => ({
        user: actor,
        module: 'aktarim',
        action: 'geri_alma',
        entity: importTargetDef(target).entity,
        entityId: importId,
        summary: `${importId} içe aktarması geri alındı: ${result.undoneRows} satır${target === 'stok_hareketleri' ? ' ters kayıtla düzeltildi' : ' silindi'}.`,
      }),
    )
  }
  const raw = await apiPost(`/import/${encodeURIComponent(importId)}/undo`)
  bumpRevision()
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return { undoneRows: Number(body.undone_rows ?? body.undoneRows ?? 0) }
}

/** Hizmet düzeyi metni (şablon açıklaması): "%95 (z = 1,65)". */
export function defaultServiceLevelText(): string {
  const level = currentThresholds().defaultServiceLevel
  return `${formatServiceLevel(level)} (z = ${String(zForServiceLevel(level)).replace('.', ',')})`
}

// ============================================================================
// Dışa aktarma
// ============================================================================

/** Dışa aktarılabilir tablolar; `GET /api/export?table=` değerleriyle aynıdır (spec §3.14). */
export type ExportTable =
  | 'stok_bakiyeleri'
  | 'stok_defteri'
  | 'rop_alti'
  | 'siparisler'
  | 'kapasite'
  | 'uretim_kayitlari'
  | 'kpi_ozeti'
  | 'uyarilar'
  | 'kalemler'
  | 'makineler'
  | 'vardiya_takvimi'

/**
 * `GET /api/export?table=&from=&to=` → CSV metni. Uç nokta yoksa (404/405) `null` döner; çağıran taraf
 * ekran tablolarıyla aynı sütunlarla istemcide üretir.
 */
export async function fetchExportCsv(table: ExportTable, period: { from: string; to: string }): Promise<string | null> {
  const params = new URLSearchParams({ table, from: period.from, to: period.to })
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/export?${params.toString()}`, {
      credentials: 'same-origin',
      headers: { Accept: 'text/csv' },
    })
  } catch {
    throw new ApiRequestError(0, 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip yeniden deneyin.')
  }
  if (response.status === 404 || response.status === 405) return null
  if (!response.ok) throw new ApiRequestError(response.status, `Rapor hazırlanamadı (HTTP ${response.status}). Bir süre sonra yeniden deneyin.`)
  return response.text()
}

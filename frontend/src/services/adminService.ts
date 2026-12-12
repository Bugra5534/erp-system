// Yönetim modülü servisi (spec §3.18–§3.20). Ekranlar yalnızca bu fonksiyonları çağırır.
//   VITE_USE_MOCK=true  → mock depo (src/data/mockDb.ts). Parametre ve kullanıcı değişiklikleri
//                          mockDb.update() ile atomik yazılır, aynı adımda denetim kaydına düşer (R14);
//                          revizyon artar → Kapasite, Üretim, KPI ve Pano eşikleri anında yeniler.
//   VITE_USE_MOCK=false → Laravel: GET/PUT /api/settings/parameters · GET/POST/PATCH /api/users
//                          · POST /api/users/{id}/reset-password · GET /api/audit-logs
// Uç nokta adları API sözleşmesinde kesinleşecek (spec §6 madde 1).
import { USE_MOCK } from '../config'
import { mockDb, type MockDbState } from '../data/mockDb'
import {
  AUDIT_ACTION_LABELS,
  AUDIT_MODULE_LABELS,
  ROLE_LABELS,
  type AuditAction,
  type AuditEntry,
  type AuditFilter,
  type AuditModule,
  type ManagedUser,
  type ThresholdParams,
  type ThresholdSettings,
  type UserCreateInput,
  type UserStatus,
  type UserUpdateInput,
} from '../types/erp'
import { formatPercent } from '../utils/format'
import { ApiRequestError, apiGet, apiGetList, apiPatch, apiPost, apiPut } from './apiClient'
import { bumpRevision } from './dataRevision'
import { listCapacityCells } from './capacityService'
import { DEFAULT_THRESHOLDS, capacityStatusOf, scrapLevelOf, zForServiceLevel } from './domainRules'
import { mapRole, normalizeRow, toIsoDateTime, toNullableNumber, toNullableString } from './mappers'
import { applyCreateUser, applyResetPassword, applyUpdateUser, toManagedUser } from './mockUserBackend'

/** Kullanıcı formu sınırları ve parola kuralı; sunucu taklidiyle aynı kaynak. */
export { USER_LIMITS, passwordError } from './mockUserBackend'
import { listProductionRecords } from './productionService'
import { getSessionActor } from './sessionActor'

const MOCK_LATENCY_MS = 300

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function actorName(fallback?: string): string {
  return getSessionActor()?.username ?? fallback ?? 'sistem'
}

// ============================================================================
// Eşik parametreleri (spec §3.18, §4.2)
// ============================================================================

export const THRESHOLD_LIMITS = {
  capacity: { min: 50, max: 200 },
  scrap: { min: 0.1, max: 50 },
} as const

/** Hizmet düzeyi seçenekleri ve z değerleri (spec R2: %95 → 1,65). */
export const SERVICE_LEVEL_CHOICES: readonly { value: number; z: number }[] = [0.9, 0.95, 0.975, 0.99].map(
  (value) => ({ value, z: zForServiceLevel(value) }),
)

export type ThresholdField = keyof ThresholdParams

/** Form ve sunucu taklidi aynı kuralları kullanır (R8): uyarı eşiği < kritik eşik, sınırlar. */
export function validateThresholds(params: ThresholdParams): Partial<Record<ThresholdField, string>> {
  const errors: Partial<Record<ThresholdField, string>> = {}
  const { capacity, scrap } = THRESHOLD_LIMITS
  const inRange = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max

  if (!inRange(params.capacityWarnPct, capacity.min, capacity.max)) {
    errors.capacityWarnPct = `%${capacity.min} ile %${capacity.max} arasında bir değer girin.`
  }
  if (!inRange(params.capacityCriticalPct, capacity.min, capacity.max)) {
    errors.capacityCriticalPct = `%${capacity.min} ile %${capacity.max} arasında bir değer girin.`
  }
  if (!errors.capacityWarnPct && !errors.capacityCriticalPct && params.capacityWarnPct >= params.capacityCriticalPct) {
    errors.capacityWarnPct = `Yük uyarı eşiği, aşırı yük eşiğinden (${formatPercent(params.capacityCriticalPct)}) küçük olmalı.`
  }
  if (!inRange(params.scrapWarnPct, scrap.min, scrap.max)) {
    errors.scrapWarnPct = `%${String(scrap.min).replace('.', ',')} ile %${scrap.max} arasında bir değer girin.`
  }
  if (!inRange(params.scrapCriticalPct, scrap.min, scrap.max)) {
    errors.scrapCriticalPct = `%${String(scrap.min).replace('.', ',')} ile %${scrap.max} arasında bir değer girin.`
  }
  if (!errors.scrapWarnPct && !errors.scrapCriticalPct && params.scrapWarnPct >= params.scrapCriticalPct) {
    errors.scrapWarnPct = `Fire uyarı eşiği, kritik eşikten (${formatPercent(params.scrapCriticalPct)}) küçük olmalı.`
  }
  if (!SERVICE_LEVEL_CHOICES.some((choice) => choice.value === params.defaultServiceLevel)) {
    errors.defaultServiceLevel = 'Listeden bir hizmet düzeyi seçin.'
  }
  return errors
}

const THRESHOLD_LABELS: Record<ThresholdField, string> = {
  capacityWarnPct: 'Kapasite yük uyarısı',
  capacityCriticalPct: 'Aşırı yük',
  scrapWarnPct: 'Fire uyarısı',
  scrapCriticalPct: 'Kritik fire',
  defaultServiceLevel: 'Varsayılan hizmet düzeyi',
}

function thresholdText(field: ThresholdField, value: number): string {
  if (field === 'defaultServiceLevel') {
    return `%${String(Math.round(value * 1000) / 10).replace('.', ',')} (z = ${String(zForServiceLevel(value)).replace('.', ',')})`
  }
  return formatPercent(value)
}

/** "Kapasite yük uyarısı: %85,0 → %80,0" satırları; denetim kaydı ve onay diyaloğu için. */
export function describeThresholdChanges(before: ThresholdParams, after: ThresholdParams): string[] {
  return (Object.keys(THRESHOLD_LABELS) as ThresholdField[])
    .filter((field) => before[field] !== after[field])
    .map((field) => `${THRESHOLD_LABELS[field]}: ${thresholdText(field, before[field])} → ${thresholdText(field, after[field])}`)
}

/** Son okunan eşikler (API modunda); mock modunda doğrudan depodan okunur. */
let cachedThresholds: ThresholdParams | null = null

/**
 * Ekranların eşik düzeyi türetirken kullandığı güncel eşikler (fire badge'i, kapasite açıklamaları).
 * Mock: depodaki değer. API: son `getThresholds()` yanıtı; henüz okunmadıysa spec §4.2 varsayılanları.
 */
export function currentThresholds(): ThresholdParams {
  if (USE_MOCK) return mockDb.get().thresholds
  return cachedThresholds ?? DEFAULT_THRESHOLDS
}

function mockSettings(state: Readonly<MockDbState>): ThresholdSettings {
  return { params: { ...state.thresholds }, ...state.thresholdsMeta }
}

function mapThresholdSettings(raw: unknown): ThresholdSettings {
  const row = normalizeRow(raw)
  const num = (key: string, fallback: number) => toNullableNumber(row[key]) ?? fallback
  const serviceLevel = num('defaultServiceLevel', DEFAULT_THRESHOLDS.defaultServiceLevel)
  return {
    params: {
      capacityWarnPct: num('capacityWarnPct', DEFAULT_THRESHOLDS.capacityWarnPct),
      capacityCriticalPct: num('capacityCriticalPct', DEFAULT_THRESHOLDS.capacityCriticalPct),
      scrapWarnPct: num('scrapWarnPct', DEFAULT_THRESHOLDS.scrapWarnPct),
      scrapCriticalPct: num('scrapCriticalPct', DEFAULT_THRESHOLDS.scrapCriticalPct),
      // Sunucu yüzde (95) gönderirse orana çevrilir.
      defaultServiceLevel: serviceLevel > 1 ? serviceLevel / 100 : serviceLevel,
    },
    revision: num('revision', 0),
    updatedBy: toNullableString(row.updatedBy) ?? undefined,
    updatedAt: toIsoDateTime(row.updatedAt) ?? undefined,
  }
}

/** `GET /api/settings/parameters` */
export async function getThresholds(): Promise<ThresholdSettings> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockSettings(mockDb.get())
  }
  const settings = mapThresholdSettings(await apiGet('/settings/parameters'))
  cachedThresholds = settings.params
  return settings
}

/**
 * `PUT /api/settings/parameters`. `baseRevision` ekranın okuduğu revizyondur; arada başka bir yönetici
 * kaydettiyse 409 döner ve hiçbir şey kaydedilmez (R16). Değişiklik denetim kaydına yazılır (R14).
 */
export async function updateThresholds(
  params: ThresholdParams,
  baseRevision: number,
  reason: string,
): Promise<ThresholdSettings> {
  const errors = validateThresholds(params)
  if (Object.keys(errors).length > 0) {
    throw new ApiRequestError(422, 'Eşik değerlerinde hata var. İşaretli alanları düzeltip yeniden kaydedin.', errors)
  }
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    let changes: string[] = []
    return mockDb.update(
      (draft) => {
        if (draft.thresholdsMeta.revision !== baseRevision) {
          throw new ApiRequestError(
            409,
            `Parametreler siz düzenlerken ${draft.thresholdsMeta.updatedBy ?? 'başka bir yönetici'} tarafından değiştirildi. Güncel değerleri yükleyip yeniden düzenleyin.`,
          )
        }
        changes = describeThresholdChanges(draft.thresholds, params)
        if (changes.length === 0) throw new ApiRequestError(422, 'Değişiklik yok. Kaydetmek için en az bir değeri değiştirin.')
        const at = new Date().toISOString()
        draft.thresholds = { ...params }
        draft.thresholdsMeta = { revision: draft.thresholdsMeta.revision + 1, updatedBy: actorName(), updatedAt: at }
        return mockSettings(draft)
      },
      (result) => ({
        module: 'yonetim',
        action: 'guncelleme',
        entity: 'Eşik Parametreleri',
        entityId: `rev-${result.revision}`,
        summary: changes.join(' · '),
        reason: reason.trim() || undefined,
      }),
    )
  }
  const raw = await apiPut('/settings/parameters', {
    capacity_warn_pct: params.capacityWarnPct,
    capacity_critical_pct: params.capacityCriticalPct,
    scrap_warn_pct: params.scrapWarnPct,
    scrap_critical_pct: params.scrapCriticalPct,
    default_service_level: params.defaultServiceLevel,
    revision: baseRevision,
    reason: reason.trim() || null,
  })
  const settings = raw && typeof raw === 'object' ? mapThresholdSettings(raw) : { params, revision: baseRevision + 1 }
  cachedThresholds = settings.params
  bumpRevision()
  return settings
}

/** Eşiklerin mevcut veriye etkisi: kaç makine-hafta / üretim kaydı hangi düzeye düşer. */
export interface ThresholdImpact {
  overloadCells: number
  warningCells: number
  criticalScrapRecords: number
  warningScrapRecords: number
  totalCells: number
  totalRecords: number
}

export interface ThresholdImpactSource {
  loads: number[]
  scrapRates: number[]
}

/** Etki önizlemesinin girdisi: hesaplanabilir makine-hafta yükleri ve üretim kayıtlarının fire oranları. */
export async function getThresholdImpactSource(): Promise<ThresholdImpactSource> {
  const [cells, records] = await Promise.all([listCapacityCells(), listProductionRecords()])
  return {
    loads: cells.filter((cell) => !cell.notComputable).map((cell) => cell.loadPct),
    scrapRates: records.map((record) => record.scrapRatePct),
  }
}

/** Formdaki taslak eşiklerle aynı veri yeniden sınıflandırılır (yalnızca bilgi; kesin durum sunucudan). */
export function computeThresholdImpact(source: ThresholdImpactSource, params: ThresholdParams): ThresholdImpact {
  const statuses = source.loads.map((load) => capacityStatusOf(load, params))
  const levels = source.scrapRates.map((rate) => scrapLevelOf(rate, params))
  return {
    overloadCells: statuses.filter((s) => s === 'asiri_yuk').length,
    warningCells: statuses.filter((s) => s === 'yuk_uyarisi').length,
    criticalScrapRecords: levels.filter((l) => l === 'kritik').length,
    warningScrapRecords: levels.filter((l) => l === 'uyari').length,
    totalCells: source.loads.length,
    totalRecords: source.scrapRates.length,
  }
}

// ============================================================================
// Kullanıcılar (spec §3.19)
// ============================================================================

function mapUser(raw: unknown): ManagedUser {
  const row = normalizeRow(raw)
  const statusText = toNullableString(row.status)?.toLowerCase()
  const status: UserStatus =
    statusText === 'pasif' || statusText === 'inactive' || row.active === false || row.isActive === false ? 'pasif' : 'aktif'
  return {
    id: toNullableString(row.id) ?? '',
    username: toNullableString(row.username) ?? '',
    fullName: toNullableString(row.fullName ?? row.name) ?? '',
    role: mapRole(row.role) ?? 'planlamaci',
    status,
    createdAt: toIsoDateTime(row.createdAt) ?? '',
    lastLoginAt: toIsoDateTime(row.lastLoginAt) ?? undefined,
    updatedAt: toIsoDateTime(row.updatedAt) ?? undefined,
    updatedBy: toNullableString(row.updatedBy) ?? undefined,
  }
}

function compareUsers(a: ManagedUser, b: ManagedUser): number {
  return a.username.localeCompare(b.username, 'tr', { numeric: true })
}

/** `GET /api/users` */
export async function listUsers(): Promise<ManagedUser[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.get().users.map(toManagedUser).sort(compareUsers)
  }
  const { data } = await apiGetList('/users')
  return data.map(mapUser).filter((user) => user.id !== '').sort(compareUsers)
}

/** `POST /api/users` */
export async function createUser(input: UserCreateInput): Promise<ManagedUser> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.update(
      (draft) => applyCreateUser(draft, input, new Date().toISOString(), actorName()),
      (user) => ({
        module: 'yonetim',
        action: 'ekleme',
        entity: 'Kullanıcı',
        entityId: user.username,
        summary: `Kullanıcı oluşturuldu: ${user.fullName}, ${ROLE_LABELS[user.role]}.`,
      }),
    )
  }
  const raw = await apiPost('/users', {
    username: input.username.trim().toLowerCase(),
    full_name: input.fullName.trim(),
    role: input.role,
    password: input.password,
  })
  bumpRevision()
  return mapUser(raw)
}

/** `PATCH /api/users/{id}`: ad, rol ve durum. Son aktif Yönetici kuralı sunucuda da denetlenir. */
export async function updateUser(id: string, input: UserUpdateInput, reason = ''): Promise<ManagedUser> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    const result = mockDb.update(
      (draft) => applyUpdateUser(draft, id, input, new Date().toISOString(), actorName()),
      ({ user, changes }) => ({
        module: 'yonetim',
        action: 'guncelleme',
        entity: 'Kullanıcı',
        entityId: user.username,
        summary: changes.join(' · '),
        reason: reason.trim() || undefined,
      }),
    )
    return result.user
  }
  const raw = await apiPatch(`/users/${encodeURIComponent(id)}`, {
    full_name: input.fullName.trim(),
    role: input.role,
    status: input.status,
    reason: reason.trim() || null,
  })
  bumpRevision()
  return mapUser(raw)
}

/** `POST /api/users/{id}/reset-password`: yeni parola yalnızca bir kez, sıfırlayan yöneticiye gösterilir. */
export async function resetUserPassword(id: string, password: string): Promise<ManagedUser> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.update(
      (draft) => applyResetPassword(draft, id, password, new Date().toISOString(), actorName()),
      (user) => ({
        module: 'yonetim',
        action: 'parola_sifirlama',
        entity: 'Kullanıcı',
        entityId: user.username,
        summary: 'Parola sıfırlandı; kullanıcı yeni parolayla giriş yapmalı.',
      }),
    )
  }
  const raw = await apiPost(`/users/${encodeURIComponent(id)}/reset-password`, { password })
  bumpRevision()
  return mapUser(raw)
}

/** Kullanıcının uyumlu bir rastgele geçici parolası (harf + rakam, 12 karakter). */
export function generateTemporaryPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ'
  const digits = '23456789'
  const pool = letters + digits
  const values = new Uint32Array(12)
  crypto.getRandomValues(values)
  const chars = Array.from(values, (value) => pool[value % pool.length])
  chars[0] = letters[values[0] % letters.length]
  chars[11] = digits[values[11] % digits.length]
  return chars.join('')
}

// ============================================================================
// Denetim kaydı (spec §3.20, R14)
// ============================================================================

const ACTION_FROM_API: Record<string, AuditAction> = {
  create: 'ekleme',
  created: 'ekleme',
  insert: 'ekleme',
  update: 'guncelleme',
  updated: 'guncelleme',
  delete: 'silme',
  deleted: 'silme',
  reverse: 'ters_kayit',
  decision: 'karar',
  import: 'ice_aktarma',
  undo: 'geri_alma',
  password_reset: 'parola_sifirlama',
}

function mapAuditAction(value: unknown): AuditAction {
  const text = toNullableString(value)?.toLowerCase() ?? ''
  if (text in AUDIT_ACTION_LABELS) return text as AuditAction
  return ACTION_FROM_API[text] ?? 'guncelleme'
}

function mapAuditModule(value: unknown): AuditModule | undefined {
  const text = toNullableString(value)?.toLowerCase() ?? ''
  return text in AUDIT_MODULE_LABELS ? (text as AuditModule) : undefined
}

function mapAuditEntry(raw: unknown): AuditEntry {
  const row = normalizeRow(raw)
  return {
    id: toNullableString(row.id) ?? '',
    user: toNullableString(row.user ?? row.username) ?? '',
    role: mapRole(row.role) ?? undefined,
    action: mapAuditAction(row.action),
    module: mapAuditModule(row.module),
    entity: toNullableString(row.entity ?? row.entityType) ?? '',
    entityId: toNullableString(row.entityId) ?? '',
    at: toIsoDateTime(row.at ?? row.createdAt) ?? '',
    summary: toNullableString(row.summary ?? row.description) ?? undefined,
    reason: toNullableString(row.reason) ?? undefined,
  }
}

function inPeriod(entry: AuditEntry, filter: AuditFilter): boolean {
  const day = entry.at.slice(0, 10)
  return (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to)
}

function matchesFilter(entry: AuditEntry, filter: AuditFilter): boolean {
  return (
    inPeriod(entry, filter) &&
    (!filter.user || entry.user === filter.user) &&
    (!filter.module || entry.module === filter.module) &&
    (!filter.action || entry.action === filter.action)
  )
}

function compareAudit(a: AuditEntry, b: AuditEntry): number {
  return Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id, 'tr', { numeric: true })
}

/** `GET /api/audit-logs?from=&to=&user=&module=&action=`: en yeni önce. Kayıtlar salt okunurdur. */
export async function listAuditLogs(filter: AuditFilter = {}): Promise<AuditEntry[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb
      .get()
      .auditLogs.filter((entry) => matchesFilter(entry, filter))
      .map((entry) => ({ ...entry }))
      .sort(compareAudit)
  }
  const { data } = await apiGetList('/audit-logs', {
    from: filter.from,
    to: filter.to,
    user: filter.user,
    module: filter.module,
    action: filter.action,
  })
  return data
    .map(mapAuditEntry)
    .filter((entry) => entry.id !== '' && matchesFilter(entry, filter))
    .sort(compareAudit)
}

// Laravel arka ucu için hafif fetch istemcisi.
// - Zarflar: `{ count, data }` (liste) ve `{ data }` (tekil) çözülür; zarfsız JSON olduğu gibi döner.
// - Hatalar: Laravel `{ message, errors: { alan: [mesaj] } }` biçimi `ApiRequestError`a çevrilir.
// Hata biçimi API sözleşmesinde kesinleşecek (spec §6 madde 3).
import { API_BASE_URL } from '../config'
import { snakeToCamel } from './mappers'

const REQUEST_TIMEOUT_MS = 15_000

export class ApiRequestError extends Error {
  /** HTTP durum kodu; ağ hatası veya zaman aşımında 0. */
  readonly status: number
  /** Alan bazlı doğrulama hataları (camelCase alan adı → Türkçe mesaj). */
  readonly fieldErrors?: Record<string, string>

  constructor(status: number, message: string, fieldErrors?: Record<string, string>) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

const STATUS_MESSAGES: Record<number, string> = {
  0: 'Sunucuya ulaşılamadı. Bağlantınızı ve arka uç servisinin çalıştığını kontrol edip yeniden deneyin.',
  401: 'Oturumunuzun süresi doldu. Yeniden giriş yapın.',
  403: 'Bu işlem için yetkiniz yok. Erişim gerekiyorsa yöneticinize başvurun.',
  404: 'İstenen kayıt bulunamadı. Listeyi yenileyip yeniden deneyin.',
  409: 'Kayıt siz çalışırken başka bir kullanıcı tarafından değiştirildi. Verileri yenileyip işlemi kontrol edin.',
  422: 'Girilen bilgilerde hata var. İşaretli alanları düzeltip yeniden kaydedin.',
}

function fallbackMessage(status: number): string {
  return (
    STATUS_MESSAGES[status] ??
    `Sunucu isteği tamamlayamadı (HTTP ${status}). Bir süre sonra yeniden deneyin.`
  )
}

/** Herhangi bir hatayı kullanıcıya gösterilecek Türkçe mesaja çevirir. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message
  if (error instanceof Error && error.message) return error.message
  return fallbackMessage(0)
}

type QueryValue = string | number | boolean | null | undefined
export type Query = Record<string, QueryValue>

function buildUrl(path: string, query?: Query): string {
  const url = `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`
  if (!query) return url
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    params.set(key, String(value))
  }
  const qs = params.toString()
  return qs ? `${url}?${qs}` : url
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Laravel `errors: { item_code: ["…"] }` → `{ itemCode: "…" }` */
function parseFieldErrors(raw: unknown): Record<string, string> | undefined {
  if (!isRecord(raw)) return undefined
  const result: Record<string, string> = {}
  for (const [field, messages] of Object.entries(raw)) {
    const first = Array.isArray(messages) ? messages[0] : messages
    if (typeof first === 'string' && first) result[snakeToCamel(field)] = first
  }
  return Object.keys(result).length > 0 ? result : undefined
}

function toApiError(status: number, body: unknown): ApiRequestError {
  let message: string | undefined
  let fieldErrors: Record<string, string> | undefined
  if (isRecord(body)) {
    const candidate = body.message ?? body.error
    if (typeof candidate === 'string' && candidate.trim()) message = candidate.trim()
    fieldErrors = parseFieldErrors(body.errors)
  }
  return new ApiRequestError(status, message ?? fallbackMessage(status), fieldErrors)
}

function getAuthToken(): string | null {
  try {
    const direct = window.sessionStorage.getItem('erp-auth-token')
    if (direct && direct.trim()) return direct.trim()
    const raw = window.sessionStorage.getItem('erp-session')
    if (!raw) return null
    const parsed = JSON.parse(raw) as { token?: unknown }
    return typeof parsed.token === 'string' && parsed.token.trim() ? parsed.token.trim() : null
  } catch {
    return null
  }
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

async function request(method: HttpMethod, path: string, query?: Query, body?: unknown) {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      credentials: 'same-origin',
      signal: controller.signal,
      headers: (() => {
        const token = getAuthToken()
        return {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        }
      })(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiRequestError(0, fallbackMessage(0))
  } finally {
    window.clearTimeout(timer)
  }

  const text = await response.text()
  let json: unknown = null
  if (text) {
    try {
      json = JSON.parse(text)
    } catch {
      // HTML hata sayfası vb.: gövde yok sayılır, durum koduna göre mesaj üretilir.
      if (response.ok) {
        throw new ApiRequestError(response.status, 'Sunucu beklenmeyen biçimde yanıt verdi.')
      }
    }
  }

  if (!response.ok) throw toApiError(response.status, json)
  return json
}

export interface ListEnvelope {
  count: number
  data: unknown[]
}

/** `{ count, data }` · `{ data }` · çıplak dizi/nesne → içerik. */
export function unwrapEnvelope(json: unknown): unknown {
  if (isRecord(json) && 'data' in json) return json.data
  return json
}

function toList(json: unknown): ListEnvelope {
  const data = unwrapEnvelope(json)
  if (!Array.isArray(data)) {
    throw new ApiRequestError(200, 'Sunucu liste yerine farklı bir yanıt döndürdü.')
  }
  const count = isRecord(json) && typeof json.count === 'number' ? json.count : data.length
  return { count, data }
}

export async function apiGet(path: string, query?: Query): Promise<unknown> {
  return unwrapEnvelope(await request('GET', path, query))
}

export async function apiGetList(path: string, query?: Query): Promise<ListEnvelope> {
  return toList(await request('GET', path, query))
}

export async function apiPost(path: string, body?: unknown): Promise<unknown> {
  return unwrapEnvelope(await request('POST', path, undefined, body ?? {}))
}

export async function apiPut(path: string, body?: unknown): Promise<unknown> {
  return unwrapEnvelope(await request('PUT', path, undefined, body ?? {}))
}

export async function apiPatch(path: string, body?: unknown): Promise<unknown> {
  return unwrapEnvelope(await request('PATCH', path, undefined, body ?? {}))
}

export async function apiDelete(path: string): Promise<unknown> {
  return unwrapEnvelope(await request('DELETE', path))
}

/** Uç nokta henüz açılmamış (404/405): servis katmanı hazır uçlardan yedek yanıt üretir. */
export function isMissingEndpoint(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.status === 404 || error.status === 405)
}

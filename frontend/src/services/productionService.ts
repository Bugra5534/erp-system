// Üretim modülü servisi (spec §3.10). Ekranlar yalnızca bu fonksiyonları çağırır.
//   VITE_USE_MOCK=true  → mock sunucu (src/services/mockProductionBackend.ts + src/data/mockDb.ts).
//                          Kayıt mockDb.update() ile atomik yazılır; revizyon artar ve ErpDataContext
//                          üzerinden üretim, sipariş (Kalite İşareti), uyarı ve kapasite ekranları yenilenir.
//   VITE_USE_MOCK=false → Laravel: GET/POST /api/production-records, GET /api/orders?status=IN_PRODUCTION
// Uç nokta adları API sözleşmesinde kesinleşecek (spec §6 madde 1).
import { USE_MOCK } from '../config'
import { mockDb } from '../data/mockDb'
import type {
  Order,
  ProductionRecord,
  ProductionRecordFilter,
  ProductionRecordRequest,
  ProductionRecordResult,
  ScrapPreview,
} from '../types/erp'
import { apiGetList, apiPost } from './apiClient'
import { bumpRevision } from './dataRevision'
import { DEFAULT_THRESHOLDS, computeScrapRatePct, scrapLevelOf } from './domainRules'
import {
  ORDER_STATUS_TO_API,
  mapOrder,
  mapProductionRecord,
  mapProductionRecordResult,
  toApiProductionRecordRequest,
} from './mappers'
import { PRODUCTION_ORDER_STATUS, applyProductionRecord, listProductionRows } from './mockProductionBackend'

const MOCK_LATENCY_MS = 300

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function thresholds() {
  return USE_MOCK ? mockDb.get().thresholds : DEFAULT_THRESHOLDS
}

// ---- Okuma ----

/** Üretim Kayıtları (spec §3.10): dönem ve makineye göre, en yeni önce. */
export async function listProductionRecords(filter: ProductionRecordFilter = {}): Promise<ProductionRecord[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return listProductionRows(mockDb.get(), filter)
  }
  const { data } = await apiGetList('/production-records', {
    from: filter.from,
    to: filter.to,
    machine_code: filter.machineCode,
  })
  return data
    .map(mapProductionRecord)
    .filter((r) => !filter.machineCode || r.machineCode === filter.machineCode)
    .sort((a, b) => b.date.localeCompare(a.date) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

/** Üretim kaydına bağlanabilecek Üretimde durumundaki siparişler (Kural Q için, opsiyonel). */
export async function listProductionOrders(): Promise<Order[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb
      .get()
      .orders.filter((order) => order.status === PRODUCTION_ORDER_STATUS)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .map((order) => ({ ...order, flags: { ...order.flags } }))
  }
  const { data } = await apiGetList('/orders', { status: ORDER_STATUS_TO_API[PRODUCTION_ORDER_STATUS] })
  return data.map(mapOrder)
}

/**
 * Formdaki salt-okunur hurda adet ve anlık fire oranı (spec §3.10 [Karar]). Kesin değer kayıt
 * sırasında sunucuda hesaplanır; bu önizleme yalnızca girilen iki adetten türetilir.
 */
export function previewScrap(totalUnits: number, goodUnits: number): ScrapPreview {
  const scrapRatePct = computeScrapRatePct(totalUnits, goodUnits)
  return {
    scrapUnits: Math.max(totalUnits - goodUnits, 0),
    scrapRatePct,
    level: scrapLevelOf(scrapRatePct, thresholds()),
  }
}

/** Kayıtlı fire oranının eşik düzeyi (liste badge'leri). */
export function scrapLevel(scrapRatePct: number) {
  return scrapLevelOf(scrapRatePct, thresholds())
}

// ---- Yazma ----

/**
 * Üretim kaydı ekler. Geçersiz istekte alan hatalarıyla `ApiRequestError` fırlatılır; hiçbir şey
 * kaydedilmez (R8). `actor` yalnızca mock modunda kaydeden kullanıcı olarak yazılır; gerçek API
 * oturumdan alır. Operatör kimliği gönderilmez ve saklanmaz (H8).
 */
export async function recordProduction(
  request: ProductionRecordRequest,
  actor: string,
): Promise<ProductionRecordResult> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.update((draft) =>
      applyProductionRecord(draft, request, { actor, createdAt: new Date().toISOString() }),
    )
  }
  const raw = await apiPost('/production-records', toApiProductionRecordRequest(request))
  bumpRevision()
  return mapProductionRecordResult(raw, request)
}

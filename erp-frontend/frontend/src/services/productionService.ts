// Üretim modülü servisi (spec §3.10). Ekranlar yalnızca bu fonksiyonları çağırır.
//   VITE_USE_MOCK=true  → mock sunucu (src/services/mockProductionBackend.ts + src/data/mockDb.ts).
//                          Kayıt mockDb.update() ile atomik yazılır; revizyon artar ve ErpDataContext
//                          üzerinden üretim, sipariş (Kalite İşareti), uyarı ve kapasite ekranları yenilenir.
//   VITE_USE_MOCK=false → Laravel: GET/POST /api/production-records, GET /api/production-orders (durum istemcide süzülür)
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
import { currentThresholds } from './adminService'
import { computeScrapRatePct, scrapLevelOf } from './domainRules'
import {
  mapProductionRecord,
  mapProductionRecordResult,
  toApiProductionRecordRequest,
} from './mappers'
import { PRODUCTION_ORDER_STATUSES, applyProductionRecord, listProductionRows } from './mockProductionBackend'
import { listOrdersByStatus } from './orderLookup'

const MOCK_LATENCY_MS = 300

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function thresholds() {
  return currentThresholds()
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

/**
 * Üretim kaydına bağlanabilecek siparişler (Kural Q için, opsiyonel): Üretime Verildi ve Üretimde.
 * Üretime Verildi siparişe ilk kayıt girilince sipariş Üretimde'ye geçer (spec §4.5).
 */
export async function listProductionOrders(): Promise<Order[]> {
  return listOrdersByStatus(PRODUCTION_ORDER_STATUSES)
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
    return mockDb.update(
      (draft) => applyProductionRecord(draft, request, { actor, createdAt: new Date().toISOString() }),
      ({ record, qualityFlagAdded }) => ({
        user: actor,
        module: 'uretim',
        action: 'ekleme',
        entity: 'Üretim Kaydı',
        entityId: record.id,
        summary: `${record.machineCode}: ${record.totalUnits} adet, ${record.goodUnits} sağlam${record.orderId ? `, sipariş ${record.orderId}` : ''}${qualityFlagAdded ? '; Kalite İşareti eklendi' : ''}.`,
      }),
    )
  }
  const raw = await apiPost('/production-records', toApiProductionRecordRequest(request))
  bumpRevision()
  return mapProductionRecordResult(raw, request)
}

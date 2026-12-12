// KPI modülü servisi (spec §3.11). KPI hesapları sunucuda yapılır; ekran yalnızca sonucu gösterir.
//   VITE_USE_MOCK=true  → mock sunucu (src/services/mockKpiBackend.ts + src/data/mockDb.ts):
//                          seçili döneme göre hesaplanır, kayıt sonrası revizyonla yenilenir.
//   VITE_USE_MOCK=false → Laravel: GET /api/kpi (v_kpi_machine_week, ileride açılacak).
//                          Uç nokta henüz yoksa (404/405) hazır GET /api/oee (v_oee_components)
//                          kullanılır; stok devir hızı ve zamanında teslim o durumda "Hesaplanamaz".
import { USE_MOCK } from '../config'
import { mockDb, mockWeeksOf } from '../data/mockDb'
import type { KpiOverview } from '../types/erp'
import { apiGet, apiGetList, isMissingEndpoint } from './apiClient'
import { mapKpiResponse, mapOeeResponse } from './mappers'
import { computeKpiOverview, type KpiPeriod } from './mockKpiBackend'

const MOCK_LATENCY_MS = 300

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export type { KpiPeriod }

/** Seçili dönemin 5 tesis KPI kartı + makine satırları (M1–M5). */
export async function getKpiOverview(period: KpiPeriod): Promise<KpiOverview> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return computeKpiOverview(mockDb.get(), period, mockWeeksOf(mockDb.get()), new Date().toISOString())
  }
  const query = { from: period.from, to: period.to }
  try {
    return mapKpiResponse(await apiGet('/kpi', query), period)
  } catch (error) {
    if (!isMissingEndpoint(error)) throw error
  }
  const { data } = await apiGetList('/oee', query)
  return mapOeeResponse(data, period)
}

// Pano servisi (spec §3.2). Planlamacının üç sorusunun yanıtı tek istekte gelir:
// Ne eksik? (stok) · Hangi makine aşırı yüklü? (kapasite) · Hangi KPI sapıyor? (KPI + kalite işareti).
//   VITE_USE_MOCK=true  → mock sunucu: mock depodan seçili döneme göre hesaplanır; stok işlemi veya
//                          üretim kaydı girildiğinde revizyon artar ve pano yeniden yüklenir.
//   VITE_USE_MOCK=false → Laravel: GET /api/dashboard?from=&to= (ileride açılacak). Uç nokta henüz
//                          yoksa (404/405) hazır uçlardan (stock, machines, kpi/oee, alerts, orders) derlenir.
// Bölümler rol kapsamına göre döner (spec §1.3, §6 madde 14): sunucu süzse de istemci ayrıca süzer.
import { USE_MOCK } from '../config'
import { MOCK_WEEKS, computeCapacityCells, mockDb } from '../data/mockDb'
import {
  DASHBOARD_CAPACITY_ROLES,
  DASHBOARD_KPI_ROLES,
  DASHBOARD_STOCK_ROLES,
  hasRole,
} from '../auth/permissions'
import type { DashboardResponse, Role } from '../types/erp'
import { apiGet, apiGetList, isMissingEndpoint } from './apiClient'
import { listCapacityCells, overlapsPeriod, summarizeCapacity } from './capacityService'
import { compareBelowRop } from './domainRules'
import { getKpiOverview } from './kpiService'
import { mapAlert, mapDashboardResponse, mapOrder, mapQualityFlaggedOrder } from './mappers'
import { computeKpiOverview, computeQualityFlaggedOrders, countUnseenAlerts, type KpiPeriod } from './mockKpiBackend'
import { toStockBalance } from './mockStockBackend'
import { listBelowRop } from './stockService'

const MOCK_LATENCY_MS = 300

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Rolün görmediği bölümleri yanıttan çıkarır. */
function scopeToRole(response: DashboardResponse, role: Role): DashboardResponse {
  const showKpis = hasRole(role, DASHBOARD_KPI_ROLES)
  return {
    dataAsOf: response.dataAsOf,
    ...(hasRole(role, DASHBOARD_STOCK_ROLES) && response.stock && { stock: response.stock }),
    ...(hasRole(role, DASHBOARD_CAPACITY_ROLES) && response.capacity && { capacity: response.capacity }),
    ...(showKpis && response.kpis && { kpis: response.kpis }),
    ...(showKpis && response.qualityFlaggedOrders && { qualityFlaggedOrders: response.qualityFlaggedOrders }),
  }
}

function mockDashboard(period: KpiPeriod, role: Role): DashboardResponse {
  const state = mockDb.get()
  const now = new Date().toISOString()
  const response: DashboardResponse = { dataAsOf: now }

  if (hasRole(role, DASHBOARD_STOCK_ROLES)) {
    response.stock = {
      belowRop: state.items
        .map((item) => toStockBalance(state, item))
        .filter((row) => row.status !== 'normal')
        .sort(compareBelowRop),
      activeAlertCount: countUnseenAlerts(state, ['dusuk_stok']),
    }
  }

  if (hasRole(role, DASHBOARD_CAPACITY_ROLES)) {
    const cells = computeCapacityCells(state).filter((cell) => overlapsPeriod(cell, period))
    response.capacity = {
      cells,
      peakMachineCode: summarizeCapacity(cells).peakMachineCode ?? '',
      activeAlertCount: countUnseenAlerts(state, ['kapasite']),
    }
  }

  if (hasRole(role, DASHBOARD_KPI_ROLES)) {
    response.kpis = computeKpiOverview(state, period, MOCK_WEEKS, now).cards
    response.qualityFlaggedOrders = computeQualityFlaggedOrders(state, period)
  }

  return response
}

/** `/api/dashboard` açılana kadar hazır uçlardan derlenen pano yanıtı. */
async function composeDashboard(period: KpiPeriod, role: Role): Promise<DashboardResponse> {
  const query = { from: period.from, to: period.to }
  const needsStock = hasRole(role, DASHBOARD_STOCK_ROLES)
  const needsCapacity = hasRole(role, DASHBOARD_CAPACITY_ROLES)
  const needsKpis = hasRole(role, DASHBOARD_KPI_ROLES)

  const [belowRop, cells, kpi, alerts, flagged] = await Promise.all([
    needsStock ? listBelowRop() : undefined,
    needsCapacity ? listCapacityCells(period) : undefined,
    needsKpis ? getKpiOverview(period) : undefined,
    needsStock || needsCapacity ? apiGetList('/alerts', { seen: 0 }).then(({ data }) => data.map(mapAlert)) : undefined,
    needsKpis
      ? apiGetList('/orders', { ...query, quality_flag: 1 }).then(({ data }) =>
          data
            .map((raw) => ({ order: mapOrder(raw), raw }))
            .filter(({ order }) => order.flags.qualityFlag && order.status !== 'IPTAL')
            .map(({ raw }) => mapQualityFlaggedOrder(raw)),
        )
      : undefined,
  ])

  const unseen = (type: 'dusuk_stok' | 'kapasite') => alerts?.filter((a) => !a.seen && a.type === type).length ?? 0
  return {
    dataAsOf: kpi?.dataAsOf ?? new Date().toISOString(),
    ...(belowRop && { stock: { belowRop, activeAlertCount: unseen('dusuk_stok') } }),
    ...(cells && {
      capacity: {
        cells,
        peakMachineCode: summarizeCapacity(cells).peakMachineCode ?? '',
        activeAlertCount: unseen('kapasite'),
      },
    }),
    ...(kpi && { kpis: kpi.cards }),
    ...(flagged && { qualityFlaggedOrders: flagged }),
  }
}

/** Seçili dönem ve rol için pano verisi. */
export async function getDashboard(period: KpiPeriod, role: Role): Promise<DashboardResponse> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDashboard(period, role)
  }
  try {
    return scopeToRole(mapDashboardResponse(await apiGet('/dashboard', { from: period.from, to: period.to }), period), role)
  } catch (error) {
    if (!isMissingEndpoint(error)) throw error
  }
  return scopeToRole(await composeDashboard(period, role), role)
}

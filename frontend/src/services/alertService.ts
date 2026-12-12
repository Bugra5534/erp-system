// Uyarılar modülü servisi (spec §3.12). Uyarılar sunucuda üretilir (stok işlemi, sipariş, üretim kaydı);
// ekran yalnızca listeler ve "görüldü" işaretler (R19).
//   VITE_USE_MOCK=true  → mock depo (src/data/mockDb.ts → alerts); işaretleme revizyonu artırır,
//                          Pano'daki görülmemiş uyarı sayaçları aynı anda düşer.
//   VITE_USE_MOCK=false → Laravel: GET /api/alerts (v_open_alerts) · PATCH /api/alerts/{id}/seen
// Rol kapsamı (spec §1.3): sunucu süzse de istemci ALERT_TYPES_BY_ROLE ile ayrıca süzer.
import { USE_MOCK } from '../config'
import { mockDb, type MockDbState } from '../data/mockDb'
import { ALERT_ACK_ROLES, alertTypesFor, hasRole } from '../auth/permissions'
import type { Alert, Role } from '../types/erp'
import { ApiRequestError, apiGetList, apiPatch } from './apiClient'
import { bumpRevision } from './dataRevision'
import { mapAlert } from './mappers'

const MOCK_LATENCY_MS = 300

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** En yeni uyarı önce; aynı anda oluşanlarda kritik önce. */
function compareAlerts(a: Alert, b: Alert): number {
  const time = Date.parse(b.createdAt) - Date.parse(a.createdAt)
  if (time !== 0 && Number.isFinite(time)) return time
  return Number(b.level === 'kritik') - Number(a.level === 'kritik') || a.id.localeCompare(b.id, 'tr', { numeric: true })
}

/** Mock: kalem/makine adı ve birim gibi gösterim alanlarını ana veriden tamamlar. */
function enrichMockAlert(state: Readonly<MockDbState>, alert: Alert): Alert {
  const item = alert.itemCode ? state.items.find((i) => i.itemCode === alert.itemCode) : undefined
  const machine = alert.machineCode ? state.machines.find((m) => m.machineCode === alert.machineCode) : undefined
  return {
    ...alert,
    itemName: alert.itemName ?? item?.name,
    unit: alert.unit ?? item?.unit,
    machineName: alert.machineName ?? machine?.name,
  }
}

/** Rolün görebildiği uyarılar (görülen ve görülmemiş), en yeni önce. */
export async function listAlerts(role: Role): Promise<Alert[]> {
  const types = alertTypesFor(role)
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    const state = mockDb.get()
    return state.alerts
      .filter((alert) => types.includes(alert.type))
      .map((alert) => enrichMockAlert(state, alert))
      .sort(compareAlerts)
  }
  const { data } = await apiGetList('/alerts')
  return data
    .map(mapAlert)
    .filter((alert) => alert.id !== '' && types.includes(alert.type))
    .sort(compareAlerts)
}

function assertCanAcknowledge(role: Role): void {
  if (!hasRole(role, ALERT_ACK_ROLES)) {
    throw new ApiRequestError(403, 'Uyarıları yalnızca Planlamacı ve Yönetici görüldü olarak işaretleyebilir.')
  }
}

export interface MarkSeenResult {
  /** Bu istekle görüldü işaretlenen uyarılar. */
  updated: Alert[]
  /** Başka bir kullanıcı tarafından zaten işaretlenmiş olanlar. */
  alreadySeen: number
}

/**
 * Uyarıları "görüldü" işaretler (spec §3.12, R19). Mock: tek atomik güncelleme. API: her uyarı için
 * `PATCH /api/alerts/{id}/seen`; biri başarısız olursa başarılı olanlar kalır ve hata yeniden fırlatılır.
 */
export async function markAlertsSeen(ids: readonly string[], role: Role, actor: string): Promise<MarkSeenResult> {
  assertCanAcknowledge(role)
  const unique = [...new Set(ids)]
  if (unique.length === 0) return { updated: [], alreadySeen: 0 }

  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    const types = alertTypesFor(role)
    return mockDb.update((draft) => {
      const seenAt = new Date().toISOString()
      const updated: Alert[] = []
      let alreadySeen = 0
      for (const id of unique) {
        const alert = draft.alerts.find((candidate) => candidate.id === id && types.includes(candidate.type))
        if (!alert) {
          throw new ApiRequestError(404, `${id} numaralı uyarı bulunamadı. Listeyi yenileyip yeniden deneyin.`)
        }
        if (alert.seen) {
          alreadySeen += 1
          continue
        }
        alert.seen = true
        alert.seenBy = actor
        alert.seenAt = seenAt
        updated.push(enrichMockAlert(draft, alert))
      }
      return { updated, alreadySeen }
    })
  }

  const updated: Alert[] = []
  let failure: unknown = null
  for (const id of unique) {
    try {
      const raw = await apiPatch(`/alerts/${encodeURIComponent(id)}/seen`)
      const mapped = raw && typeof raw === 'object' ? mapAlert(raw) : null
      updated.push(mapped && mapped.id ? { ...mapped, seen: true } : ({ id, seen: true } as Alert))
    } catch (error) {
      failure = error
      break
    }
  }
  if (updated.length > 0) bumpRevision()
  if (failure) throw failure
  return { updated, alreadySeen: 0 }
}

export function markAlertSeen(id: string, role: Role, actor: string): Promise<MarkSeenResult> {
  return markAlertsSeen([id], role, actor)
}

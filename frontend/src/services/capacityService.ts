// Kapasite modülü servisi (spec §3.9). Yük hesabı sunucuda yapılır; ekran yalnızca sonucu gösterir.
//   VITE_USE_MOCK=true  → mock depo (src/data/mockDb.ts → computeCapacityCells, sunucu hesabı taklidi)
//   VITE_USE_MOCK=false → Laravel: GET /api/machines (v_machine_week_load)
import { USE_MOCK } from '../config'
import { computeCapacityCells, mockDb, mockWeek } from '../data/mockDb'
import type {
  CapacityCell,
  CapacityOverview,
  CapacitySummary,
  CapacityWeek,
  MachineOption,
} from '../types/erp'
import { apiGetList } from './apiClient'
import { roundTo } from './domainRules'
import { mapMachineWeekLoad } from './mappers'

const MOCK_LATENCY_MS = 300

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface CapacityPeriod {
  from?: string // yyyy-aa-gg
  to?: string
}

/** Hafta tarihleri biliniyorsa dönemle kesişip kesişmediği; bilinmiyorsa sunucunun süzdüğü kabul edilir. */
export function overlapsPeriod(cell: CapacityCell, { from, to }: CapacityPeriod): boolean {
  if (from && cell.weekEnd && cell.weekEnd < from) return false
  if (to && cell.weekStart && cell.weekStart > to) return false
  return true
}

/**
 * Makine × hafta yükü (`CapacityCell[]`). Dönem verilirse yalnızca dönemle kesişen haftalar döner.
 * API: `from`/`to` sorgu parametreleri iletilir; sunucu süzmezse hafta tarihleriyle burada süzülür.
 */
export async function listCapacityCells(period: CapacityPeriod = {}): Promise<CapacityCell[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return computeCapacityCells(mockDb.get()).filter((cell) => overlapsPeriod(cell, period))
  }
  const { data } = await apiGetList('/machines', { from: period.from, to: period.to })
  return mapMachineWeekLoad(data).filter((cell) => overlapsPeriod(cell, period))
}

/** Tanımlı makineler (filtreler). API'de makine-hafta yükü satırlarından türetilir. */
export async function listMachines(): Promise<MachineOption[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.get().machines.map(({ machineCode, name }) => ({ machineCode, name }))
  }
  return machinesOf(await listCapacityCells())
}

/** Yeni kayıtta seçilebilen makineler: pasif makineler çıkarılır (üretim kaydı formu). */
export async function listActiveMachines(): Promise<MachineOption[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb
      .get()
      .machines.filter((machine) => machine.active !== false)
      .map(({ machineCode, name }) => ({ machineCode, name }))
  }
  return listMachines()
}

/** Hücrelerdeki makineler (ısı haritası satırları), koda göre sıralı. */
export function machinesOf(cells: readonly CapacityCell[]): MachineOption[] {
  const byCode = new Map<string, MachineOption>()
  for (const cell of cells) {
    if (!byCode.has(cell.machineCode)) {
      byCode.set(cell.machineCode, { machineCode: cell.machineCode, name: cell.machineName ?? cell.machineCode })
    }
  }
  return [...byCode.values()].sort((a, b) =>
    a.machineCode.localeCompare(b.machineCode, 'tr', { numeric: true }),
  )
}

/** Hücrelerdeki haftalar (ısı haritası sütunları), tarihleriyle. */
export function weeksOf(cells: readonly CapacityCell[]): CapacityWeek[] {
  const byWeek = new Map<number, CapacityWeek>()
  for (const cell of cells) {
    if (!byWeek.has(cell.week)) byWeek.set(cell.week, { week: cell.week, start: cell.weekStart, end: cell.weekEnd })
  }
  if (USE_MOCK) {
    for (const week of byWeek.values()) {
      const mock = mockWeek(week.week)
      week.start ??= mock.start
      week.end ??= mock.end
    }
  }
  return [...byWeek.values()].sort((a, b) => a.week - b.week)
}

/**
 * Üst kartlar (spec §3.9): en yüklü makine = dönemdeki haftalık yük yüzdelerinin ortalaması
 * en yüksek makine. `GET /api/dashboard` `capacity.peakMachineCode` bağlandığında o değer esas alınır.
 */
export function summarizeCapacity(cells: readonly CapacityCell[]): CapacitySummary {
  const loads = new Map<string, number[]>()
  let overloadCount = 0
  let warningCount = 0
  for (const cell of cells) {
    if (cell.notComputable) continue
    if (cell.status === 'asiri_yuk') overloadCount += 1
    else if (cell.status === 'yuk_uyarisi') warningCount += 1
    const list = loads.get(cell.machineCode) ?? []
    list.push(cell.loadPct)
    loads.set(cell.machineCode, list)
  }

  let peakMachineCode: string | null = null
  let peakAvgLoadPct: number | null = null
  for (const [machineCode, values] of loads) {
    const avg = roundTo(values.reduce((sum, value) => sum + value, 0) / values.length, 1)
    if (peakAvgLoadPct === null || avg > peakAvgLoadPct) {
      peakMachineCode = machineCode
      peakAvgLoadPct = avg
    }
  }

  let peakWeek: CapacitySummary['peakWeek'] = null
  for (const cell of cells) {
    if (cell.machineCode !== peakMachineCode || cell.notComputable) continue
    if (!peakWeek || cell.loadPct > peakWeek.loadPct) peakWeek = { week: cell.week, loadPct: cell.loadPct }
  }

  return { peakMachineCode, peakAvgLoadPct, peakWeek, overloadCount, warningCount }
}

/** Kapasite ekranı: dönemin hücreleri + makine/hafta eksenleri + üst kart özeti. */
export async function getCapacityOverview(period: CapacityPeriod): Promise<CapacityOverview> {
  const cells = await listCapacityCells(period)
  const machines = USE_MOCK
    ? mockDb
        .get()
        .machines.filter((m) => cells.some((cell) => cell.machineCode === m.machineCode))
        .map(({ machineCode, name }) => ({ machineCode, name }))
    : machinesOf(cells)
  return { cells, machines, weeks: weeksOf(cells), summary: summarizeCapacity(cells) }
}

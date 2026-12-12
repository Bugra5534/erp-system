// KPI dışa aktarma sütunları (R12): değerler ekrandaki metinle birebir aynıdır; eksik veride
// ekrandaki gibi "Hesaplanamaz" yazılır (R18).
import { KPI_LABELS, type KpiCard, type MachineKpiRow } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import {
  formatCycleTime,
  formatDate,
  formatDateTime,
  formatInteger,
  formatKpiValue,
  formatMinutes,
} from '../../utils/format'

function component(card: KpiCard, key: keyof NonNullable<KpiCard['components']>): string {
  return card.components ? formatKpiValue(card.components[key], '%') : ''
}

export const KPI_CARD_CSV_COLUMNS: readonly CsvColumn<KpiCard>[] = [
  { header: 'KPI', value: (c) => KPI_LABELS[c.key] },
  { header: 'Değer', value: (c) => formatKpiValue(c.value, c.unit) },
  { header: 'Kullanılabilirlik', value: (c) => component(c, 'availability') },
  { header: 'Performans', value: (c) => component(c, 'performance') },
  { header: 'Kalite', value: (c) => component(c, 'quality') },
  { header: 'Formül', value: (c) => c.formula },
  { header: 'Dönem Başlangıç', value: (c) => formatDate(c.period.from) },
  { header: 'Dönem Bitiş', value: (c) => formatDate(c.period.to) },
  { header: 'Son Güncelleme', value: (c) => formatDateTime(c.lastUpdated) },
]

/** Makine tablosu (spec §3.11) sütunları; operatör bilgisi yoktur (H8). */
export const MACHINE_KPI_CSV_COLUMNS: readonly CsvColumn<MachineKpiRow>[] = [
  { header: 'Makine', value: (r) => r.machineCode },
  { header: 'Makine Adı', value: (r) => r.machineName ?? '' },
  { header: 'Planlı Süre (dk)', value: (r) => formatMinutes(r.plannedMin) },
  { header: 'Çalışma Süresi (dk)', value: (r) => formatMinutes(r.runTimeMin) },
  { header: 'İdeal Çevrim Süresi (dk/adet)', value: (r) => formatCycleTime(r.idealCycleTimeMin) },
  { header: 'Toplam Adet', value: (r) => formatInteger(r.totalUnits) },
  { header: 'Sağlam Adet', value: (r) => formatInteger(r.goodUnits) },
  { header: 'Kullanılabilirlik %', value: (r) => formatKpiValue(r.availabilityPct, '%') },
  { header: 'Performans %', value: (r) => formatKpiValue(r.performancePct, '%') },
  { header: 'Kalite %', value: (r) => formatKpiValue(r.qualityPct, '%') },
  { header: 'OEE %', value: (r) => formatKpiValue(r.oeePct, '%') },
  { header: 'Kullanım Oranı %', value: (r) => formatKpiValue(r.utilizationPct, '%') },
]

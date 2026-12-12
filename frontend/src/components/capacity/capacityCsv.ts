import { CAPACITY_STATUS_LABELS, NOT_CALCULABLE_LABEL, type CapacityCell } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDecimal, formatPercent } from '../../utils/format'

/** Yük % metni: ısı haritası, detay tablosu ve CSV aynı metni kullanır (R12, R18). */
export function capacityLoadText(cell: CapacityCell): string {
  return cell.notComputable ? NOT_CALCULABLE_LABEL : formatPercent(cell.loadPct)
}

/** Makine-hafta yükü CSV sütunları (Kapasite ekranı ve Pano makine paneli). */
export const CAPACITY_CSV_COLUMNS: readonly CsvColumn<CapacityCell>[] = [
  { header: 'Makine', value: (r) => r.machineCode },
  { header: 'Makine Adı', value: (r) => r.machineName ?? '' },
  { header: 'Hafta', value: (r) => String(r.week) },
  { header: 'Planlı Saat', value: (r) => formatDecimal(r.plannedHours) },
  { header: 'Planlı Duruş (saat)', value: (r) => formatDecimal(r.plannedDowntimeHours) },
  { header: 'Kullanılabilir Saat', value: (r) => formatDecimal(r.availableHours) },
  { header: 'Gereken Saat', value: (r) => formatDecimal(r.requiredHours) },
  { header: 'Yük %', value: capacityLoadText },
  { header: 'Durum', value: (r) => (r.notComputable ? NOT_CALCULABLE_LABEL : CAPACITY_STATUS_LABELS[r.status]) },
]

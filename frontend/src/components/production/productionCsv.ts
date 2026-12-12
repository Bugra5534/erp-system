// Üretim Kayıtları CSV sütunları (R12). Rapor Dışa Aktarma da bunları kullanır.
import type { ProductionRecord } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDate, formatDateTime, formatDecimal, formatInteger, formatPercent } from '../../utils/format'

function optionalMinutes(value: number | undefined): string {
  return value === undefined ? '' : formatDecimal(value)
}

/** Üretim Kayıtları (spec §3.10). */
export const PRODUCTION_RECORD_CSV_COLUMNS: readonly CsvColumn<ProductionRecord>[] = [
  { header: 'Tarih', value: (r) => formatDate(r.date) },
  { header: 'Makine', value: (r) => r.machineCode },
  { header: 'Sipariş', value: (r) => r.orderId ?? '' },
  { header: 'Çalışma Süresi (dk)', value: (r) => formatDecimal(r.runTimeMin) },
  { header: 'Toplam Adet', value: (r) => formatInteger(r.totalUnits) },
  { header: 'Sağlam Adet', value: (r) => formatInteger(r.goodUnits) },
  { header: 'Hurda Adet', value: (r) => formatInteger(r.scrapUnits) },
  { header: 'Fire %', value: (r) => formatPercent(r.scrapRatePct) },
  { header: 'Duruş (dk)', value: (r) => optionalMinutes(r.downtimeMin) },
  { header: 'Kaydeden', value: (r) => r.createdBy },
  { header: 'Kayıt Zamanı', value: (r) => formatDateTime(r.createdAt) },
]

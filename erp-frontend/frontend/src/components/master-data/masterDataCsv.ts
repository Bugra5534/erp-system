import { ITEM_TYPE_LABELS, NOT_CALCULABLE_LABEL, type ItemMasterRow, type MachineMasterRow, type ShiftCalendarRow } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import {
  formatCycleTime,
  formatDate,
  formatDecimal,
  formatFixed2,
  formatPercent,
  formatProcessTime,
  formatQuantity,
  formatRop,
  formatServiceLevel,
} from '../../utils/format'
import { zValueFor } from '../../services/masterDataService'

// Ana veri ekranlarının CSV sütunları (R12: ekrandaki biçimle aynı).

export const ITEM_CSV_COLUMNS: readonly CsvColumn<ItemMasterRow>[] = [
  { header: 'Kalem Kodu', value: (r) => r.itemCode },
  { header: 'Kalem Adı', value: (r) => r.name },
  { header: 'Tür', value: (r) => ITEM_TYPE_LABELS[r.itemType] },
  { header: 'Birim', value: (r) => r.unit },
  { header: 'Açılış Bakiyesi', value: (r) => formatQuantity(r.openingBalance, r.unit) },
  { header: 'Ortalama Günlük Talep (d)', value: (r) => formatDecimal(r.avgDailyDemand) },
  { header: 'Talep Std. Sapması (σd)', value: (r) => formatDecimal(r.demandStdDev) },
  { header: 'Tedarik Süresi (L, gün)', value: (r) => formatDecimal(r.leadTimeDays) },
  { header: 'Hizmet Düzeyi', value: (r) => formatServiceLevel(r.serviceLevel) },
  { header: 'z', value: (r) => formatFixed2(zValueFor(r.serviceLevel)) },
  { header: 'ROP', value: (r) => formatRop(r.rop) },
  { header: 'EOQ', value: (r) => (r.eoq === undefined ? '' : formatQuantity(r.eoq, r.unit)) },
  { header: 'Durum', value: (r) => (r.active ? 'Aktif' : 'Pasif') },
  {
    header: 'Ürün Ağacı',
    value: (r) => r.bom.map((line) => `${line.materialCode} × ${formatDecimal(line.qtyPerUnit)}`).join(', '),
  },
]

export const MACHINE_CSV_COLUMNS: readonly CsvColumn<MachineMasterRow>[] = [
  { header: 'Makine Kodu', value: (r) => r.machineCode },
  { header: 'Makine Adı', value: (r) => r.name },
  { header: 'İdeal Çevrim Süresi (dk/adet)', value: (r) => formatCycleTime(r.idealCycleTimeMin) },
  { header: 'Planlanmış İşlem Süresi (saat/adet)', value: (r) => formatProcessTime(r.processTimeHoursPerUnit) },
  { header: 'Varsayılan Haftalık Planlı Saat', value: (r) => formatDecimal(r.defaultWeeklyHours) },
  { header: 'Durum', value: (r) => (r.active ? 'Aktif' : 'Pasif') },
  { header: 'Bağlı Ürünler', value: (r) => r.usage.productCodes.join(', ') },
  { header: 'Açık Sipariş', value: (r) => String(r.usage.openOrderCount) },
  { header: 'Toplam Sipariş', value: (r) => String(r.usage.orderCount) },
  { header: 'Üretim Kaydı', value: (r) => String(r.usage.productionRecordCount) },
]

export const SHIFT_CSV_COLUMNS: readonly CsvColumn<ShiftCalendarRow>[] = [
  { header: 'Makine', value: (r) => r.machineCode },
  { header: 'Makine Adı', value: (r) => r.machineName ?? '' },
  { header: 'Hafta', value: (r) => String(r.week) },
  { header: 'Başlangıç', value: (r) => (r.weekStart ? formatDate(r.weekStart) : '') },
  { header: 'Bitiş', value: (r) => (r.weekEnd ? formatDate(r.weekEnd) : '') },
  { header: 'Planlı Saat', value: (r) => formatDecimal(r.plannedHours) },
  { header: 'Planlı Duruş (saat)', value: (r) => formatDecimal(r.plannedDowntimeHours) },
  { header: 'Kullanılabilir Saat', value: (r) => formatDecimal(r.availableHours) },
  { header: 'Gereken Saat', value: (r) => formatDecimal(r.requiredHours) },
  { header: 'Yük %', value: (r) => (r.loadPct === 'hesaplanamaz' ? NOT_CALCULABLE_LABEL : formatPercent(r.loadPct)) },
]

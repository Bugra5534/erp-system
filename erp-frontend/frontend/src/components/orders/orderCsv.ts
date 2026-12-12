import {
  ORDER_FLAG_LABELS,
  ORDER_STATUS_LABELS,
  type OrderRow,
  type OrderTransition,
} from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDate, formatDateTime, formatQuantity } from '../../utils/format'
import { activeFlags } from '../../services/orderRules'

/** Bayrak metni: ekrandaki etiketlerle aynı ("Termin Riski, Aşırı Yük"); yoksa boş. */
export function orderFlagsText(flags: OrderRow['flags']): string {
  return activeFlags(flags)
    .map((flag) => ORDER_FLAG_LABELS[flag])
    .join(', ')
}

/** Sipariş Listesi CSV'si: ekrandaki sütunlar ve biçimle aynı (R12); son geçiş kullanıcı ve zaman ayrı sütunda. */
export const ORDER_CSV_COLUMNS: readonly CsvColumn<OrderRow>[] = [
  { header: 'Sipariş No', value: (r) => r.id },
  { header: 'Ürün Kodu', value: (r) => r.productCode },
  { header: 'Ürün Adı', value: (r) => r.productName },
  { header: 'Miktar', value: (r) => formatQuantity(r.qty, r.unit) },
  { header: 'Birim', value: (r) => r.unit },
  { header: 'Makine', value: (r) => r.machineCode },
  { header: 'Planlı Hafta', value: (r) => String(r.week) },
  { header: 'Teslim Tarihi', value: (r) => (r.dueDate ? formatDate(r.dueDate) : '') },
  { header: 'Durum', value: (r) => ORDER_STATUS_LABELS[r.status] },
  { header: 'Bayraklar', value: (r) => orderFlagsText(r.flags) },
  { header: 'Teslim Edildi', value: (r) => (r.deliveredAt ? formatDate(r.deliveredAt) : '') },
  { header: 'Son Geçiş Kullanıcısı', value: (r) => r.lastTransition?.byUser ?? '' },
  { header: 'Son Geçiş Zamanı', value: (r) => (r.lastTransition ? formatDateTime(r.lastTransition.at) : '') },
]

/** Sipariş Detayı → Durum Geçiş Kaydı CSV'si (spec §3.7, R10). */
export const TRANSITION_CSV_COLUMNS: readonly CsvColumn<OrderTransition>[] = [
  { header: 'Sipariş No', value: (t) => t.orderId },
  { header: 'Önceki Durum', value: (t) => (t.from ? ORDER_STATUS_LABELS[t.from] : '') },
  { header: 'Yeni Durum', value: (t) => ORDER_STATUS_LABELS[t.to] },
  { header: 'Kullanıcı', value: (t) => t.byUser },
  { header: 'Zaman', value: (t) => (t.at ? formatDateTime(t.at) : '') },
  { header: 'Gerekçe', value: (t) => t.reason ?? '' },
]

import { ALERT_LEVEL_LABELS, ALERT_TYPE_LABELS, type Alert } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDateTime, formatQuantity, formatRop } from '../../utils/format'

/** Uyarı Listesi CSV sütunları (R12: ekrandaki değerlerle aynı biçim). */
export const ALERT_CSV_COLUMNS: readonly CsvColumn<Alert>[] = [
  { header: 'Uyarı No', value: (a) => a.id },
  { header: 'Zaman Damgası', value: (a) => (a.createdAt ? formatDateTime(a.createdAt) : '') },
  { header: 'Tür', value: (a) => ALERT_TYPE_LABELS[a.type] },
  { header: 'Önem', value: (a) => ALERT_LEVEL_LABELS[a.level] },
  { header: 'Kalem Kodu', value: (a) => a.itemCode ?? '' },
  { header: 'Kalem Adı', value: (a) => a.itemName ?? '' },
  { header: 'Makine', value: (a) => a.machineCode ?? '' },
  { header: 'Hafta', value: (a) => (a.week === undefined ? '' : String(a.week)) },
  { header: 'Sipariş No', value: (a) => a.orderId ?? '' },
  { header: 'Mesaj', value: (a) => a.message },
  {
    header: 'Oluşma Anı Bakiye',
    value: (a) => (a.balanceAtRaise === undefined ? '' : formatQuantity(a.balanceAtRaise, a.unit ?? '')),
  },
  { header: 'Oluşma Anı ROP', value: (a) => (a.ropAtRaise === undefined ? '' : formatRop(a.ropAtRaise)) },
  {
    header: 'Önerilen Sipariş Miktarı',
    value: (a) => (a.suggestedQty === undefined ? '' : formatQuantity(a.suggestedQty, a.unit ?? '')),
  },
  { header: 'Birim', value: (a) => a.unit ?? '' },
  { header: 'Durum', value: (a) => (a.seen ? 'Görüldü' : 'Görülmemiş') },
  { header: 'Gören', value: (a) => a.seenBy ?? '' },
  { header: 'Görülme Zamanı', value: (a) => (a.seenAt ? formatDateTime(a.seenAt) : '') },
]

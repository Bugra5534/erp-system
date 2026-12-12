// Stok ekranlarının CSV sütunları (R12: ekrandaki biçimle aynı). Rapor Dışa Aktarma da bunları kullanır.
import { STOCK_STATUS_LABELS, STOCK_TX_KIND_LABELS, type StockBalance, type StockTxRow } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDate, formatDateTime, formatQuantity, formatRop } from '../../utils/format'

/** Stok Bakiyeleri (spec §3.3). */
export const STOCK_BALANCE_CSV_COLUMNS: readonly CsvColumn<StockBalance>[] = [
  { header: 'Kalem Kodu', value: (r) => r.itemCode },
  { header: 'Kalem Adı', value: (r) => r.name },
  { header: 'Birim', value: (r) => r.unit },
  { header: 'Güncel Bakiye', value: (r) => formatQuantity(r.balance, r.unit) },
  { header: 'ROP', value: (r) => formatRop(r.rop) },
  { header: 'Durum', value: (r) => STOCK_STATUS_LABELS[r.status] },
  {
    header: 'Önerilen Sipariş Miktarı',
    value: (r) => (r.suggestedOrderQty === undefined ? '' : formatQuantity(r.suggestedOrderQty, r.unit)),
  },
  { header: 'Son İşlem Kullanıcısı', value: (r) => r.lastTxBy ?? '' },
  { header: 'Son İşlem Zamanı', value: (r) => (r.lastTxAt ? formatDateTime(r.lastTxAt) : '') },
]

/** ROP Altındaki Kalemler (spec §3.6). */
export const BELOW_ROP_CSV_COLUMNS: readonly CsvColumn<StockBalance>[] = [
  { header: 'Kalem Kodu', value: (r) => r.itemCode },
  { header: 'Kalem Adı', value: (r) => r.name },
  { header: 'Birim', value: (r) => r.unit },
  { header: 'Güncel Bakiye', value: (r) => formatQuantity(r.balance, r.unit) },
  { header: 'ROP', value: (r) => formatRop(r.rop) },
  { header: 'Durum', value: (r) => STOCK_STATUS_LABELS[r.status] },
  {
    header: 'Önerilen Sipariş Miktarı',
    value: (r) => (r.suggestedOrderQty === undefined ? '' : formatQuantity(r.suggestedOrderQty, r.unit)),
  },
  { header: 'Uyarı Zamanı', value: (r) => (r.alertAt ? formatDateTime(r.alertAt) : '') },
]

/** Stok İşlem Defteri (spec §3.5). */
export const STOCK_LEDGER_CSV_COLUMNS: readonly CsvColumn<StockTxRow>[] = [
  { header: 'Tarih', value: (r) => formatDate(r.date) },
  { header: 'Kalem Kodu', value: (r) => r.itemCode },
  { header: 'Kalem Adı', value: (r) => r.itemName },
  { header: 'İşlem Türü', value: (r) => STOCK_TX_KIND_LABELS[r.kind] },
  { header: 'Miktar', value: (r) => `${r.direction === 1 ? '+' : '-'}${formatQuantity(r.qty, r.unit)}` },
  { header: 'Birim', value: (r) => r.unit },
  { header: 'Kaydeden', value: (r) => r.createdBy },
  { header: 'Kayıt Zamanı', value: (r) => formatDateTime(r.createdAt) },
]

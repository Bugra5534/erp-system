// Pano panel tabloları için CSV sütunları (R12): ekrandaki metinle birebir aynı.
import {
  NOT_CALCULABLE_LABEL,
  ORDER_FLAG_LABELS,
  ORDER_STATUS_LABELS,
  STOCK_STATUS_LABELS,
  type QualityFlaggedOrder,
  type StockBalance,
} from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatInteger, formatPercent, formatQuantity, formatRop } from '../../utils/format'

export const STOCK_PANEL_CSV_COLUMNS: readonly CsvColumn<StockBalance>[] = [
  { header: 'Kalem Kodu', value: (r) => r.itemCode },
  { header: 'Kalem Adı', value: (r) => r.name },
  { header: 'Birim', value: (r) => r.unit },
  { header: 'Bakiye', value: (r) => formatQuantity(r.balance, r.unit) },
  { header: 'ROP', value: (r) => formatRop(r.rop) },
  { header: 'Durum', value: (r) => STOCK_STATUS_LABELS[r.status] },
]

/** Fire % metni: sunucu göndermezse "Hesaplanamaz" (R18). */
export function orderScrapText(order: QualityFlaggedOrder): string {
  return order.scrapRatePct === undefined ? NOT_CALCULABLE_LABEL : formatPercent(order.scrapRatePct)
}

export const QUALITY_ORDERS_CSV_COLUMNS: readonly CsvColumn<QualityFlaggedOrder>[] = [
  { header: 'Sipariş No', value: (r) => r.id },
  { header: 'Ürün', value: (r) => r.productCode },
  { header: 'Makine', value: (r) => r.machineCode },
  { header: 'Hafta', value: (r) => String(r.week) },
  { header: 'Durum', value: (r) => ORDER_STATUS_LABELS[r.status] },
  { header: 'Üretilen Adet', value: (r) => (r.producedUnits === undefined ? '' : formatInteger(r.producedUnits)) },
  { header: 'Hurda Adet', value: (r) => (r.scrapUnits === undefined ? '' : formatInteger(r.scrapUnits)) },
  { header: 'Fire %', value: orderScrapText },
  { header: 'İşaret', value: () => ORDER_FLAG_LABELS.qualityFlag },
]

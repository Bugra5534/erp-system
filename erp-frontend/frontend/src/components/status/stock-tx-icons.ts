import { ArrowDownToLine, ArrowUpFromLine, PackagePlus, Truck, Undo2, type LucideIcon } from 'lucide-react'
import type { StockTxKind } from '../../types/erp'

/** İşlem türü simgeleri; badge, form ve filtrelerde aynı simge kullanılır. */
export const STOCK_TX_KIND_ICONS: Record<StockTxKind, LucideIcon> = {
  giris: ArrowDownToLine,
  mamul_girisi: PackagePlus,
  cikis: ArrowUpFromLine,
  teslim: Truck,
  ters_kayit: Undo2,
}

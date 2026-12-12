import { Link } from 'react-router-dom'
import { BookOpenText } from 'lucide-react'
import { cn } from '../../lib/cn'
import { stockLedgerPath } from '../../navigation/routes'
import type { StockBalance } from '../../types/erp'
import { formatDateTime } from '../../utils/format'
import { focusRing } from '../ui/styles'
import { Quantity } from './Quantity'

// Stok ekranlarında ortak hücre içerikleri (tablo ve mobil kart aynı bileşeni kullanır).

/** Son işlem: kullanıcı + gg.aa.yyyy ss:dd (spec §3.3). */
export function LastTx({ row }: { row: StockBalance }) {
  if (!row.lastTxAt) return <span className="text-slate-500 dark:text-slate-400">Hareket yok</span>
  return (
    <span className="flex flex-col">
      <span>{row.lastTxBy}</span>
      <time dateTime={row.lastTxAt} className="text-xs text-slate-600 tabular-nums dark:text-slate-400">
        {formatDateTime(row.lastTxAt)}
      </time>
    </span>
  )
}

/** EOQ yalnızca bakiye ≤ ROP iken gelir (R15); yoksa tire. */
export function SuggestedQty({ row }: { row: StockBalance }) {
  if (row.suggestedOrderQty === undefined) {
    return (
      <span className="text-slate-500 dark:text-slate-400">
        <span aria-hidden="true">—</span>
        <span className="sr-only">Öneri yok</span>
      </span>
    )
  }
  return <Quantity value={row.suggestedOrderQty} unit={row.unit} />
}

/** Kalem filtreli İşlem Defteri bağlantısı. `compact`: tablo satırı için yalnızca simge. */
export function LedgerLink({ itemCode, compact = false }: { itemCode: string; compact?: boolean }) {
  return (
    <Link
      to={stockLedgerPath(itemCode)}
      aria-label={compact ? `${itemCode} işlem defterini aç` : undefined}
      title={compact ? 'İşlem defterini aç' : undefined}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-500/10',
        focusRing,
        compact ? 'h-9 w-9 justify-center' : 'min-h-11 px-2',
      )}
    >
      <BookOpenText className="h-4 w-4 shrink-0" aria-hidden="true" />
      {!compact && 'İşlem defterini aç'}
    </Link>
  )
}

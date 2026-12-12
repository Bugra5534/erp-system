import { ArrowRight, CircleAlert } from 'lucide-react'
import type { StockTxPreview } from '../../types/erp'
import { StockStatusBadge } from '../status/StatusBadges'
import { Skeleton } from '../ui/Skeleton'
import { Quantity } from './Quantity'

export interface BalancePreviewProps {
  preview: StockTxPreview | undefined
  loading: boolean
  /** Sunucunun önizlemeyi reddetme nedeni (ör. yetersiz bakiye). */
  error: string | null
  /** Önizleme için gerekli alanlar henüz dolmadığında gösterilen yönlendirme. */
  idleText?: string
}

/**
 * "Mevcut bakiye → Yeni bakiye" önizlemesi (spec §3.4). Değerler servis katmanından gelir;
 * bu bileşen hesap yapmaz.
 */
export function BalancePreview({ preview, loading, error, idleText }: BalancePreviewProps) {
  let body
  if (error) {
    body = (
      <p className="flex items-start gap-2 text-sm text-rose-700 dark:text-rose-400">
        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {error}
      </p>
    )
  } else if (loading && !preview) {
    body = (
      <div className="flex items-center gap-4" aria-hidden="true">
        <Skeleton className="h-8 w-28" />
        <Skeleton className="h-4 w-4" />
        <Skeleton className="h-8 w-28" />
      </div>
    )
  } else if (preview) {
    body = (
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div>
          <p className="text-sm text-slate-600 dark:text-slate-400">Mevcut bakiye</p>
          <Quantity value={preview.currentBalance} unit={preview.unit} size="lg" />
        </div>
        <ArrowRight className="h-5 w-5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
        <div>
          <p className="text-sm text-slate-600 dark:text-slate-400">Yeni bakiye</p>
          <Quantity value={preview.newBalance} unit={preview.unit} size="lg" />
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-sm text-slate-600 dark:text-slate-400">Kayıt sonrası durum</p>
          <StockStatusBadge status={preview.newStatus} />
        </div>
      </div>
    )
  } else {
    body = <p className="text-sm text-slate-600 dark:text-slate-400">{idleText}</p>
  }

  return (
    <section
      aria-label="Bakiye önizlemesi"
      aria-live="polite"
      aria-busy={loading || undefined}
      className="rounded-lg border border-slate-200 bg-slate-100/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/60"
    >
      {body}
    </section>
  )
}

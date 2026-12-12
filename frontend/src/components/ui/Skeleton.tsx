import { cn } from '../../lib/cn'

export interface SkeletonProps {
  /** Boyut ve şekil, ör. `h-4 w-32`. */
  className?: string
}

/** Nötr yükleme bloğu; yerleşimi gerçek içerikle eşleştirmek için boyutlandırılır. */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-md bg-slate-200 motion-reduce:animate-none dark:bg-slate-800',
        className,
      )}
    />
  )
}

const cellWidths = ['w-24', 'w-40', 'w-16', 'w-20', 'w-28', 'w-12']

export interface TableSkeletonProps {
  rows?: number
  columns?: number
  /** Ekran okuyucuya bildirilecek yükleme metni. */
  label?: string
  className?: string
}

/** Tablo yerleşimini taklit eden yükleme durumu. */
export function TableSkeleton({
  rows = 5,
  columns = 4,
  label = 'Veriler yükleniyor',
  className,
}: TableSkeletonProps) {
  return (
    <div
      role="status"
      className={cn(
        'overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
    >
      <span className="sr-only">{label}</span>
      <div className="flex gap-6 border-b border-slate-200 bg-slate-100/70 px-3 py-3 dark:border-slate-800 dark:bg-slate-800/60">
        {Array.from({ length: columns }, (_, col) => (
          <Skeleton key={col} className="h-3.5 w-20" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          className="flex gap-6 border-b border-slate-200 px-3 py-3 last:border-b-0 dark:border-slate-800"
        >
          {Array.from({ length: columns }, (_, col) => (
            <Skeleton key={col} className={cn('h-4', cellWidths[(row + col) % cellWidths.length])} />
          ))}
        </div>
      ))}
    </div>
  )
}

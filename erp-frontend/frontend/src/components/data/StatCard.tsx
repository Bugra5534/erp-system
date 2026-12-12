import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import { Skeleton } from '../ui/Skeleton'

export type StatTone = 'neutral' | 'rose' | 'amber' | 'sky'

const activeToneClasses: Record<StatTone, string> = {
  neutral: 'text-slate-900 dark:text-slate-100',
  rose: 'text-rose-700 dark:text-rose-400',
  amber: 'text-amber-700 dark:text-amber-400',
  sky: 'text-sky-700 dark:text-sky-400',
}

export interface StatCardProps {
  icon: LucideIcon
  label: string
  /** `undefined`: yükleniyor (iskelet gösterilir). */
  value: number | undefined
  /** Değer > 0 iken sayı ve simge bu tonla vurgulanır. */
  tone?: StatTone
  detail?: ReactNode
}

/** Özet sayı kartı (ör. görülmemiş uyarı sayısı). Liste içinde (`<ul>`) kullanılır. */
export function StatCard({ icon: Icon, label, value, tone = 'neutral', detail }: StatCardProps) {
  const active = value !== undefined && value > 0
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <p className="flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-400">
        <Icon className={cn('h-4 w-4 shrink-0', active && activeToneClasses[tone])} aria-hidden="true" />
        {label}
      </p>
      {value === undefined ? (
        <Skeleton className="mt-3 h-8 w-12" />
      ) : (
        <p
          className={cn(
            'mt-2 text-2xl font-semibold tabular-nums',
            active ? activeToneClasses[tone] : 'text-slate-900 dark:text-slate-100',
          )}
        >
          {value}
        </p>
      )}
      {detail && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{detail}</p>}
    </li>
  )
}

import type { ReactNode } from 'react'
import { CircleCheck, CircleX, Info, Minus, TriangleAlert, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'

/** spec §4.4: 5 renkli badge sistemi. Simge + metin her zaman birlikte gösterilir. */
export type BadgeTone = 'emerald' | 'amber' | 'rose' | 'sky' | 'slate'

const toneClasses: Record<BadgeTone, string> = {
  emerald:
    'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30',
  amber:
    'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30',
  rose: 'bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/30',
  sky: 'bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/30',
  slate:
    'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-500/30',
}

/** `icon` verilmediğinde kullanılan varsayılan simgeler (spec §4.4). */
const defaultIcons: Record<BadgeTone, LucideIcon> = {
  emerald: CircleCheck,
  amber: TriangleAlert,
  rose: CircleX,
  sky: Info,
  slate: Minus,
}

export interface BadgeProps {
  tone: BadgeTone
  /** lucide-react simgesi; verilmezse tonun varsayılan simgesi kullanılır. */
  icon?: LucideIcon
  /** Görünür metin (zorunlu): bilgi yalnızca renkle verilmez (R13). */
  children: ReactNode
  className?: string
}

export function Badge({ tone, icon, children, className }: BadgeProps) {
  const Icon = icon ?? defaultIcons[tone]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        toneClasses[tone],
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  )
}

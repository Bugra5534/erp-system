import type { ReactNode } from 'react'
import { CircleAlert, Inbox, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'

/** `empty`: veri yok, eyleme davet · `error`: ne başarısız oldu + yeniden deneme. */
export type EmptyStateVariant = 'empty' | 'error'

export interface EmptyStateProps {
  title: string
  description?: ReactNode
  icon?: LucideIcon
  /** Doğrudan eylem, ör. "Kalem ekle" veya "Yeniden dene" butonu. */
  action?: ReactNode
  variant?: EmptyStateVariant
  className?: string
}

const iconWrapperClasses: Record<EmptyStateVariant, string> = {
  empty:
    'border-slate-200 bg-slate-100/70 text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400',
  error:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300',
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  variant = 'empty',
  className,
}: EmptyStateProps) {
  const Icon = icon ?? (variant === 'error' ? CircleAlert : Inbox)
  return (
    <div
      role={variant === 'error' ? 'alert' : undefined}
      className={cn('flex flex-col items-center px-6 py-12 text-center', className)}
    >
      <span
        className={cn(
          'flex h-11 w-11 items-center justify-center rounded-full border',
          iconWrapperClasses[variant],
        )}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      {description && (
        <div className="mt-1 max-w-md text-sm text-slate-600 dark:text-slate-400">{description}</div>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

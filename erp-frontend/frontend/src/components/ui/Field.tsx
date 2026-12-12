import type { ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import { cn } from '../../lib/cn'
import { fieldErrorId, fieldHintId } from './styles'

export interface FieldProps {
  /** Kontrolün id'si; etiket, ipucu ve hata metni buna bağlanır. */
  id: string
  label?: string
  hint?: string
  error?: string
  required?: boolean
  className?: string
  children: ReactNode
}

/** Görünür etiket + kontrol + ipucu + alan altı hata mesajı (spec §4.3, R8). */
export function Field({ id, label, hint, error, required, className, children }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-slate-900 dark:text-slate-100">
          {label}
          {required && (
            <>
              <span className="ml-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true">
                *
              </span>
              <span className="sr-only"> (zorunlu)</span>
            </>
          )}
        </label>
      )}
      {children}
      {hint && !error && (
        <p id={fieldHintId(id)} className="text-sm text-slate-600 dark:text-slate-400">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={fieldErrorId(id)}
          className="flex items-start gap-1.5 text-sm text-rose-700 dark:text-rose-400"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  )
}

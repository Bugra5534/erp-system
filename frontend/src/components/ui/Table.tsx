import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { cn } from '../../lib/cn'

/**
 * Hücre türü hizalama ve tipografiyi belirler:
 * - text: sola hizalı
 * - numeric: sağa hizalı, tabular-nums, satır kırılmaz
 * - code: SKU / sipariş no gibi kodlar için font-mono
 * - status: badge hücresi, satır kırılmaz
 */
export type CellVariant = 'text' | 'numeric' | 'code' | 'status'

const cellVariantClasses: Record<CellVariant, string> = {
  text: 'text-left',
  numeric: 'text-right tabular-nums whitespace-nowrap',
  code: 'text-left font-mono text-xs whitespace-nowrap',
  status: 'text-left whitespace-nowrap',
}

export interface TableProps extends ComponentPropsWithoutRef<'table'> {
  /** Ekran okuyucular için tablo başlığı. */
  caption: string
  /** Yapışkan başlığın çalışması için dikey sınır, ör. `max-h-[60vh]`. */
  maxHeightClass?: string
  children: ReactNode
}

/** Yatay kaydırılabilir kapsayıcı içinde tablo (md tablet ve masaüstü). */
export function Table({ caption, maxHeightClass, className, children, ...rest }: TableProps) {
  return (
    <div
      className={cn(
        'relative w-full rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
        maxHeightClass ? cn('overflow-auto', maxHeightClass) : 'overflow-x-auto',
      )}
    >
      <table
        className={cn('w-full border-collapse text-sm text-slate-900 dark:text-slate-100', className)}
        {...rest}
      >
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  )
}

export function TableHead({ className, ...rest }: ComponentPropsWithoutRef<'thead'>) {
  return <thead className={className} {...rest} />
}

export function TableBody({ className, ...rest }: ComponentPropsWithoutRef<'tbody'>) {
  return <tbody className={className} {...rest} />
}

export function TableRow({ className, ...rest }: ComponentPropsWithoutRef<'tr'>) {
  return (
    <tr
      className={cn(
        'border-b border-slate-200 transition-colors duration-150 last:border-b-0 hover:bg-slate-50 motion-reduce:transition-none dark:border-slate-800 dark:hover:bg-slate-800/40',
        className,
      )}
      {...rest}
    />
  )
}

export interface TableHeaderCellProps extends ComponentPropsWithoutRef<'th'> {
  variant?: CellVariant
  /** true: uzun başlık alt satıra iner (çok sütunlu tablolarda yatay kaydırmayı azaltır). */
  wrap?: boolean
}

export function TableHeaderCell({
  variant = 'text',
  scope = 'col',
  wrap = false,
  className,
  ...rest
}: TableHeaderCellProps) {
  return (
    <th
      scope={scope}
      className={cn(
        'sticky top-0 z-10 border-b border-slate-200 bg-slate-100 px-3 py-2.5 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300',
        wrap ? 'align-bottom leading-snug' : 'whitespace-nowrap',
        variant === 'numeric' ? 'text-right' : 'text-left',
        className,
      )}
      {...rest}
    />
  )
}

export interface TableCellProps extends ComponentPropsWithoutRef<'td'> {
  variant?: CellVariant
}

export function TableCell({ variant = 'text', className, ...rest }: TableCellProps) {
  return (
    <td
      className={cn('px-3 py-2.5 align-middle', cellVariantClasses[variant], className)}
      {...rest}
    />
  )
}

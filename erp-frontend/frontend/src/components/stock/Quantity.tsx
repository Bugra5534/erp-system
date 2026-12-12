import { cn } from '../../lib/cn'
import { formatQuantity, formatRop } from '../../utils/format'

export interface QuantityProps {
  value: number
  unit: string
  /** `rop`: her zaman 2 ondalık (spec §3.3). `quantity`: adette tam sayı, diğerlerinde ≤ 2 ondalık. */
  format?: 'quantity' | 'rop'
  /** Hareket yönü verilirse önüne + / − eklenir. */
  direction?: 1 | -1
  /** `lg`: mobil kartlarda büyük sayı. */
  size?: 'md' | 'lg'
  className?: string
}

/** Sayı + birim: sağa hizalı tablolarda hizalanması için `tabular-nums` (spec §3 ortak kurallar). */
export function Quantity({ value, unit, format = 'quantity', direction, size = 'md', className }: QuantityProps) {
  const text = format === 'rop' ? formatRop(value) : formatQuantity(value, unit)
  const sign = direction === undefined ? '' : direction === 1 ? '+' : '−'
  return (
    <span className={cn('whitespace-nowrap tabular-nums', className)}>
      <span className={cn(size === 'lg' ? 'text-xl font-semibold' : 'font-medium')}>
        {sign}
        {text}
      </span>{' '}
      <span className="text-sm font-normal text-slate-500 dark:text-slate-400">{unit}</span>
    </span>
  )
}

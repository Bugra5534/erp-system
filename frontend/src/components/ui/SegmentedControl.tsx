import { useId } from 'react'
import { CircleAlert, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import { fieldErrorId } from './styles'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: LucideIcon
  /** Seçeneğin yanında gösterilen sayı (ör. filtre sonucu adedi). */
  count?: number
}

/** `md`: yoğun araç çubukları · `touch`: saha formları, min 44 px (spec §2.3). */
export type SegmentedSize = 'md' | 'touch'

const sizeClasses: Record<SegmentedSize, string> = {
  md: 'min-h-10 px-3 text-sm md:min-h-9',
  touch: 'min-h-11 px-4 text-base',
}

export interface SegmentedControlProps<T extends string> {
  /** fieldset id'si; doğrulama hatasında ilk seçeneğe odaklanmak için. */
  id?: string
  /** Grup etiketi (fieldset legend). */
  label: string
  /** Etiketi görsel olarak gizler; ekran okuyucu yine okur. */
  hideLabel?: boolean
  value: T
  onChange: (value: T) => void
  options: readonly SegmentedOption<T>[]
  size?: SegmentedSize
  required?: boolean
  error?: string
  /** Seçeneklerin yerleşimi, ör. `grid grid-cols-2 sm:grid-cols-4`. */
  optionsClassName?: string
  className?: string
}

/**
 * Yerel radyo düğmeleriyle tek seçim grubu: ok tuşlarıyla gezinme ve form
 * erişilebilirliği tarayıcıdan gelir.
 */
export function SegmentedControl<T extends string>({
  id,
  label,
  hideLabel = false,
  value,
  onChange,
  options,
  size = 'md',
  required,
  error,
  optionsClassName,
  className,
}: SegmentedControlProps<T>) {
  const name = useId()
  const errorId = fieldErrorId(name)

  return (
    <fieldset
      id={id}
      className={cn('flex min-w-0 flex-col gap-1.5', className)}
      aria-describedby={error ? errorId : undefined}
    >
      <legend
        className={cn(
          'mb-1.5 text-sm font-medium text-slate-900 dark:text-slate-100',
          hideLabel && 'sr-only',
        )}
      >
        {label}
        {required && (
          <>
            <span className="ml-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true">
              *
            </span>
            <span className="sr-only"> (zorunlu)</span>
          </>
        )}
      </legend>
      <div className={cn('flex flex-wrap gap-2', optionsClassName)}>
        {options.map((option) => {
          const Icon = option.icon
          const checked = option.value === value
          return (
            <label
              key={option.value}
              className={cn(
                'relative inline-flex cursor-pointer items-center justify-center gap-2 rounded-md border font-medium whitespace-nowrap transition-colors duration-150 select-none motion-reduce:transition-none',
                'has-focus-visible:ring-2 has-focus-visible:ring-indigo-500 has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-white dark:has-focus-visible:ring-offset-slate-950',
                sizeClasses[size],
                checked
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-500/10 dark:text-indigo-300'
                  : error
                    ? 'border-rose-500 bg-white text-slate-700 hover:bg-slate-50 dark:border-rose-400 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {Icon && (
                <Icon className={size === 'touch' ? 'h-5 w-5 shrink-0' : 'h-4 w-4 shrink-0'} aria-hidden="true" />
              )}
              <span>{option.label}</span>
              {option.count !== undefined && (
                <span
                  className={cn(
                    'rounded-full px-1.5 text-xs tabular-nums',
                    checked
                      ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
                  )}
                >
                  {option.count}
                </span>
              )}
            </label>
          )
        })}
      </div>
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-rose-700 dark:text-rose-400">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </fieldset>
  )
}

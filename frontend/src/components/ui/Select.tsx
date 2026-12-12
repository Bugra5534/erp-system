import { useId, type ComponentPropsWithRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '../../lib/cn'
import { Field } from './Field'
import { describedBy, fieldControlClasses, type FieldSize } from './styles'

export interface SelectProps extends Omit<ComponentPropsWithRef<'select'>, 'size'> {
  label?: string
  hint?: string
  error?: string
  size?: FieldSize
  containerClassName?: string
}

/** Yerel `<select>`; seçenekler `<option>` çocukları olarak verilir. */
export function Select({
  label,
  hint,
  error,
  size = 'md',
  id,
  required,
  className,
  containerClassName,
  children,
  ...rest
}: SelectProps) {
  const autoId = useId()
  const selectId = id ?? autoId
  const hasField = Boolean(label || hint || error)

  const control = (
    <div className="relative">
      <select
        id={selectId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(selectId, hint, error)}
        className={cn(
          fieldControlClasses(size, Boolean(error)),
          'cursor-pointer appearance-none pr-9',
          className,
        )}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400"
        aria-hidden="true"
      />
    </div>
  )

  if (!hasField) return control

  return (
    <Field
      id={selectId}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={containerClassName}
    >
      {control}
    </Field>
  )
}

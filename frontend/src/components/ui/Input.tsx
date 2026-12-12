import { useId, type ComponentPropsWithRef } from 'react'
import { cn } from '../../lib/cn'
import { Field } from './Field'
import { describedBy, fieldControlClasses, type FieldSize } from './styles'

export interface InputProps extends Omit<ComponentPropsWithRef<'input'>, 'size'> {
  /** Görünür etiket. Verilmezse çağıran taraf `aria-label` veya harici `<label htmlFor>` sağlamalıdır. */
  label?: string
  hint?: string
  /** Alan altı hata mesajı; verildiğinde `aria-invalid` ayarlanır. */
  error?: string
  size?: FieldSize
  /** Etiket/ipucu sarmalayıcısına uygulanır. */
  containerClassName?: string
}

export function Input({
  label,
  hint,
  error,
  size = 'md',
  id,
  required,
  className,
  containerClassName,
  ...rest
}: InputProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const hasField = Boolean(label || hint || error)

  const input = (
    <input
      id={inputId}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(inputId, hint, error)}
      className={cn(fieldControlClasses(size, Boolean(error)), className)}
      {...rest}
    />
  )

  if (!hasField) return input

  return (
    <Field
      id={inputId}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={containerClassName}
    >
      {input}
    </Field>
  )
}

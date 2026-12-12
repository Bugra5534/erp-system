import { useId, type ComponentPropsWithRef } from 'react'
import { cn } from '../../lib/cn'
import { Field } from './Field'
import { describedBy, fieldControlClasses } from './styles'

export interface TextareaProps extends ComponentPropsWithRef<'textarea'> {
  label?: string
  hint?: string
  /** Alan altı hata mesajı; verildiğinde `aria-invalid` ayarlanır. */
  error?: string
  containerClassName?: string
}

/** Çok satırlı metin (gerekçe, not). Input ile aynı kenarlık, odak ve hata görünümü. */
export function Textarea({
  label,
  hint,
  error,
  id,
  required,
  rows = 3,
  className,
  containerClassName,
  ...rest
}: TextareaProps) {
  const autoId = useId()
  const textareaId = id ?? autoId

  const control = (
    <textarea
      id={textareaId}
      rows={rows}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(textareaId, hint, error)}
      className={cn(fieldControlClasses('md', Boolean(error)), 'h-auto min-h-20 py-2 leading-relaxed md:h-auto', className)}
      {...rest}
    />
  )

  if (!label && !hint && !error) return control

  return (
    <Field id={textareaId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
      {control}
    </Field>
  )
}

import type { ComponentPropsWithRef } from 'react'
import { LoaderCircle, type LucideIcon } from 'lucide-react'
import { buttonClasses, type ButtonSize, type ButtonVariant } from './styles'

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Metnin solunda gösterilen lucide ikonu. `size="icon"` ile birlikte `aria-label` zorunludur. */
  icon?: LucideIcon
  /** İstek sürerken butonu kilitler ve dönen simge gösterir. */
  loading?: boolean
  /** Yükleme sırasında gösterilecek metin, ör. "Kaydediliyor…". */
  loadingText?: string
}

export function Button({
  variant = 'primary',
  size = 'md',
  icon: Icon,
  loading = false,
  loadingText,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  const iconClass = size === 'touch' ? 'h-5 w-5 shrink-0' : 'h-4 w-4 shrink-0'

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, className })}
      {...rest}
    >
      {loading ? (
        <LoaderCircle
          className={`${iconClass} animate-spin motion-reduce:animate-none`}
          aria-hidden="true"
        />
      ) : (
        Icon && <Icon className={iconClass} aria-hidden="true" />
      )}
      {loading && loadingText ? loadingText : children}
    </button>
  )
}

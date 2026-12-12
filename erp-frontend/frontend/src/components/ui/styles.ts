import { cn } from '../../lib/cn'

/** Tüm etkileşimli öğelerde ortak, her iki temada görünür klavye odağı. */
export const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950'

// ---- Button ----
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
/** `touch`: saha (depo/vardiya) ekranları için min 44 px (spec §2.3). */
export type ButtonSize = 'sm' | 'md' | 'touch' | 'icon'

const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60'

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-indigo-600 text-white hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500',
  secondary:
    'border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
  ghost:
    'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500',
}

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-10 px-3 text-sm md:h-8',
  md: 'h-10 px-4 text-sm md:h-9',
  touch: 'min-h-11 px-5 text-base',
  icon: 'h-10 w-10 md:h-9 md:w-9',
}

export function buttonClasses({
  variant = 'primary',
  size = 'md',
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}): string {
  return cn(buttonBase, focusRing, buttonVariants[variant], buttonSizes[size], className)
}

// ---- Input / Select ----
/** `touch`: saha formları için min 44 px ve büyük metin (spec §2.3). */
export type FieldSize = 'sm' | 'md' | 'touch'

const fieldBase =
  'block w-full rounded-md border bg-white text-slate-900 placeholder:text-slate-400 transition-colors duration-150 motion-reduce:transition-none dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-400 read-only:bg-slate-100/70 dark:read-only:bg-slate-800/60'

const fieldSizes: Record<FieldSize, string> = {
  sm: 'h-10 px-2.5 text-sm md:h-8',
  md: 'h-10 px-3 text-sm md:h-9',
  touch: 'min-h-11 px-3.5 text-base',
}

export const fieldHintId = (id: string) => `${id}-hint`
export const fieldErrorId = (id: string) => `${id}-error`

/** Görünen ipucu/hata metinlerinden aria-describedby değerini üretir. Hata varken ipucu gizlenir. */
export function describedBy(id: string, hint?: string, error?: string): string | undefined {
  if (error) return fieldErrorId(id)
  if (hint) return fieldHintId(id)
  return undefined
}

export function fieldControlClasses(size: FieldSize, invalid: boolean): string {
  return cn(
    fieldBase,
    focusRing,
    fieldSizes[size],
    invalid ? 'border-rose-500 dark:border-rose-400' : 'border-slate-300 dark:border-slate-700',
  )
}

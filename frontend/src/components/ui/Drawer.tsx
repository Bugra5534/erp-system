import { useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useDialogBehavior } from '../../hooks/useDialogBehavior'
import { Button } from './Button'

export type DrawerSide = 'left' | 'right'
export type DrawerSize = 'sm' | 'md'

const sizeClasses: Record<DrawerSize, string> = {
  sm: 'w-[85vw] max-w-72',
  md: 'w-full md:max-w-xl',
}

export interface DrawerProps {
  open: boolean
  onClose: () => void
  title: string
  side?: DrawerSide
  size?: DrawerSize
  /** Panel kimliği; açan butonun `aria-controls` değeri için. */
  id?: string
  footer?: ReactNode
  /** Kök kapsayıcıya eklenir (ör. `lg:hidden`). */
  className?: string
  children: ReactNode
}

/** Kenardan kayan panel. Kapalıyken DOM'da kalır ama `inert` olduğu için odaklanamaz. */
export function Drawer({
  open,
  onClose,
  title,
  side = 'left',
  size = 'sm',
  id,
  footer,
  className,
  children,
}: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useDialogBehavior(open, onClose, panelRef)

  const hiddenTransform = side === 'left' ? '-translate-x-full' : 'translate-x-full'

  return createPortal(
    <div
      className={cn('fixed inset-0 z-50 overflow-hidden', !open && 'pointer-events-none', className)}
      inert={!open}
    >
      <div
        className={cn(
          'absolute inset-0 bg-slate-950/50 transition-opacity duration-200 motion-reduce:transition-none',
          open ? 'opacity-100' : 'opacity-0',
        )}
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'absolute inset-y-0 flex flex-col border-slate-200 bg-white text-slate-900 transition-[transform,visibility] duration-200 focus:outline-none motion-reduce:transition-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100',
          side === 'left' ? 'left-0 border-r' : 'right-0 border-l',
          sizeClasses[size],
          open ? 'visible translate-x-0' : cn('invisible', hiddenTransform),
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 dark:border-slate-800">
          <h2 id={titleId} className="truncate text-base font-semibold">
            {title}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            icon={X}
            aria-label="Kapat"
            onClick={onClose}
            className="-mr-2 shrink-0"
          />
        </div>
        <div className="scrollbar-subtle flex-1 overflow-y-auto">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-slate-200 p-4 dark:border-slate-800">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

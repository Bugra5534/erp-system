import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import { buttonClasses, focusRing } from '../ui/styles'

export interface DashboardPanelProps {
  /** Başlık id'si; bölüm bu başlıkla adlandırılır. */
  id: string
  title: string
  question: string
  detail: ReactNode
  /** Başlık satırının sağı: CSV dışa aktarma vb. */
  actions?: ReactNode
  /** Panelin altındaki ayrıntı bağlantıları (iki tık kuralı, spec §2.1). */
  links?: ReactNode
  className?: string
  children: ReactNode
}

/** Pano paneli (spec §3.2): soru başlığı + kısa açıklama + içerik + ayrıntı bağlantıları. */
export function DashboardPanel({ id, title, question, detail, actions, links, className, children }: DashboardPanelProps) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id={id} className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}: {question}
          </h2>
          <div className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{detail}</div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
      {links && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
          {links}
        </div>
      )}
    </section>
  )
}

export interface PanelLinkProps {
  to: string
  icon: LucideIcon
  children: ReactNode
}

/** Panel altındaki metin bağlantısı (≥ 40 px dokunma alanı mobilde). */
export function PanelLink({ to, icon: Icon, children }: PanelLinkProps) {
  return (
    <Link
      to={to}
      className={cn(
        'inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-medium text-indigo-700 underline-offset-4 hover:underline md:min-h-8 dark:text-indigo-300',
        focusRing,
      )}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {children}
    </Link>
  )
}

/** Görülmemiş aktif uyarı sayısı + Uyarılar bağlantısı (spec §3.2 "Ek"). */
export function UnseenAlertsLink({ count, kind }: { count: number; kind: string }) {
  const active = count > 0
  return (
    <Link
      to="/uyarilar"
      className={cn(
        'inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors duration-150 motion-reduce:transition-none md:min-h-9',
        active
          ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-900/40'
          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
        focusRing,
      )}
    >
      <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />
      {active ? (
        <span>
          <span className="tabular-nums">{count}</span> görülmemiş {kind} uyarısı
        </span>
      ) : (
        <span>Görülmemiş {kind} uyarısı yok</span>
      )}
    </Link>
  )
}

export interface QuickActionProps {
  to: string
  icon: LucideIcon
  children: ReactNode
  variant?: 'primary' | 'secondary'
}

/** Saha rolleri için hızlı işlem bağlantısı: min 44 px (spec §2.3). */
export function QuickAction({ to, icon: Icon, children, variant = 'secondary' }: QuickActionProps) {
  return (
    <Link to={to} className={buttonClasses({ variant, size: 'touch' })}>
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      {children}
    </Link>
  )
}

import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Info } from 'lucide-react'
import { useCurrentUser } from '../context/auth-context'
import { usePeriod } from '../context/period-context'
import { usePageTitle } from '../hooks/usePageTitle'
import { cn } from '../lib/cn'
import { formatDate, formatDateTime } from '../utils/format'
import { canAccessPath, type AppRoute } from '../navigation/routes'
import { KPI_LABELS, type KpiKey } from '../types/erp'
import { PageHeader } from '../components/layout/PageHeader'
import { Skeleton, TableSkeleton } from '../components/ui/Skeleton'
import { focusRing } from '../components/ui/styles'

const KPI_ORDER: KpiKey[] = [
  'oee',
  'kullanim_orani',
  'fire_orani',
  'stok_devir_hizi',
  'zamaninda_teslim',
]

/**
 * Pano iskeleti (spec §3.2). Rol görünümü burada uygulanır:
 * Planlamacı/Yönetici üç panel, Depo yalnızca Stok, Vardiya Amiri yalnızca Makine.
 * Panel içerikleri `GET /api/dashboard` bağlandığında doldurulacak.
 */
export function DashboardPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { role } = useCurrentUser()
  const { period, dataAsOf } = usePeriod()

  const showKpis = role === 'planlamaci' || role === 'yonetici'
  const showStock = role !== 'vardiya_amiri'
  const showCapacity = role !== 'depo_sorumlusu'

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={route.title} description={route.description} />

      <p
        role="note"
        className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          Karar destek ekranıdır; son karar planlamacıya aittir. Dönem{' '}
          <span className="tabular-nums">
            {formatDate(period.from)} – {formatDate(period.to)}
          </span>
          , veriler <span className="tabular-nums">{formatDateTime(dataAsOf)}</span> itibarıyla.
        </span>
      </p>

      {showKpis && (
        <section aria-label="KPI kartları">
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {KPI_ORDER.map((key) => (
              <li
                key={key}
                className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                  {KPI_LABELS[key]}
                </p>
                <Skeleton className="mt-3 h-7 w-24" />
                <Skeleton className="mt-3 h-3.5 w-32" />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className={cn('grid gap-4', showKpis && 'xl:grid-cols-2')}>
        {showStock && (
          <DashboardPanel
            title="Stok"
            question="Ne eksik?"
            detail="ROP'ta veya altındaki kalemler; kritik olanlar üstte."
            link={
              canAccessPath(role, '/stok/rop-alti')
                ? { to: '/stok/rop-alti', label: 'ROP altındaki kalemler' }
                : undefined
            }
          >
            <TableSkeleton rows={4} columns={5} label="Stok paneli yükleniyor" />
          </DashboardPanel>
        )}
        {showCapacity && (
          <DashboardPanel
            title="Makine"
            question="Hangi makine aşırı yüklü?"
            detail="Makine × hafta yük ısı haritası; dönemin en yüklü makinesi vurgulanır."
            link={
              canAccessPath(role, '/kapasite')
                ? { to: '/kapasite', label: 'Makine-hafta yükü' }
                : undefined
            }
          >
            <TableSkeleton rows={4} columns={5} label="Makine paneli yükleniyor" />
          </DashboardPanel>
        )}
        {showKpis && (
          <DashboardPanel
            title="KPI"
            question="Hangi KPI sapıyor?"
            detail="KPI değerleri ve kalite işareti çıkan siparişler (fire > %5)."
            link={canAccessPath(role, '/kpi') ? { to: '/kpi', label: 'KPI özeti' } : undefined}
            className="xl:col-span-2"
          >
            <TableSkeleton rows={3} columns={6} label="KPI paneli yükleniyor" />
          </DashboardPanel>
        )}
      </div>
    </div>
  )
}

interface DashboardPanelProps {
  title: string
  question: string
  detail: string
  /** Ayrıntı ekranı; yalnızca rol erişebiliyorsa verilir (iki tık kuralı, spec §2.1). */
  link?: { to: string; label: string }
  className?: string
  children: ReactNode
}

function DashboardPanel({ title, question, detail, link, className, children }: DashboardPanelProps) {
  return (
    <section
      aria-label={`${title} paneli`}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}: {question}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{detail}</p>
        </div>
        {link && (
          <Link
            to={link.to}
            className={cn(
              'inline-flex min-h-10 shrink-0 items-center rounded-md text-sm font-medium text-indigo-700 underline-offset-4 hover:underline md:min-h-0 dark:text-indigo-300',
              focusRing,
            )}
          >
            {link.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

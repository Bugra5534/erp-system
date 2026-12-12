import { useEffect } from 'react'
import { ArrowLeftRight, ClipboardPen, Info, PackageSearch } from 'lucide-react'
import {
  DASHBOARD_CAPACITY_ROLES,
  DASHBOARD_KPI_ROLES,
  DASHBOARD_STOCK_ROLES,
  hasRole,
} from '../auth/permissions'
import { useCurrentUser } from '../context/auth-context'
import { useErpData } from '../context/erp-data-context'
import { usePeriod } from '../context/period-context'
import { useAsyncData } from '../hooks/useAsyncData'
import { usePageTitle } from '../hooks/usePageTitle'
import { cn } from '../lib/cn'
import { canAccessPath, type AppRoute } from '../navigation/routes'
import { getDashboard } from '../services/dashboardService'
import { formatDate, formatDateTime } from '../utils/format'
import { PageHeader } from '../components/layout/PageHeader'
import { CsvExportButton } from '../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../components/data/QueryState'
import { KpiDeviationPanel } from '../components/dashboard/KpiDeviationPanel'
import { MachinePanel } from '../components/dashboard/MachinePanel'
import { QuickAction } from '../components/dashboard/DashboardPanel'
import { StockPanel } from '../components/dashboard/StockPanel'
import { KpiCardGrid } from '../components/kpi/KpiCards'
import { KPI_CARD_CSV_COLUMNS } from '../components/kpi/kpiCsv'
import { Skeleton, TableSkeleton } from '../components/ui/Skeleton'

/**
 * Stok ve Makine panelleri yan yana yalnızca geniş ekranda: daha dar ekranda (sol menü açıkken
 * ~1280 px) tablo ve ısı haritası panel içinde kaydırmaya düşer; o aralıkta paneller alt alta dizilir.
 */
const TWO_COLUMNS = 'min-[1400px]:grid-cols-2'
const FULL_ROW = 'min-[1400px]:col-span-2'

/**
 * Pano (spec §3.2): planlamacının üç sorusu üç panelde. Rol görünümü (spec §1.3):
 *   - Planlamacı, Yönetici: 5 KPI kartı + Stok, Makine ve KPI panelleri
 *   - Depo Sorumlusu: yalnızca Stok paneli + Stok İşlemi Gir / ROP Altındaki Kalemler
 *   - Vardiya Amiri: yalnızca Makine paneli + Üretim Kaydı Gir
 * Veri dashboardService'ten gelir; her kayıttan sonra revizyon artar ve pano yeniden yüklenir.
 * Her ayrıntıya en fazla iki tıkla ulaşılır (spec §2.1).
 */
export function DashboardPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { role } = useCurrentUser()
  const { revision } = useErpData()
  const { period, setDataAsOf } = usePeriod()

  const showKpis = hasRole(role, DASHBOARD_KPI_ROLES)
  const showStock = hasRole(role, DASHBOARD_STOCK_ROLES)
  const showCapacity = hasRole(role, DASHBOARD_CAPACITY_ROLES)

  const { data, error, loading, reload } = useAsyncData(
    `pano:${role}:${revision}:${period.from}|${period.to}`,
    () => getDashboard(period, role),
    { delayMs: 150 },
  )

  // Veri yaşı: üst çubuktaki "Son güncelleme" yanıttaki `dataAsOf` ile eşlenir (H7).
  const dataAsOf = data?.dataAsOf
  useEffect(() => {
    if (dataAsOf) setDataAsOf(dataAsOf)
  }, [dataAsOf, setDataAsOf])

  const quickActions = (
    <>
      {role === 'depo_sorumlusu' && canAccessPath(role, '/stok/islem/yeni') && (
        <QuickAction to="/stok/islem/yeni" icon={ArrowLeftRight} variant="primary">
          Stok İşlemi Gir
        </QuickAction>
      )}
      {role === 'depo_sorumlusu' && canAccessPath(role, '/stok/rop-alti') && (
        <QuickAction to="/stok/rop-alti" icon={PackageSearch}>
          ROP Altındaki Kalemler
        </QuickAction>
      )}
      {role === 'vardiya_amiri' && canAccessPath(role, '/uretim/yeni') && (
        <QuickAction to="/uretim/yeni" icon={ClipboardPen} variant="primary">
          Üretim Kaydı Gir
        </QuickAction>
      )}
    </>
  )
  const hasQuickActions = role === 'depo_sorumlusu' || role === 'vardiya_amiri'

  let content
  if (!data) {
    content = error ? (
      <QueryError title="Pano verileri yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <DashboardSkeleton showKpis={showKpis} showStock={showStock} showCapacity={showCapacity} />
    )
  } else {
    const canOpenOrders = canAccessPath(role, '/siparisler')
    content = (
      <>
        {showKpis && (
          <section aria-labelledby="pano-kpi-kartlari" className="flex flex-col gap-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <h2 id="pano-kpi-kartlari" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Dönem KPI'ları
              </h2>
              <CsvExportButton
                fileBase="pano-kpi-kartlari"
                columns={KPI_CARD_CSV_COLUMNS}
                rows={data.kpis}
                context="KPI kartları"
                size="sm"
              />
            </div>
            <KpiCardGrid cards={data.kpis ?? []} label="Dönem KPI kartları" />
          </section>
        )}

        <div className={cn('grid min-w-0 grid-cols-1 gap-4', showKpis && TWO_COLUMNS)}>
          {showStock && data.stock && (
            <StockPanel stock={data.stock} canOpenStock={canAccessPath(role, '/stok/rop-alti')} />
          )}
          {showCapacity && data.capacity && (
            <MachinePanel
              capacity={data.capacity}
              canOpenOrders={canOpenOrders}
              canOpenCapacity={canAccessPath(role, '/kapasite')}
            />
          )}
          {showKpis && (
            <KpiDeviationPanel
              kpis={data.kpis ?? []}
              orders={data.qualityFlaggedOrders ?? []}
              canOpenOrders={canOpenOrders}
              className={FULL_ROW}
            />
          )}
        </div>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={hasQuickActions ? quickActions : undefined}
      />

      <div
        role="note"
        className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-200"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-semibold">Karar destek:</span> Bu pano öneri sunar; son karar planlamacıya aittir.
          {showCapacity || showKpis ? (
            <>
              {' '}
              Dönem{' '}
              <span className="tabular-nums">
                {formatDate(period.from)} – {formatDate(period.to)}
              </span>
              {showStock && '; stok ve uyarılar güncel durumu gösterir'}.
            </>
          ) : (
            ' Stok ve uyarılar güncel durumu gösterir.'
          )}{' '}
          <span className="whitespace-nowrap">
            Son güncelleme:{' '}
            {dataAsOf ? (
              <time dateTime={dataAsOf} className="font-medium tabular-nums">
                {formatDateTime(dataAsOf)}
              </time>
            ) : (
              'yükleniyor'
            )}
          </span>
          <span aria-live="polite">{loading && data ? ' (güncelleniyor…)' : ''}</span>
        </p>
      </div>

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}
    </div>
  )
}

function PanelSkeleton({ label, className }: { label: string; className?: string }) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
    >
      <Skeleton className="h-5 w-56" />
      <Skeleton className="h-4 w-72 max-w-full" />
      <TableSkeleton rows={4} columns={5} label={label} />
    </div>
  )
}

function DashboardSkeleton({
  showKpis,
  showStock,
  showCapacity,
}: {
  showKpis: boolean
  showStock: boolean
  showCapacity: boolean
}) {
  return (
    <>
      {showKpis && <KpiCardGrid cards={undefined} label="Dönem KPI kartları yükleniyor" />}
      <div className={cn('grid grid-cols-1 gap-4', showKpis && TWO_COLUMNS)}>
        {showStock && <PanelSkeleton label="Stok paneli yükleniyor" />}
        {showCapacity && <PanelSkeleton label="Makine paneli yükleniyor" />}
        {showKpis && <PanelSkeleton label="KPI paneli yükleniyor" className={FULL_ROW} />}
      </div>
    </>
  )
}

import { useMemo } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  CalendarDays,
  CircleAlert,
  ClipboardList,
  FilterX,
  Gauge,
  TrendingUp,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { usePeriod } from '../../context/period-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { cn } from '../../lib/cn'
import { canAccessPath, ordersPath, type AppRoute } from '../../navigation/routes'
import { getCapacityOverview } from '../../services/capacityService'
import {
  CAPACITY_STATUS_LABELS,
  NOT_CALCULABLE_LABEL,
  type CapacityCell,
  type CapacityOverview,
  type CapacityWeek,
} from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDate, formatDecimal, formatPercent } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CapacityHeatmap } from '../../components/capacity/CapacityHeatmap'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { PeriodFields } from '../../components/data/PeriodFields'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { CapacityStatusBadge, NotCalculableBadge, PeakMachineBadge } from '../../components/status/StatusBadges'
import { Quantity } from '../../components/stock/Quantity'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Select } from '../../components/ui/Select'
import { Skeleton, TableSkeleton } from '../../components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../components/ui/Table'
import { buttonClasses, focusRing } from '../../components/ui/styles'

const HOURS = 'sa'

function parseWeek(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined
  return Number(value)
}

function weekLabel(week: CapacityWeek): string {
  return week.start && week.end
    ? `${week.week}. hafta (${formatDate(week.start)} – ${formatDate(week.end)})`
    : `${week.week}. hafta`
}

function loadText(cell: CapacityCell): string {
  return cell.notComputable ? NOT_CALCULABLE_LABEL : formatPercent(cell.loadPct)
}

const CSV_COLUMNS: readonly CsvColumn<CapacityCell>[] = [
  { header: 'Makine', value: (r) => r.machineCode },
  { header: 'Makine Adı', value: (r) => r.machineName ?? '' },
  { header: 'Hafta', value: (r) => String(r.week) },
  { header: 'Planlı Saat', value: (r) => formatDecimal(r.plannedHours) },
  { header: 'Planlı Duruş (saat)', value: (r) => formatDecimal(r.plannedDowntimeHours) },
  { header: 'Kullanılabilir Saat', value: (r) => formatDecimal(r.availableHours) },
  { header: 'Gereken Saat', value: (r) => formatDecimal(r.requiredHours) },
  { header: 'Yük %', value: loadText },
  { header: 'Durum', value: (r) => (r.notComputable ? NOT_CALCULABLE_LABEL : CAPACITY_STATUS_LABELS[r.status]) },
]

/**
 * Kapasite — Makine-Hafta Yükü (spec §3.9). Görev: "en çok yüklü makineyi belirlemek".
 * Yük yüzdeleri ve durumlar sunucudan gelir; ekran yalnızca gösterir ve süzer.
 */
export function CapacityPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { role } = useCurrentUser()
  const { revision } = useErpData()
  const { period } = usePeriod()
  const navigate = useNavigate()

  const { data, error, loading, reload } = useAsyncData(
    `kapasite:${revision}:${period.from}|${period.to}`,
    () => getCapacityOverview(period),
    { delayMs: 150 },
  )

  // Filtreler URL'de: siparişlerden geri dönünce korunur.
  const [searchParams, setSearchParams] = useSearchParams()
  const weekFilter = parseWeek(searchParams.get('hafta'))
  const machineFilter = searchParams.get('makine') ?? ''

  function updateParams(next: { hafta?: string; makine?: string }) {
    const params = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value)
      else params.delete(key)
    }
    setSearchParams(params, { replace: true })
  }

  const canOpenOrders = canAccessPath(role, '/siparisler')
  const canEditCalendar = canAccessPath(role, '/ana-veri/vardiya-takvimi')
  const filtersActive = weekFilter !== undefined || machineFilter !== ''

  const view = useMemo(() => {
    if (!data) return null
    const weeks = data.weeks.filter((w) => weekFilter === undefined || w.week === weekFilter)
    const machines = data.machines.filter((m) => !machineFilter || m.machineCode === machineFilter)
    const cells = data.cells
      .filter(
        (c) => (weekFilter === undefined || c.week === weekFilter) && (!machineFilter || c.machineCode === machineFilter),
      )
      .sort((a, b) => a.machineCode.localeCompare(b.machineCode, 'tr', { numeric: true }) || a.week - b.week)
    return { weeks, machines, cells }
  }, [data, weekFilter, machineFilter])

  const openOrders = canOpenOrders
    ? (cell: CapacityCell) => navigate(ordersPath({ machineCode: cell.machineCode, week: cell.week }))
    : undefined

  let content
  if (!data || !view) {
    content = error ? (
      <QueryError title="Makine-hafta yükü yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={5} columns={5} label="Makine-hafta yükü yükleniyor" />
    )
  } else if (data.cells.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Gauge}
          title="Bu dönemde yük hesaplanan hafta yok"
          description={`${formatDate(period.from)} – ${formatDate(period.to)} aralığında vardiya takviminde tanımlı hafta bulunamadı. Başlangıç tarihini geriye alarak dönemi genişletin.`}
          action={
            canEditCalendar && (
              <Link to="/ana-veri/vardiya-takvimi" className={buttonClasses({ variant: 'primary' })}>
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
                Vardiya takvimini aç
              </Link>
            )
          }
        />
      </section>
    )
  } else if (view.cells.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={FilterX}
          title="Filtrelerle eşleşen makine-hafta yok"
          description="Seçili hafta bu dönemde yer almıyor olabilir. Hafta ve makine filtresini Tümü yapın."
          action={
            <Button variant="secondary" icon={FilterX} onClick={() => setSearchParams({}, { replace: true })}>
              Filtreleri temizle
            </Button>
          }
        />
      </section>
    )
  } else {
    content = (
      <>
        <section aria-labelledby="isi-haritasi" className="flex flex-col gap-3">
          <div>
            <h2 id="isi-haritasi" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Makine × Hafta Isı Haritası
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              {canOpenOrders
                ? 'Hücrede gereken / kullanılabilir saat ve yük yüzdesi. Hücreye dokunarak o makine ve haftanın siparişlerini açın.'
                : 'Hücrede gereken / kullanılabilir saat ve yük yüzdesi.'}
            </p>
          </div>
          <CapacityHeatmap
            cells={view.cells}
            machines={view.machines}
            weeks={view.weeks}
            peakMachineCode={data.summary.peakMachineCode}
            onSelectCell={openOrders}
          />
        </section>

        <section aria-labelledby="yuk-ayrintisi" className="flex flex-col gap-3">
          <h2 id="yuk-ayrintisi" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Makine-Hafta Ayrıntısı
          </h2>
          <CapacityCards cells={view.cells} peak={data.summary.peakMachineCode} canOpenOrders={canOpenOrders} />
          <div className="hidden md:block">
            <CapacityTable cells={view.cells} peak={data.summary.peakMachineCode} canOpenOrders={canOpenOrders} />
          </div>
        </section>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={
          <CsvExportButton fileBase="makine-hafta-yuku" columns={CSV_COLUMNS} rows={view ? view.cells : undefined} />
        }
      />

      <CapacitySummaryCards overview={data} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end lg:gap-4">
        <PeriodFields />
        <Select
          label="Hafta"
          value={weekFilter === undefined ? '' : String(weekFilter)}
          onChange={(event) => updateParams({ hafta: event.target.value })}
          containerClassName="lg:w-64"
        >
          <option value="">Tüm haftalar</option>
          {data?.weeks.map((week) => (
            <option key={week.week} value={week.week}>
              {weekLabel(week)}
            </option>
          ))}
          {weekFilter !== undefined && data && !data.weeks.some((w) => w.week === weekFilter) && (
            <option value={weekFilter}>{weekFilter}. hafta (dönem dışında)</option>
          )}
        </Select>
        <Select
          label="Makine"
          value={machineFilter}
          onChange={(event) => updateParams({ makine: event.target.value })}
          containerClassName="lg:w-56"
        >
          <option value="">Tüm makineler</option>
          {data?.machines.map((machine) => (
            <option key={machine.machineCode} value={machine.machineCode}>
              {machine.machineCode} {machine.name}
            </option>
          ))}
        </Select>
        {filtersActive && (
          <Button
            variant="ghost"
            icon={FilterX}
            onClick={() => setSearchParams({}, { replace: true })}
            className="sm:col-span-2 sm:justify-self-start"
          >
            Filtreleri temizle
          </Button>
        )}
      </div>

      {data && view && (
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          {`${view.machines.length} makine × ${view.weeks.length} hafta gösteriliyor (${view.cells.length} makine-hafta).`}
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}
    </div>
  )
}

// ---- Üst kartlar ----

function CapacitySummaryCards({ overview }: { overview: CapacityOverview | undefined }) {
  const summary = overview?.summary
  const peakName = overview?.machines.find((m) => m.machineCode === summary?.peakMachineCode)?.name
  const cardBase = 'rounded-lg border p-4'
  const neutral = 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
  const labelClass = 'flex items-center gap-1.5 text-sm font-medium'

  return (
    <section aria-label="Kapasite özeti">
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <li
          className={cn(
            cardBase,
            'border-sky-200 bg-sky-50/70 dark:border-sky-800/60 dark:bg-sky-950/40',
          )}
        >
          <p className={cn(labelClass, 'text-sky-800 dark:text-sky-300')}>
            <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
            Dönemin En Yüklü Makinesi
          </p>
          {!summary ? (
            <>
              <Skeleton className="mt-3 h-8 w-28" />
              <Skeleton className="mt-2 h-4 w-40" />
            </>
          ) : summary.peakMachineCode === null ? (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Bu dönemde yük verisi yok.</p>
          ) : (
            <>
              <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
                <span className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {summary.peakMachineCode}
                </span>
                {peakName && <span className="text-sm text-slate-700 dark:text-slate-300">{peakName}</span>}
              </p>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 text-sm">
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Dönem ortalaması</dt>
                  <dd className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {summary.peakAvgLoadPct === null ? '—' : formatPercent(summary.peakAvgLoadPct)}
                  </dd>
                </div>
                {summary.peakWeek && (
                  <div>
                    <dt className="text-slate-600 dark:text-slate-400">En yüksek hafta</dt>
                    <dd className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      {summary.peakWeek.week}. hafta, {formatPercent(summary.peakWeek.loadPct)}
                    </dd>
                  </div>
                )}
              </dl>
            </>
          )}
        </li>

        <CountCard
          className={cn(cardBase, neutral)}
          labelClass={labelClass}
          icon={CircleAlert}
          label="Aşırı Yüklü Makine-Hafta"
          value={summary?.overloadCount}
          activeTone="text-rose-700 dark:text-rose-400"
          detail="Yük > %100. Bu makine-haftaya giren yeni sipariş yönetici kararına düşer."
        />
        <CountCard
          className={cn(cardBase, neutral)}
          labelClass={labelClass}
          icon={TriangleAlert}
          label="Yük Uyarısındaki Makine-Hafta"
          value={summary?.warningCount}
          activeTone="text-amber-700 dark:text-amber-400"
          detail="Yük %85–100. Uyarı düzeyidir; sipariş onayını engellemez."
        />
      </ul>
    </section>
  )
}

interface CountCardProps {
  className: string
  labelClass: string
  icon: LucideIcon
  label: string
  value: number | undefined
  /** Değer > 0 iken sayı ve simge rengi. */
  activeTone: string
  detail: string
}

function CountCard({ className, labelClass, icon: Icon, label, value, activeTone, detail }: CountCardProps) {
  const active = value !== undefined && value > 0
  return (
    <li className={className}>
      <p className={cn(labelClass, 'text-slate-600 dark:text-slate-400')}>
        <Icon className={cn('h-4 w-4 shrink-0', active && activeTone)} aria-hidden="true" />
        {label}
      </p>
      {value === undefined ? (
        <Skeleton className="mt-3 h-8 w-12" />
      ) : (
        <p
          className={cn(
            'mt-2 text-2xl font-semibold tabular-nums',
            active ? activeTone : 'text-slate-900 dark:text-slate-100',
          )}
        >
          {value}
        </p>
      )}
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{detail}</p>
    </li>
  )
}

// ---- Detay tablosu ----

interface DetailProps {
  cells: readonly CapacityCell[]
  peak: string | null
  canOpenOrders: boolean
}

function StatusCell({ cell }: { cell: CapacityCell }) {
  return cell.notComputable ? <NotCalculableBadge /> : <CapacityStatusBadge status={cell.status} />
}

function OrdersLink({ cell, compact = false }: { cell: CapacityCell; compact?: boolean }) {
  return (
    <Link
      to={ordersPath({ machineCode: cell.machineCode, week: cell.week })}
      aria-label={`${cell.machineCode} ${cell.week}. hafta siparişleri`}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300',
        compact ? 'min-h-8 px-1' : 'min-h-10',
        focusRing,
      )}
    >
      <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
      Siparişler
    </Link>
  )
}

function MachineLabel({ cell, peak }: { cell: CapacityCell; peak: string | null }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-mono text-xs font-semibold">{cell.machineCode}</span>
      {cell.machineName && <span className="text-slate-600 dark:text-slate-400">{cell.machineName}</span>}
      {cell.machineCode === peak && <PeakMachineBadge />}
    </span>
  )
}

function CapacityTable({ cells, peak, canOpenOrders }: DetailProps) {
  return (
    <Table caption="Makine-hafta yük ayrıntısı" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell>Makine</TableHeaderCell>
          <TableHeaderCell variant="numeric">Hafta</TableHeaderCell>
          <TableHeaderCell variant="numeric">Planlı Saat</TableHeaderCell>
          <TableHeaderCell variant="numeric">Planlı Duruş</TableHeaderCell>
          <TableHeaderCell variant="numeric">Kullanılabilir Saat</TableHeaderCell>
          <TableHeaderCell variant="numeric">Gereken Saat</TableHeaderCell>
          <TableHeaderCell variant="numeric">Yük %</TableHeaderCell>
          <TableHeaderCell>Durum</TableHeaderCell>
          {canOpenOrders && (
            <TableHeaderCell>
              <span className="sr-only">Siparişler</span>
            </TableHeaderCell>
          )}
        </tr>
      </TableHead>
      <TableBody>
        {cells.map((cell) => (
          <TableRow
            key={`${cell.machineCode}|${cell.week}`}
            className={cn(cell.status === 'asiri_yuk' && !cell.notComputable && 'bg-rose-50/60 dark:bg-rose-500/5')}
          >
            <TableCell className="min-w-48">
              <MachineLabel cell={cell} peak={peak} />
            </TableCell>
            <TableCell variant="numeric">{cell.week}</TableCell>
            <TableCell variant="numeric">
              <Quantity value={cell.plannedHours} unit={HOURS} />
            </TableCell>
            <TableCell variant="numeric">
              <Quantity value={cell.plannedDowntimeHours} unit={HOURS} />
            </TableCell>
            <TableCell variant="numeric">
              <Quantity value={cell.availableHours} unit={HOURS} />
            </TableCell>
            <TableCell variant="numeric">
              <Quantity value={cell.requiredHours} unit={HOURS} />
            </TableCell>
            <TableCell variant="numeric" className="font-semibold">
              {loadText(cell)}
            </TableCell>
            <TableCell variant="status">
              <StatusCell cell={cell} />
            </TableCell>
            {canOpenOrders && (
              <TableCell className="py-1 text-right whitespace-nowrap">
                <OrdersLink cell={cell} compact />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Telefon (< md): makine + hafta başlık, yük % büyük sayı, saatler iki sütunda. */
function CapacityCards({ cells, peak, canOpenOrders }: DetailProps) {
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Makine-hafta yük ayrıntısı">
      {cells.map((cell) => (
        <li
          key={`${cell.machineCode}|${cell.week}`}
          className={cn(
            'rounded-lg border bg-white p-4 dark:bg-slate-900',
            cell.status === 'asiri_yuk' && !cell.notComputable
              ? 'border-rose-300 dark:border-rose-800/70'
              : 'border-slate-200 dark:border-slate-800',
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 text-sm">
              <MachineLabel cell={cell} peak={peak} />
              <p className="mt-0.5 text-slate-600 tabular-nums dark:text-slate-400">{cell.week}. hafta</p>
            </div>
            <StatusCell cell={cell} />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">{loadText(cell)}</p>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Planlı Saat</dt>
              <dd>
                <Quantity value={cell.plannedHours} unit={HOURS} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Planlı Duruş</dt>
              <dd>
                <Quantity value={cell.plannedDowntimeHours} unit={HOURS} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Kullanılabilir Saat</dt>
              <dd>
                <Quantity value={cell.availableHours} unit={HOURS} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Gereken Saat</dt>
              <dd>
                <Quantity value={cell.requiredHours} unit={HOURS} />
              </dd>
            </div>
          </dl>
          {canOpenOrders && (
            <div className="mt-2 border-t border-slate-200 pt-1 dark:border-slate-800">
              <OrdersLink cell={cell} />
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

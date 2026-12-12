import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ClipboardList, Eye, FilePlus, FilterX, Gavel, Search, X } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { cn } from '../../lib/cn'
import { canAccessPath, orderDetailPath, type AppRoute } from '../../navigation/routes'
import { listOrders } from '../../services/orderService'
import { ORDER_STATUS_LABELS, type OrderRow, type OrderStatus } from '../../types/erp'
import { formatDate, formatDateTime } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { OrderFlagList, OrderLink } from '../../components/orders/OrderFlags'
import { ORDER_CSV_COLUMNS } from '../../components/orders/orderCsv'
import { OrderStatusBadge } from '../../components/status/StatusBadges'
import { Quantity } from '../../components/stock/Quantity'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../../components/ui/Table'
import { buttonClasses, focusRing } from '../../components/ui/styles'

// ---- URL filtreleri (Kapasite ve Pano ısı haritası `?makine=M3&hafta=4` ile bağlanır) ----

const STATUS_VALUES = Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]
const OPEN_EXCLUDED: ReadonlySet<OrderStatus> = new Set(['TESLIM_EDILDI', 'IPTAL'])

/** `acik`: teslim edilmemiş ve iptal olmayan siparişler. */
type StatusFilter = 'tumu' | 'acik' | OrderStatus

function parseStatus(value: string | null): StatusFilter {
  if (value === 'acik') return 'acik'
  return value && (STATUS_VALUES as string[]).includes(value) ? (value as OrderStatus) : 'tumu'
}

function parseWeek(value: string | null): number | null {
  if (!value || !/^\d{1,3}$/.test(value)) return null
  return Number(value)
}

const DATE_PARAM = /^\d{4}-\d{2}-\d{2}$/

function parseDate(value: string | null): string {
  return value && DATE_PARAM.test(value) ? value : ''
}

interface Filters {
  q: string
  status: StatusFilter
  machine: string
  week: number | null
  dueFrom: string
  dueTo: string
}

type ParamKey = 'q' | 'durum' | 'makine' | 'hafta' | 'teslim_bas' | 'teslim_bit'

function matchesStatus(row: OrderRow, status: StatusFilter): boolean {
  if (status === 'tumu') return true
  if (status === 'acik') return !OPEN_EXCLUDED.has(row.status)
  return row.status === status
}

function matchesQuery(row: OrderRow, query: string): boolean {
  if (!query) return true
  const needle = query.toLocaleLowerCase('tr-TR')
  return [row.id, row.productCode, row.productName].some((text) => text.toLocaleLowerCase('tr-TR').includes(needle))
}

/** Durum dışındaki filtreler (durum sayıları bu kümeden hesaplanır). */
function matchesOthers(row: OrderRow, f: Filters): boolean {
  return (
    matchesQuery(row, f.q.trim()) &&
    (!f.machine || row.machineCode === f.machine) &&
    (f.week === null || row.week === f.week) &&
    (!f.dueFrom || row.dueDate >= f.dueFrom) &&
    (!f.dueTo || row.dueDate <= f.dueTo)
  )
}

/** Sipariş Listesi (spec §3.7). Filtreler URL'de tutulur ve paylaşılabilir. */
export function OrdersListPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { role } = useCurrentUser()
  const { revision } = useErpData()
  const { data, error, loading, reload } = useAsyncData(`siparisler:${revision}`, () => listOrders())

  const [searchParams, setSearchParams] = useSearchParams()
  const filters = useMemo<Filters>(
    () => ({
      q: searchParams.get('q') ?? '',
      status: parseStatus(searchParams.get('durum')),
      machine: searchParams.get('makine') ?? '',
      week: parseWeek(searchParams.get('hafta')),
      dueFrom: parseDate(searchParams.get('teslim_bas')),
      dueTo: parseDate(searchParams.get('teslim_bit')),
    }),
    [searchParams],
  )

  function setParam(key: ParamKey, value: string) {
    const params = new URLSearchParams(searchParams)
    if (value) params.set(key, value)
    else params.delete(key)
    setSearchParams(params, { replace: true })
  }
  const clearAll = () => setSearchParams({}, { replace: true })

  const base = useMemo(() => (data ?? []).filter((row) => matchesOthers(row, filters)), [data, filters])
  const rows = useMemo(() => base.filter((row) => matchesStatus(row, filters.status)), [base, filters.status])
  const statusCounts = useMemo(() => {
    const counts = new Map<StatusFilter, number>([
      ['tumu', base.length],
      ['acik', 0],
    ])
    for (const row of base) {
      counts.set(row.status, (counts.get(row.status) ?? 0) + 1)
      if (!OPEN_EXCLUDED.has(row.status)) counts.set('acik', (counts.get('acik') ?? 0) + 1)
    }
    return counts
  }, [base])

  const machines = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of data ?? []) if (!map.has(row.machineCode)) map.set(row.machineCode, row.machineName ?? '')
    if (filters.machine && !map.has(filters.machine)) map.set(filters.machine, '')
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'tr', { numeric: true }))
  }, [data, filters.machine])
  const weeks = useMemo(() => {
    const set = new Set((data ?? []).map((row) => row.week))
    if (filters.week !== null) set.add(filters.week)
    return [...set].sort((a, b) => a - b)
  }, [data, filters.week])

  const canCreate = canAccessPath(role, '/siparisler/yeni')
  const canDecide = canAccessPath(role, '/siparisler/karar')
  const pendingDecisions = data?.filter((row) => row.status === 'KARAR_BEKLIYOR').length ?? 0

  const chips: { key: ParamKey; label: string }[] = []
  if (filters.machine) chips.push({ key: 'makine', label: `Makine: ${filters.machine}` })
  if (filters.week !== null) chips.push({ key: 'hafta', label: `Hafta: ${filters.week}` })
  if (filters.status !== 'tumu') {
    chips.push({ key: 'durum', label: `Durum: ${filters.status === 'acik' ? 'Açık siparişler' : ORDER_STATUS_LABELS[filters.status]}` })
  }
  if (filters.q.trim()) chips.push({ key: 'q', label: `Arama: “${filters.q.trim()}”` })
  if (filters.dueFrom) chips.push({ key: 'teslim_bas', label: `Teslim ≥ ${formatDate(filters.dueFrom)}` })
  if (filters.dueTo) chips.push({ key: 'teslim_bit', label: `Teslim ≤ ${formatDate(filters.dueTo)}` })
  const filtersActive = chips.length > 0

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Siparişler yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={8} columns={9} label="Siparişler yükleniyor" />
    )
  } else if (data.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={ClipboardList}
          title="Henüz sipariş yok"
          description="İlk siparişi girdiğinizde termin, malzeme ve kapasite kontrolleriyle birlikte burada listelenir."
          action={
            canCreate && (
              <Link to="/siparisler/yeni" className={buttonClasses({ variant: 'primary' })}>
                <FilePlus className="h-4 w-4" aria-hidden="true" />
                Yeni Sipariş
              </Link>
            )
          }
        />
      </section>
    )
  } else if (rows.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Search}
          title="Filtrelerle eşleşen sipariş yok"
          description={
            filters.machine && filters.week !== null
              ? `${filters.machine} makinesinde ${filters.week}. haftaya planlı ve seçili filtrelere uyan sipariş bulunamadı. Durum filtresini Tümü yapın veya filtreleri temizleyin.`
              : 'Arama metnini kısaltın, durum filtresini Tümü yapın veya filtreleri temizleyin.'
          }
          action={
            <Button variant="secondary" icon={FilterX} onClick={clearAll}>
              Filtreleri temizle
            </Button>
          }
        />
      </section>
    )
  } else {
    content = (
      <>
        <OrderCards rows={rows} />
        <div className="hidden md:block">
          <OrderTable rows={rows} />
        </div>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={
          <>
            {canCreate && (
              <Link to="/siparisler/yeni" className={buttonClasses({ variant: 'primary' })}>
                <FilePlus className="h-4 w-4" aria-hidden="true" />
                Yeni Sipariş
              </Link>
            )}
            {canDecide && (
              <Link to="/siparisler/karar" className={buttonClasses({ variant: 'secondary' })}>
                <Gavel className="h-4 w-4" aria-hidden="true" />
                Karar Bekleyenler
                {pendingDecisions > 0 && (
                  <span className="rounded-full bg-amber-100 px-1.5 text-xs text-amber-800 tabular-nums dark:bg-amber-500/20 dark:text-amber-200">
                    {pendingDecisions}
                  </span>
                )}
              </Link>
            )}
            <CsvExportButton fileBase="siparisler" columns={ORDER_CSV_COLUMNS} rows={data ? rows : undefined} />
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end lg:gap-4">
        <div className="relative sm:col-span-2 lg:w-72">
          <Input
            label="Sipariş ara"
            type="search"
            placeholder="Sipariş no, ürün kodu veya adı"
            value={filters.q}
            onChange={(event) => setParam('q', event.target.value)}
            className="pl-9"
          />
          <Search
            className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-slate-500 md:bottom-2.5 dark:text-slate-400"
            aria-hidden="true"
          />
        </div>
        <Select
          label="Durum"
          value={filters.status}
          onChange={(event) => setParam('durum', event.target.value === 'tumu' ? '' : event.target.value)}
          containerClassName="lg:w-56"
        >
          <option value="tumu">Tümü ({statusCounts.get('tumu') ?? 0})</option>
          <option value="acik">Açık siparişler ({statusCounts.get('acik') ?? 0})</option>
          {STATUS_VALUES.map((status) => (
            <option key={status} value={status}>
              {ORDER_STATUS_LABELS[status]} ({statusCounts.get(status) ?? 0})
            </option>
          ))}
        </Select>
        <Select
          label="Makine"
          value={filters.machine}
          onChange={(event) => setParam('makine', event.target.value)}
          containerClassName="lg:w-48"
        >
          <option value="">Tüm makineler</option>
          {machines.map(([code, name]) => (
            <option key={code} value={code}>
              {name ? `${code} ${name}` : code}
            </option>
          ))}
        </Select>
        <Select
          label="Planlı hafta"
          value={filters.week === null ? '' : String(filters.week)}
          onChange={(event) => setParam('hafta', event.target.value)}
          containerClassName="lg:w-36"
        >
          <option value="">Tüm haftalar</option>
          {weeks.map((week) => (
            <option key={week} value={week}>
              {week}. hafta
            </option>
          ))}
        </Select>
        <Input
          label="Teslim tarihi (başlangıç)"
          type="date"
          value={filters.dueFrom}
          max={filters.dueTo || undefined}
          onChange={(event) => setParam('teslim_bas', event.target.value)}
          containerClassName="lg:w-44"
          className="tabular-nums"
        />
        <Input
          label="Teslim tarihi (bitiş)"
          type="date"
          value={filters.dueTo}
          min={filters.dueFrom || undefined}
          onChange={(event) => setParam('teslim_bit', event.target.value)}
          containerClassName="lg:w-44"
          className="tabular-nums"
        />
      </div>

      {filtersActive && (
        <div className="-mt-1 flex flex-wrap items-center gap-2" aria-label="Aktif filtreler" role="group">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => setParam(chip.key, '')}
              aria-label={`${chip.label} filtresini kaldır`}
              className={cn(
                'inline-flex min-h-8 items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 text-sm text-indigo-800 transition-colors duration-150 hover:bg-indigo-100 motion-reduce:transition-none dark:border-indigo-500/40 dark:bg-indigo-500/10 dark:text-indigo-200 dark:hover:bg-indigo-500/20',
                focusRing,
              )}
            >
              <span className="tabular-nums">{chip.label}</span>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ))}
          <Button variant="ghost" size="sm" icon={FilterX} onClick={clearAll}>
            Tümünü temizle
          </Button>
        </div>
      )}

      {data && (
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          {filtersActive ? `${data.length} siparişten ${rows.length} tanesi gösteriliyor.` : `${data.length} sipariş.`}
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}
    </div>
  )
}

function DetailLink({ orderId, className }: { orderId: string; className?: string }) {
  return (
    <Link to={orderDetailPath(orderId)} className={buttonClasses({ variant: 'ghost', size: 'sm', className })}>
      <Eye className="h-4 w-4" aria-hidden="true" />
      Detay
      <span className="sr-only">: {orderId}</span>
    </Link>
  )
}

function StatusCell({ row }: { row: OrderRow }) {
  return (
    <div className="flex flex-col items-start gap-0.5">
      <OrderStatusBadge status={row.status} />
      {row.deliveredAt && (
        <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">{formatDate(row.deliveredAt)}</span>
      )}
    </div>
  )
}

function OrderTable({ rows }: { rows: readonly OrderRow[] }) {
  return (
    <Table caption="Siparişler: açık siparişler en yakın teslim tarihi önce" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell>Sipariş No</TableHeaderCell>
          <TableHeaderCell>Ürün</TableHeaderCell>
          <TableHeaderCell variant="numeric">Miktar</TableHeaderCell>
          <TableHeaderCell>Makine</TableHeaderCell>
          <TableHeaderCell variant="numeric">Planlı Hafta</TableHeaderCell>
          <TableHeaderCell>Teslim Tarihi</TableHeaderCell>
          <TableHeaderCell>Durum</TableHeaderCell>
          <TableHeaderCell>Bayraklar</TableHeaderCell>
          <TableHeaderCell>Son Geçiş</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">İşlem</span>
          </TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell variant="code">
              <OrderLink orderId={row.id} />
            </TableCell>
            <TableCell className="min-w-48">
              <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.productCode}</span>
              <span className="block">{row.productName}</span>
            </TableCell>
            <TableCell variant="numeric">
              <Quantity value={row.qty} unit={row.unit} />
            </TableCell>
            <TableCell variant="code" title={row.machineName}>
              {row.machineCode}
            </TableCell>
            <TableCell variant="numeric">{row.week}</TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{row.dueDate ? formatDate(row.dueDate) : '—'}</TableCell>
            <TableCell variant="status">
              <StatusCell row={row} />
            </TableCell>
            <TableCell className="min-w-40">
              <OrderFlagList flags={row.flags} />
            </TableCell>
            <TableCell className="whitespace-nowrap text-slate-600 dark:text-slate-400">
              {row.lastTransition ? (
                <>
                  <span className="block text-slate-900 dark:text-slate-100">{row.lastTransition.byUser || '—'}</span>
                  <time dateTime={row.lastTransition.at} className="text-xs tabular-nums">
                    {formatDateTime(row.lastTransition.at)}
                  </time>
                </>
              ) : (
                '—'
              )}
            </TableCell>
            <TableCell className="text-right">
              <DetailLink orderId={row.id} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Telefon (< md): sipariş no + durum başlıkta, miktar/makine/teslim tarihi ızgarada, bayraklar altta. */
function OrderCards({ rows }: { rows: readonly OrderRow[] }) {
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Siparişler">
      {rows.map((row) => (
        <li key={row.id} className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <OrderLink orderId={row.id} className="-ml-0.5" />
              <p className="text-sm text-slate-900 dark:text-slate-100">
                <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.productCode}</span> {row.productName}
              </p>
            </div>
            <StatusCell row={row} />
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Miktar</dt>
              <dd>
                <Quantity value={row.qty} unit={row.unit} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Makine</dt>
              <dd className="font-medium tabular-nums">
                <span className="font-mono text-xs">{row.machineCode}</span>, {row.week}. hafta
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Teslim</dt>
              <dd className="font-medium tabular-nums">{row.dueDate ? formatDate(row.dueDate) : '—'}</dd>
            </div>
          </dl>
          <div className="mt-3 flex items-end justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <OrderFlagList flags={row.flags} />
            <DetailLink orderId={row.id} className="shrink-0" />
          </div>
        </li>
      ))}
    </ul>
  )
}

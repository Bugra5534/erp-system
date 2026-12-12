import { Link, useSearchParams } from 'react-router-dom'
import { ClipboardPen, Factory, FilterX } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { usePeriod } from '../../context/period-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { canAccessPath, type AppRoute } from '../../navigation/routes'
import { listMachines } from '../../services/capacityService'
import { listProductionRecords, scrapLevel } from '../../services/productionService'
import type { ProductionRecord } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDate, formatDateTime, formatDecimal, formatInteger, formatPercent } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { PeriodFields } from '../../components/data/PeriodFields'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { ScrapRateBadge } from '../../components/status/StatusBadges'
import { Quantity } from '../../components/stock/Quantity'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Select } from '../../components/ui/Select'
import { TableSkeleton } from '../../components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../components/ui/Table'
import { buttonClasses } from '../../components/ui/styles'

const MINUTES = 'dk'
const UNITS = 'adet'

function optionalMinutes(value: number | undefined): string {
  return value === undefined ? '' : formatDecimal(value)
}

const CSV_COLUMNS: readonly CsvColumn<ProductionRecord>[] = [
  { header: 'Tarih', value: (r) => formatDate(r.date) },
  { header: 'Makine', value: (r) => r.machineCode },
  { header: 'Sipariş', value: (r) => r.orderId ?? '' },
  { header: 'Çalışma Süresi (dk)', value: (r) => formatDecimal(r.runTimeMin) },
  { header: 'Toplam Adet', value: (r) => formatInteger(r.totalUnits) },
  { header: 'Sağlam Adet', value: (r) => formatInteger(r.goodUnits) },
  { header: 'Hurda Adet', value: (r) => formatInteger(r.scrapUnits) },
  { header: 'Fire %', value: (r) => formatPercent(r.scrapRatePct) },
  { header: 'Duruş (dk)', value: (r) => optionalMinutes(r.downtimeMin) },
  { header: 'Kaydeden', value: (r) => r.createdBy },
  { header: 'Kayıt Zamanı', value: (r) => formatDateTime(r.createdAt) },
]

/** Üretim Kayıtları (spec §3.10): dönem ve makine filtreli liste, fire oranı eşik badge'iyle. */
export function ProductionRecordsPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { role } = useCurrentUser()
  const { revision } = useErpData()
  const { period } = usePeriod()
  const [searchParams, setSearchParams] = useSearchParams()
  const machineFilter = searchParams.get('makine') ?? ''

  const machines = useAsyncData(`makineler:${revision}`, listMachines)
  const { data, error, loading, reload } = useAsyncData(
    `uretim-kayitlari:${revision}:${period.from}|${period.to}|${machineFilter}`,
    () => listProductionRecords({ from: period.from, to: period.to, machineCode: machineFilter || undefined }),
    { delayMs: 150 },
  )

  const canEnter = canAccessPath(role, '/uretim/yeni')
  const filtersActive = machineFilter !== ''
  const clearFilters = () => setSearchParams({}, { replace: true })

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Üretim kayıtları yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={8} columns={8} label="Üretim kayıtları yükleniyor" />
    )
  } else if (data.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Factory}
          title={filtersActive ? 'Bu makinede dönem içinde üretim kaydı yok' : 'Bu dönemde üretim kaydı yok'}
          description={`${formatDate(period.from)} – ${formatDate(period.to)} aralığında kayıt bulunamadı. Başlangıç tarihini geriye alın${filtersActive ? ' veya makine filtresini kaldırın' : ''}.`}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {filtersActive && (
                <Button variant="secondary" icon={FilterX} onClick={clearFilters}>
                  Filtreleri temizle
                </Button>
              )}
              {canEnter && (
                <Link to="/uretim/yeni" className={buttonClasses({ variant: 'primary' })}>
                  <ClipboardPen className="h-4 w-4" aria-hidden="true" />
                  Üretim Kaydı Gir
                </Link>
              )}
            </div>
          }
        />
      </section>
    )
  } else {
    content = (
      <>
        <ProductionCards rows={data} />
        <div className="hidden md:block">
          <ProductionTable rows={data} />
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
            {canEnter && (
              <Link to="/uretim/yeni" className={buttonClasses({ variant: 'primary' })}>
                <ClipboardPen className="h-4 w-4" aria-hidden="true" />
                Üretim Kaydı Gir
              </Link>
            )}
            <CsvExportButton fileBase="uretim-kayitlari" columns={CSV_COLUMNS} rows={data} />
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end lg:gap-4">
        <PeriodFields />
        <Select
          label="Makine"
          value={machineFilter}
          onChange={(event) => {
            const params = new URLSearchParams(searchParams)
            if (event.target.value) params.set('makine', event.target.value)
            else params.delete('makine')
            setSearchParams(params, { replace: true })
          }}
          containerClassName="lg:w-56"
        >
          <option value="">Tüm makineler</option>
          {machines.data?.map((machine) => (
            <option key={machine.machineCode} value={machine.machineCode}>
              {machine.machineCode} {machine.name}
            </option>
          ))}
          {machineFilter && machines.data && !machines.data.some((m) => m.machineCode === machineFilter) && (
            <option value={machineFilter}>{machineFilter}</option>
          )}
        </Select>
        {filtersActive && (
          <Button variant="ghost" icon={FilterX} onClick={clearFilters} className="sm:col-span-2 sm:justify-self-start">
            Filtreleri temizle
          </Button>
        )}
      </div>

      {data && (
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          {`${formatDate(period.from)} – ${formatDate(period.to)} aralığında ${data.length} üretim kaydı.`}
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}
    </div>
  )
}

function ProductionTable({ rows }: { rows: readonly ProductionRecord[] }) {
  return (
    <Table caption="Üretim kayıtları, en yeni önce" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell>Tarih</TableHeaderCell>
          <TableHeaderCell>Makine</TableHeaderCell>
          <TableHeaderCell>Sipariş</TableHeaderCell>
          <TableHeaderCell variant="numeric">Çalışma Süresi (dk)</TableHeaderCell>
          <TableHeaderCell variant="numeric">Toplam Adet</TableHeaderCell>
          <TableHeaderCell variant="numeric">Sağlam Adet</TableHeaderCell>
          <TableHeaderCell variant="numeric">Hurda Adet</TableHeaderCell>
          <TableHeaderCell>Fire %</TableHeaderCell>
          <TableHeaderCell variant="numeric">Duruş (dk)</TableHeaderCell>
          <TableHeaderCell>Kaydeden</TableHeaderCell>
          <TableHeaderCell>Kayıt Zamanı</TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell className="whitespace-nowrap tabular-nums">{formatDate(row.date)}</TableCell>
            <TableCell variant="code">{row.machineCode}</TableCell>
            <TableCell variant="code">
              {row.orderId ?? <span className="text-slate-400 dark:text-slate-500">—</span>}
            </TableCell>
            <TableCell variant="numeric">{formatDecimal(row.runTimeMin)}</TableCell>
            <TableCell variant="numeric">{formatInteger(row.totalUnits)}</TableCell>
            <TableCell variant="numeric">{formatInteger(row.goodUnits)}</TableCell>
            <TableCell variant="numeric">{formatInteger(row.scrapUnits)}</TableCell>
            <TableCell variant="status">
              <ScrapRateBadge pct={row.scrapRatePct} level={scrapLevel(row.scrapRatePct)} />
            </TableCell>
            <TableCell variant="numeric">
              {row.downtimeMin === undefined ? (
                <span className="text-slate-400 dark:text-slate-500">—</span>
              ) : (
                formatDecimal(row.downtimeMin)
              )}
            </TableCell>
            <TableCell className="whitespace-nowrap">{row.createdBy}</TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">
              <time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Telefon (< md): tarih + makine başlık, adetler büyük sayı, fire badge'i sağ üstte. */
function ProductionCards({ rows }: { rows: readonly ProductionRecord[] }) {
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Üretim kayıtları">
      {rows.map((row) => (
        <li
          key={row.id}
          className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium text-slate-900 tabular-nums dark:text-slate-100">
                {formatDate(row.date)} <span className="font-mono text-xs">{row.machineCode}</span>
              </p>
              <p className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.orderId ?? 'Siparişsiz kayıt'}</p>
            </div>
            <ScrapRateBadge pct={row.scrapRatePct} level={scrapLevel(row.scrapRatePct)} />
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-3 text-sm">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Toplam</dt>
              <dd>
                <Quantity value={row.totalUnits} unit={UNITS} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Sağlam</dt>
              <dd>
                <Quantity value={row.goodUnits} unit={UNITS} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Hurda</dt>
              <dd>
                <Quantity value={row.scrapUnits} unit={UNITS} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Çalışma</dt>
              <dd>
                <Quantity value={row.runTimeMin} unit={MINUTES} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Duruş</dt>
              <dd>{row.downtimeMin === undefined ? '—' : <Quantity value={row.downtimeMin} unit={MINUTES} />}</dd>
            </div>
          </dl>
          <p className="mt-3 border-t border-slate-200 pt-2 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
            {row.createdBy},{' '}
            <time dateTime={row.createdAt} className="tabular-nums">
              {formatDateTime(row.createdAt)}
            </time>
          </p>
        </li>
      ))}
    </ul>
  )
}

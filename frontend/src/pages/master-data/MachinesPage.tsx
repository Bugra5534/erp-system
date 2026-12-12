import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FilterX, Lock, Pencil, Plus, Search, Wrench } from 'lucide-react'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { cn } from '../../lib/cn'
import { ordersPath, type AppRoute } from '../../navigation/routes'
import { listMachineMasterRows } from '../../services/masterDataService'
import type { MachineMasterRow } from '../../types/erp'
import { formatCycleTime, formatDecimal, formatProcessTime } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { SearchField } from '../../components/data/SearchField'
import { MachineFormModal } from '../../components/master-data/MachineFormModal'
import { MACHINE_CSV_COLUMNS } from '../../components/master-data/masterDataCsv'
import { ActiveBadge } from '../../components/status/StatusBadges'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { TableSkeleton } from '../../components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../components/ui/Table'
import { focusRing } from '../../components/ui/styles'

type ActiveFilter = 'tumu' | 'aktif' | 'pasif'
const ACTIVE_FILTERS: readonly ActiveFilter[] = ['tumu', 'aktif', 'pasif']
const ACTIVE_LABELS: Record<ActiveFilter, string> = { tumu: 'Tümü', aktif: 'Aktif', pasif: 'Pasif' }

function matchesQuery(row: MachineMasterRow, query: string): boolean {
  if (!query) return true
  const needle = query.toLocaleLowerCase('tr-TR')
  return row.machineCode.toLocaleLowerCase('tr-TR').includes(needle) || row.name.toLocaleLowerCase('tr-TR').includes(needle)
}

type Editor = { mode: 'create' } | { mode: 'edit'; row: MachineMasterRow }

/** Ana Veri — Makineler (spec §3.16): kod, ad, ideal çevrim ve planlanmış işlem süresi. */
export function MachinesPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { revision } = useErpData()
  const { data, error, loading, reload } = useAsyncData(`ana-veri-makineler:${revision}`, listMachineMasterRows)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const activeFilter = ACTIVE_FILTERS.includes(searchParams.get('durum') as ActiveFilter)
    ? (searchParams.get('durum') as ActiveFilter)
    : 'tumu'

  function updateParams(next: Partial<Record<'q' | 'durum', string>>) {
    const params = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(next)) {
      if (!value || value === 'tumu') params.delete(key)
      else params.set(key, value)
    }
    setSearchParams(params, { replace: true })
  }

  const rows = useMemo(
    () =>
      (data ?? []).filter(
        (row) => matchesQuery(row, query.trim()) && (activeFilter === 'tumu' || row.active === (activeFilter === 'aktif')),
      ),
    [data, query, activeFilter],
  )
  const filtersActive = query.trim() !== '' || activeFilter !== 'tumu'

  function openEditor(next: Editor) {
    setNotice(null)
    setEditor(next)
  }

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Makineler yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={5} columns={7} label="Makineler yükleniyor" />
    )
  } else if (data.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Wrench}
          title="Henüz tanımlı makine yok"
          description="Kapasite yükü, sipariş planlama ve OEE makine tanımlarıyla çalışır. İlk makineyi tanımlayın."
          action={
            <Button icon={Plus} onClick={() => openEditor({ mode: 'create' })}>
              İlk makineyi tanımla
            </Button>
          }
        />
      </section>
    )
  } else if (rows.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Search}
          title="Filtrelerle eşleşen makine yok"
          description="Arama metnini kısaltın veya durum filtresini Tümü yapın."
          action={
            <Button variant="secondary" icon={FilterX} onClick={() => setSearchParams({}, { replace: true })}>
              Filtreleri temizle
            </Button>
          }
        />
      </section>
    )
  } else {
    const onEdit = (row: MachineMasterRow) => openEditor({ mode: 'edit', row })
    content = (
      <>
        <MachineCards rows={rows} onEdit={onEdit} />
        <div className="hidden md:block">
          <MachineTable rows={rows} onEdit={onEdit} />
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
            <Button icon={Plus} onClick={() => openEditor({ mode: 'create' })} disabled={data === undefined}>
              Yeni Makine
            </Button>
            <CsvExportButton fileBase="ana-veri-makineler" columns={MACHINE_CSV_COLUMNS} rows={data ? rows : undefined} />
          </>
        }
      />

      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end md:gap-4">
        <SearchField
          label="Makine ara"
          placeholder="Kod veya ad, ör. M3"
          value={query}
          onChange={(value) => updateParams({ q: value })}
        />
        <SegmentedControl
          label="Durum"
          value={activeFilter}
          onChange={(value) => updateParams({ durum: value })}
          options={ACTIVE_FILTERS.map((value) => ({ value, label: ACTIVE_LABELS[value] }))}
        />
      </div>

      {data && (
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          {filtersActive ? `${rows.length} makine gösteriliyor (toplam ${data.length}).` : `${data.length} makine listeleniyor.`}
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      <div aria-live="polite">
        {notice && (
          <Alert
            tone="success"
            title="Makine kaydedildi."
            actions={
              <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
                Kapat
              </Button>
            }
          >
            {notice}
          </Alert>
        )}
      </div>

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}

      {editor && data && (
        <MachineFormModal
          row={editor.mode === 'edit' ? editor.row : undefined}
          rows={data}
          onClose={() => setEditor(null)}
          onSaved={(message) => {
            setEditor(null)
            setNotice(message)
          }}
        />
      )}
    </div>
  )
}

interface ListProps {
  rows: readonly MachineMasterRow[]
  onEdit: (row: MachineMasterRow) => void
}

function EditButton({ row, onEdit, className }: { row: MachineMasterRow; onEdit: (row: MachineMasterRow) => void; className?: string }) {
  return (
    <Button variant="ghost" size="sm" icon={Pencil} onClick={() => onEdit(row)} className={className}>
      Düzenle
      <span className="sr-only"> ({row.machineCode})</span>
    </Button>
  )
}

/** Bağlı ürün/işlem özeti: ürün kodları + açık sipariş + üretim kaydı sayısı. */
function UsageSummary({ row }: { row: MachineMasterRow }) {
  const { usage } = row
  if (usage.orderCount === 0 && usage.productionRecordCount === 0) {
    return <span className="text-sm text-slate-600 dark:text-slate-400">Bağlı sipariş veya üretim kaydı yok</span>
  }
  return (
    <span className="flex flex-col gap-0.5 text-sm">
      {usage.productCodes.length > 0 && (
        <span className="font-mono text-xs text-slate-700 dark:text-slate-300">{usage.productCodes.join(', ')}</span>
      )}
      <span className="text-slate-600 tabular-nums dark:text-slate-400">
        <Link
          to={ordersPath({ machineCode: row.machineCode })}
          className={cn('rounded-sm font-medium text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300', focusRing)}
        >
          {usage.openOrderCount} açık sipariş
          <span className="sr-only"> ({row.machineCode} siparişlerini aç)</span>
        </Link>
        {`, toplam ${usage.orderCount} sipariş, ${usage.productionRecordCount} üretim kaydı`}
      </span>
    </span>
  )
}

function CodeCell({ row }: { row: MachineMasterRow }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {row.machineCode}
      {row.inUse && (
        <span title="Siparişi veya üretim kaydı var: kod kilitli" className="inline-flex text-slate-500 dark:text-slate-400">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">Kod kilitli</span>
        </span>
      )}
    </span>
  )
}

function MachineTable({ rows, onEdit }: ListProps) {
  return (
    <Table caption="Makineler" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell>Makine Kodu</TableHeaderCell>
          <TableHeaderCell>Makine Adı</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>
            İdeal Çevrim Süresi (dk/adet)
          </TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>
            Planlanmış İşlem Süresi (saat/adet)
          </TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>
            Varsayılan Haftalık Planlı Saat
          </TableHeaderCell>
          <TableHeaderCell>Durum</TableHeaderCell>
          <TableHeaderCell>Bağlı Ürün / İşlem</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">Aksiyon</span>
          </TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.machineCode}>
            <TableCell variant="code">
              <CodeCell row={row} />
            </TableCell>
            <TableCell className="min-w-40">{row.name}</TableCell>
            <TableCell variant="numeric">{formatCycleTime(row.idealCycleTimeMin)}</TableCell>
            <TableCell variant="numeric">{formatProcessTime(row.processTimeHoursPerUnit)}</TableCell>
            <TableCell variant="numeric">{formatDecimal(row.defaultWeeklyHours)} saat</TableCell>
            <TableCell variant="status">
              <ActiveBadge active={row.active} />
            </TableCell>
            <TableCell className="min-w-56">
              <UsageSummary row={row} />
            </TableCell>
            <TableCell className="py-1 text-right">
              <EditButton row={row} onEdit={onEdit} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function MachineCards({ rows, onEdit }: ListProps) {
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Makineler">
      {rows.map((row) => (
        <li key={row.machineCode} className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-xs text-slate-600 dark:text-slate-400">
                <CodeCell row={row} />
              </p>
              <p className="font-medium text-slate-900 dark:text-slate-100">{row.name}</p>
            </div>
            <ActiveBadge active={row.active} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">İdeal çevrim</dt>
              <dd className="font-semibold tabular-nums">{formatCycleTime(row.idealCycleTimeMin)} dk/adet</dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">İşlem süresi</dt>
              <dd className="font-semibold tabular-nums">{formatProcessTime(row.processTimeHoursPerUnit)} sa/adet</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-slate-600 dark:text-slate-400">Varsayılan haftalık planlı saat</dt>
              <dd className="font-semibold tabular-nums">{formatDecimal(row.defaultWeeklyHours)} saat</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-slate-600 dark:text-slate-400">Bağlı ürün / işlem</dt>
              <dd className="mt-0.5">
                <UsageSummary row={row} />
              </dd>
            </div>
          </dl>
          <div className="mt-3 border-t border-slate-200 pt-2 dark:border-slate-800">
            <EditButton row={row} onEdit={onEdit} className="w-full" />
          </div>
        </li>
      ))}
    </ul>
  )
}

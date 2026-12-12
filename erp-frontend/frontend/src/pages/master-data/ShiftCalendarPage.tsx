import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, CalendarPlus, FilterX, Gauge, Pencil } from 'lucide-react'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import type { AppRoute } from '../../navigation/routes'
import { listMachineMasterRows, listShiftCalendar } from '../../services/masterDataService'
import type { ShiftCalendarRow } from '../../types/erp'
import { formatDate, formatDecimal } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { SHIFT_CSV_COLUMNS } from '../../components/master-data/masterDataCsv'
import { LoadValue, ShiftCreateModal, ShiftEditModal } from '../../components/master-data/ShiftCalendarModals'
import { Alert } from '../../components/ui/Alert'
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

async function loadCalendar() {
  const [rows, machines] = await Promise.all([listShiftCalendar(), listMachineMasterRows()])
  return { rows, machines }
}

function WeekCell({ row }: { row: ShiftCalendarRow }) {
  return (
    <span className="flex flex-col">
      <span className="tabular-nums">{row.week}. hafta</span>
      {row.weekStart && row.weekEnd && (
        <span className="text-xs text-slate-600 tabular-nums dark:text-slate-400">
          {formatDate(row.weekStart)} – {formatDate(row.weekEnd)}
        </span>
      )}
    </span>
  )
}

function Hours({ value }: { value: number }) {
  return (
    <span className="tabular-nums">
      <span className="font-medium">{formatDecimal(value)}</span>{' '}
      <span className="text-sm text-slate-500 dark:text-slate-400">sa</span>
    </span>
  )
}

/** Ana Veri — Vardiya Takvimi (spec §3.17): makine × hafta planlı saat ve duruş; güncel yük önizlemesi. */
export function ShiftCalendarPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { revision } = useErpData()
  const { data, error, loading, reload } = useAsyncData(`ana-veri-vardiya:${revision}`, loadCalendar)
  const [editing, setEditing] = useState<ShiftCalendarRow | null>(null)
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const [searchParams, setSearchParams] = useSearchParams()
  const machineFilter = searchParams.get('makine') ?? ''
  const weekParam = searchParams.get('hafta')
  const weekFilter = weekParam && /^\d+$/.test(weekParam) ? Number(weekParam) : undefined

  function updateParams(next: Partial<Record<'makine' | 'hafta', string>>) {
    const params = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value)
      else params.delete(key)
    }
    setSearchParams(params, { replace: true })
  }

  const allRows = useMemo(() => data?.rows ?? [], [data])
  const rows = useMemo(
    () =>
      allRows.filter(
        (row) => (!machineFilter || row.machineCode === machineFilter) && (weekFilter === undefined || row.week === weekFilter),
      ),
    [allRows, machineFilter, weekFilter],
  )
  const weeks = useMemo(() => {
    const map = new Map<number, ShiftCalendarRow>()
    for (const row of allRows) if (!map.has(row.week)) map.set(row.week, row)
    return [...map.values()].sort((a, b) => a.week - b.week)
  }, [allRows])
  const machineOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of allRows) if (!map.has(row.machineCode)) map.set(row.machineCode, row.machineName ?? row.machineCode)
    return [...map.entries()]
  }, [allRows])
  const filtersActive = machineFilter !== '' || weekFilter !== undefined

  function openEdit(row: ShiftCalendarRow) {
    setNotice(null)
    setEditing(row)
  }

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Vardiya takvimi yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={8} columns={7} label="Vardiya takvimi yükleniyor" />
    )
  } else if (allRows.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={CalendarDays}
          title="Vardiya takviminde kayıt yok"
          description="Kapasite yükü, makine-hafta için planlı saat tanımlanınca hesaplanır. İlk haftayı tüm aktif makineler için ekleyin."
          action={
            <Button icon={CalendarPlus} onClick={() => setCreating(true)}>
              İlk haftayı ekle
            </Button>
          }
        />
      </section>
    )
  } else if (rows.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={FilterX}
          title="Filtrelerle eşleşen kayıt yok"
          description="Makine veya hafta filtresini Tümü yapın."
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
        <ShiftCards rows={rows} onEdit={openEdit} />
        <div className="hidden md:block">
          <ShiftTable rows={rows} onEdit={openEdit} />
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
            <Button icon={CalendarPlus} onClick={() => setCreating(true)} disabled={data === undefined}>
              Hafta Ekle
            </Button>
            <Link to="/kapasite" className={buttonClasses({ variant: 'secondary' })}>
              <Gauge className="h-4 w-4" aria-hidden="true" />
              Kapasiteyi aç
            </Link>
            <CsvExportButton fileBase="vardiya-takvimi" columns={SHIFT_CSV_COLUMNS} rows={data ? rows : undefined} />
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:flex md:flex-wrap md:items-end md:gap-4">
        <Select
          label="Makine"
          value={machineFilter}
          onChange={(event) => updateParams({ makine: event.target.value })}
          containerClassName="md:w-60"
        >
          <option value="">Tüm makineler</option>
          {machineOptions.map(([code, name]) => (
            <option key={code} value={code}>
              {code} {name}
            </option>
          ))}
        </Select>
        <Select
          label="Hafta"
          value={weekFilter === undefined ? '' : String(weekFilter)}
          onChange={(event) => updateParams({ hafta: event.target.value })}
          containerClassName="md:w-72"
        >
          <option value="">Tüm haftalar</option>
          {weeks.map((row) => (
            <option key={row.week} value={row.week}>
              {row.week}. hafta
              {row.weekStart && row.weekEnd ? ` (${formatDate(row.weekStart)} – ${formatDate(row.weekEnd)})` : ''}
            </option>
          ))}
        </Select>
        {filtersActive && (
          <Button variant="ghost" icon={FilterX} onClick={() => setSearchParams({}, { replace: true })} className="sm:justify-self-start">
            Filtreleri temizle
          </Button>
        )}
      </div>

      {data && (
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          {`${rows.length} makine-hafta kaydı gösteriliyor (toplam ${allRows.length}, ${machineOptions.length} makine × ${weeks.length} hafta).`}
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      <div aria-live="polite">
        {notice && (
          <Alert
            tone="success"
            title="Vardiya takvimi güncellendi."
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

      {editing && (
        <ShiftEditModal
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null)
            setNotice(message)
          }}
        />
      )}
      {creating && data && (
        <ShiftCreateModal
          machines={data.machines}
          rows={allRows}
          onClose={() => setCreating(false)}
          onSaved={(message) => {
            setCreating(false)
            setNotice(message)
          }}
        />
      )}
    </div>
  )
}

interface ListProps {
  rows: readonly ShiftCalendarRow[]
  onEdit: (row: ShiftCalendarRow) => void
}

function EditButton({ row, onEdit, className }: { row: ShiftCalendarRow; onEdit: (row: ShiftCalendarRow) => void; className?: string }) {
  return (
    <Button variant="ghost" size="sm" icon={Pencil} onClick={() => onEdit(row)} className={className}>
      Düzenle
      <span className="sr-only">
        {' '}
        ({row.machineCode} {row.week}. hafta)
      </span>
    </Button>
  )
}

function ShiftTable({ rows, onEdit }: ListProps) {
  return (
    <Table caption="Vardiya takvimi" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell>Makine</TableHeaderCell>
          <TableHeaderCell>Hafta</TableHeaderCell>
          <TableHeaderCell variant="numeric">Planlı Saat</TableHeaderCell>
          <TableHeaderCell variant="numeric">Planlı Duruş</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>
            Kullanılabilir Saat
          </TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>
            Gereken Saat
          </TableHeaderCell>
          <TableHeaderCell>Güncel Yük</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">Aksiyon</span>
          </TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={`${row.machineCode}-${row.week}`}>
            <TableCell>
              <span className="font-mono text-xs">{row.machineCode}</span>
              {row.machineName && <span className="ml-2">{row.machineName}</span>}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <WeekCell row={row} />
            </TableCell>
            <TableCell variant="numeric">
              <Hours value={row.plannedHours} />
            </TableCell>
            <TableCell variant="numeric">
              <Hours value={row.plannedDowntimeHours} />
            </TableCell>
            <TableCell variant="numeric">
              <Hours value={row.availableHours} />
            </TableCell>
            <TableCell variant="numeric">
              <Hours value={row.requiredHours} />
            </TableCell>
            <TableCell variant="status">
              <LoadValue loadPct={row.loadPct} status={row.status} />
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

function ShiftCards({ rows, onEdit }: ListProps) {
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Vardiya takvimi">
      {rows.map((row) => (
        <li
          key={`${row.machineCode}-${row.week}`}
          className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.machineCode}</p>
              <p className="font-medium text-slate-900 dark:text-slate-100">{row.machineName ?? row.machineCode}</p>
              <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">
                <WeekCell row={row} />
              </p>
            </div>
            <LoadValue loadPct={row.loadPct} status={row.status} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Planlı saat</dt>
              <dd>
                <Hours value={row.plannedHours} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Planlı duruş</dt>
              <dd>
                <Hours value={row.plannedDowntimeHours} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Kullanılabilir</dt>
              <dd className="text-lg">
                <Hours value={row.availableHours} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Gereken</dt>
              <dd className="text-lg">
                <Hours value={row.requiredHours} />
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

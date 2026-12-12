import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowDownToLine,
  CircleMinus,
  CirclePlus,
  FilterX,
  Gavel,
  History,
  KeyRound,
  Lock,
  Pencil,
  Search,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { useErpData } from '../../context/erp-data-context'
import { usePeriod } from '../../context/period-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { cn } from '../../lib/cn'
import { orderDetailPath, type AppRoute } from '../../navigation/routes'
import { listAuditLogs, listUsers } from '../../services/adminService'
import {
  AUDIT_ACTION_LABELS,
  AUDIT_MODULE_LABELS,
  ROLE_LABELS,
  type AuditAction,
  type AuditEntry,
  type AuditModule,
} from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDate, formatDateTime } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { PeriodFields } from '../../components/data/PeriodFields'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { SearchField } from '../../components/data/SearchField'
import { RoleBadge } from '../../components/status/StatusBadges'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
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
import { focusRing } from '../../components/ui/styles'

const ACTIONS = Object.keys(AUDIT_ACTION_LABELS) as AuditAction[]
const MODULES = Object.keys(AUDIT_MODULE_LABELS) as AuditModule[]
const PAGE_SIZE = 150

const ACTION_META: Record<AuditAction, { tone: BadgeTone; icon: LucideIcon }> = {
  ekleme: { tone: 'emerald', icon: CirclePlus },
  guncelleme: { tone: 'sky', icon: Pencil },
  silme: { tone: 'rose', icon: CircleMinus },
  ters_kayit: { tone: 'amber', icon: Undo2 },
  karar: { tone: 'amber', icon: Gavel },
  ice_aktarma: { tone: 'sky', icon: ArrowDownToLine },
  geri_alma: { tone: 'slate', icon: Undo2 },
  parola_sifirlama: { tone: 'slate', icon: KeyRound },
}

function ActionBadge({ action }: { action: AuditAction }) {
  const meta = ACTION_META[action]
  return (
    <Badge tone={meta.tone} icon={meta.icon}>
      {AUDIT_ACTION_LABELS[action]}
    </Badge>
  )
}

const AUDIT_CSV_COLUMNS: readonly CsvColumn<AuditEntry>[] = [
  { header: 'Kayıt No', value: (e) => e.id },
  { header: 'Zaman', value: (e) => (e.at ? formatDateTime(e.at) : '') },
  { header: 'Kullanıcı', value: (e) => e.user },
  { header: 'Rol', value: (e) => (e.role ? ROLE_LABELS[e.role] : '') },
  { header: 'Modül', value: (e) => (e.module ? AUDIT_MODULE_LABELS[e.module] : '') },
  { header: 'İşlem Türü', value: (e) => AUDIT_ACTION_LABELS[e.action] },
  { header: 'Varlık', value: (e) => e.entity },
  { header: 'Hedef Kayıt', value: (e) => e.entityId },
  { header: 'Özet', value: (e) => e.summary ?? '' },
  { header: 'Gerekçe', value: (e) => e.reason ?? '' },
]

function matchesQuery(entry: AuditEntry, query: string): boolean {
  if (!query) return true
  const needle = query.toLocaleLowerCase('tr-TR')
  return [entry.entity, entry.entityId, entry.summary, entry.reason, entry.user, entry.id]
    .filter((value): value is string => Boolean(value))
    .some((value) => value.toLocaleLowerCase('tr-TR').includes(needle))
}

function parseOne<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
  return allowed.includes(value as T) ? (value as T) : undefined
}

/** Yönetim — Denetim Kaydı (spec §3.20, R14): yalnızca Yönetici; kayıtlar değiştirilemez ve silinemez. */
export function AuditLogPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { revision } = useErpData()
  const { period } = usePeriod()
  const [searchParams, setSearchParams] = useSearchParams()
  const user = searchParams.get('kullanici') ?? ''
  const moduleFilter = parseOne(searchParams.get('modul'), MODULES)
  const action = parseOne(searchParams.get('islem'), ACTIONS)
  const query = searchParams.get('q') ?? ''
  const [limit, setLimit] = useState(PAGE_SIZE)

  const filterKey = `${period.from}|${period.to}|${user}|${moduleFilter ?? ''}|${action ?? ''}`
  const { data, error, loading, reload } = useAsyncData(
    `denetim:${revision}:${filterKey}`,
    () => listAuditLogs({ from: period.from, to: period.to, user: user || undefined, module: moduleFilter, action }),
    { delayMs: 120 },
  )
  const users = useAsyncData(`denetim-kullanicilar:${revision}`, listUsers)
  const userOptions = [...new Set([...(users.data ?? []).map((u) => u.username), 'sistem', ...(user ? [user] : [])])].sort((a, b) =>
    a.localeCompare(b, 'tr'),
  )

  function updateParams(next: Partial<Record<'kullanici' | 'modul' | 'islem' | 'q', string>>) {
    const params = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(next)) {
      if (!value) params.delete(key)
      else params.set(key, value)
    }
    setSearchParams(params, { replace: true })
    setLimit(PAGE_SIZE)
  }

  const rows = (data ?? []).filter((entry) => matchesQuery(entry, query.trim()))
  const visible = rows.slice(0, limit)
  const filtersActive = Boolean(user || moduleFilter || action || query.trim())

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Denetim kaydı yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={8} columns={7} label="Denetim kaydı yükleniyor" />
    )
  } else if (rows.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={filtersActive ? Search : History}
          title={filtersActive ? 'Filtrelerle eşleşen işlem yok' : 'Bu dönemde kayıtlı işlem yok'}
          description={
            filtersActive
              ? 'Kullanıcı, modül veya işlem filtresini kaldırın ya da arama metnini kısaltın.'
              : `${formatDate(period.from)} – ${formatDate(period.to)} aralığında ekleme veya güncelleme yapılmamış. Başlangıç tarihini geriye alın.`
          }
          action={
            filtersActive ? (
              <Button variant="secondary" icon={FilterX} onClick={() => updateParams({ kullanici: '', modul: '', islem: '', q: '' })}>
                Filtreleri temizle
              </Button>
            ) : undefined
          }
        />
      </section>
    )
  } else {
    content = (
      <>
        <AuditCards rows={visible} />
        <div className="hidden md:block">
          <AuditTable rows={visible} />
        </div>
        {rows.length > visible.length && (
          <div className="flex justify-center">
            <Button variant="secondary" onClick={() => setLimit((value) => value + PAGE_SIZE)}>
              Daha fazla göster ({rows.length - visible.length} kayıt kaldı)
            </Button>
          </div>
        )}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={<CsvExportButton fileBase="denetim-kaydi" columns={AUDIT_CSV_COLUMNS} rows={data ? rows : undefined} />}
      />

      <p className="-mt-2 flex items-start gap-2 text-sm text-slate-600 dark:text-slate-400">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        Kayıtlar yalnızca eklenir; düzenlenemez ve silinemez. Düzeltmeler de yeni bir kayıt olarak görünür.
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end lg:gap-4">
        <PeriodFields />
        <Select
          label="Kullanıcı"
          value={user}
          onChange={(event) => updateParams({ kullanici: event.target.value })}
          containerClassName="lg:w-44"
        >
          <option value="">Tüm kullanıcılar</option>
          {userOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
        <Select
          label="Modül"
          value={moduleFilter ?? ''}
          onChange={(event) => updateParams({ modul: event.target.value })}
          containerClassName="lg:w-44"
        >
          <option value="">Tüm modüller</option>
          {MODULES.map((value) => (
            <option key={value} value={value}>
              {AUDIT_MODULE_LABELS[value]}
            </option>
          ))}
        </Select>
        <Select
          label="İşlem türü"
          value={action ?? ''}
          onChange={(event) => updateParams({ islem: event.target.value })}
          containerClassName="lg:w-44"
        >
          <option value="">Tüm işlemler</option>
          {ACTIONS.map((value) => (
            <option key={value} value={value}>
              {AUDIT_ACTION_LABELS[value]}
            </option>
          ))}
        </Select>
        <SearchField
          label="Kayıtlarda ara"
          placeholder="Kayıt no, hedef veya özet"
          value={query}
          onChange={(value) => updateParams({ q: value })}
          className="sm:col-span-2 md:w-full lg:w-72"
        />
      </div>

      {data && (
        <p className="-mt-2 text-sm text-slate-600 tabular-nums dark:text-slate-400" aria-live="polite">
          {`${formatDate(period.from)} – ${formatDate(period.to)} aralığında ${rows.length} işlem`}
          {rows.length > visible.length && `; ilk ${visible.length} tanesi gösteriliyor`}
          .{loading && ' Güncelleniyor…'}
        </p>
      )}

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}
    </div>
  )
}

const linkClass = cn('rounded-sm font-medium text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300', focusRing)

function Target({ entry }: { entry: AuditEntry }) {
  const id = <span className="font-mono text-xs">{entry.entityId}</span>
  return (
    <span className="flex flex-col">
      <span className="text-slate-600 dark:text-slate-400">{entry.entity}</span>
      {entry.entity === 'Sipariş' && entry.entityId ? (
        <Link to={orderDetailPath(entry.entityId)} className={linkClass}>
          {id}
          <span className="sr-only"> sipariş detayını aç</span>
        </Link>
      ) : (
        id
      )}
    </span>
  )
}

function Summary({ entry }: { entry: AuditEntry }) {
  return (
    <span className="flex flex-col gap-0.5">
      {entry.summary && <span>{entry.summary}</span>}
      {entry.reason && (
        <span className="text-slate-600 dark:text-slate-400">
          <span className="font-medium">Gerekçe:</span> {entry.reason}
        </span>
      )}
      {!entry.summary && !entry.reason && <span className="text-slate-500 dark:text-slate-400">Özet yok</span>}
    </span>
  )
}

function AuditTable({ rows }: { rows: readonly AuditEntry[] }) {
  return (
    <Table caption="Denetim kaydı" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell>Zaman</TableHeaderCell>
          <TableHeaderCell>Kullanıcı</TableHeaderCell>
          <TableHeaderCell>Rol</TableHeaderCell>
          <TableHeaderCell>Modül</TableHeaderCell>
          <TableHeaderCell>İşlem Türü</TableHeaderCell>
          <TableHeaderCell>Hedef Kayıt</TableHeaderCell>
          <TableHeaderCell>Özet / Gerekçe</TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((entry) => (
          <TableRow key={entry.id}>
            <TableCell className="align-top whitespace-nowrap">
              <span className="tabular-nums">{entry.at ? formatDateTime(entry.at) : '—'}</span>
              <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{entry.id}</p>
            </TableCell>
            <TableCell variant="code" className="align-top">
              {entry.user}
            </TableCell>
            <TableCell variant="status" className="align-top">
              {entry.role ? <RoleBadge role={entry.role} /> : <span className="text-slate-500 dark:text-slate-400">Sistem</span>}
            </TableCell>
            <TableCell className="align-top whitespace-nowrap">{entry.module ? AUDIT_MODULE_LABELS[entry.module] : '—'}</TableCell>
            <TableCell variant="status" className="align-top">
              <ActionBadge action={entry.action} />
            </TableCell>
            <TableCell className="align-top whitespace-nowrap">
              <Target entry={entry} />
            </TableCell>
            <TableCell className="min-w-72 align-top">
              <Summary entry={entry} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function AuditCards({ rows }: { rows: readonly AuditEntry[] }) {
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Denetim kaydı">
      {rows.map((entry) => (
        <li key={entry.id} className="rounded-lg border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ActionBadge action={entry.action} />
            <span className="text-slate-600 tabular-nums dark:text-slate-400">{entry.at ? formatDateTime(entry.at) : '—'}</span>
          </div>
          <div className="mt-3 text-slate-900 dark:text-slate-100">
            <Summary entry={entry} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Hedef kayıt</dt>
              <dd className="mt-0.5">
                <Target entry={entry} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Modül</dt>
              <dd className="mt-0.5">{entry.module ? AUDIT_MODULE_LABELS[entry.module] : '—'}</dd>
            </div>
            <div className="col-span-2 flex flex-wrap items-center gap-2">
              <dt className="sr-only">Kullanıcı ve rol</dt>
              <dd className="font-mono text-xs">{entry.user}</dd>
              <dd>{entry.role ? <RoleBadge role={entry.role} /> : <span className="text-slate-500 dark:text-slate-400">Sistem</span>}</dd>
            </div>
          </dl>
          <p className="mt-2 font-mono text-xs text-slate-500 dark:text-slate-400">{entry.id}</p>
        </li>
      ))}
    </ul>
  )
}

import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BellOff, BellRing, CheckCheck, CircleAlert, Eye, FilterX, Search, TriangleAlert } from 'lucide-react'
import { ALERT_ACK_ROLES, alertTypesFor, hasRole } from '../../auth/permissions'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import type { AppRoute } from '../../navigation/routes'
import { errorMessage } from '../../services/apiClient'
import { listAlerts, markAlertsSeen } from '../../services/alertService'
import {
  ALERT_LEVEL_LABELS,
  ALERT_SEEN_FILTER_LABELS,
  ALERT_TYPE_LABELS,
  type Alert,
  type AlertLevel,
  type AlertSeenFilter,
  type AlertType,
  type Role,
} from '../../types/erp'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { SearchField } from '../../components/data/SearchField'
import { StatCard } from '../../components/data/StatCard'
import { ALERT_CSV_COLUMNS } from '../../components/alerts/alertCsv'
import {
  AlertRaiseDetail,
  AlertReference,
  AlertSeenInfo,
  AlertTime,
} from '../../components/alerts/AlertCells'
import {
  AlertLevelBadge,
  AlertTypeBadge,
  SeenBadge,
  UnseenBadge,
} from '../../components/status/StatusBadges'
import { Alert as Notice } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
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

type TypeFilter = 'tumu' | AlertType
type LevelFilter = 'tumu' | AlertLevel

type ViewMode = 'liste' | 'gruplu'
const VIEW_MODES: readonly ViewMode[] = ['liste', 'gruplu']

interface AlertGroup {
  key: string
  kind: 'Kalem' | 'Sipariş' | 'Makine' | 'Diğer'
  code: string
  name?: string
  alerts: Alert[]
}

/** Uyarıları ilgili varlığa göre toplar (spec §3.12): kalem, yoksa sipariş, yoksa makine. */
function groupAlerts(rows: readonly Alert[]): AlertGroup[] {
  const groups = new Map<string, AlertGroup>()
  for (const alert of rows) {
    const [kind, code, name] = alert.itemCode
      ? (['Kalem', alert.itemCode, alert.itemName] as const)
      : alert.orderId
        ? (['Sipariş', alert.orderId, undefined] as const)
        : alert.machineCode
          ? (['Makine', alert.machineCode, alert.machineName] as const)
          : (['Diğer', '', undefined] as const)
    const key = `${kind}:${code}`
    const group = groups.get(key) ?? { key, kind, code, name, alerts: [] }
    group.alerts.push(alert)
    groups.set(key, group)
  }
  // Görülmemiş kritik uyarısı olan gruplar önce; sonrası listedeki (en yeni önce) sırayla.
  const hasCritical = (g: AlertGroup) => Number(g.alerts.some((a) => !a.seen && a.level === 'kritik'))
  return [...groups.values()].sort((a, b) => hasCritical(b) - hasCritical(a))
}

const SEEN_FILTERS: readonly AlertSeenFilter[] = ['gorulmemis', 'goruldu', 'tumu']
const LEVEL_FILTERS: readonly LevelFilter[] = ['tumu', 'kritik', 'uyari']

function parseOne<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function matchesQuery(alert: Alert, query: string): boolean {
  if (!query) return true
  const needle = query.toLocaleLowerCase('tr-TR')
  return [alert.message, alert.itemCode, alert.itemName, alert.machineCode, alert.machineName, alert.orderId, alert.id]
    .filter((value): value is string => Boolean(value))
    .some((value) => value.toLocaleLowerCase('tr-TR').includes(needle))
}

const ROLE_SCOPE_TEXT: Record<Role, string> = {
  planlamaci: 'Tüm uyarı türlerini görüyorsunuz: düşük stok, kapasite ve kalite.',
  yonetici: 'Tüm uyarı türlerini görüyorsunuz: düşük stok, kapasite ve kalite.',
  depo_sorumlusu: 'Rolünüz gereği yalnızca düşük stok uyarılarını görüyorsunuz.',
  vardiya_amiri: 'Rolünüz gereği kapasite ve kalite uyarılarını görüyorsunuz.',
}

interface Feedback {
  tone: 'success' | 'danger' | 'info'
  title: string
  text?: string
}

/** Uyarı Listesi (spec §3.12): rol kapsamına göre süzülmüş uyarılar, görüldü işaretleme (R19). */
export function AlertsPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const user = useCurrentUser()
  const { role } = user
  const { revision } = useErpData()
  const canAck = hasRole(role, ALERT_ACK_ROLES)
  const allowedTypes = alertTypesFor(role)
  const { data, error, loading, reload } = useAsyncData(`uyarilar:${role}:${revision}`, () => listAlerts(role))

  const [searchParams, setSearchParams] = useSearchParams()
  const seenFilter = parseOne(searchParams.get('durum'), SEEN_FILTERS, 'gorulmemis')
  const typeFilter = parseOne<TypeFilter>(searchParams.get('tur'), ['tumu', ...allowedTypes], 'tumu')
  const levelFilter = parseOne(searchParams.get('onem'), LEVEL_FILTERS, 'tumu')
  const query = searchParams.get('q') ?? ''
  const view = parseOne(searchParams.get('gorunum'), VIEW_MODES, 'liste')

  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set())
  const [bulkConfirm, setBulkConfirm] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  function updateParams(next: Partial<Record<'durum' | 'tur' | 'onem' | 'q' | 'gorunum', string>>) {
    const params = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(next)) {
      const isDefault = value === '' || value === 'tumu' || value === 'liste' || (key === 'durum' && value === 'gorulmemis')
      if (isDefault) params.delete(key)
      else params.set(key, value)
    }
    setSearchParams(params, { replace: true })
  }

  const all = useMemo(() => data ?? [], [data])
  const summary = useMemo(() => {
    const unseen = all.filter((a) => !a.seen)
    return {
      unseen: unseen.length,
      critical: unseen.filter((a) => a.level === 'kritik').length,
      warning: unseen.filter((a) => a.level === 'uyari').length,
    }
  }, [all])

  // Durum dışındaki filtreler (sekme sayaçları bunlara göre hesaplanır).
  const base = all.filter(
    (a) =>
      (typeFilter === 'tumu' || a.type === typeFilter) &&
      (levelFilter === 'tumu' || a.level === levelFilter) &&
      matchesQuery(a, query.trim()),
  )
  const seenCounts: Record<AlertSeenFilter, number> = {
    gorulmemis: base.filter((a) => !a.seen).length,
    goruldu: base.filter((a) => a.seen).length,
    tumu: base.length,
  }
  const rows = seenFilter === 'tumu' ? base : base.filter((a) => a.seen === (seenFilter === 'goruldu'))
  const visibleUnseenIds = rows.filter((a) => !a.seen).map((a) => a.id)
  const visibleUnseenCritical = rows.filter((a) => !a.seen && a.level === 'kritik').length
  const filtersActive = typeFilter !== 'tumu' || levelFilter !== 'tumu' || query.trim() !== ''

  async function acknowledge(ids: readonly string[]) {
    setPendingIds(new Set(ids))
    setFeedback(null)
    try {
      const result = await markAlertsSeen(ids, role, user.username)
      const count = result.updated.length
      setFeedback(
        count === 0
          ? { tone: 'info', title: 'Seçilen uyarılar zaten görüldü olarak işaretlenmiş.' }
          : {
              tone: 'success',
              title: count === 1 ? `${ids[0]} görüldü olarak işaretlendi.` : `${count} uyarı görüldü olarak işaretlendi.`,
              text: 'Uyarılar "Görüldü" listesine taşındı; Pano\'daki görülmemiş uyarı sayısı güncellendi.',
            },
      )
    } catch (err) {
      setFeedback({ tone: 'danger', title: 'Görüldü işareti kaydedilmedi.', text: errorMessage(err) })
    } finally {
      setPendingIds(new Set())
      setBulkConfirm(false)
    }
  }

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Uyarılar yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={6} columns={6} label="Uyarılar yükleniyor" />
    )
  } else if (all.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={BellOff}
          title="Henüz uyarı oluşmadı"
          description="Stok ROP'a indiğinde, makine-hafta yükü %85'i aştığında veya fire oranı %5'i geçtiğinde uyarılar burada listelenir."
        />
      </section>
    )
  } else if (rows.length === 0) {
    const onlyUnseenEmpty = seenFilter === 'gorulmemis' && !filtersActive
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {onlyUnseenEmpty ? (
          <EmptyState
            icon={CheckCheck}
            title="Görülmemiş uyarı yok"
            description="Tüm uyarılar görüldü olarak işaretlenmiş. Geçmiş uyarıları Görüldü listesinde inceleyebilirsiniz."
            action={
              <Button variant="secondary" icon={Eye} onClick={() => updateParams({ durum: 'goruldu' })}>
                Görülen uyarıları göster
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Search}
            title="Filtrelerle eşleşen uyarı yok"
            description="Arama metnini kısaltın veya tür ve önem filtrelerini Tümü yapın."
            action={
              <Button
                variant="secondary"
                icon={FilterX}
                onClick={() => updateParams({ tur: 'tumu', onem: 'tumu', q: '' })}
              >
                Filtreleri temizle
              </Button>
            }
          />
        )}
      </section>
    )
  } else {
    const props = { rows, role, canAck, pendingIds, onAcknowledge: (id: string) => acknowledge([id]) }
    content =
      view === 'gruplu' ? (
        <div className="flex flex-col gap-4">
          {groupAlerts(rows).map((group) => (
            <AlertGroupSection key={group.key} group={group} {...props} />
          ))}
        </div>
      ) : (
        <>
          <AlertCards {...props} />
          <div className="hidden md:block">
            <AlertTable {...props} />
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
            {canAck && (
              <Button
                icon={CheckCheck}
                disabled={visibleUnseenIds.length === 0 || pendingIds.size > 0}
                onClick={() => setBulkConfirm(true)}
                title={visibleUnseenIds.length === 0 ? 'Listede görülmemiş uyarı yok' : undefined}
              >
                Görünenleri Görüldü İşaretle
                {visibleUnseenIds.length > 0 && (
                  <span className="rounded-full bg-white/20 px-1.5 text-xs tabular-nums">{visibleUnseenIds.length}</span>
                )}
              </Button>
            )}
            <CsvExportButton fileBase="uyarilar" columns={ALERT_CSV_COLUMNS} rows={data ? rows : undefined} />
          </>
        }
      />

      <section aria-label="Uyarı özeti">
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            icon={BellRing}
            label="Görülmemiş Toplam"
            value={data ? summary.unseen : undefined}
            tone="sky"
            detail={ROLE_SCOPE_TEXT[role]}
          />
          <StatCard
            icon={CircleAlert}
            label="Kritik"
            value={data ? summary.critical : undefined}
            tone="rose"
            detail="Görülmemiş kritik uyarı: stok tükendi, yük > %100 veya fire > %10."
          />
          <StatCard
            icon={TriangleAlert}
            label="Uyarı"
            value={data ? summary.warning : undefined}
            tone="amber"
            detail="Görülmemiş uyarı düzeyi: bakiye ≤ ROP, yük %85–100 veya fire > %5."
          />
        </ul>
      </section>

      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end lg:gap-4">
        <SegmentedControl
          label="Durum"
          value={seenFilter}
          onChange={(value) => updateParams({ durum: value })}
          options={SEEN_FILTERS.map((value) => ({
            value,
            label: ALERT_SEEN_FILTER_LABELS[value],
            count: data ? seenCounts[value] : undefined,
          }))}
        />
        {allowedTypes.length > 1 && (
          <SegmentedControl<TypeFilter>
            label="Tür"
            value={typeFilter}
            onChange={(value) => updateParams({ tur: value })}
            options={[
              { value: 'tumu', label: 'Tümü' },
              ...allowedTypes.map((type) => ({ value: type, label: ALERT_TYPE_LABELS[type] })),
            ]}
          />
        )}
        <SegmentedControl
          label="Önem"
          value={levelFilter}
          onChange={(value) => updateParams({ onem: value })}
          options={LEVEL_FILTERS.map((value) => ({
            value,
            label: value === 'tumu' ? 'Tümü' : ALERT_LEVEL_LABELS[value],
          }))}
        />
        <SegmentedControl<ViewMode>
          label="Görünüm"
          value={view}
          onChange={(value) => updateParams({ gorunum: value })}
          options={[
            { value: 'liste', label: 'Düz Liste' },
            { value: 'gruplu', label: 'Kalem & Varlık Bazlı Gruplu' },
          ]}
        />
        <SearchField
          label="Uyarı ara"
          placeholder="Mesaj, kalem, makine veya sipariş"
          value={query}
          onChange={(value) => updateParams({ q: value })}
        />
      </div>

      {data && (
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          {`${rows.length} uyarı gösteriliyor (kapsamınızda toplam ${all.length}).`}
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      <div aria-live="polite">
        {feedback && (
          <Notice
            tone={feedback.tone}
            title={feedback.title}
            actions={
              <Button variant="ghost" size="sm" onClick={() => setFeedback(null)}>
                Kapat
              </Button>
            }
          >
            {feedback.text}
          </Notice>
        )}
      </div>

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}

      {bulkConfirm && (
        <Modal
          open
          onClose={() => (pendingIds.size > 0 ? undefined : setBulkConfirm(false))}
          title="Görünen uyarılar görüldü olarak işaretlensin mi?"
          description="İşaret geri alınamaz; uyarılar Görüldü listesine taşınır ve adınızla zaman damgası kaydedilir."
          footer={
            <>
              <Button variant="secondary" onClick={() => setBulkConfirm(false)} disabled={pendingIds.size > 0}>
                Vazgeç
              </Button>
              <Button
                icon={CheckCheck}
                loading={pendingIds.size > 0}
                loadingText="İşaretleniyor…"
                onClick={() => acknowledge(visibleUnseenIds)}
              >
                {visibleUnseenIds.length} uyarıyı görüldü işaretle
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-700 dark:text-slate-300">
            Listede filtrelerinize uyan <span className="font-semibold tabular-nums">{visibleUnseenIds.length}</span>{' '}
            görülmemiş uyarı var
            {visibleUnseenCritical > 0 && (
              <>
                ; bunların <span className="font-semibold tabular-nums">{visibleUnseenCritical}</span> tanesi kritik
              </>
            )}
            . Filtre dışında kalan uyarılar değişmez.
          </p>
        </Modal>
      )}
    </div>
  )
}

interface ListProps {
  rows: readonly Alert[]
  role: Role
  canAck: boolean
  pendingIds: ReadonlySet<string>
  onAcknowledge: (id: string) => void
}

function AcknowledgeButton({
  alert,
  pending,
  disabled,
  onAcknowledge,
  className,
}: {
  alert: Alert
  pending: boolean
  disabled: boolean
  onAcknowledge: (id: string) => void
  className?: string
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={Eye}
      loading={pending}
      loadingText="İşaretleniyor…"
      disabled={disabled}
      onClick={() => onAcknowledge(alert.id)}
      className={className}
    >
      Görüldü İşaretle
      <span className="sr-only"> ({alert.id})</span>
    </Button>
  )
}

function AlertGroupSection({ group, ...props }: ListProps & { group: AlertGroup }) {
  const unseen = group.alerts.filter((a) => !a.seen).length
  const critical = group.alerts.some((a) => !a.seen && a.level === 'kritik')
  const title = group.code || 'Diğer uyarılar'
  return (
    <section aria-label={`${group.kind} ${title}`} className="flex flex-col gap-2">
      <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
        <span className="text-slate-600 dark:text-slate-400">{group.kind}</span>
        <span className="font-mono text-xs">{title}</span>
        {group.name && <span>{group.name}</span>}
        {critical && <AlertLevelBadge level="kritik" />}
        <span className="font-normal text-slate-600 tabular-nums dark:text-slate-400">
          {group.alerts.length} uyarı, {unseen} görülmemiş
        </span>
      </h2>
      <AlertCards {...props} rows={group.alerts} />
      <div className="hidden md:block">
        <AlertTable {...props} rows={group.alerts} />
      </div>
    </section>
  )
}

function AlertTable({ rows, role, canAck, pendingIds, onAcknowledge }: ListProps) {
  const busy = pendingIds.size > 0
  return (
    <Table caption="Uyarı listesi" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell>Zaman Damgası</TableHeaderCell>
          <TableHeaderCell>Önem</TableHeaderCell>
          <TableHeaderCell>Tür</TableHeaderCell>
          <TableHeaderCell>Kalem / Makine / Sipariş</TableHeaderCell>
          <TableHeaderCell>Mesaj</TableHeaderCell>
          <TableHeaderCell>Görüldü</TableHeaderCell>
          {canAck && (
            <TableHeaderCell>
              <span className="sr-only">Aksiyon</span>
            </TableHeaderCell>
          )}
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((alert) => (
          <TableRow key={alert.id} className={alert.seen ? undefined : 'bg-sky-50/40 dark:bg-sky-500/5'}>
            <TableCell className="align-top">
              <AlertTime iso={alert.createdAt} />
              <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{alert.id}</p>
            </TableCell>
            <TableCell variant="status" className="align-top">
              <AlertLevelBadge level={alert.level} />
            </TableCell>
            <TableCell variant="status" className="align-top">
              <AlertTypeBadge type={alert.type} />
            </TableCell>
            <TableCell className="min-w-44 align-top">
              <AlertReference alert={alert} role={role} />
            </TableCell>
            <TableCell className="min-w-72 align-top">
              <p>{alert.message}</p>
              <AlertRaiseDetail alert={alert} />
            </TableCell>
            <TableCell className="align-top whitespace-nowrap">
              <div className="flex flex-col items-start gap-1">
                {alert.seen ? <SeenBadge /> : <UnseenBadge />}
                {alert.seen && <AlertSeenInfo alert={alert} />}
              </div>
            </TableCell>
            {canAck && (
              <TableCell className="text-right align-top">
                {!alert.seen && (
                  <AcknowledgeButton
                    alert={alert}
                    pending={pendingIds.has(alert.id) && pendingIds.size === 1}
                    disabled={busy}
                    onAcknowledge={onAcknowledge}
                  />
                )}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Telefon (< md): önem + tür başlıkta, mesaj, referans bağlantıları ve tam genişlik aksiyon. */
function AlertCards({ rows, role, canAck, pendingIds, onAcknowledge }: ListProps) {
  const busy = pendingIds.size > 0
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Uyarı listesi">
      {rows.map((alert) => (
        <li
          key={alert.id}
          className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center gap-2">
            <AlertLevelBadge level={alert.level} />
            <AlertTypeBadge type={alert.type} />
            {alert.seen ? <SeenBadge /> : <UnseenBadge />}
          </div>
          <p className="mt-3 text-sm text-slate-900 dark:text-slate-100">{alert.message}</p>
          <AlertRaiseDetail alert={alert} />
          <dl className="mt-3 grid grid-cols-1 gap-y-2 text-sm">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">İlgili kayıt</dt>
              <dd className="mt-0.5">
                <AlertReference alert={alert} role={role} />
              </dd>
            </div>
            <div className="grid grid-cols-2 gap-x-4">
              <div>
                <dt className="text-slate-600 dark:text-slate-400">Oluşma zamanı</dt>
                <dd className="mt-0.5">
                  <AlertTime iso={alert.createdAt} />
                </dd>
              </div>
              <div>
                <dt className="text-slate-600 dark:text-slate-400">Görüldü</dt>
                <dd className="mt-0.5">
                  <AlertSeenInfo alert={alert} />
                </dd>
              </div>
            </div>
          </dl>
          {canAck && !alert.seen && (
            <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
              <AcknowledgeButton
                alert={alert}
                pending={pendingIds.has(alert.id) && pendingIds.size === 1}
                disabled={busy}
                onAcknowledge={onAcknowledge}
                className="w-full"
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

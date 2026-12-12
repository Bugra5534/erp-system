import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CircleCheck, CirclePause, CircleX, ClipboardList, Eye, Gavel, Info } from 'lucide-react'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { orderDetailPath, type AppRoute } from '../../navigation/routes'
import { compareDecisionRows, listDecisionQueue, type DecisionSort } from '../../services/orderService'
import { flagCount } from '../../services/orderRules'
import {
  ORDER_RULE_LABELS,
  ORDER_STATUS_LABELS,
  type DecisionQueueRow,
  type OfferedDecision,
  type OrderRuleCode,
} from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDate, formatDateTime, formatPercent, formatQuantityWithUnit, parseIso, todayIso } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { OrderDecisionModal } from '../../components/orders/OrderDecisionModal'
import { RuleCode } from '../../components/orders/OrderEvaluationPanel'
import { OrderFlagList, OrderLink } from '../../components/orders/OrderFlags'
import { orderFlagsText } from '../../components/orders/orderCsv'
import { OrderStatusBadge, RuleOutcomeBadge } from '../../components/status/StatusBadges'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import { buttonClasses } from '../../components/ui/styles'

type Tab = 'karar' | 'beklemede'

const RULES: readonly OrderRuleCode[] = ['V', 'M', 'C']

function loadText(row: DecisionQueueRow): string {
  const cap = row.evaluation.capacity
  if (!cap) return '—'
  if (cap.newLoadPct === 'hesaplanamaz') return 'Hesaplanamaz'
  return formatPercent(cap.newLoadPct)
}

/** "Gereken / Serbest Stok": en kısıtlı malzeme (yetersiz olan önce). */
function materialText(row: DecisionQueueRow): string {
  const list = row.evaluation.materials
  if (list.length === 0) return '—'
  const worst = list.find((m) => m.short) ?? [...list].sort((a, b) => a.freeQty / (a.requiredQty || 1) - b.freeQty / (b.requiredQty || 1))[0]
  return `${worst.materialCode}: ${formatQuantityWithUnit(worst.requiredQty, worst.unit)} / ${formatQuantityWithUnit(worst.freeQty, worst.unit)}`
}

function failedRulesText(row: DecisionQueueRow): string {
  return RULES.filter((rule) => row.evaluation.checks[rule].outcome === 'basarisiz')
    .map((rule) => `${rule} ${ORDER_RULE_LABELS[rule]}`)
    .join(', ')
}

const DAY_MS = 24 * 60 * 60 * 1000

function dueText(dueDate: string): { text: string; overdue: boolean } {
  const days = Math.round((parseIso(dueDate).getTime() - parseIso(todayIso()).getTime()) / DAY_MS)
  if (days < 0) return { text: `${-days} gün geçti`, overdue: true }
  if (days === 0) return { text: 'bugün', overdue: false }
  return { text: `${days} gün kaldı`, overdue: false }
}

const CSV_COLUMNS: readonly CsvColumn<DecisionQueueRow>[] = [
  { header: 'Sipariş No', value: (r) => r.id },
  { header: 'Ürün Kodu', value: (r) => r.productCode },
  { header: 'Ürün Adı', value: (r) => r.productName },
  { header: 'Miktar', value: (r) => formatQuantityWithUnit(r.qty, r.unit) },
  { header: 'Teslim Tarihi', value: (r) => formatDate(r.dueDate) },
  { header: 'Makine', value: (r) => r.machineCode },
  { header: 'Hafta', value: (r) => String(r.week) },
  { header: 'Durum', value: (r) => ORDER_STATUS_LABELS[r.status] },
  { header: 'Bayraklar', value: (r) => orderFlagsText(r.flags) },
  { header: 'Başarısız Kural (güncel)', value: failedRulesText },
  { header: 'Makine-Hafta Yükü %', value: loadText },
  { header: 'Gereken Malzeme / Serbest Stok', value: materialText },
  { header: 'V Gerekçe', value: (r) => r.evaluation.checks.V.summary },
  { header: 'M Gerekçe', value: (r) => r.evaluation.checks.M.summary },
  { header: 'C Gerekçe', value: (r) => r.evaluation.checks.C.summary },
]

/** Karar Bekleyenler (spec §3.8, yalnızca Yönetici): öncelik sırasıyla karar kuyruğu ve gerekçeleri. */
export function DecisionQueuePage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { revision } = useErpData()
  const { data, error, loading, reload } = useAsyncData(`karar-kuyrugu:${revision}`, listDecisionQueue)
  const [searchParams, setSearchParams] = useSearchParams()
  const tab: Tab = searchParams.get('sekme') === 'beklemede' ? 'beklemede' : 'karar'
  const sort: DecisionSort = searchParams.get('sirala') === 'bayrak' ? 'bayrak' : 'teslim'
  const [target, setTarget] = useState<{ row: DecisionQueueRow; decision: OfferedDecision } | null>(null)
  const [notice, setNotice] = useState<{ orderId: string; title: string } | null>(null)

  function setParam(key: 'sekme' | 'sirala', value: string | null) {
    const params = new URLSearchParams(searchParams)
    if (value) params.set(key, value)
    else params.delete(key)
    setSearchParams(params, { replace: true })
  }

  const counts = useMemo(
    () => ({
      karar: data?.filter((r) => r.status === 'KARAR_BEKLIYOR').length ?? 0,
      beklemede: data?.filter((r) => r.status === 'BEKLEMEDE').length ?? 0,
    }),
    [data],
  )
  const rows = useMemo(
    () =>
      (data ?? [])
        .filter((r) => (tab === 'karar' ? r.status === 'KARAR_BEKLIYOR' : r.status === 'BEKLEMEDE'))
        .sort(compareDecisionRows(sort)),
    [data, tab, sort],
  )

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Karar bekleyen siparişler yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <div role="status" className="flex flex-col gap-3">
        <span className="sr-only">Karar bekleyen siparişler yükleniyor</span>
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-56 w-full" />
        ))}
      </div>
    )
  } else if (rows.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Gavel}
          title={tab === 'karar' ? 'Karar bekleyen sipariş yok' : 'Bekletilen sipariş yok'}
          description={
            tab === 'karar'
              ? 'Termin, malzeme veya kapasite kontrolünü geçemeyen yeni siparişler burada listelenir.'
              : 'Bekletilen siparişlerde stok veya kapasite yeniden sağlanınca sistem onları Karar Bekliyor sekmesine taşır.'
          }
          action={
            <Link to="/siparisler" className={buttonClasses({ variant: 'secondary' })}>
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              Sipariş listesine git
            </Link>
          }
        />
      </section>
    )
  } else {
    content = (
      <ul className="flex flex-col gap-3" aria-label={tab === 'karar' ? 'Karar bekleyen siparişler, öncelik sırasıyla' : 'Bekletilen siparişler'}>
        {rows.map((row, index) => (
          <DecisionCard key={row.id} row={row} rank={index + 1} onDecide={(decision) => setTarget({ row, decision })} />
        ))}
      </ul>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={<CsvExportButton fileBase="karar-bekleyenler" columns={CSV_COLUMNS} rows={data ? rows : undefined} />}
      />

      <Alert tone="info" title="Karar destek ekranıdır; son karar yöneticiye aittir.">
        Gerekçeler o anki stok ve makine-hafta yüküyle hesaplanır. Onayla’da not opsiyonel; Beklet ve İptal Et’te gerekçe
        zorunludur ve durum geçiş kaydına yazılır.
      </Alert>

      {notice && (
        <Alert
          tone="success"
          title={notice.title}
          actions={
            <>
              <Link to={orderDetailPath(notice.orderId)} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                Sipariş detayına git
              </Link>
              <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
                Kapat
              </Button>
            </>
          }
        />
      )}

      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <SegmentedControl
          label="Liste"
          hideLabel
          value={tab}
          onChange={(value) => setParam('sekme', value === 'karar' ? null : value)}
          options={[
            { value: 'karar', label: 'Karar Bekliyor', count: counts.karar },
            { value: 'beklemede', label: 'Beklemede', count: counts.beklemede },
          ]}
        />
        <Select
          label="Sıralama"
          value={sort}
          onChange={(event) => setParam('sirala', event.target.value === 'teslim' ? null : event.target.value)}
          containerClassName="md:w-64"
        >
          <option value="teslim">En yakın teslim tarihi önce</option>
          <option value="bayrak">En çok bayrak önce</option>
        </Select>
      </div>

      {data && (
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          {rows.length} sipariş{loading && ' Güncelleniyor…'}
        </p>
      )}
      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}

      {target && (
        <OrderDecisionModal
          order={target.row}
          decision={target.decision}
          onClose={() => setTarget(null)}
          onDecided={(updated) => {
            setTarget(null)
            setNotice({
              orderId: updated.id,
              title: `Sipariş ${updated.id} “${ORDER_STATUS_LABELS[updated.status]}” durumuna geçti.`,
            })
          }}
        />
      )}
    </div>
  )
}

function DecisionCard({
  row,
  rank,
  onDecide,
}: {
  row: DecisionQueueRow
  rank: number
  onDecide: (decision: OfferedDecision) => void
}) {
  const due = dueText(row.dueDate)
  const count = flagCount(row.flags)
  const headingId = `karar-${row.id}`
  return (
    <li
      aria-labelledby={headingId}
      className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-start sm:justify-between dark:border-slate-800">
        <div className="min-w-0">
          <h2 id={headingId} className="flex flex-wrap items-center gap-2">
            <span className="sr-only">Öncelik {rank}: </span>
            <OrderLink orderId={row.id} className="text-sm" />
            <OrderStatusBadge status={row.status} />
            <Badge tone={count > 1 ? 'rose' : 'amber'} icon={Info}>
              {count} bayrak
            </Badge>
          </h2>
          <p className="mt-1 text-sm text-slate-900 dark:text-slate-100">
            <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.productCode}</span> {row.productName}
          </p>
        </div>
        <OrderFlagList flags={row.flags} variant="compact" className="sm:max-w-sm sm:justify-end" />
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
        <Item label="Miktar">{formatQuantityWithUnit(row.qty, row.unit)}</Item>
        <Item label="Teslim Tarihi">
          {formatDate(row.dueDate)}
          <span className={due.overdue ? 'block text-xs text-rose-700 dark:text-rose-400' : 'block text-xs font-normal text-slate-600 dark:text-slate-400'}>
            {due.text}
          </span>
        </Item>
        <Item label="Makine">
          <span className="font-mono text-xs">{row.machineCode}</span> {row.machineName}
        </Item>
        <Item label="Hafta">
          {row.week}. hafta
          {row.weekStart && row.weekEnd && (
            <span className="block text-xs font-normal text-slate-600 dark:text-slate-400">
              {formatDate(row.weekStart)} – {formatDate(row.weekEnd)}
            </span>
          )}
        </Item>
        <Item label="Makine-Hafta Yükü">{loadText(row)}</Item>
        <Item label="Gereken / Serbest Stok">{materialText(row)}</Item>
      </dl>

      <ul className="mx-4 divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800" aria-label="Kural gerekçeleri">
        {RULES.map((rule) => {
          const check = row.evaluation.checks[rule]
          return (
            <li key={rule} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start sm:gap-3">
              <span className="flex items-center gap-2 sm:w-32 sm:shrink-0">
                <RuleCode rule={rule} outcome={check.outcome} />
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{ORDER_RULE_LABELS[rule]}</span>
              </span>
              <p className="min-w-0 flex-1 text-sm text-slate-700 tabular-nums dark:text-slate-300">{check.summary}</p>
              <span className="sm:shrink-0">
                <RuleOutcomeBadge outcome={check.outcome} />
              </span>
            </li>
          )
        })}
      </ul>

      {row.status === 'BEKLEMEDE' && row.lastTransition?.reason && (
        <p className="mx-4 mt-3 text-sm text-slate-600 dark:text-slate-400">
          <span className="font-medium text-slate-900 dark:text-slate-100">Bekletme gerekçesi:</span> {row.lastTransition.reason}{' '}
          <span className="tabular-nums">
            ({row.lastTransition.byUser}, {formatDateTime(row.lastTransition.at)})
          </span>
        </p>
      )}

      <div className="mt-4 flex flex-col-reverse gap-2 border-t border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-end dark:border-slate-800">
        <Link to={orderDetailPath(row.id)} className={buttonClasses({ variant: 'ghost', className: 'sm:mr-auto' })}>
          <Eye className="h-4 w-4" aria-hidden="true" />
          Detay
          <span className="sr-only">: {row.id}</span>
        </Link>
        <Button variant="danger" icon={CircleX} onClick={() => onDecide('reddet')}>
          İptal Et<span className="sr-only">: {row.id}</span>
        </Button>
        {row.status !== 'BEKLEMEDE' && (
          <Button variant="secondary" icon={CirclePause} onClick={() => onDecide('beklet')}>
            Beklet<span className="sr-only">: {row.id}</span>
          </Button>
        )}
        <Button icon={CircleCheck} onClick={() => onDecide('onayla')}>
          Onayla<span className="sr-only">: {row.id}</span>
        </Button>
      </div>
    </li>
  )
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-600 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 font-medium text-slate-900 tabular-nums dark:text-slate-100">{children}</dd>
    </div>
  )
}

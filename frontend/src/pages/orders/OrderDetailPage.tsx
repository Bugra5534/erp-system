import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ClipboardList, CircleCheck, CirclePause, CircleX, Factory, FileSearch, Info } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { cn } from '../../lib/cn'
import { canAccessPath, ordersPath, type AppRoute } from '../../navigation/routes'
import { hasRole, MANAGER_ONLY, OFFICE_ROLES } from '../../auth/permissions'
import { getOrderDetail } from '../../services/orderService'
import { scrapLevel } from '../../services/productionService'
import {
  DECIDABLE_STATUSES,
  ORDER_RULE_LABELS,
  ORDER_STATUS_LABELS,
  type OfferedDecision,
  type OrderDetail,
  type OrderFlag,
  type OrderRuleCode,
  type OrderTransition,
} from '../../types/erp'
import { formatDate, formatDateTime, formatDecimal, formatInteger, formatPercent, formatQuantityWithUnit, todayIso } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { OrderDecisionModal } from '../../components/orders/OrderDecisionModal'
import { OrderEvaluationPanel, RuleCode } from '../../components/orders/OrderEvaluationPanel'
import { ReleaseOrderModal } from '../../components/orders/ReleaseOrderModal'
import { TRANSITION_CSV_COLUMNS } from '../../components/orders/orderCsv'
import { ORDER_FLAG_META } from '../../components/status/order-flags'
import {
  OrderFlagBadge,
  OrderStatusBadge,
  RuleOutcomeBadge,
  ScrapRateBadge,
  StockTxKindBadge,
} from '../../components/status/StatusBadges'
import { Quantity } from '../../components/stock/Quantity'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Skeleton } from '../../components/ui/Skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../../components/ui/Table'
import { buttonClasses } from '../../components/ui/styles'

type Notice = { tone: 'success' | 'info'; title: string; body?: string }

/** Sipariş Detayı (spec §3.7): özet, bayraklar, durum geçiş kaydı, üretim ve stok kayıtları, rol/duruma göre aksiyonlar. */
export function OrderDetailPage({ route }: { route: AppRoute }) {
  const { id = '' } = useParams()
  // Başka siparişe geçilince bildirim ve diyalog durumu sıfırlanır.
  return <OrderDetailView key={id} id={id} route={route} />
}

function OrderDetailView({ id, route }: { id: string; route: AppRoute }) {
  usePageTitle(id ? `Sipariş ${id}` : route.title)
  const user = useCurrentUser()
  const { revision } = useErpData()
  // Görünüm sipariş no ile anahtarlanır: önceki veri yalnızca aynı siparişin eski hâlidir (karar sonrası yenilemede ekran boşalmaz).
  const { data, error, loading, reload } = useAsyncData(`siparis-detay:${id}:${revision}`, () => getOrderDetail(id))
  const [decision, setDecision] = useState<OfferedDecision | null>(null)
  const [releasing, setReleasing] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  const backLink = (
    <Link to="/siparisler" className={buttonClasses({ variant: 'secondary' })}>
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Sipariş Listesi
    </Link>
  )

  if (data === undefined) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={`Sipariş ${id}`} description={route.description} actions={backLink} />
        {error ? (
          <QueryError title={`Sipariş ${id} yüklenemedi`} message={error} onRetry={reload} />
        ) : (
          <div role="status" className="flex flex-col gap-4">
            <span className="sr-only">Sipariş yükleniyor</span>
            <Skeleton className="h-28 w-full" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-32 w-full" />
              ))}
            </div>
            <Skeleton className="h-48 w-full" />
          </div>
        )}
      </div>
    )
  }

  if (data === null) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={`Sipariş ${id}`} description={route.description} actions={backLink} />
        <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <EmptyState
            icon={FileSearch}
            title={`${id} numaralı sipariş bulunamadı`}
            description="Sipariş numarasını kontrol edin veya listeden arayın. Silinmiş sipariş yoktur; iptal edilen siparişler listede İptal durumuyla görünür."
            action={
              <Link to="/siparisler" className={buttonClasses({ variant: 'primary' })}>
                <ClipboardList className="h-4 w-4" aria-hidden="true" />
                Sipariş listesine dön
              </Link>
            }
          />
        </section>
      </div>
    )
  }

  const { order } = data
  const isManager = hasRole(user.role, MANAGER_ONLY)
  const canRelease = hasRole(user.role, OFFICE_ROLES) && order.status === 'ONAYLANDI'
  const canDecide = isManager && DECIDABLE_STATUSES.includes(order.status)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={`Sipariş ${order.id}`}
        description={`${order.productCode} ${order.productName}, ${formatQuantityWithUnit(order.qty, order.unit)}`}
        actions={
          <>
            {backLink}
            <CsvExportButton
              fileBase={`siparis-${order.id}-durum-gecisleri`}
              columns={TRANSITION_CSV_COLUMNS}
              rows={data.transitions}
              context="durum geçiş kaydı"
            />
          </>
        }
      />

      {notice && (
        <Alert
          tone={notice.tone}
          title={notice.title}
          actions={
            <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
              Kapat
            </Button>
          }
        >
          {notice.body}
        </Alert>
      )}
      {error && <StaleDataWarning message={error} onRetry={reload} />}

      <Summary detail={data} loading={loading} />

      {(canRelease || canDecide || order.status === 'KARAR_BEKLIYOR') && (
        <section
          aria-labelledby="aksiyonlar"
          className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 md:flex-row md:items-center md:justify-between dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="min-w-0">
            <h2 id="aksiyonlar" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {canDecide ? 'Yönetici kararı' : canRelease ? 'Üretime verme' : 'Karar bekleniyor'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              {canDecide
                ? 'Karar destek ekranıdır; son karar yöneticiye aittir. Beklet ve İptal Et için gerekçe zorunludur.'
                : canRelease
                  ? 'Sipariş onaylı. Üretime verildiğinde ürün ağacındaki malzemeler stoktan düşülür.'
                  : 'Bu sipariş yöneticinin kararını bekliyor. Karar verildiğinde durum ve gerekçe geçiş kaydına yazılır.'}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap md:shrink-0">
            {canRelease && (
              <Button icon={Factory} onClick={() => setReleasing(true)}>
                Üretime Ver
              </Button>
            )}
            {canDecide && (
              <>
                <Button icon={CircleCheck} onClick={() => setDecision('onayla')}>
                  Onayla
                </Button>
                {order.status !== 'BEKLEMEDE' && (
                  <Button variant="secondary" icon={CirclePause} onClick={() => setDecision('beklet')}>
                    Beklet
                  </Button>
                )}
                <Button variant="danger" icon={CircleX} onClick={() => setDecision('reddet')}>
                  İptal Et
                </Button>
              </>
            )}
          </div>
        </section>
      )}

      <FlagCards detail={data} />

      {data.evaluation && (data.evaluation.materials.length > 0 || data.evaluation.capacity) && (
        <Section id="kural-ayrinti" title="Güncel malzeme ve kapasite durumu" description="O anki stok ve makine-hafta yüküyle yeniden hesaplanır; bu sipariş kendi yükünden hariç tutulur.">
          <OrderEvaluationPanel evaluation={data.evaluation} mode="current" showRules={false} />
        </Section>
      )}

      <Section id="gecis-kaydi" title="Durum geçiş kaydı" description="Kim, ne zaman, hangi gerekçeyle (R10).">
        <TransitionLog transitions={data.transitions} />
      </Section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <Section id="uretim" title="Bağlı üretim kayıtları" className="xl:col-span-3">
          <ProductionSection detail={data} canOpenRecords={canAccessPath(user.role, '/uretim')} />
        </Section>
        <Section id="stok" title="Teslim ve stok özeti" className="xl:col-span-2">
          <StockSection detail={data} />
        </Section>
      </div>

      {decision && (
        <OrderDecisionModal
          order={order}
          decision={decision}
          onClose={() => setDecision(null)}
          onDecided={(updated) => {
            setDecision(null)
            setNotice({
              tone: 'success',
              title: `Sipariş ${updated.id} “${ORDER_STATUS_LABELS[updated.status]}” durumuna geçti.`,
              body: 'Karar ve gerekçe durum geçiş kaydına yazıldı. Kapasite, pano ve KPI ekranları güncellendi.',
            })
          }}
        />
      )}
      {releasing && (
        <ReleaseOrderModal
          order={order}
          materials={data.evaluation?.materials ?? []}
          onClose={() => setReleasing(false)}
          onReleased={(result) => {
            setReleasing(false)
            const alerts = result.issues.filter((issue) => issue.alert)
            setNotice({
              tone: 'success',
              title: `Sipariş ${result.order.id} üretime verildi.`,
              body:
                (result.issues.length > 0
                  ? `Malzeme çıkışı: ${result.issues.map((i) => `${i.materialCode} −${formatQuantityWithUnit(i.qty, i.unit)}`).join(', ')}.`
                  : 'Düşülecek malzeme yok.') +
                (alerts.length > 0 ? ` Düşük stok uyarısı: ${alerts.map((i) => i.materialCode).join(', ')}.` : ''),
            })
          }}
        />
      )}
    </div>
  )
}

// ---- Bölümler ----

function Section({
  id,
  title,
  description,
  className,
  children,
}: {
  id: string
  title: string
  description?: string
  className?: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id} className={cn('flex min-w-0 flex-col gap-3', className)}>
      <div>
        <h2 id={id} className="text-base font-semibold text-slate-900 dark:text-slate-100">
          {title}
        </h2>
        {description && <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{description}</p>}
      </div>
      {children}
    </section>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-slate-600 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-slate-900 dark:text-slate-100">{children}</dd>
    </div>
  )
}

function Summary({ detail, loading }: { detail: OrderDetail; loading: boolean }) {
  const { order } = detail
  return (
    <section
      aria-label="Sipariş özeti"
      aria-busy={loading || undefined}
      className="rounded-lg border border-slate-200 bg-white p-4 md:p-5 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center gap-2">
        <OrderStatusBadge status={order.status} />
        {loading && <span className="text-sm text-slate-500 dark:text-slate-400">Güncelleniyor…</span>}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-4">
        <Field label="Ürün">
          <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{order.productCode}</span>{' '}
          <span>{order.productName}</span>
        </Field>
        <Field label="Miktar">
          <Quantity value={order.qty} unit={order.unit} />
        </Field>
        <Field label="Makine">
          <Link
            to={ordersPath({ machineCode: order.machineCode, week: order.week })}
            className="text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300"
            title="Bu makine ve haftanın siparişleri"
          >
            <span className="font-mono text-xs">{order.machineCode}</span> {order.machineName}
          </Link>
        </Field>
        <Field label="Planlı Hafta">
          <span className="tabular-nums">
            {order.week}. hafta
            {order.weekStart && order.weekEnd && (
              <span className="block text-xs font-normal text-slate-600 dark:text-slate-400">
                {formatDate(order.weekStart)} – {formatDate(order.weekEnd)}
              </span>
            )}
          </span>
        </Field>
        <Field label="Teslim Tarihi">
          <span className="tabular-nums">{order.dueDate ? formatDate(order.dueDate) : '—'}</span>
        </Field>
        <Field label="Teslim Edildi">
          <span className="tabular-nums">{order.deliveredAt ? formatDate(order.deliveredAt) : '—'}</span>
        </Field>
        <Field label="Oluşturan">
          {order.createdBy ? (
            <>
              {order.createdBy}
              {order.createdAt && (
                <time dateTime={order.createdAt} className="block text-xs font-normal text-slate-600 tabular-nums dark:text-slate-400">
                  {formatDateTime(order.createdAt)}
                </time>
              )}
            </>
          ) : (
            '—'
          )}
        </Field>
        <Field label="Son Geçiş">
          {order.lastTransition ? (
            <>
              {order.lastTransition.byUser || '—'}
              <time dateTime={order.lastTransition.at} className="block text-xs font-normal text-slate-600 tabular-nums dark:text-slate-400">
                {formatDateTime(order.lastTransition.at)}
              </time>
            </>
          ) : (
            '—'
          )}
        </Field>
      </dl>
    </section>
  )
}

// ---- Bayrak kartları (V / M / C / Kalite) ----

const RULE_FLAGS: Record<OrderRuleCode, readonly OrderFlag[]> = {
  V: ['dueDateRisk'],
  M: ['materialShort'],
  C: ['overload', 'capacityWarning'],
}

function FlagCards({ detail }: { detail: OrderDetail }) {
  const { order, evaluation, production } = detail
  return (
    <Section id="bayraklar" title="Bayraklar" description="Siparişin açılışta aldığı bayraklar ve kuralların güncel durumu.">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(['V', 'M', 'C'] as const).map((rule) => {
          const raised = RULE_FLAGS[rule].filter((flag) => order.flags[flag])
          const check = evaluation?.checks[rule]
          return (
            <li
              key={rule}
              className={cn(
                'flex flex-col gap-2 rounded-lg border bg-white p-4 dark:bg-slate-900',
                raised.some((flag) => ORDER_FLAG_META[flag].tone === 'rose')
                  ? 'border-rose-300 dark:border-rose-800/70'
                  : raised.length > 0
                    ? 'border-amber-300 dark:border-amber-800/70'
                    : 'border-slate-200 dark:border-slate-800',
              )}
            >
              <div className="flex items-center gap-2">
                <RuleCode rule={rule} outcome={raised.length > 0 ? (raised.includes('capacityWarning') && raised.length === 1 ? 'uyari' : 'basarisiz') : 'gecti'} />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{ORDER_RULE_LABELS[rule]}</h3>
              </div>
              <div className="flex flex-wrap gap-1">
                {raised.length > 0 ? (
                  raised.map((flag) => <OrderFlagBadge key={flag} flag={flag} />)
                ) : (
                  <Badge tone="emerald">Bayrak yok</Badge>
                )}
              </div>
              {check ? (
                <div className="flex flex-col gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                  <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                    Güncel durum: <RuleOutcomeBadge outcome={check.outcome} />
                  </span>
                  <p className="text-sm text-slate-700 tabular-nums dark:text-slate-300">{check.summary}</p>
                </div>
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {raised.length > 0 ? ORDER_FLAG_META[raised[0]].description : 'Sipariş açılırken bu kural bayrak üretmedi.'}
                </p>
              )}
            </li>
          )
        })}
        <li
          className={cn(
            'flex flex-col gap-2 rounded-lg border bg-white p-4 dark:bg-slate-900',
            order.flags.qualityFlag ? 'border-amber-300 dark:border-amber-800/70' : 'border-slate-200 dark:border-slate-800',
          )}
        >
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border font-mono text-sm font-semibold',
                order.flags.qualityFlag
                  ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300',
              )}
            >
              Q
            </span>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Kalite</h3>
          </div>
          <div className="flex flex-wrap gap-1">
            {order.flags.qualityFlag ? <OrderFlagBadge flag="qualityFlag" /> : <Badge tone="emerald">Bayrak yok</Badge>}
          </div>
          <div className="flex flex-col gap-1.5 border-t border-slate-200 pt-2 text-sm dark:border-slate-800">
            {production.scrapRatePct === null ? (
              <p className="text-slate-600 dark:text-slate-400">Bağlı üretim kaydı yok; fire oranı hesaplanmadı.</p>
            ) : (
              <>
                <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  Sipariş fire oranı: <ScrapRateBadge pct={production.scrapRatePct} level={scrapLevel(production.scrapRatePct)} />
                </span>
                <p className="text-slate-700 tabular-nums dark:text-slate-300">
                  {formatInteger(production.scrapUnits)} hurda / {formatInteger(production.totalUnits)} toplam adet.{' '}
                  {order.flags.qualityFlag ? 'Fire %5’i aştı; durum değişmez, yönetici inceler.' : 'Eşik (%5) aşılmadı.'}
                </p>
              </>
            )}
          </div>
        </li>
      </ul>
    </Section>
  )
}

// ---- Durum geçiş kaydı ----

function TransitionLog({ transitions }: { transitions: readonly OrderTransition[] }) {
  if (transitions.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState icon={Info} title="Geçiş kaydı yok" description="Sunucu bu sipariş için durum geçişi döndürmedi." />
      </div>
    )
  }
  return (
    <>
      <ol className="flex flex-col gap-3 md:hidden" aria-label="Durum geçişleri, eskiden yeniye">
        {transitions.map((t, index) => (
          <li key={`${t.at}-${index}`} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-1.5">
              {t.from ? <OrderStatusBadge status={t.from} /> : <span className="text-xs text-slate-500 dark:text-slate-400">Yeni kayıt</span>}
              <ArrowRight className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <OrderStatusBadge status={t.to} />
            </div>
            <p className="mt-2 text-sm text-slate-900 dark:text-slate-100">
              {t.byUser || '—'},{' '}
              <time dateTime={t.at} className="tabular-nums">
                {t.at ? formatDateTime(t.at) : '—'}
              </time>
            </p>
            {t.reason && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t.reason}</p>}
          </li>
        ))}
      </ol>
      <div className="hidden md:block">
        <Table caption="Durum geçiş kaydı, eskiden yeniye">
          <TableHead>
            <tr>
              <TableHeaderCell>Önceki Durum</TableHeaderCell>
              <TableHeaderCell>Yeni Durum</TableHeaderCell>
              <TableHeaderCell>Kullanıcı</TableHeaderCell>
              <TableHeaderCell>Zaman</TableHeaderCell>
              <TableHeaderCell>Gerekçe</TableHeaderCell>
            </tr>
          </TableHead>
          <TableBody>
            {transitions.map((t, index) => (
              <TableRow key={`${t.at}-${index}`}>
                <TableCell variant="status">
                  {t.from ? <OrderStatusBadge status={t.from} /> : <span className="text-slate-500 dark:text-slate-400">Yeni kayıt</span>}
                </TableCell>
                <TableCell variant="status">
                  <OrderStatusBadge status={t.to} />
                </TableCell>
                <TableCell className="whitespace-nowrap">{t.byUser || '—'}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">
                  <time dateTime={t.at}>{t.at ? formatDateTime(t.at) : '—'}</time>
                </TableCell>
                <TableCell className="min-w-64 text-slate-700 dark:text-slate-300">{t.reason ?? '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

// ---- Üretim ----

function ProductionSection({ detail, canOpenRecords }: { detail: OrderDetail; canOpenRecords: boolean }) {
  const { order, productionRecords, production } = detail
  if (productionRecords.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Factory}
          title="Bu siparişe bağlı üretim kaydı yok"
          description={
            order.status === 'URETIME_VERILDI'
              ? 'Vardiya amiri ilk üretim kaydını bu siparişle girdiğinde sipariş “Üretimde” olur.'
              : 'Üretim kayıtları sipariş üretime verildikten sonra vardiya amiri tarafından girilir.'
          }
        />
      </div>
    )
  }
  const progressPct = order.qty > 0 ? (production.goodUnits / order.qty) * 100 : 0
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-900">
        <Field label="Sağlam / Sipariş">
          <span className="tabular-nums">
            {formatInteger(production.goodUnits)} / {formatInteger(order.qty)}
          </span>
        </Field>
        <Field label="Tamamlanma">
          <span className="tabular-nums">{formatPercent(Math.min(progressPct, 999))}</span>
        </Field>
        <Field label="Hurda">
          <span className="tabular-nums">{formatInteger(production.scrapUnits)} adet</span>
        </Field>
        <Field label="Fire %">
          {production.scrapRatePct === null ? '—' : <ScrapRateBadge pct={production.scrapRatePct} level={scrapLevel(production.scrapRatePct)} />}
        </Field>
      </dl>
      <Table caption="Siparişe bağlı üretim kayıtları">
        <TableHead>
          <tr>
            <TableHeaderCell>Tarih</TableHeaderCell>
            <TableHeaderCell>Makine</TableHeaderCell>
            <TableHeaderCell variant="numeric">Çalışma (dk)</TableHeaderCell>
            <TableHeaderCell variant="numeric">Toplam</TableHeaderCell>
            <TableHeaderCell variant="numeric">Sağlam</TableHeaderCell>
            <TableHeaderCell>Fire %</TableHeaderCell>
            <TableHeaderCell>Kaydeden</TableHeaderCell>
          </tr>
        </TableHead>
        <TableBody>
          {productionRecords.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="whitespace-nowrap tabular-nums">{formatDate(r.date)}</TableCell>
              <TableCell variant="code">{r.machineCode}</TableCell>
              <TableCell variant="numeric">{formatDecimal(r.runTimeMin)}</TableCell>
              <TableCell variant="numeric">{formatInteger(r.totalUnits)}</TableCell>
              <TableCell variant="numeric">{formatInteger(r.goodUnits)}</TableCell>
              <TableCell variant="status">
                <ScrapRateBadge pct={r.scrapRatePct} level={scrapLevel(r.scrapRatePct)} />
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {r.createdBy}
                <time dateTime={r.createdAt} className="block text-xs text-slate-600 tabular-nums dark:text-slate-400">
                  {formatDateTime(r.createdAt)}
                </time>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {canOpenRecords && (
        <Link
          to={`/uretim?makine=${encodeURIComponent(order.machineCode)}`}
          className="self-start text-sm font-medium text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300"
        >
          {order.machineCode} üretim kayıtlarının tümü
        </Link>
      )}
    </div>
  )
}

// ---- Stok / teslim ----

function StockSection({ detail }: { detail: OrderDetail }) {
  const { order, stock, stockTxs } = detail
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900">
        <Field label="Mamul girişi (sağlam)">
          <span className="tabular-nums">{formatQuantityWithUnit(stock.receivedQty, order.unit)}</span>
        </Field>
        <Field label="Teslim edilen">
          <span className="tabular-nums">{formatQuantityWithUnit(stock.deliveredQty, order.unit)}</span>
        </Field>
        <Field label="Teslim tarihi">
          <span className="tabular-nums">{order.deliveredAt ? formatDate(order.deliveredAt) : '—'}</span>
        </Field>
        <Field label="Zamanında mı?">
          {order.deliveredAt ? (
            order.deliveredAt <= order.dueDate ? (
              <Badge tone="emerald">Zamanında</Badge>
            ) : (
              <Badge tone="rose">Gecikti</Badge>
            )
          ) : order.status !== 'IPTAL' && order.dueDate && order.dueDate < todayIso() ? (
            <Badge tone="rose">Termin geçti</Badge>
          ) : (
            '—'
          )}
        </Field>
        <Field label="Malzeme çıkışı">
          <span className="tabular-nums">{stock.materialIssuedTxCount} kayıt</span>
        </Field>
      </dl>
      {stockTxs.length > 0 ? (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white text-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {stockTxs.map((tx) => (
            <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <StockTxKindBadge kind={tx.kind} />
                <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{tx.itemCode}</span>
              </span>
              <span className="text-right tabular-nums">
                <span className="font-medium">{formatDecimal(tx.qty)}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  {formatDate(tx.date)}, <span className="font-mono">{tx.id}</span>
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-400">Bu siparişe bağlı stok hareketi yok.</p>
      )}
    </div>
  )
}

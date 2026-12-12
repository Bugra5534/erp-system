import { useEffect, useMemo, useRef, useState, type FormEvent, type Ref } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ClipboardCheck, ClipboardList, Gavel, LoaderCircle, Save } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useSessionDraft } from '../../hooks/useSessionDraft'
import { canAccessPath, orderDetailPath, type AppRoute } from '../../navigation/routes'
import { ApiRequestError, errorMessage } from '../../services/apiClient'
import { createOrder, getOrderFormOptions, precheckOrder, type OrderFormOptions } from '../../services/orderService'
import { ORDER_RULE_LABELS, type OrderCreateResult, type OrderRequest } from '../../types/erp'
import { formatDate, formatQuantityWithUnit, parseIntegerInput, todayIso } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { QueryError } from '../../components/data/QueryState'
import { OrderEvaluationPanel } from '../../components/orders/OrderEvaluationPanel'
import { OrderFlagList } from '../../components/orders/OrderFlags'
import { OrderStatusBadge } from '../../components/status/StatusBadges'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Combobox } from '../../components/ui/Combobox'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import { buttonClasses } from '../../components/ui/styles'

// ---- Taslak (formdan çıkılırsa değerler sessionStorage'da korunur) ----

interface OrderDraft {
  productCode: string
  qty: string
  machineCode: string
  week: string
  dueDate: string
}

type FieldKey = keyof OrderDraft
type FieldErrors = Partial<Record<FieldKey, string>>

const DRAFT_KEY = 'erp-taslak-yeni-siparis'
const FIELD_ORDER: readonly FieldKey[] = ['productCode', 'qty', 'machineCode', 'week', 'dueDate']
const FIELD_IDS: Record<FieldKey, string> = {
  productCode: 'siparis-urun',
  qty: 'siparis-miktar',
  machineCode: 'siparis-makine',
  week: 'siparis-hafta',
  dueDate: 'siparis-teslim',
}

function initialDraft(): OrderDraft {
  return { productCode: '', qty: '', machineCode: '', week: '', dueDate: '' }
}

function isDraft(value: unknown): value is OrderDraft {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return FIELD_ORDER.every((key) => typeof v[key] === 'string')
}

function isEmptyDraft(d: OrderDraft): boolean {
  return FIELD_ORDER.every((key) => !d[key].trim())
}

// ---- Doğrulama (Kural V, R8) — sunucu da aynı kuralları uygular ----

function validate(draft: OrderDraft, options: OrderFormOptions | undefined, today: string): FieldErrors {
  const errors: FieldErrors = {}
  if (!draft.productCode) errors.productCode = 'Mamul ürünü seçin.'
  else if (options && !options.products.some((p) => p.itemCode === draft.productCode)) {
    errors.productCode = 'Tanımlı olmayan ürün. Listeden bir mamul seçin.'
  }

  const qtyText = draft.qty.trim()
  if (!qtyText) errors.qty = 'Sipariş miktarını girin.'
  else if (qtyText.startsWith('-') || qtyText === '0' || /^0+$/.test(qtyText)) errors.qty = "Miktar 0'dan büyük olmalı."
  else if (parseIntegerInput(qtyText) === null) errors.qty = 'Miktar tam sayı olmalı; yalnızca rakam girin, ör. 500.'

  if (!draft.machineCode) errors.machineCode = 'Makineyi seçin.'
  else if (options && !options.machines.some((m) => m.machineCode === draft.machineCode)) {
    errors.machineCode = 'Tanımlı olmayan makine. Listeden bir makine seçin.'
  }

  if (!draft.week) errors.week = 'Planlı haftayı seçin.'
  else if (options) {
    const week = options.weeks.find((w) => String(w.week) === draft.week)
    if (!week) errors.week = 'Vardiya takviminde tanımlı bir hafta seçin.'
    else if (week.end && week.end < today) errors.week = `${week.week}. hafta geçmişte kaldı; içinde bulunulan veya sonraki bir hafta seçin.`
  }

  if (!draft.dueDate) errors.dueDate = 'Teslim tarihini girin.'
  else if (draft.dueDate < today) errors.dueDate = 'Teslim tarihi geçmişte olamaz.'
  return errors
}

function toRequest(draft: OrderDraft): OrderRequest {
  return {
    productCode: draft.productCode,
    qty: parseIntegerInput(draft.qty) ?? 0,
    machineCode: draft.machineCode,
    week: Number(draft.week),
    dueDate: draft.dueDate,
  }
}

function focusField(key: FieldKey) {
  document.getElementById(FIELD_IDS[key])?.focus()
}

/** Yeni Sipariş (spec §3.7): form + kaydetmeden önce sunucudan V/M/C ön kontrolü. */
export function OrderNewPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const user = useCurrentUser()
  const navigate = useNavigate()
  const { revision } = useErpData()
  const today = todayIso()

  const options = useAsyncData(`siparis-formu:${revision}`, getOrderFormOptions)
  const { draft, setDraft, clearDraft, restored } = useSessionDraft(DRAFT_KEY, {
    initial: initialDraft,
    isValid: isDraft,
    isEmpty: isEmptyDraft,
  })
  const [showRestored, setShowRestored] = useState(restored)
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<OrderCreateResult | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (result) resultRef.current?.focus()
  }, [result])

  const clientErrors = validate(draft, options.data, today)
  const errors: FieldErrors = { ...(submitted ? clientErrors : {}), ...serverErrors }
  const ready = options.data !== undefined && Object.keys(clientErrors).length === 0
  const request = useMemo(() => toRequest(draft), [draft])

  // Anlık ön kontrol: alanlar geçerli olduğunda, yazma durduktan kısa süre sonra sunucuya sorulur.
  const precheck = useAsyncData(
    ready ? `siparis-on-kontrol:${revision}:${JSON.stringify(request)}` : null,
    () => precheckOrder(request),
    { delayMs: 350 },
  )

  const product = options.data?.products.find((p) => p.itemCode === draft.productCode)

  function update(patch: Partial<OrderDraft>) {
    setDraft((current) => ({ ...current, ...patch }))
    setServerErrors((current) => {
      const next = { ...current }
      for (const key of Object.keys(patch) as FieldKey[]) delete next[key]
      return next
    })
    setSubmitError(null)
  }

  function resetForm() {
    clearDraft()
    setSubmitted(false)
    setServerErrors({})
    setSubmitError(null)
    setShowRestored(false)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    setResult(null)
    const found = validate(draft, options.data, today)
    const firstInvalid = FIELD_ORDER.find((key) => found[key])
    if (firstInvalid) {
      focusField(firstInvalid)
      return
    }
    setPending(true)
    setSubmitError(null)
    try {
      const created = await createOrder(toRequest(draft), user.username)
      resetForm()
      setResult(created)
    } catch (error) {
      if (error instanceof ApiRequestError && error.fieldErrors) {
        const fieldErrors = error.fieldErrors as FieldErrors
        setServerErrors(fieldErrors)
        const firstServer = FIELD_ORDER.find((key) => fieldErrors[key])
        if (firstServer) focusField(firstServer)
      }
      setSubmitError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  if (options.data === undefined && options.error) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={route.title} description={route.description} />
        <QueryError title="Sipariş formu yüklenemedi" message={options.error} onRetry={options.reload} />
      </div>
    )
  }

  const opts = options.data
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={
          <Link to="/siparisler" className={buttonClasses({ variant: 'secondary' })}>
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            Sipariş Listesi
          </Link>
        }
      />

      {result && <CreateResult ref={resultRef} result={result} canDecide={canAccessPath(user.role, '/siparisler/karar')} />}

      {showRestored && (
        <Alert
          tone="info"
          title="Kaydedilmemiş taslak geri yüklendi."
          actions={
            <Button variant="secondary" size="sm" onClick={resetForm}>
              Taslağı temizle
            </Button>
          }
        >
          Daha önce girdiğiniz değerler korundu. Ön kontrolü inceleyip kaydedin.
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <form
          noValidate
          onSubmit={handleSubmit}
          aria-labelledby="siparis-formu-baslik"
          className="flex flex-col gap-5 rounded-lg border border-slate-200 bg-white p-4 md:p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 id="siparis-formu-baslik" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Sipariş bilgileri
          </h2>
          {submitError && (
            <Alert tone="danger" title="Sipariş kaydedilmedi.">
              {submitError}
            </Alert>
          )}

          {opts ? (
            <>
              <Combobox
                id={FIELD_IDS.productCode}
                label="Mamul Ürün"
                required
                value={draft.productCode || null}
                onChange={(value) => update({ productCode: value ?? '' })}
                options={opts.products.map((p) => ({ value: p.itemCode, code: p.itemCode, label: `${p.itemCode} ${p.name}`, meta: p.unit }))}
                placeholder="Kod veya ad yazın, ör. ITM008"
                emptyText="Aramanızla eşleşen mamul yok."
                error={errors.productCode}
                hint="Yalnızca mamul kalemler listelenir."
              />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Input
                  id={FIELD_IDS.qty}
                  label={`Miktar${product ? ` (${product.unit})` : ''}`}
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  value={draft.qty}
                  onChange={(event) => update({ qty: event.target.value })}
                  error={errors.qty}
                  hint="0'dan büyük tam sayı."
                  className="tabular-nums"
                />
                <Select
                  id={FIELD_IDS.machineCode}
                  label="Makine"
                  required
                  value={draft.machineCode}
                  onChange={(event) => update({ machineCode: event.target.value })}
                  error={errors.machineCode}
                >
                  <option value="">Makine seçin</option>
                  {opts.machines.map((m) => (
                    <option key={m.machineCode} value={m.machineCode}>
                      {m.machineCode} {m.name}
                    </option>
                  ))}
                </Select>
                <Select
                  id={FIELD_IDS.week}
                  label="Planlı Hafta"
                  required
                  value={draft.week}
                  onChange={(event) => update({ week: event.target.value })}
                  error={errors.week}
                  hint="Geçmiş haftalar seçilemez."
                >
                  <option value="">Hafta seçin</option>
                  {opts.weeks.map((w) => {
                    const past = Boolean(w.end && w.end < today)
                    return (
                      <option key={w.week} value={w.week} disabled={past}>
                        {w.week}. hafta{w.start && w.end ? ` (${formatDate(w.start)} – ${formatDate(w.end)})` : ''}
                        {past ? ', geçmiş' : ''}
                      </option>
                    )
                  })}
                </Select>
                <Input
                  id={FIELD_IDS.dueDate}
                  label="Teslim Tarihi"
                  type="date"
                  required
                  min={today}
                  value={draft.dueDate}
                  onChange={(event) => update({ dueDate: event.target.value })}
                  error={errors.dueDate}
                  hint="Bugün veya sonrası; planlı haftadan önceyse V Termin bayrağı oluşur."
                  className="tabular-nums"
                />
              </div>
            </>
          ) : (
            <div role="status" className="flex flex-col gap-4">
              <span className="sr-only">Sipariş formu yükleniyor</span>
              <Skeleton className="h-10 w-full" />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end dark:border-slate-800">
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => {
                resetForm()
                navigate('/siparisler')
              }}
            >
              Vazgeç
            </Button>
            <Button type="submit" icon={Save} loading={pending} loadingText="Kaydediliyor…" disabled={!opts}>
              Siparişi oluştur
            </Button>
          </div>
        </form>

        <section
          aria-labelledby="on-kontrol-baslik"
          aria-live="polite"
          className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 md:p-6 lg:sticky lg:top-20 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="on-kontrol-baslik" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Ön kontrol: V Termin, M Malzeme, C Kapasite
            </h2>
            {ready && precheck.loading && (
              <span className="inline-flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
                <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Kontrol ediliyor…
              </span>
            )}
          </div>
          {!ready ? (
            <PrecheckWaiting errors={clientErrors} />
          ) : precheck.error ? (
            <Alert
              tone="warning"
              title="Ön kontrol yapılamadı."
              actions={
                <Button variant="secondary" size="sm" onClick={precheck.reload}>
                  Yeniden dene
                </Button>
              }
            >
              {precheck.error} Kaydettiğinizde kurallar sunucuda yine uygulanır.
            </Alert>
          ) : precheck.data ? (
            <OrderEvaluationPanel evaluation={precheck.data} mode="precheck" stale={precheck.loading} />
          ) : (
            <div role="status" className="flex flex-col gap-3">
              <span className="sr-only">Ön kontrol yükleniyor</span>
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-36 w-full" />
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

const FIELD_LABELS: Record<FieldKey, string> = {
  productCode: 'mamul ürün',
  qty: 'miktar',
  machineCode: 'makine',
  week: 'planlı hafta',
  dueDate: 'teslim tarihi',
}

function PrecheckWaiting({ errors }: { errors: FieldErrors }) {
  const missing = FIELD_ORDER.filter((key) => errors[key])
  return (
    <div className="flex flex-col gap-3 text-sm text-slate-600 dark:text-slate-400">
      <p>
        Alanlar doldurulunca siparişin hangi bayrakları tetikleyeceği ve <strong className="font-medium text-slate-900 dark:text-slate-100">Onaylandı</strong> mı{' '}
        <strong className="font-medium text-slate-900 dark:text-slate-100">Karar Bekliyor</strong> mu açılacağı burada
        anında gösterilir.
      </p>
      {missing.length > 0 && <p>Eksik veya hatalı: {missing.map((key) => FIELD_LABELS[key]).join(', ')}.</p>}
      <ul className="flex flex-col gap-1.5">
        <li>
          <strong className="font-mono text-slate-900 dark:text-slate-100">V</strong> {ORDER_RULE_LABELS.V}: teslim tarihi planlı haftanın başlangıcından önceyse.
        </li>
        <li>
          <strong className="font-mono text-slate-900 dark:text-slate-100">M</strong> {ORDER_RULE_LABELS.M}: ürün ağacındaki bir malzemenin serbest stoğu yetmiyorsa.
        </li>
        <li>
          <strong className="font-mono text-slate-900 dark:text-slate-100">C</strong> {ORDER_RULE_LABELS.C}: makine-hafta yükü aşırı yük eşiğini aşıyorsa (uyarı eşiği ile aşırı yük eşiği arası yalnızca uyarıdır; değerler Eşik Parametreleri'nde).
        </li>
      </ul>
    </div>
  )
}

function CreateResult({ result, canDecide, ref }: { result: OrderCreateResult; canDecide: boolean; ref: Ref<HTMLDivElement> }) {
  const { order } = result
  const pending = order.status === 'KARAR_BEKLIYOR'
  return (
    <div ref={ref} tabIndex={-1} className="focus:outline-none">
      <Alert
        tone={pending ? 'warning' : 'success'}
        title={pending ? `Sipariş ${order.id} kaydedildi; yönetici kararı bekliyor.` : `Sipariş ${order.id} kaydedildi ve otomatik onaylandı.`}
        actions={
          <>
            {order.id && (
              <Link to={orderDetailPath(order.id)} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                Sipariş detayına git
              </Link>
            )}
            {pending && canDecide && (
              <Link to="/siparisler/karar" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                <Gavel className="h-4 w-4" aria-hidden="true" />
                Karar Bekleyenler
              </Link>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-2">
          <span className="tabular-nums">
            {order.productCode}, {formatQuantityWithUnit(order.qty, 'adet')}, {order.machineCode} {order.week}. hafta, teslim{' '}
            {order.dueDate ? formatDate(order.dueDate) : '—'}.
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status} />
            <OrderFlagList flags={order.flags} />
          </span>
          {!pending && <span>Sipariş listede “Onaylandı” görünür; Planlamacı veya Yönetici üretime verebilir.</span>}
        </div>
      </Alert>
    </div>
  )
}

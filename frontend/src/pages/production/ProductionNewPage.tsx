import { useEffect, useRef, useState, type FormEvent, type Ref } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Factory, Save, ShieldCheck } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useSessionDraft } from '../../hooks/useSessionDraft'
import { useThresholds } from '../../hooks/useThresholds'
import { cn } from '../../lib/cn'
import type { AppRoute } from '../../navigation/routes'
import { ApiRequestError, errorMessage } from '../../services/apiClient'
import { listActiveMachines } from '../../services/capacityService'
import { listProductionOrders, previewScrap, recordProduction } from '../../services/productionService'
import { ORDER_STATUS_LABELS } from '../../types/erp'
import type {
  Order,
  ProductionRecordRequest,
  ProductionRecordResult,
  ScrapLevel,
  ScrapPreview,
} from '../../types/erp'
import {
  formatDate,
  formatDecimal,
  formatInteger,
  formatPercent,
  parseDecimalInput,
  parseIntegerInput,
  todayIso,
  formatThresholdPct,
} from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { SCRAP_LEVEL_ICONS } from '../../components/status/capacity-icons'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { buttonClasses } from '../../components/ui/styles'

// ---- Taslak (formdan çıkılırsa girilen değerler sessionStorage'da korunur) ----
// Operatör kimliği taslakta da yoktur (H8).

interface ProductionDraft {
  machineCode: string
  date: string
  runTimeMin: string
  totalUnits: string
  goodUnits: string
  downtimeMin: string
  orderId: string
}

const DRAFT_KEY = 'erp-taslak-uretim-kaydi'
const DRAFT_FIELDS: readonly (keyof ProductionDraft)[] = [
  'machineCode',
  'date',
  'runTimeMin',
  'totalUnits',
  'goodUnits',
  'downtimeMin',
  'orderId',
]

function initialDraft(): ProductionDraft {
  return { machineCode: '', date: todayIso(), runTimeMin: '', totalUnits: '', goodUnits: '', downtimeMin: '', orderId: '' }
}

function isDraft(value: unknown): value is ProductionDraft {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return DRAFT_FIELDS.every((key) => typeof v[key] === 'string')
}

/** Tarih varsayılan değerdir; yalnızca kullanıcının girdiği alanlar taslak sayılır. */
function isEmptyDraft(d: ProductionDraft): boolean {
  return !d.machineCode && !d.runTimeMin.trim() && !d.totalUnits.trim() && !d.goodUnits.trim() && !d.downtimeMin.trim() && !d.orderId
}

// ---- Doğrulama (Kural V, R8) — sunucu da aynı kuralları uygular ----

type FieldKey = keyof ProductionDraft
type FieldErrors = Partial<Record<FieldKey, string>>

const FIELD_IDS: Record<FieldKey, string> = {
  machineCode: 'uretim-makine',
  date: 'uretim-tarih',
  runTimeMin: 'uretim-calisma-suresi',
  totalUnits: 'uretim-toplam-adet',
  goodUnits: 'uretim-saglam-adet',
  downtimeMin: 'uretim-durus',
  orderId: 'uretim-siparis',
}

const FIELD_ORDER: readonly FieldKey[] = DRAFT_FIELDS

function minutesError(text: string, label: string, required: boolean): string | undefined {
  const trimmed = text.trim()
  if (!trimmed) return required ? `${label} süresini dakika olarak girin.` : undefined
  if (trimmed.startsWith('-')) return `${label} süresi 0 veya daha büyük olmalı.`
  if (parseDecimalInput(trimmed) === null) return 'Dakikayı sayı olarak girin, ör. 450 veya 450,5.'
  return undefined
}

function unitsError(text: string, label: string): string | undefined {
  const trimmed = text.trim()
  if (!trimmed) return `${label} adedi girin.`
  if (trimmed.startsWith('-')) return `${label} adet 0 veya daha büyük olmalı.`
  if (parseIntegerInput(trimmed) === null) return `${label} adet tam sayı olmalı; yalnızca rakam girin, ör. 1250.`
  return undefined
}

function validate(draft: ProductionDraft, machineCodes: readonly string[] | undefined): FieldErrors {
  const errors: FieldErrors = {}
  if (!draft.machineCode) errors.machineCode = 'Makineyi seçin.'
  else if (machineCodes && !machineCodes.includes(draft.machineCode)) {
    errors.machineCode = 'Tanımlı olmayan makine. Listeden bir makine seçin.'
  }

  if (!draft.date) errors.date = 'Üretim tarihini girin.'
  else if (draft.date > todayIso()) errors.date = 'Üretim tarihi gelecekte olamaz.'

  const runTime = minutesError(draft.runTimeMin, 'Çalışma', true)
  if (runTime) errors.runTimeMin = runTime

  const total = unitsError(draft.totalUnits, 'Toplam')
  if (total) errors.totalUnits = total
  const good = unitsError(draft.goodUnits, 'Sağlam')
  if (good) errors.goodUnits = good
  else if (!total) {
    const totalUnits = parseIntegerInput(draft.totalUnits) ?? 0
    if ((parseIntegerInput(draft.goodUnits) ?? 0) > totalUnits) {
      errors.goodUnits = `Sağlam adet toplam adetten (${formatInteger(totalUnits)}) büyük olamaz.`
    }
  }

  const downtime = minutesError(draft.downtimeMin, 'Duruş', false)
  if (downtime) errors.downtimeMin = downtime
  return errors
}

function toRequest(draft: ProductionDraft): ProductionRecordRequest {
  return {
    machineCode: draft.machineCode,
    date: draft.date,
    runTimeMin: parseDecimalInput(draft.runTimeMin) ?? 0,
    totalUnits: parseIntegerInput(draft.totalUnits) ?? 0,
    goodUnits: parseIntegerInput(draft.goodUnits) ?? 0,
    downtimeMin: draft.downtimeMin.trim() ? (parseDecimalInput(draft.downtimeMin) ?? undefined) : undefined,
    orderId: draft.orderId || undefined,
  }
}

/** Hurda/fire önizlemesi yalnızca iki adet de geçerliyken gösterilir. */
function scrapFor(draft: ProductionDraft): ScrapPreview | null {
  const total = parseIntegerInput(draft.totalUnits)
  const good = parseIntegerInput(draft.goodUnits)
  if (total === null || good === null || good > total) return null
  return previewScrap(total, good)
}

function orderLabel(order: Order): string {
  return `${order.id} — ${order.productCode} (${formatInteger(order.qty)} adet, termin ${formatDate(order.dueDate)}, ${ORDER_STATUS_LABELS[order.status]})`
}

/**
 * Üretim Kaydı Gir (spec §3.10). Saha ekranı: hat yanında tablet, gürültülü ortam →
 * min 44 px kontroller, büyük sayı alanları, taslak koruma. Operatör kimliği sorulmaz (H8).
 */
export function ProductionNewPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const user = useCurrentUser()
  const navigate = useNavigate()
  const { revision } = useErpData()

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
  const [result, setResult] = useState<ProductionRecordResult | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (result) resultRef.current?.focus()
  }, [result])

  const machines = useAsyncData(`aktif-makineler:${revision}`, listActiveMachines)
  const orders = useAsyncData(`uretim-siparisleri:${revision}`, listProductionOrders)

  const machineCodes = machines.data?.map((m) => m.machineCode)
  const clientErrors = validate(draft, machineCodes)
  const errors: FieldErrors = { ...(submitted ? clientErrors : {}), ...serverErrors }
  const scrap = scrapFor(draft)
  const machineOrders = (orders.data ?? []).filter((order) => order.machineCode === draft.machineCode)
  const selectedOrder = machineOrders.find((order) => order.id === draft.orderId)

  function update(patch: Partial<ProductionDraft>) {
    setDraft((current) => ({ ...current, ...patch }))
    setServerErrors((current) => {
      const next = { ...current }
      for (const key of Object.keys(patch) as FieldKey[]) delete next[key]
      return next
    })
    setSubmitError(null)
  }

  function changeMachine(machineCode: string) {
    // Sipariş seçilen makineye planlı olmalı; makine değişince başka makinenin siparişi düşer.
    const order = orders.data?.find((o) => o.id === draft.orderId)
    update({ machineCode, ...(order && order.machineCode !== machineCode ? { orderId: '' } : {}) })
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
    const found = validate(draft, machineCodes)
    const firstInvalid = FIELD_ORDER.find((key) => found[key])
    if (firstInvalid) {
      focusField(firstInvalid)
      return
    }
    setPending(true)
    setSubmitError(null)
    try {
      const saved = await recordProduction(toRequest(draft), user.username)
      const date = draft.date
      clearDraft()
      setDraft((current) => ({ ...current, date }))
      setSubmitted(false)
      setServerErrors({})
      setShowRestored(false)
      setResult(saved)
    } catch (error) {
      if (error instanceof ApiRequestError && error.fieldErrors) {
        setServerErrors(error.fieldErrors as FieldErrors)
        const firstServer = FIELD_ORDER.find((key) => error.fieldErrors?.[key])
        if (firstServer) focusField(firstServer)
      }
      setSubmitError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  const today = todayIso()
  const machineName = machines.data?.find((m) => m.machineCode === draft.machineCode)?.name

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={
          <Link to="/uretim" className={buttonClasses({ variant: 'secondary' })}>
            <Factory className="h-4 w-4" aria-hidden="true" />
            Üretim Kayıtları
          </Link>
        }
      />

      <div className="flex w-full max-w-3xl flex-col gap-4">
        {result && <ProductionResultAlert ref={resultRef} result={result} />}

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
            Daha önce girdiğiniz değerler korundu. Kontrol edip kaydedin.
          </Alert>
        )}

        {machines.error && !machines.data && (
          <Alert
            tone="danger"
            title="Makine listesi yüklenemedi."
            actions={
              <Button variant="secondary" size="sm" onClick={machines.reload}>
                Yeniden dene
              </Button>
            }
          >
            {machines.error}
          </Alert>
        )}

        <form
          noValidate
          onSubmit={handleSubmit}
          className="flex flex-col gap-5 rounded-lg border border-slate-200 bg-white p-4 md:p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          {submitError && (
            <Alert tone="danger" title="Üretim kaydı kaydedilmedi.">
              {submitError}
            </Alert>
          )}

          <p className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-400">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Operatör adı veya sicil numarası istenmez ve saklanmaz. Kayıtta yalnızca kaydeden kullanıcı ({user.username}) ve
            kayıt zamanı tutulur.
          </p>

          {machines.data ? (
            <SegmentedControl
              id={FIELD_IDS.machineCode}
              label="Makine"
              required
              size="touch"
              value={draft.machineCode}
              onChange={changeMachine}
              error={errors.machineCode}
              options={machines.data.map((m) => ({ value: m.machineCode, label: `${m.machineCode} ${m.name}` }))}
              optionsClassName="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
            />
          ) : (
            !machines.error && (
              <div role="status" className="flex flex-col gap-2">
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">Makine</span>
                <span className="text-sm text-slate-600 dark:text-slate-400">Makineler yükleniyor…</span>
              </div>
            )
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              id={FIELD_IDS.date}
              label="Tarih"
              type="date"
              required
              size="touch"
              max={today}
              value={draft.date}
              onChange={(event) => update({ date: event.target.value })}
              error={errors.date}
              hint="Gelecek tarih girilemez."
              className="tabular-nums"
            />
            <Input
              id={FIELD_IDS.runTimeMin}
              label="Çalışma Süresi (dk)"
              required
              size="touch"
              inputMode="decimal"
              autoComplete="off"
              value={draft.runTimeMin}
              onChange={(event) => update({ runTimeMin: event.target.value })}
              error={errors.runTimeMin}
              hint="Dakika, ör. 450. Duruş hariç."
              className="min-h-14 text-2xl font-semibold tabular-nums"
            />
            <Input
              id={FIELD_IDS.totalUnits}
              label="Toplam Adet"
              required
              size="touch"
              inputMode="numeric"
              autoComplete="off"
              value={draft.totalUnits}
              onChange={(event) => update({ totalUnits: event.target.value })}
              error={errors.totalUnits}
              hint="Sağlam + hurda, tam sayı."
              className="min-h-14 text-2xl font-semibold tabular-nums"
            />
            <Input
              id={FIELD_IDS.goodUnits}
              label="Sağlam Adet"
              required
              size="touch"
              inputMode="numeric"
              autoComplete="off"
              value={draft.goodUnits}
              onChange={(event) => update({ goodUnits: event.target.value })}
              error={errors.goodUnits}
              hint="Toplam adetten büyük olamaz."
              className="min-h-14 text-2xl font-semibold tabular-nums"
            />
          </div>

          <ScrapPanel scrap={scrap} />

          <section
            aria-labelledby="ek-bilgiler"
            className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/30"
          >
            <h2 id="ek-bilgiler" className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Ek Bilgiler (Opsiyonel)
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                id={FIELD_IDS.downtimeMin}
                label="Duruş (dk)"
                size="touch"
                inputMode="decimal"
                autoComplete="off"
                value={draft.downtimeMin}
                onChange={(event) => update({ downtimeMin: event.target.value })}
                error={errors.downtimeMin}
                hint="Vardiyadaki toplam duruş dakikası."
                className="tabular-nums"
              />
              <Select
                id={FIELD_IDS.orderId}
                label="Sipariş"
                size="touch"
                value={draft.orderId}
                onChange={(event) => update({ orderId: event.target.value })}
                disabled={!draft.machineCode || orders.data === undefined}
                error={errors.orderId ?? orders.error ?? undefined}
                hint={
                  !draft.machineCode
                    ? 'Önce makineyi seçin; o makinedeki Üretime Verildi ve Üretimde siparişler listelenir.'
                    : machineOrders.length === 0 && orders.data
                      ? `${draft.machineCode} makinesinde Üretime Verildi veya Üretimde durumunda sipariş yok.`
                      : selectedOrder?.status === 'URETIME_VERILDI'
                        ? `${selectedOrder.id} Üretime Verildi durumunda; bu ilk üretim kaydıyla sipariş Üretimde olur.`
                        : 'Seçilirse siparişin fire oranı izlenir; %5 üzeri Kalite İşareti ekler.'
                }
              >
                <option value="">
                  {orders.data === undefined ? 'Siparişler yükleniyor…' : 'Sipariş seçilmedi'}
                </option>
                {machineOrders.map((order) => (
                  <option key={order.id} value={order.id}>
                    {orderLabel(order)}
                  </option>
                ))}
              </Select>
            </div>
          </section>

          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-end dark:border-slate-800">
            {machineName && (
              <p className="text-sm text-slate-600 sm:mr-auto dark:text-slate-400">
                Seçili makine: <span className="font-medium text-slate-900 dark:text-slate-100">{draft.machineCode} {machineName}</span>
              </p>
            )}
            <Button
              variant="secondary"
              size="touch"
              disabled={pending}
              onClick={() => {
                resetForm()
                navigate('/uretim')
              }}
            >
              Vazgeç
            </Button>
            <Button
              type="submit"
              size="touch"
              icon={Save}
              loading={pending}
              loadingText="Kaydediliyor…"
              disabled={machines.data === undefined}
            >
              Üretim kaydını kaydet
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

function focusField(key: FieldKey) {
  const element = document.getElementById(FIELD_IDS[key])
  if (!element) return
  // Makine seçimi bir radyo grubudur: seçili veya ilk seçeneğe odaklan.
  const target =
    element.tagName === 'FIELDSET'
      ? (element.querySelector<HTMLInputElement>('input:checked') ?? element.querySelector<HTMLInputElement>('input'))
      : element
  target?.focus()
}

// ---- Hurda / fire (salt-okunur) ----

const SCRAP_PANEL_TONES: Record<ScrapLevel, string> = {
  normal: 'border-slate-200 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/60',
  uyari:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-200',
  kritik: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200',
}

function scrapMessage(level: Exclude<ScrapLevel, 'normal'>, warnPct: number, criticalPct: number): string {
  return level === 'uyari'
    ? `Fire ${formatThresholdPct(warnPct)} eşiğini aşıyor. Sipariş seçilirse siparişe Kalite İşareti eklenir ve yönetici inceler.`
    : `Kritik fire: ${formatThresholdPct(criticalPct)} eşiğinin üzerinde. Sağlam adeti kontrol edin; sipariş seçilirse kritik kalite uyarısı oluşur.`
}

function ScrapPanel({ scrap }: { scrap: ScrapPreview | null }) {
  const level = scrap?.level ?? 'normal'
  const thresholds = useThresholds()
  const Icon = SCRAP_LEVEL_ICONS[level]
  const muted = level === 'normal' ? 'text-slate-600 dark:text-slate-400' : 'opacity-90'
  const strong = level === 'normal' ? 'text-slate-900 dark:text-slate-100' : ''
  return (
    <section aria-label="Hurda ve fire oranı" aria-live="polite" className={cn('rounded-lg border p-4', SCRAP_PANEL_TONES[level])}>
      <dl className="grid grid-cols-2 gap-4">
        <div>
          <dt className={cn('text-sm', muted)}>Hurda Adet (Toplam − Sağlam)</dt>
          <dd className={cn('mt-1 text-2xl font-semibold tabular-nums', strong)}>
            {scrap ? (
              <>
                {formatInteger(scrap.scrapUnits)} <span className="text-sm font-normal">adet</span>
              </>
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div>
          <dt className={cn('text-sm', muted)}>Fire %</dt>
          <dd className={cn('mt-1 flex items-center gap-2 text-2xl font-semibold tabular-nums', strong)}>
            {scrap ? (
              <>
                {level !== 'normal' && <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />}
                {formatPercent(scrap.scrapRatePct)}
              </>
            ) : (
              '—'
            )}
          </dd>
        </div>
      </dl>
      {!scrap && (
        <p className={cn('mt-2 text-sm', muted)}>Toplam ve sağlam adet girildiğinde otomatik hesaplanır; ayrıca girilmez.</p>
      )}
      {scrap && level !== 'normal' && (
        <p className="mt-3 flex items-start gap-2 text-sm font-medium">
          <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {scrapMessage(level, thresholds.scrapWarnPct, thresholds.scrapCriticalPct)}
        </p>
      )}
    </section>
  )
}

// ---- Kayıt sonucu ----

function ProductionResultAlert({ result, ref }: { result: ProductionRecordResult; ref: Ref<HTMLDivElement> }) {
  const { record, qualityAlert, alertChange, qualityFlagAdded, orderScrapRatePct, orderStatusChange } = result
  const showQuality = record.orderId && (qualityFlagAdded || qualityAlert)
  return (
    <div ref={ref} tabIndex={-1} className="flex flex-col gap-3 focus:outline-none">
      <Alert
        tone="success"
        title={`Üretim kaydı ${record.id} kaydedildi.`}
        actions={
          <Link to="/uretim" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Üretim kayıtlarında gör
          </Link>
        }
      >
        <span className="tabular-nums">
          {record.machineCode}, {formatDate(record.date)}: {formatDecimal(record.runTimeMin)} dk çalışma,{' '}
          {formatInteger(record.totalUnits)} toplam, {formatInteger(record.goodUnits)} sağlam,{' '}
          {formatInteger(record.scrapUnits)} hurda adet (fire {formatPercent(record.scrapRatePct)})
          {record.orderId ? `, sipariş ${record.orderId}` : ''}.
        </span>
      </Alert>
      {record.orderId && orderStatusChange && (
        <Alert tone="info" title={`Sipariş ${record.orderId} “${ORDER_STATUS_LABELS[orderStatusChange.to]}” durumuna geçti.`}>
          Bu, siparişin ilk üretim kaydı: durum {ORDER_STATUS_LABELS[orderStatusChange.from]} →{' '}
          {ORDER_STATUS_LABELS[orderStatusChange.to]} olarak güncellendi ve durum geçiş kaydına yazıldı.
        </Alert>
      )}
      {showQuality && (
        <Alert tone={qualityAlert?.level === 'kritik' ? 'danger' : 'warning'} title={`${record.orderId} için Kalite İşareti`}>
          {qualityFlagAdded ? 'Siparişe Kalite İşareti eklendi' : 'Siparişte Kalite İşareti sürüyor'}
          {orderScrapRatePct !== undefined && (
            <>
              ; siparişin toplam fire oranı <span className="tabular-nums">{formatPercent(orderScrapRatePct)}</span>
            </>
          )}
          .{' '}
          {alertChange === 'escalated'
            ? 'Kalite uyarısı kritik düzeye yükseltildi.'
            : alertChange === 'created'
              ? 'Yönetici incelemesi için kalite uyarısı oluşturuldu.'
              : ''}{' '}
          Sipariş durumu değişmez.
        </Alert>
      )}
    </div>
  )
}

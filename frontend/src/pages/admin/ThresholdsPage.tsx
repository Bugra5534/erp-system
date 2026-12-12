import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Factory, Gauge, PackageSearch, RotateCcw, Save, SlidersHorizontal, Undo2 } from 'lucide-react'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import type { AppRoute } from '../../navigation/routes'
import {
  SERVICE_LEVEL_CHOICES,
  computeThresholdImpact,
  describeThresholdChanges,
  getThresholdImpactSource,
  getThresholds,
  updateThresholds,
  validateThresholds,
  type ThresholdField,
} from '../../services/adminService'
import { ApiRequestError, errorMessage } from '../../services/apiClient'
import { DEFAULT_THRESHOLDS } from '../../services/domainRules'
import type { ThresholdParams, ThresholdSettings } from '../../types/erp'
import {
  formatDateTime,
  formatFixed2,
  formatServiceLevel,
  formatThresholdPct,
  parseNumberInput,
  toNumberInput,
} from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { QueryError } from '../../components/data/QueryState'
import { CapacityStatusBadge, ScrapLevelBadge } from '../../components/status/StatusBadges'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import { Textarea } from '../../components/ui/Textarea'

type PctField = Exclude<ThresholdField, 'defaultServiceLevel'>

interface Draft {
  capacityWarnPct: string
  capacityCriticalPct: string
  scrapWarnPct: string
  scrapCriticalPct: string
  defaultServiceLevel: string
}

const PCT_FIELDS: readonly PctField[] = ['capacityWarnPct', 'capacityCriticalPct', 'scrapWarnPct', 'scrapCriticalPct']

function draftOf(params: ThresholdParams): Draft {
  return {
    capacityWarnPct: toNumberInput(params.capacityWarnPct),
    capacityCriticalPct: toNumberInput(params.capacityCriticalPct),
    scrapWarnPct: toNumberInput(params.scrapWarnPct),
    scrapCriticalPct: toNumberInput(params.scrapCriticalPct),
    defaultServiceLevel: String(params.defaultServiceLevel),
  }
}

/** Taslağı sayıya çevirir; sayı olmayan alanlar ayrı hata olarak döner. */
function parseDraft(draft: Draft): { params: ThresholdParams; formatErrors: Partial<Record<ThresholdField, string>> } {
  const formatErrors: Partial<Record<ThresholdField, string>> = {}
  const pct = (field: PctField) => {
    const value = parseNumberInput(draft[field], 1)
    if (value === null) formatErrors[field] = draft[field].trim() ? 'Sayı girin; en fazla 1 ondalık (ör. 87,5).' : 'Bu alan boş olamaz.'
    return value ?? Number.NaN
  }
  return {
    params: {
      capacityWarnPct: pct('capacityWarnPct'),
      capacityCriticalPct: pct('capacityCriticalPct'),
      scrapWarnPct: pct('scrapWarnPct'),
      scrapCriticalPct: pct('scrapCriticalPct'),
      defaultServiceLevel: Number(draft.defaultServiceLevel),
    },
    formatErrors,
  }
}

function sameParams(a: ThresholdParams, b: ThresholdParams): boolean {
  return describeThresholdChanges(a, b).length === 0
}

/** Yönetim — Eşik Parametreleri (spec §3.18, §4.2): yalnızca Yönetici; her kayıt denetim kaydına yazılır (R14). */
export function ThresholdsPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { revision } = useErpData()
  // Anahtar revizyona bağlı değil: form düzenlenirken başka bir kayıt taslağı silmesin.
  // Çakışma kayıt anında 409 ile yakalanır (R16).
  const [loadKey, setLoadKey] = useState(0)
  const [savedChanges, setSavedChanges] = useState<string[] | null>(null)
  const { data, error, reload } = useAsyncData(`esik-parametreleri:${loadKey}`, getThresholds, { keepPreviousData: false })

  if (data === undefined) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={route.title} description={route.description} />
        {error ? (
          <QueryError title="Eşik parametreleri yüklenemedi" message={error} onRetry={reload} />
        ) : (
          <div role="status" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <span className="sr-only">Eşik parametreleri yükleniyor</span>
            {[0, 1, 2].map((key) => (
              <div key={key} className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="mt-2 h-4 w-72" />
                <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Skeleton className="h-16" />
                  <Skeleton className="h-16" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  // Yeni revizyon yüklenince form, kaydedilmiş değerlerle yeniden kurulur.
  return (
    <ThresholdsForm
      key={`${data.revision}:${loadKey}`}
      route={route}
      settings={data}
      dataRevision={revision}
      savedChanges={savedChanges}
      onSaved={(changes) => {
        setSavedChanges(changes)
        setLoadKey((value) => value + 1)
      }}
      onReload={() => {
        setSavedChanges(null)
        setLoadKey((value) => value + 1)
      }}
    />
  )
}

interface FormProps {
  route: AppRoute
  settings: ThresholdSettings
  dataRevision: number
  /** Bir önceki kayıtta değişen satırlar (form yeni revizyonla yeniden kurulur). */
  savedChanges: string[] | null
  onSaved: (changes: string[]) => void
  onReload: () => void
}

interface Feedback {
  tone: 'success' | 'danger' | 'warning'
  title: string
  text?: string
  conflict?: boolean
}

function ThresholdsForm({ route, settings, dataRevision, savedChanges, onSaved, onReload }: FormProps) {
  const formId = useId()
  const [draft, setDraft] = useState<Draft>(() => draftOf(settings.params))
  const [touched, setTouched] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [serverErrors, setServerErrors] = useState<Partial<Record<ThresholdField, string>>>({})

  const impactSource = useAsyncData(`esik-etki:${dataRevision}`, getThresholdImpactSource)

  const { params, formatErrors } = parseDraft(draft)
  const ruleErrors = validateThresholds(params)
  const errors: Partial<Record<ThresholdField, string>> = { ...ruleErrors, ...formatErrors, ...serverErrors }
  const hasErrors = Object.keys(errors).length > 0
  const visibleErrors = touched ? errors : {}
  const changes = hasErrors ? [] : describeThresholdChanges(settings.params, params)
  const dirty = draft.defaultServiceLevel !== String(settings.params.defaultServiceLevel) ||
    PCT_FIELDS.some((field) => draft[field] !== toNumberInput(settings.params[field]))
  const isDefault = !hasErrors && sameParams(params, DEFAULT_THRESHOLDS)

  // Birkaç düzine satırın yeniden sınıflandırılması: her çizimde hesaplanır.
  const impact = impactSource.data
    ? {
        current: computeThresholdImpact(impactSource.data, settings.params),
        next: hasErrors ? null : computeThresholdImpact(impactSource.data, params),
      }
    : null

  function update(field: ThresholdField, value: string) {
    setDraft((prev) => ({ ...prev, [field]: value }))
    setServerErrors({})
    setTouched(true)
    setFeedback(null)
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    setTouched(true)
    setFeedback(null)
    if (hasErrors) {
      const first = (Object.keys(errors) as ThresholdField[])[0]
      document.getElementById(`${formId}-${first}`)?.focus()
      return
    }
    if (changes.length === 0) {
      setFeedback({ tone: 'warning', title: 'Değişiklik yok.', text: 'Kaydetmek için en az bir eşik değerini değiştirin.' })
      return
    }
    setConfirming(true)
  }

  async function save() {
    setSaving(true)
    try {
      await updateThresholds(params, settings.revision, reason)
      setConfirming(false)
      onSaved(changes)
    } catch (err) {
      setConfirming(false)
      if (err instanceof ApiRequestError && err.status === 409) {
        setFeedback({ tone: 'danger', title: 'Parametreler kaydedilmedi.', text: err.message, conflict: true })
      } else {
        if (err instanceof ApiRequestError && err.fieldErrors) setServerErrors(err.fieldErrors as Partial<Record<ThresholdField, string>>)
        setFeedback({ tone: 'danger', title: 'Parametreler kaydedilmedi.', text: errorMessage(err) })
      }
    } finally {
      setSaving(false)
    }
  }

  const fieldId = (field: ThresholdField) => `${formId}-${field}`
  const pctInput = (field: PctField, label: string, hint: string) => (
    <Input
      id={fieldId(field)}
      label={label}
      required
      inputMode="decimal"
      value={draft[field]}
      onChange={(event) => update(field, event.target.value)}
      hint={hint}
      error={visibleErrors[field]}
      className="text-right tabular-nums"
    />
  )

  const capWarn = Number.isFinite(params.capacityWarnPct) ? formatThresholdPct(params.capacityWarnPct) : '—'
  const capCrit = Number.isFinite(params.capacityCriticalPct) ? formatThresholdPct(params.capacityCriticalPct) : '—'
  const scrapWarn = Number.isFinite(params.scrapWarnPct) ? formatThresholdPct(params.scrapWarnPct) : '—'
  const scrapCrit = Number.isFinite(params.scrapCriticalPct) ? formatThresholdPct(params.scrapCriticalPct) : '—'

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={
          <>
            <Button
              variant="secondary"
              icon={RotateCcw}
              disabled={saving || isDefault}
              title={isDefault ? 'Değerler zaten spec §4.2 varsayılanlarında' : undefined}
              onClick={() => {
                setDraft(draftOf(DEFAULT_THRESHOLDS))
                setTouched(true)
                setServerErrors({})
                setFeedback({ tone: 'warning', title: 'Form varsayılan değerlere döndü.', text: 'Değişiklik henüz kaydedilmedi; uygulamak için "Değişiklikleri kaydet"e basın.' })
              }}
            >
              Varsayılanlara Sıfırla
            </Button>
            <Button type="submit" form={formId} icon={Save} disabled={saving || !dirty}>
              Değişiklikleri kaydet
            </Button>
          </>
        }
      />

      <p className="-mt-2 text-sm text-slate-600 tabular-nums dark:text-slate-400">
        Revizyon {settings.revision}.
        {settings.updatedAt && ` Son değişiklik: ${settings.updatedBy ?? 'bilinmiyor'}, ${formatDateTime(settings.updatedAt)}.`}
        {' '}Kayıtlar denetim kaydına yazılır.
      </p>

      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {savedChanges && !feedback && !dirty && (
          <Alert tone="success" title="Eşik parametreleri kaydedildi.">
            <ul className="list-disc pl-5">
              {savedChanges.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p className="mt-1">Kapasite, Üretim, KPI ve Pano ekranları yeni eşiklerle gösteriliyor.</p>
          </Alert>
        )}
        {feedback && (
          <Alert
            tone={feedback.tone}
            title={feedback.title}
            actions={
              feedback.conflict ? (
                <Button variant="secondary" size="sm" icon={RotateCcw} onClick={onReload}>
                  Güncel değerleri yükle
                </Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setFeedback(null)}>
                  Kapat
                </Button>
              )
            }
          >
            {feedback.text}
          </Alert>
        )}
      </div>

      <form id={formId} noValidate onSubmit={onSubmit} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ParamSection
          icon={Gauge}
          title="Kapasite yükü"
          source="Kural C"
          description="Makine-hafta yükü = gereken saat ÷ kullanılabilir saat. Aşırı yükte yeni sipariş Karar Bekliyor olur."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {pctInput('capacityWarnPct', 'Yük uyarısı eşiği (%)', 'Bu değer ve üstü Yük Uyarısı. Varsayılan %85.')}
            {pctInput('capacityCriticalPct', 'Aşırı yük eşiği (%)', 'Bu değerin üstü Aşırı Yük (kritik). Varsayılan %100.')}
          </div>
          <ScaleRow
            items={[
              { badge: <CapacityStatusBadge status="normal" />, range: `< ${capWarn}` },
              { badge: <CapacityStatusBadge status="yuk_uyarisi" />, range: `${capWarn}–${capCrit}` },
              { badge: <CapacityStatusBadge status="asiri_yuk" />, range: `> ${capCrit}` },
            ]}
          />
        </ParamSection>

        <ParamSection
          icon={Factory}
          title="Fire oranı"
          source="Kural Q"
          description="Fire = hurda adet ÷ toplam adet. Eşik aşılırsa siparişe Kalite İşareti eklenir; sipariş durumu değişmez."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {pctInput('scrapWarnPct', 'Fire uyarı eşiği (%)', 'Bu değerin üstü Fire Uyarısı. Varsayılan %5.')}
            {pctInput('scrapCriticalPct', 'Kritik fire eşiği (%)', 'Bu değerin üstü Kritik Fire. Varsayılan %10.')}
          </div>
          <ScaleRow
            items={[
              { badge: <ScrapLevelBadge level="normal" />, range: `≤ ${scrapWarn}` },
              { badge: <ScrapLevelBadge level="uyari" />, range: `> ${scrapWarn}, ≤ ${scrapCrit}` },
              { badge: <ScrapLevelBadge level="kritik" />, range: `> ${scrapCrit}` },
            ]}
          />
        </ParamSection>

        <ParamSection
          icon={PackageSearch}
          title="Yeniden sipariş noktası"
          source="R2"
          description="ROP = d · L + z · σd · √L. Hizmet düzeyi z katsayısını belirler."
        >
          <Select
            id={fieldId('defaultServiceLevel')}
            label="Varsayılan hizmet düzeyi"
            required
            value={draft.defaultServiceLevel}
            onChange={(event) => update('defaultServiceLevel', event.target.value)}
            hint="Yeni kalemlerde ve CSV ile içe aktarılan kalemlerde önerilir. Mevcut kalemlerin hizmet düzeyi ve ROP'u değişmez."
            error={visibleErrors.defaultServiceLevel}
            containerClassName="md:max-w-sm"
          >
            {SERVICE_LEVEL_CHOICES.map((choice) => (
              <option key={choice.value} value={String(choice.value)}>
                {formatServiceLevel(choice.value)} (z = {formatFixed2(choice.z)})
              </option>
            ))}
          </Select>
        </ParamSection>

        <ImpactSection
          impact={impact}
          loading={impactSource.data === undefined && !impactSource.error}
          error={impactSource.error}
          onRetry={impactSource.reload}
        />

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end lg:col-span-2">
          <Button
            variant="ghost"
            icon={Undo2}
            disabled={!dirty || saving}
            onClick={() => {
              setDraft(draftOf(settings.params))
              setTouched(false)
              setServerErrors({})
              setFeedback(null)
            }}
          >
            Değişiklikleri geri al
          </Button>
          <Button type="submit" icon={Save} disabled={saving || !dirty}>
            Değişiklikleri kaydet
          </Button>
        </div>
      </form>

      {confirming && (
        <Modal
          open
          onClose={() => (saving ? undefined : setConfirming(false))}
          title="Eşik parametreleri kaydedilsin mi?"
          description="Yeni eşikler kayıttan hemen sonra tüm ekranlarda geçerli olur ve denetim kaydına yazılır."
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirming(false)} disabled={saving}>
                Vazgeç
              </Button>
              <Button icon={Save} loading={saving} loadingText="Kaydediliyor…" onClick={save}>
                Eşikleri kaydet
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4 text-sm">
            <div>
              <p className="font-medium text-slate-900 dark:text-slate-100">Değişiklikler</p>
              <ul className="mt-1.5 flex flex-col gap-1 text-slate-700 tabular-nums dark:text-slate-300">
                {changes.map((line) => (
                  <li key={line} className="rounded-md border border-slate-200 px-3 py-2 dark:border-slate-800">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
            {impact?.next && (
              <p className="text-slate-600 dark:text-slate-400">
                Kaydedilirse: <span className="font-medium tabular-nums">{impact.next.overloadCells}</span> aşırı yüklü ve{' '}
                <span className="font-medium tabular-nums">{impact.next.warningCells}</span> yük uyarısındaki makine-hafta;{' '}
                <span className="font-medium tabular-nums">{impact.next.criticalScrapRecords + impact.next.warningScrapRecords}</span> eşiği aşan üretim kaydı.
              </p>
            )}
            <Textarea
              label="Değişiklik gerekçesi"
              hint="Denetim kaydında görünür. Ör. “Bakım dönemi boyunca kapasite eşiği düşürüldü.”"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={240}
            />
          </div>
        </Modal>
      )}
    </div>
  )
}

function ParamSection({
  icon: Icon,
  title,
  source,
  description,
  children,
}: {
  icon: typeof Gauge
  title: string
  source: string
  description: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
          <Icon className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          {title}
          <span className="font-mono text-xs font-normal text-slate-500 dark:text-slate-400">{source}</span>
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{description}</p>
      </div>
      {children}
    </section>
  )
}

function ScaleRow({ items }: { items: { badge: ReactNode; range: string }[] }) {
  return (
    <ul
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 pt-3 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400"
      aria-label="Eşik aralıkları"
    >
      {items.map((item) => (
        <li key={item.range} className="flex items-center gap-1.5">
          {item.badge}
          <span className="tabular-nums">{item.range}</span>
        </li>
      ))}
    </ul>
  )
}

function ImpactRow({ label, current, next }: { label: string; current: number; next: number | null }) {
  const changed = next !== null && next !== current
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-slate-600 dark:text-slate-400">{label}</dt>
      <dd className="text-right tabular-nums">
        <span className={changed ? 'text-slate-500 line-through dark:text-slate-400' : 'font-semibold text-slate-900 dark:text-slate-100'}>
          {current}
        </span>
        {changed && (
          <>
            <span className="sr-only"> değişecek: </span>
            <span className="ml-2 font-semibold text-indigo-700 dark:text-indigo-300">{next}</span>
          </>
        )}
      </dd>
    </div>
  )
}

function ImpactSection({
  impact,
  loading,
  error,
  onRetry,
}: {
  impact: { current: ReturnType<typeof computeThresholdImpact>; next: ReturnType<typeof computeThresholdImpact> | null } | null
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900" aria-live="polite">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
          <SlidersHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          Etki önizlemesi
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Mevcut kapasite ve üretim verisi formdaki eşiklerle yeniden sınıflandırılır. Kesin durumlar kayıttan sonra sunucuda hesaplanır.
        </p>
      </div>
      {error ? (
        <Alert
          tone="warning"
          title="Etki önizlemesi yüklenemedi."
          actions={
            <Button variant="secondary" size="sm" icon={RotateCcw} onClick={onRetry}>
              Yeniden dene
            </Button>
          }
        >
          {error} Eşikleri yine de kaydedebilirsiniz.
        </Alert>
      ) : loading || !impact ? (
        <div role="status" className="flex flex-col gap-2">
          <span className="sr-only">Etki önizlemesi yükleniyor</span>
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-6" />
          ))}
        </div>
      ) : (
        <dl className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
          <ImpactRow label="Aşırı yüklü makine-hafta" current={impact.current.overloadCells} next={impact.next?.overloadCells ?? null} />
          <ImpactRow label="Yük uyarısındaki makine-hafta" current={impact.current.warningCells} next={impact.next?.warningCells ?? null} />
          <ImpactRow label="Kritik fireli üretim kaydı" current={impact.current.criticalScrapRecords} next={impact.next?.criticalScrapRecords ?? null} />
          <ImpactRow label="Fire uyarısındaki üretim kaydı" current={impact.current.warningScrapRecords} next={impact.next?.warningScrapRecords ?? null} />
        </dl>
      )}
      {impact && !error && (
        <p className="text-sm text-slate-500 tabular-nums dark:text-slate-400">
          Kapsam: {impact.current.totalCells} makine-hafta, {impact.current.totalRecords} üretim kaydı.
        </p>
      )}
    </section>
  )
}

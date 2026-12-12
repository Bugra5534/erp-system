import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Save } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useSessionDraft } from '../../hooks/useSessionDraft'
import { stockLedgerPath, type AppRoute } from '../../navigation/routes'
import { ApiRequestError, errorMessage } from '../../services/apiClient'
import {
  listItems,
  listOrdersForStockTx,
  previewStockTx,
  recordStockTx,
} from '../../services/stockService'
import {
  STOCK_TX_KIND_LABELS,
  type Item,
  type Order,
  type StockTxKind,
  type StockTxRequest,
  type StockTxResult,
} from '../../types/erp'
import {
  formatDate,
  formatQuantityWithUnit,
  isCountUnit,
  parseDecimalInput,
  todayIso,
} from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { STOCK_TX_KIND_ICONS } from '../../components/status/stock-tx-icons'
import { BalancePreview } from '../../components/stock/BalancePreview'
import { StockTxResultAlert } from '../../components/stock/StockTxResultAlert'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Combobox } from '../../components/ui/Combobox'
import { Input } from '../../components/ui/Input'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { buttonClasses } from '../../components/ui/styles'

/** Formdan girilebilen türler; ters kayıt yalnızca İşlem Defteri'nden yapılır. */
type FormKind = Exclude<StockTxKind, 'ters_kayit'>

const FORM_KINDS: readonly FormKind[] = ['giris', 'cikis', 'mamul_girisi', 'teslim']

const SUBMIT_LABELS: Record<FormKind, string> = {
  giris: 'Girişi kaydet',
  cikis: 'Çıkışı kaydet',
  mamul_girisi: 'Mamul girişini kaydet',
  teslim: 'Teslimi kaydet',
}

function needsOrder(kind: FormKind): boolean {
  return kind === 'mamul_girisi' || kind === 'teslim'
}

// ---- Taslak (spec §3.4: formdan çıkılırsa girilen veri korunur) ----

interface StockTxDraft {
  kind: FormKind
  itemCode: string
  qty: string
  date: string
  orderId: string
  deliveredAt: string
}

const DRAFT_KEY = 'erp-taslak-stok-islemi'

function initialDraft(): StockTxDraft {
  return { kind: 'giris', itemCode: '', qty: '', date: todayIso(), orderId: '', deliveredAt: todayIso() }
}

function isDraft(value: unknown): value is StockTxDraft {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    FORM_KINDS.includes(v.kind as FormKind) &&
    ['itemCode', 'qty', 'date', 'orderId', 'deliveredAt'].every((key) => typeof v[key] === 'string')
  )
}

/** Tür ve tarih varsayılan değerlerdir; yalnızca kullanıcının girdiği alanlar taslak sayılır. */
function isEmptyDraft(draft: StockTxDraft): boolean {
  return !draft.itemCode && !draft.qty.trim() && !draft.orderId
}

// ---- Doğrulama (Kural V, R8) — sunucu da aynı kuralları uygular ----

type FieldKey = 'itemCode' | 'qty' | 'date' | 'orderId' | 'deliveredAt'
type FieldErrors = Partial<Record<FieldKey, string>>

const FIELD_IDS: Record<FieldKey, string> = {
  orderId: 'stok-islem-siparis',
  itemCode: 'stok-islem-kalem',
  qty: 'stok-islem-miktar',
  date: 'stok-islem-tarih',
  deliveredAt: 'stok-islem-teslim-tarihi',
}

/** Odak sırası: hatalı ilk alana gidilir. */
const FIELD_ORDER: readonly FieldKey[] = ['orderId', 'itemCode', 'qty', 'date', 'deliveredAt']

function validate(draft: StockTxDraft, items: readonly Item[] | undefined): FieldErrors {
  const errors: FieldErrors = {}
  const today = todayIso()
  const item = items?.find((candidate) => candidate.itemCode === draft.itemCode)

  if (needsOrder(draft.kind) && !draft.orderId) errors.orderId = 'Siparişi seçin.'
  if (!draft.itemCode) errors.itemCode = 'Kalemi seçin.'
  else if (items && !item) errors.itemCode = 'Tanımlı olmayan kalem. Listeden bir kalem seçin.'

  const qty = parseDecimalInput(draft.qty)
  if (!draft.qty.trim()) errors.qty = 'Miktarı girin.'
  else if (qty === null) errors.qty = 'Miktarı sayı olarak girin, ör. 12 veya 12,5.'
  else if (qty <= 0) errors.qty = "Miktar 0'dan büyük olmalı."
  else if (item && isCountUnit(item.unit) && !Number.isInteger(qty)) {
    errors.qty = 'Bu kalem adetle sayılır; miktarı tam sayı girin.'
  }

  if (!draft.date) errors.date = 'İşlem tarihini girin.'
  else if (draft.date > today) errors.date = 'İşlem tarihi gelecekte olamaz.'

  if (draft.kind === 'teslim') {
    if (!draft.deliveredAt) errors.deliveredAt = 'Teslim tarihini girin.'
    else if (draft.deliveredAt > today) errors.deliveredAt = 'Teslim tarihi gelecekte olamaz.'
  }
  return errors
}

function toRequest(draft: StockTxDraft): StockTxRequest {
  return {
    itemCode: draft.itemCode,
    qty: parseDecimalInput(draft.qty) ?? 0,
    kind: draft.kind,
    date: draft.date,
    orderId: needsOrder(draft.kind) ? draft.orderId : undefined,
    deliveredAt: draft.kind === 'teslim' ? draft.deliveredAt : undefined,
  }
}

function orderLabel(order: Order, items: readonly Item[] | undefined): string {
  const item = items?.find((candidate) => candidate.itemCode === order.productCode)
  const qty = formatQuantityWithUnit(order.qty, item?.unit ?? 'adet')
  return `${order.id} — ${item?.name ?? order.productCode} (${qty}, termin ${formatDate(order.dueDate)})`
}

/**
 * Stok İşlemi Gir (spec §3.4). Saha ekranı: depo yanında ortak terminal, eldivenli kullanım →
 * min 44 px kontroller, büyük sayı alanı, en fazla 6 alan, taslak koruma.
 */
export function StockTxNewPage({ route }: { route: AppRoute }) {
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
  const [result, setResult] = useState<StockTxResult | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (result) resultRef.current?.focus()
  }, [result])

  const items = useAsyncData(`kalemler:${revision}`, listItems)
  const orderKind = needsOrder(draft.kind) ? draft.kind : null
  const orders = useAsyncData(
    orderKind ? `stok-islemi-siparisleri:${orderKind}:${revision}` : null,
    () => listOrdersForStockTx(draft.kind),
    { keepPreviousData: false },
  )

  const clientErrors = validate(draft, items.data)
  const errors: FieldErrors = { ...(submitted ? clientErrors : {}), ...serverErrors }
  const selectedItem = items.data?.find((item) => item.itemCode === draft.itemCode)
  const previewReady = items.data !== undefined && Object.keys(clientErrors).length === 0

  const preview = useAsyncData(
    previewReady ? `onizleme:${revision}:${JSON.stringify(toRequest(draft))}` : null,
    () => previewStockTx(toRequest(draft)),
    { delayMs: 300, keepPreviousData: false },
  )

  function update(patch: Partial<StockTxDraft>) {
    setDraft((current) => ({ ...current, ...patch }))
    setServerErrors((current) => {
      const next = { ...current }
      for (const key of Object.keys(patch) as (keyof StockTxDraft)[]) {
        if (key !== 'kind') delete next[key]
      }
      return next
    })
    setSubmitError(null)
  }

  function changeKind(kind: FormKind) {
    // Sipariş bağlı türlerde kalem siparişten gelir; tür değişince sipariş ve kalemi sıfırla.
    const fromOrder = needsOrder(draft.kind)
    update({ kind, orderId: '', ...(fromOrder || needsOrder(kind) ? { itemCode: '' } : {}) })
  }

  function changeOrder(orderId: string) {
    const order = orders.data?.find((candidate) => candidate.id === orderId)
    update({
      orderId,
      itemCode: order?.productCode ?? '',
      // Teslimde miktar çoğunlukla sipariş miktarıdır; mamul girişinde yalnızca sağlam adet girilir.
      ...(order && draft.kind === 'teslim' && !draft.qty.trim() ? { qty: String(order.qty) } : {}),
    })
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
    const found = validate(draft, items.data)
    const firstInvalid = FIELD_ORDER.find((key) => found[key])
    if (firstInvalid) {
      document.getElementById(FIELD_IDS[firstInvalid])?.focus()
      return
    }
    setPending(true)
    setSubmitError(null)
    try {
      const saved = await recordStockTx(toRequest(draft), user.username)
      const kind = draft.kind
      clearDraft()
      setDraft((current) => ({ ...current, kind }))
      setSubmitted(false)
      setServerErrors({})
      setShowRestored(false)
      setResult(saved)
    } catch (error) {
      if (error instanceof ApiRequestError && error.fieldErrors) {
        setServerErrors(error.fieldErrors as FieldErrors)
        const firstServer = FIELD_ORDER.find((key) => error.fieldErrors?.[key])
        if (firstServer) document.getElementById(FIELD_IDS[firstServer])?.focus()
      }
      setSubmitError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  const today = todayIso()
  // Pasif kalemler yeni işlemde seçilemez (Ana Veri — Kalemler); seçili kalem listede kalır.
  const itemOptions = (items.data ?? []).filter((item) => item.active !== false || item.itemCode === draft.itemCode).map((item) => ({
    value: item.itemCode,
    label: `${item.itemCode} ${item.name}`,
    code: item.itemCode,
    meta: item.unit,
  }))

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={route.title} description={route.description} />

      <div className="flex w-full max-w-3xl flex-col gap-4">
        {result && (
          <StockTxResultAlert
            ref={resultRef}
            result={result}
            actions={
              <>
                <Link to={stockLedgerPath(result.tx.itemCode)} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                  İşlem defterinde gör
                </Link>
                <Link to="/stok" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
                  Stok bakiyelerine dön
                </Link>
              </>
            }
          />
        )}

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

        {items.error && !items.data && (
          <Alert
            tone="danger"
            title="Kalem listesi yüklenemedi."
            actions={
              <Button variant="secondary" size="sm" onClick={items.reload}>
                Yeniden dene
              </Button>
            }
          >
            {items.error}
          </Alert>
        )}

        <form
          noValidate
          onSubmit={handleSubmit}
          className="flex flex-col gap-5 rounded-lg border border-slate-200 bg-white p-4 md:p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          {submitError && (
            <Alert tone="danger" title="İşlem kaydedilmedi.">
              {submitError}
            </Alert>
          )}

          <SegmentedControl
            label="İşlem Türü"
            required
            size="touch"
            value={draft.kind}
            onChange={changeKind}
            options={FORM_KINDS.map((kind) => ({
              value: kind,
              label: STOCK_TX_KIND_LABELS[kind],
              icon: STOCK_TX_KIND_ICONS[kind],
            }))}
            optionsClassName="grid grid-cols-2 gap-2 sm:grid-cols-4"
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {orderKind && (
              <Select
                id={FIELD_IDS.orderId}
                label="Sipariş"
                required
                size="touch"
                value={draft.orderId}
                onChange={(event) => changeOrder(event.target.value)}
                disabled={orders.data === undefined}
                error={errors.orderId ?? orders.error ?? undefined}
                hint={
                  orders.data?.length === 0
                    ? `${orderKind === 'mamul_girisi' ? 'Üretimde' : 'Stokta'} durumunda sipariş yok.`
                    : orderKind === 'mamul_girisi'
                      ? 'Üretimde durumundaki siparişler. Kalem siparişin ürününden gelir.'
                      : 'Stokta durumundaki siparişler. Kalem siparişin ürününden gelir.'
                }
                containerClassName="md:col-span-2"
              >
                <option value="">
                  {orders.data === undefined ? 'Siparişler yükleniyor…' : 'Sipariş seçin'}
                </option>
                {orders.data?.map((order) => (
                  <option key={order.id} value={order.id}>
                    {orderLabel(order, items.data)}
                  </option>
                ))}
              </Select>
            )}

            <Combobox
              id={FIELD_IDS.itemCode}
              label="Kalem"
              required
              size="touch"
              value={draft.itemCode || null}
              onChange={(value) => update({ itemCode: value ?? '' })}
              options={itemOptions}
              disabled={items.data === undefined || Boolean(orderKind)}
              placeholder={items.data === undefined ? 'Kalemler yükleniyor…' : orderKind ? 'Önce siparişi seçin' : 'Kod veya ad yazın, ör. ITM001'}
              hint={orderKind ? undefined : 'Kod veya adın bir kısmını yazıp listeden seçin.'}
              error={errors.itemCode}
              emptyText="Bu kod veya adla tanımlı kalem yok."
              containerClassName="md:col-span-2"
            />

            <Input
              id={FIELD_IDS.qty}
              label={selectedItem ? `Miktar (${selectedItem.unit})` : 'Miktar'}
              required
              size="touch"
              inputMode={selectedItem && !isCountUnit(selectedItem.unit) ? 'decimal' : 'numeric'}
              autoComplete="off"
              value={draft.qty}
              onChange={(event) => update({ qty: event.target.value })}
              error={errors.qty}
              hint={
                draft.kind === 'mamul_girisi'
                  ? 'Yalnızca sağlam adet girin.'
                  : selectedItem && !isCountUnit(selectedItem.unit)
                    ? 'En fazla 2 ondalık, ör. 12,5.'
                    : undefined
              }
              className="min-h-14 text-2xl font-semibold tabular-nums"
            />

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
              className="tabular-nums"
            />

            {draft.kind === 'teslim' && (
              <Input
                id={FIELD_IDS.deliveredAt}
                label="Teslim Tarihi"
                type="date"
                required
                size="touch"
                max={today}
                value={draft.deliveredAt}
                onChange={(event) => update({ deliveredAt: event.target.value })}
                error={errors.deliveredAt}
                hint="Zamanında teslim oranı bu tarihle hesaplanır."
                className="tabular-nums"
                containerClassName="md:col-start-2"
              />
            )}
          </div>

          <BalancePreview
            preview={preview.data}
            loading={preview.loading}
            error={preview.error}
            idleText="Kalem, miktar ve tarih girildiğinde mevcut ve yeni bakiye burada gösterilir."
          />

          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end dark:border-slate-800">
            <Button
              variant="secondary"
              size="touch"
              disabled={pending}
              onClick={() => {
                resetForm()
                navigate('/stok')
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
              disabled={items.data === undefined}
            >
              {SUBMIT_LABELS[draft.kind]}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

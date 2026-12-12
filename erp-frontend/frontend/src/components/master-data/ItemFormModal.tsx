import { useId, useMemo, useState, type FormEvent } from 'react'
import { Calculator, Lock, Plus, Save, Trash2, X } from 'lucide-react'
import { currentThresholds } from '../../services/adminService'
import { ApiRequestError, errorMessage } from '../../services/apiClient'
import {
  ITEM_UNITS,
  MASTER_LIMITS,
  SERVICE_LEVEL_OPTIONS,
  createItem,
  deleteItem,
  previewItemRop,
  updateItem,
} from '../../services/masterDataService'
import { ITEM_TYPE_LABELS, type ItemInput, type ItemMasterRow, type ItemType } from '../../types/erp'
import {
  formatDecimal,
  formatFixed2,
  formatQuantityWithUnit,
  formatRop,
  formatServiceLevel,
  isCountUnit,
  parseNumberInput,
  toNumberInput,
} from '../../utils/format'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { SegmentedControl } from '../ui/SegmentedControl'
import { Select } from '../ui/Select'

type FieldErrors = Record<string, string>

interface BomDraftLine {
  key: number
  materialCode: string
  qtyPerUnit: string
}

interface ItemDraft {
  itemCode: string
  name: string
  unit: string
  itemType: ItemType
  openingBalance: string
  avgDailyDemand: string
  demandStdDev: string
  leadTimeDays: string
  serviceLevel: string
  unitCost: string
  orderCost: string
  holdingCostPerYear: string
  active: boolean
  bom: BomDraftLine[]
}

const BOM_QTY_DECIMALS = 4

function draftFrom(row?: ItemMasterRow): ItemDraft {
  return {
    itemCode: row?.itemCode ?? '',
    name: row?.name ?? '',
    unit: row?.unit ?? 'adet',
    itemType: row?.itemType ?? 'malzeme',
    openingBalance: row ? toNumberInput(row.openingBalance) : '0',
    avgDailyDemand: toNumberInput(row?.avgDailyDemand),
    demandStdDev: toNumberInput(row?.demandStdDev),
    leadTimeDays: toNumberInput(row?.leadTimeDays),
    serviceLevel: String(row?.serviceLevel ?? currentThresholds().defaultServiceLevel),
    unitCost: toNumberInput(row?.unitCost),
    orderCost: toNumberInput(row?.orderCost),
    holdingCostPerYear: toNumberInput(row?.holdingCostPerYear),
    active: row?.active ?? true,
    bom: (row?.bom ?? []).map((line, index) => ({
      key: index,
      materialCode: line.materialCode,
      qtyPerUnit: toNumberInput(line.qtyPerUnit),
    })),
  }
}

/** Zorunlu sayı alanı: boşsa / geçersizse hata metni, geçerliyse değer. */
function requiredNumber(
  errors: FieldErrors,
  key: string,
  text: string,
  { digits, label, min, exclusiveMin }: { digits: number; label: string; min: number; exclusiveMin?: boolean },
): number | null {
  if (!text.trim()) {
    errors[key] = `${label} girin.`
    return null
  }
  const value = parseNumberInput(text, digits)
  if (value === null) {
    errors[key] =
      digits === 0
        ? `${label} tam sayı olmalı, ör. 120.`
        : `${label} sayı olmalı (en fazla ${digits} ondalık), ör. ${digits >= 2 ? '7,71' : '7,5'}.`
    return null
  }
  if (exclusiveMin ? value <= min : value < min) {
    errors[key] = exclusiveMin ? `${label} ${min}'dan büyük olmalı.` : `${label} ${min} veya daha büyük olmalı.`
    return null
  }
  return value
}

function optionalNumber(errors: FieldErrors, key: string, text: string, label: string, positive = false): number | undefined {
  if (!text.trim()) return undefined
  const value = parseNumberInput(text, 2)
  if (value === null) {
    errors[key] = `${label} sayı olmalı (en fazla 2 ondalık) veya boş bırakılmalı.`
    return undefined
  }
  if (positive && value <= 0) {
    errors[key] = `${label} boş bırakılmalı veya 0'dan büyük olmalı.`
    return undefined
  }
  return value
}

/** İstemci doğrulaması (spec §3.15, §4.3). Sunucu aynı kuralları yeniden uygular. */
function validate(
  draft: ItemDraft,
  rows: readonly ItemMasterRow[],
  original?: ItemMasterRow,
): { errors: FieldErrors; input: ItemInput | null } {
  const errors: FieldErrors = {}
  const code = draft.itemCode.trim().toUpperCase()
  if (!code) errors.itemCode = 'Kalem kodunu girin, ör. ITM011.'
  else if (!MASTER_LIMITS.itemCode.test(code)) {
    errors.itemCode = 'Kod 2–20 karakter olmalı; yalnızca harf, rakam, "-" ve "_" kullanın.'
  } else if (code !== original?.itemCode && rows.some((row) => row.itemCode === code)) {
    errors.itemCode = `${code} kodu başka bir kalemde kullanılıyor. Benzersiz bir kod girin.`
  }
  const name = draft.name.trim()
  if (!name) errors.name = 'Kalem adını girin.'
  else if (name.length > MASTER_LIMITS.nameMax) errors.name = `Ad en fazla ${MASTER_LIMITS.nameMax} karakter olabilir.`
  if (!draft.unit) errors.unit = 'Birimi seçin.'

  const countUnit = isCountUnit(draft.unit)
  const openingBalance = requiredNumber(errors, 'openingBalance', draft.openingBalance, {
    digits: countUnit ? 0 : 2,
    label: 'Açılış bakiyesi',
    min: 0,
  })
  const avgDailyDemand = requiredNumber(errors, 'avgDailyDemand', draft.avgDailyDemand, {
    digits: 2,
    label: 'Günlük ortalama talep',
    min: 0,
  })
  const demandStdDev = requiredNumber(errors, 'demandStdDev', draft.demandStdDev, {
    digits: 2,
    label: 'Talep standart sapması',
    min: 0,
  })
  const leadTimeDays = requiredNumber(errors, 'leadTimeDays', draft.leadTimeDays, {
    digits: 2,
    label: 'Tedarik süresi',
    min: 0,
    exclusiveMin: true,
  })
  const serviceLevel = Number(draft.serviceLevel)
  const unitCost = optionalNumber(errors, 'unitCost', draft.unitCost, 'Birim değer')
  const orderCost = optionalNumber(errors, 'orderCost', draft.orderCost, 'Sipariş maliyeti')
  const holdingCostPerYear = optionalNumber(errors, 'holdingCostPerYear', draft.holdingCostPerYear, 'Elde tutma maliyeti', true)

  const bom: ItemInput['bom'] = []
  if (draft.itemType === 'mamul') {
    if (draft.bom.length === 0) errors.bom = 'Mamul için en az bir bileşen ekleyin (tek seviyeli ürün ağacı, Kural M).'
    const seen = new Set<string>()
    draft.bom.forEach((line, index) => {
      const material = rows.find((row) => row.itemCode === line.materialCode)
      if (!line.materialCode) errors[`bom.${index}.materialCode`] = 'Bileşen kalemini seçin.'
      else if (!material || material.itemType !== 'malzeme') errors[`bom.${index}.materialCode`] = 'Tanımlı bir hammadde seçin.'
      else if (seen.has(line.materialCode)) errors[`bom.${index}.materialCode`] = 'Bu bileşen listede zaten var.'
      seen.add(line.materialCode)
      const qty = requiredNumber(errors, `bom.${index}.qtyPerUnit`, line.qtyPerUnit, {
        digits: BOM_QTY_DECIMALS,
        label: 'Birim tüketim',
        min: 0,
        exclusiveMin: true,
      })
      if (qty !== null && line.materialCode) bom.push({ materialCode: line.materialCode, qtyPerUnit: qty })
    })
  }

  if (Object.keys(errors).length > 0 || openingBalance === null || avgDailyDemand === null || demandStdDev === null || leadTimeDays === null) {
    return { errors, input: null }
  }
  return {
    errors,
    input: {
      itemCode: code,
      name,
      unit: draft.unit,
      itemType: draft.itemType,
      openingBalance,
      avgDailyDemand,
      demandStdDev,
      leadTimeDays,
      serviceLevel,
      unitCost,
      orderCost,
      holdingCostPerYear,
      active: draft.active,
      bom,
    },
  }
}

function usageText(row: ItemMasterRow): string {
  const parts: string[] = []
  if (row.usage.txCount > 0) parts.push(`${row.usage.txCount} stok hareketi`)
  if (row.usage.orderCount > 0) parts.push(`${row.usage.orderCount} siparişi`)
  if (row.usage.usedInBomCount > 0) parts.push(`${row.usage.usedInBomCount} mamulün ürün ağacında bileşen kaydı`)
  return parts.join(', ')
}

export interface ItemFormModalProps {
  /** Düzenlenen kalem; yoksa yeni kalem formu açılır. */
  row?: ItemMasterRow
  /** Tüm kalemler: benzersiz kod kontrolü ve ürün ağacı bileşen seçenekleri için. */
  rows: readonly ItemMasterRow[]
  onClose: () => void
  onSaved: (message: string) => void
}

/**
 * Kalem oluşturma / düzenleme (spec §3.15). Koşullu bağlanır: her açılışta form temiz başlar.
 * Hareketi olan kalemde kod, birim, tür ve açılış bakiyesi kilitlidir; silme yerine pasife alma sunulur.
 */
export function ItemFormModal({ row, rows, onClose, onSaved }: ItemFormModalProps) {
  const baseId = useId()
  const formId = `${baseId}-form`
  const fieldId = (key: string) => `${baseId}-${key}`
  const isEdit = row !== undefined
  const locked = row?.inUse ?? false

  const [draft, setDraft] = useState<ItemDraft>(() => draftFrom(row))
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [pending, setPending] = useState<'save' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [nextKey, setNextKey] = useState(draft.bom.length)

  const { errors: clientErrors, input } = useMemo(() => validate(draft, rows, row), [draft, rows, row])
  const errors: FieldErrors = { ...(submitted ? clientErrors : {}), ...serverErrors }

  function update<K extends keyof ItemDraft>(key: K, value: ItemDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setServerErrors((prev) => {
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  function updateBom(index: number, patch: Partial<BomDraftLine>) {
    setDraft((prev) => ({ ...prev, bom: prev.bom.map((line, i) => (i === index ? { ...line, ...patch } : line)) }))
    setServerErrors({})
  }

  function addBomLine() {
    setDraft((prev) => ({ ...prev, bom: [...prev.bom, { key: nextKey, materialCode: '', qtyPerUnit: '' }] }))
    setNextKey((key) => key + 1)
    setServerErrors((prev) => {
      const next = { ...prev }
      delete next.bom
      return next
    })
  }

  function removeBomLine(index: number) {
    setDraft((prev) => ({ ...prev, bom: prev.bom.filter((_, i) => i !== index) }))
    setServerErrors({})
  }

  // Anlık ROP / EOQ önizlemesi: ROP girdileri geçerliyse hesaplanır.
  const preview = useMemo(() => {
    const d = parseNumberInput(draft.avgDailyDemand, 2)
    const sigma = parseNumberInput(draft.demandStdDev, 2)
    const lead = parseNumberInput(draft.leadTimeDays, 2)
    if (d === null || sigma === null || lead === null || lead <= 0) return null
    const orderCost = parseNumberInput(draft.orderCost, 2) ?? undefined
    const holding = parseNumberInput(draft.holdingCostPerYear, 2) ?? undefined
    return {
      d,
      sigma,
      lead,
      ...previewItemRop({
        avgDailyDemand: d,
        demandStdDev: sigma,
        leadTimeDays: lead,
        serviceLevel: Number(draft.serviceLevel),
        unit: draft.unit,
        orderCost,
        holdingCostPerYear: holding,
      }),
    }
  }, [draft.avgDailyDemand, draft.demandStdDev, draft.leadTimeDays, draft.serviceLevel, draft.unit, draft.orderCost, draft.holdingCostPerYear])

  function focusFirstError(found: FieldErrors) {
    const first = Object.keys(found)[0]
    if (!first) return
    const target = first === 'bom' ? `${baseId}-add-bom` : fieldId(first)
    document.getElementById(target)?.focus()
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    setSubmitError(null)
    if (!input) {
      focusFirstError(clientErrors)
      return
    }
    setPending('save')
    try {
      if (isEdit) await updateItem(row.itemCode, input)
      else await createItem(input)
      onSaved(
        isEdit
          ? `${input.itemCode} ${input.name} güncellendi. ROP sunucuda yeniden hesaplandı; Stok ekranları yeni değerle gösteriliyor.`
          : `${input.itemCode} ${input.name} oluşturuldu. Açılış bakiyesi ROP'ta veya altındaysa düşük stok uyarısı oluşur.`,
      )
    } catch (error) {
      if (error instanceof ApiRequestError && error.fieldErrors) {
        setServerErrors(error.fieldErrors)
        focusFirstError(error.fieldErrors)
      }
      setSubmitError(errorMessage(error))
      setPending(null)
    }
  }

  async function handleDelete() {
    if (!row) return
    setPending('delete')
    setSubmitError(null)
    try {
      await deleteItem(row.itemCode)
      onSaved(`${row.itemCode} ${row.name} silindi.`)
    } catch (error) {
      setSubmitError(errorMessage(error))
      setConfirmDelete(false)
      setPending(null)
    }
  }

  const materialOptions = rows.filter(
    (candidate) =>
      candidate.itemType === 'malzeme' &&
      candidate.itemCode !== draft.itemCode.trim().toUpperCase() &&
      (candidate.active || draft.bom.some((line) => line.materialCode === candidate.itemCode)),
  )
  const unitOptions = ITEM_UNITS.includes(draft.unit) ? ITEM_UNITS : [...ITEM_UNITS, draft.unit]
  const lockHint = locked ? 'Kalemin kayıtları olduğu için değiştirilemez.' : undefined
  const busy = pending !== null
  const ropChanged = isEdit && preview !== null && Math.abs(preview.rop - row.rop) >= 0.005

  return (
    <Modal
      open
      size="lg"
      onClose={busy ? () => undefined : onClose}
      title={isEdit ? `${row.itemCode} kalemini düzenle` : 'Yeni kalem'}
      description="ROP sunucuda hesaplanır; aşağıdaki önizleme kaydetmeden önce bilgi amaçlıdır."
      footer={
        confirmDelete ? (
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={busy}>
              Vazgeç
            </Button>
            <Button variant="danger" icon={Trash2} loading={pending === 'delete'} loadingText="Siliniyor…" onClick={handleDelete}>
              Kalemi kalıcı olarak sil
            </Button>
          </>
        ) : (
          <>
            {isEdit && !locked && (
              <Button variant="ghost" icon={Trash2} onClick={() => setConfirmDelete(true)} disabled={busy} className="text-rose-700 sm:mr-auto dark:text-rose-400">
                Kalemi sil
              </Button>
            )}
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Vazgeç
            </Button>
            <Button type="submit" form={formId} icon={Save} loading={pending === 'save'} loadingText="Kaydediliyor…">
              {isEdit ? 'Değişiklikleri kaydet' : 'Kalemi oluştur'}
            </Button>
          </>
        )
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
        {submitError && (
          <Alert tone="danger" title="Kalem kaydedilmedi.">
            {submitError}
          </Alert>
        )}
        {confirmDelete && row && (
          <Alert tone="danger" title={`${row.itemCode} kalıcı olarak silinsin mi?`}>
            Kalemin stok hareketi, siparişi veya ürün ağacı bağlantısı yok. Silme geri alınamaz; kalemi yalnızca
            gizlemek istiyorsanız Durum alanını Pasif yapın.
          </Alert>
        )}
        {locked && row && (
          <Alert tone="info" title="Bazı alanlar kilitli">
            Bu kalemin {usageText(row)} var. Stok defteri yalnızca eklemeyle düzeltildiği için kod, birim, tür ve açılış
            bakiyesi değiştirilemez ve kalem silinemez. Kullanımdan kaldırmak için Durum alanını Pasif yapın.
          </Alert>
        )}

        <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-2" disabled={busy}>
          <legend className="sr-only">Kalem tanımı</legend>
          <h3 className="text-sm font-semibold text-slate-900 md:col-span-2 dark:text-slate-100">Kalem tanımı</h3>
          <Input
            id={fieldId('itemCode')}
            label="Kalem Kodu"
            required
            value={draft.itemCode}
            onChange={(event) => update('itemCode', event.target.value.toUpperCase())}
            placeholder="ör. ITM011"
            autoComplete="off"
            maxLength={20}
            disabled={locked}
            hint={lockHint ?? 'Benzersiz olmalı; büyük harf ve rakam.'}
            error={errors.itemCode}
            className="font-mono"
          />
          <Input
            id={fieldId('name')}
            label="Kalem Adı"
            required
            value={draft.name}
            onChange={(event) => update('name', event.target.value)}
            maxLength={MASTER_LIMITS.nameMax}
            error={errors.name}
          />
          <SegmentedControl<ItemType>
            id={fieldId('itemType')}
            label="Tür"
            required
            value={draft.itemType}
            onChange={(value) => !locked && update('itemType', value)}
            options={(['malzeme', 'mamul'] as const).map((value) => ({ value, label: ITEM_TYPE_LABELS[value] }))}
            error={errors.itemType}
            className={locked ? 'pointer-events-none opacity-60' : undefined}
          />
          <Select
            id={fieldId('unit')}
            label="Birim"
            required
            value={draft.unit}
            onChange={(event) => update('unit', event.target.value)}
            disabled={locked}
            hint={lockHint}
            error={errors.unit}
          >
            {unitOptions.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </Select>
          <Input
            id={fieldId('openingBalance')}
            label={`Açılış Bakiyesi (${draft.unit})`}
            required
            inputMode={isCountUnit(draft.unit) ? 'numeric' : 'decimal'}
            value={draft.openingBalance}
            onChange={(event) => update('openingBalance', event.target.value)}
            disabled={locked}
            hint={lockHint ?? (isCountUnit(draft.unit) ? 'Tam sayı, 0 veya büyük.' : 'En fazla 2 ondalık, ör. 18,5.')}
            error={errors.openingBalance}
            className="text-right tabular-nums"
          />
          <SegmentedControl
            label="Durum"
            value={draft.active ? 'aktif' : 'pasif'}
            onChange={(value) => update('active', value === 'aktif')}
            options={[
              { value: 'aktif', label: 'Aktif' },
              { value: 'pasif', label: 'Pasif' },
            ]}
          />
          {locked && (
            <p className="flex items-center gap-1.5 text-sm text-slate-600 md:col-span-2 dark:text-slate-400">
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              Tür: {ITEM_TYPE_LABELS[draft.itemType]} (kilitli)
            </p>
          )}
        </fieldset>

        <fieldset className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 md:grid-cols-2 dark:border-slate-800" disabled={busy}>
          <legend className="sr-only">Yeniden sipariş noktası girdileri</legend>
          <h3 className="text-sm font-semibold text-slate-900 md:col-span-2 dark:text-slate-100">
            Yeniden sipariş noktası (ROP) girdileri
          </h3>
          <Input
            id={fieldId('avgDailyDemand')}
            label={`Günlük Ortalama Talep, d̄ (${draft.unit}/gün)`}
            required
            inputMode="decimal"
            value={draft.avgDailyDemand}
            onChange={(event) => update('avgDailyDemand', event.target.value)}
            placeholder="ör. 7,71"
            error={errors.avgDailyDemand}
            className="text-right tabular-nums"
          />
          <Input
            id={fieldId('demandStdDev')}
            label="Talep Standart Sapması, σd"
            required
            inputMode="decimal"
            value={draft.demandStdDev}
            onChange={(event) => update('demandStdDev', event.target.value)}
            placeholder="ör. 1,57"
            error={errors.demandStdDev}
            className="text-right tabular-nums"
          />
          <Input
            id={fieldId('leadTimeDays')}
            label="Tedarik Süresi, L (gün)"
            required
            inputMode="decimal"
            value={draft.leadTimeDays}
            onChange={(event) => update('leadTimeDays', event.target.value)}
            placeholder="ör. 7"
            error={errors.leadTimeDays}
            className="text-right tabular-nums"
          />
          <Select
            id={fieldId('serviceLevel')}
            label="Hizmet Düzeyi"
            required
            value={draft.serviceLevel}
            onChange={(event) => update('serviceLevel', event.target.value)}
            hint={`Varsayılan ${formatServiceLevel(currentThresholds().defaultServiceLevel)} (Eşik Parametreleri).`}
            error={errors.serviceLevel}
          >
            {SERVICE_LEVEL_OPTIONS.map((option) => (
              <option key={option.value} value={String(option.value)}>
                {formatServiceLevel(option.value)} (z = {formatFixed2(option.z)})
              </option>
            ))}
          </Select>

          <div
            className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-4 text-sm md:col-span-2 dark:border-indigo-800/60 dark:bg-indigo-950/30"
            aria-live="polite"
          >
            <p className="flex items-center gap-1.5 font-medium text-indigo-900 dark:text-indigo-200">
              <Calculator className="h-4 w-4 shrink-0" aria-hidden="true" />
              ROP önizlemesi
            </p>
            {preview ? (
              <>
                <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatRop(preview.rop)} <span className="text-sm font-normal text-slate-600 dark:text-slate-400">{draft.unit}</span>
                  </span>
                  {isEdit && (
                    <span className="text-slate-700 tabular-nums dark:text-slate-300">
                      {ropChanged ? `Kayıtlı ROP ${formatRop(row.rop)} → yeni ${formatRop(preview.rop)}` : 'Kayıtlı ROP ile aynı'}
                    </span>
                  )}
                </p>
                <p className="mt-1 text-slate-700 tabular-nums dark:text-slate-300">
                  ROP = d̄ × L + z × σd × √L = {formatDecimal(preview.d)} × {formatDecimal(preview.lead)} + {formatFixed2(preview.z)} ×{' '}
                  {formatDecimal(preview.sigma)} × √{formatDecimal(preview.lead)}
                </p>
              </>
            ) : (
              <p className="mt-1 text-slate-700 dark:text-slate-300">
                Günlük talep, standart sapma ve tedarik süresini girdiğinizde ROP burada hesaplanır.
              </p>
            )}
          </div>
        </fieldset>

        <fieldset className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 md:grid-cols-3 dark:border-slate-800" disabled={busy}>
          <legend className="sr-only">Maliyet ve EOQ girdileri</legend>
          <div className="md:col-span-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Maliyet ve önerilen sipariş miktarı (opsiyonel)</h3>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              EOQ = √(2DS/H), yıllık talep D = d̄ × 365. Birim değer stok devir hızında kullanılır.
            </p>
          </div>
          <Input
            id={fieldId('orderCost')}
            label="Sipariş Maliyeti, S (TL)"
            inputMode="decimal"
            value={draft.orderCost}
            onChange={(event) => update('orderCost', event.target.value)}
            error={errors.orderCost}
            className="text-right tabular-nums"
          />
          <Input
            id={fieldId('holdingCostPerYear')}
            label="Elde Tutma, H (TL/yıl)"
            inputMode="decimal"
            value={draft.holdingCostPerYear}
            onChange={(event) => update('holdingCostPerYear', event.target.value)}
            error={errors.holdingCostPerYear}
            className="text-right tabular-nums"
          />
          <Input
            id={fieldId('unitCost')}
            label="Birim Değer (TL)"
            inputMode="decimal"
            value={draft.unitCost}
            onChange={(event) => update('unitCost', event.target.value)}
            error={errors.unitCost}
            className="text-right tabular-nums"
          />
          <p className="text-sm text-slate-700 tabular-nums md:col-span-3 dark:text-slate-300" aria-live="polite">
            EOQ önizlemesi:{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {preview?.eoq !== undefined ? formatQuantityWithUnit(preview.eoq, draft.unit) : 'S ve H girildiğinde hesaplanır'}
            </span>
          </p>
        </fieldset>

        {draft.itemType === 'mamul' && (
          <fieldset className="flex flex-col gap-3 border-t border-slate-200 pt-4 dark:border-slate-800" disabled={busy}>
            <legend className="sr-only">Ürün ağacı</legend>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ürün ağacı (birim malzeme tüketimi)<span className="ml-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true">*</span>
              </h3>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                1 {draft.unit} mamul için tüketilen hammadde miktarı. Sipariş girişindeki malzeme kontrolü (Kural M) bu listeyi kullanır.
              </p>
            </div>
            {draft.bom.length > 0 && (
              <ul className="flex flex-col gap-3">
                {draft.bom.map((line, index) => {
                  const material = rows.find((candidate) => candidate.itemCode === line.materialCode)
                  return (
                    <li
                      key={line.key}
                      className="grid grid-cols-[1fr_auto] items-start gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] dark:border-slate-800"
                    >
                      <Select
                        id={fieldId(`bom.${index}.materialCode`)}
                        label={`Bileşen ${index + 1}`}
                        value={line.materialCode}
                        onChange={(event) => updateBom(index, { materialCode: event.target.value })}
                        error={errors[`bom.${index}.materialCode`]}
                        containerClassName="col-span-2 sm:col-span-1"
                      >
                        <option value="">Hammadde seçin</option>
                        {materialOptions.map((option) => (
                          <option key={option.itemCode} value={option.itemCode}>
                            {option.itemCode} {option.name}
                            {!option.active ? ' (pasif)' : ''}
                          </option>
                        ))}
                      </Select>
                      <Input
                        id={fieldId(`bom.${index}.qtyPerUnit`)}
                        label={`Miktar (${material?.unit ?? 'birim'} / ${draft.unit})`}
                        inputMode="decimal"
                        value={line.qtyPerUnit}
                        onChange={(event) => updateBom(index, { qtyPerUnit: event.target.value })}
                        placeholder="ör. 0,25"
                        error={errors[`bom.${index}.qtyPerUnit`]}
                        className="text-right tabular-nums"
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={X}
                        aria-label={`Bileşen ${index + 1} satırını kaldır`}
                        onClick={() => removeBomLine(index)}
                        className="mt-7"
                      />
                    </li>
                  )
                })}
              </ul>
            )}
            <div className="flex flex-col items-start gap-1.5">
              <Button id={`${baseId}-add-bom`} variant="secondary" size="sm" icon={Plus} onClick={addBomLine}>
                Bileşen ekle
              </Button>
              {errors.bom && <p className="text-sm text-rose-700 dark:text-rose-400">{errors.bom}</p>}
            </div>
          </fieldset>
        )}
      </form>
    </Modal>
  )
}

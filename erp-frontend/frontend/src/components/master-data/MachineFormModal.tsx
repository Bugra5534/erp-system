import { useId, useMemo, useState, type FormEvent } from 'react'
import { Save, Trash2 } from 'lucide-react'
import { ApiRequestError, errorMessage } from '../../services/apiClient'
import { MASTER_LIMITS, createMachine, deleteMachine, updateMachine } from '../../services/masterDataService'
import type { MachineInput, MachineMasterRow } from '../../types/erp'
import { formatDecimal, parseNumberInput, toNumberInput } from '../../utils/format'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { SegmentedControl } from '../ui/SegmentedControl'

type FieldErrors = Record<string, string>

interface MachineDraft {
  machineCode: string
  name: string
  idealCycleTimeMin: string
  processTimeHoursPerUnit: string
  defaultWeeklyHours: string
  active: boolean
}

function draftFrom(row?: MachineMasterRow): MachineDraft {
  return {
    machineCode: row?.machineCode ?? '',
    name: row?.name ?? '',
    idealCycleTimeMin: toNumberInput(row?.idealCycleTimeMin),
    processTimeHoursPerUnit: toNumberInput(row?.processTimeHoursPerUnit),
    defaultWeeklyHours: row ? toNumberInput(row.defaultWeeklyHours) : '80',
    active: row?.active ?? true,
  }
}

function positive(errors: FieldErrors, key: string, text: string, label: string, digits: number, max?: number): number | null {
  if (!text.trim()) {
    errors[key] = `${label} girin.`
    return null
  }
  const value = parseNumberInput(text, digits)
  if (value === null) {
    errors[key] = `${label} sayı olmalı (en fazla ${digits} ondalık).`
    return null
  }
  if (value <= 0) {
    errors[key] = `${label} 0'dan büyük olmalı.`
    return null
  }
  if (max !== undefined && value > max) {
    errors[key] = `${label} en fazla ${max} olabilir (haftada ${max} saat).`
    return null
  }
  return value
}

function validate(draft: MachineDraft, rows: readonly MachineMasterRow[], original?: MachineMasterRow) {
  const errors: FieldErrors = {}
  const code = draft.machineCode.trim().toUpperCase()
  if (!code) errors.machineCode = 'Makine kodunu girin, ör. M6.'
  else if (!MASTER_LIMITS.machineCode.test(code)) {
    errors.machineCode = 'Kod harfle başlamalı, en fazla 12 karakter olmalı; yalnızca harf, rakam, "-" ve "_" kullanın.'
  } else if (code !== original?.machineCode && rows.some((row) => row.machineCode === code)) {
    errors.machineCode = `${code} kodu başka bir makinede kullanılıyor. Benzersiz bir kod girin.`
  }
  const name = draft.name.trim()
  if (!name) errors.name = 'Makine adını girin.'
  else if (name.length > MASTER_LIMITS.nameMax) errors.name = `Ad en fazla ${MASTER_LIMITS.nameMax} karakter olabilir.`
  const idealCycleTimeMin = positive(errors, 'idealCycleTimeMin', draft.idealCycleTimeMin, 'İdeal çevrim süresi', 3)
  const processTimeHoursPerUnit = positive(errors, 'processTimeHoursPerUnit', draft.processTimeHoursPerUnit, 'Planlanmış işlem süresi', 4)
  const defaultWeeklyHours = positive(
    errors,
    'defaultWeeklyHours',
    draft.defaultWeeklyHours,
    'Haftalık planlı saat',
    2,
    MASTER_LIMITS.maxWeeklyHours,
  )
  const input: MachineInput | null =
    Object.keys(errors).length === 0 && idealCycleTimeMin !== null && processTimeHoursPerUnit !== null && defaultWeeklyHours !== null
      ? { machineCode: code, name, idealCycleTimeMin, processTimeHoursPerUnit, defaultWeeklyHours, active: draft.active }
      : null
  return { errors, input }
}

export interface MachineFormModalProps {
  row?: MachineMasterRow
  rows: readonly MachineMasterRow[]
  onClose: () => void
  onSaved: (message: string) => void
}

/**
 * Makine oluşturma / düzenleme (spec §3.16). Siparişi veya üretim kaydı olan makinede kod kilitlidir
 * ve silme yerine pasife alma sunulur. İşlem süresi değişikliği Kapasite yükünü yeniden hesaplatır.
 */
export function MachineFormModal({ row, rows, onClose, onSaved }: MachineFormModalProps) {
  const baseId = useId()
  const formId = `${baseId}-form`
  const fieldId = (key: string) => `${baseId}-${key}`
  const isEdit = row !== undefined
  const locked = row?.inUse ?? false

  const [draft, setDraft] = useState<MachineDraft>(() => draftFrom(row))
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [pending, setPending] = useState<'save' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const { errors: clientErrors, input } = useMemo(() => validate(draft, rows, row), [draft, rows, row])
  const errors: FieldErrors = { ...(submitted ? clientErrors : {}), ...serverErrors }

  function update<K extends keyof MachineDraft>(key: K, value: MachineDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setServerErrors((prev) => {
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    setSubmitError(null)
    if (!input) {
      const first = Object.keys(clientErrors)[0]
      if (first) document.getElementById(fieldId(first))?.focus()
      return
    }
    setPending('save')
    try {
      if (isEdit) {
        await updateMachine(row.machineCode, input)
        const processChanged = input.processTimeHoursPerUnit !== row.processTimeHoursPerUnit
        onSaved(
          `${input.machineCode} ${input.name} güncellendi.` +
            (processChanged ? ' İşlem süresi değiştiği için makine-hafta yükleri yeniden hesaplandı.' : ''),
        )
      } else {
        const { calendarEntriesCreated } = await createMachine(input)
        onSaved(
          `${input.machineCode} ${input.name} oluşturuldu.` +
            (calendarEntriesCreated > 0
              ? ` Vardiya takviminde ${calendarEntriesCreated} hafta için ${formatDecimal(input.defaultWeeklyHours)} saatlik kayıt açıldı.`
              : ''),
        )
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.fieldErrors) {
        setServerErrors(error.fieldErrors)
        const first = Object.keys(error.fieldErrors)[0]
        if (first) document.getElementById(fieldId(first))?.focus()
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
      await deleteMachine(row.machineCode)
      onSaved(`${row.machineCode} ${row.name} ve vardiya takvimi kayıtları silindi.`)
    } catch (error) {
      setSubmitError(errorMessage(error))
      setConfirmDelete(false)
      setPending(null)
    }
  }

  const busy = pending !== null
  const deactivating = isEdit && row.active && !draft.active

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={isEdit ? `${row.machineCode} makinesini düzenle` : 'Yeni makine'}
      description="Planlanmış işlem süresi kapasite yükünde, ideal çevrim süresi OEE performansında kullanılır."
      footer={
        confirmDelete ? (
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={busy}>
              Vazgeç
            </Button>
            <Button variant="danger" icon={Trash2} loading={pending === 'delete'} loadingText="Siliniyor…" onClick={handleDelete}>
              Makineyi kalıcı olarak sil
            </Button>
          </>
        ) : (
          <>
            {isEdit && !locked && (
              <Button variant="ghost" icon={Trash2} onClick={() => setConfirmDelete(true)} disabled={busy} className="text-rose-700 sm:mr-auto dark:text-rose-400">
                Makineyi sil
              </Button>
            )}
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Vazgeç
            </Button>
            <Button type="submit" form={formId} icon={Save} loading={pending === 'save'} loadingText="Kaydediliyor…">
              {isEdit ? 'Değişiklikleri kaydet' : 'Makineyi oluştur'}
            </Button>
          </>
        )
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        {submitError && (
          <Alert tone="danger" title="Makine kaydedilmedi.">
            {submitError}
          </Alert>
        )}
        {confirmDelete && row && (
          <Alert tone="danger" title={`${row.machineCode} kalıcı olarak silinsin mi?`}>
            Makinenin siparişi veya üretim kaydı yok. {row.usage.calendarEntryCount} vardiya takvimi kaydı da silinir; işlem geri
            alınamaz.
          </Alert>
        )}
        {locked && row && (
          <Alert tone="info" title="Makine kodu kilitli">
            Bu makinede {row.usage.orderCount} sipariş ve {row.usage.productionRecordCount} üretim kaydı var; kod değiştirilemez ve
            makine silinemez. Kullanımdan kaldırmak için Durum alanını Pasif yapın.
          </Alert>
        )}
        {deactivating && row.usage.openOrderCount > 0 && (
          <Alert tone="warning" title="Açık siparişler etkilenmez">
            {row.machineCode} makinesinde {row.usage.openOrderCount} açık sipariş var. Pasif makine yeni sipariş ve üretim kaydında
            seçilemez; mevcut siparişler ve kapasite yükü olduğu gibi kalır.
          </Alert>
        )}

        <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-2" disabled={busy}>
          <legend className="sr-only">Makine bilgileri</legend>
          <Input
            id={fieldId('machineCode')}
            label="Makine Kodu"
            required
            value={draft.machineCode}
            onChange={(event) => update('machineCode', event.target.value.toUpperCase())}
            placeholder="ör. M6"
            autoComplete="off"
            maxLength={12}
            disabled={locked}
            hint={locked ? 'Kayıtları olduğu için değiştirilemez.' : 'Benzersiz olmalı, ör. M1…M5.'}
            error={errors.machineCode}
            className="font-mono"
          />
          <Input
            id={fieldId('name')}
            label="Makine Adı"
            required
            value={draft.name}
            onChange={(event) => update('name', event.target.value)}
            maxLength={MASTER_LIMITS.nameMax}
            error={errors.name}
          />
          <Input
            id={fieldId('idealCycleTimeMin')}
            label="İdeal Çevrim Süresi (dk/adet)"
            required
            inputMode="decimal"
            value={draft.idealCycleTimeMin}
            onChange={(event) => update('idealCycleTimeMin', event.target.value)}
            placeholder="ör. 1,393"
            hint="En fazla 3 ondalık. OEE performans bileşeninde kullanılır."
            error={errors.idealCycleTimeMin}
            className="text-right tabular-nums"
          />
          <Input
            id={fieldId('processTimeHoursPerUnit')}
            label="Planlanmış İşlem Süresi (saat/adet)"
            required
            inputMode="decimal"
            value={draft.processTimeHoursPerUnit}
            onChange={(event) => update('processTimeHoursPerUnit', event.target.value)}
            placeholder="ör. 0,0257"
            hint="En fazla 4 ondalık. Gereken saat = sipariş miktarı × bu süre."
            error={errors.processTimeHoursPerUnit}
            className="text-right tabular-nums"
          />
          <Input
            id={fieldId('defaultWeeklyHours')}
            label="Varsayılan Haftalık Planlı Saat"
            required
            inputMode="decimal"
            value={draft.defaultWeeklyHours}
            onChange={(event) => update('defaultWeeklyHours', event.target.value)}
            hint="Yeni takvim haftalarında önerilir, ör. 5 gün × 2 vardiya × 8 saat = 80."
            error={errors.defaultWeeklyHours}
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
        </fieldset>
        {!isEdit && (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Makine kaydedilince vardiya takviminde tanımlı her hafta için varsayılan planlı saatle (duruş 0) kayıt açılır;
            makine Kapasite ısı haritasında hemen görünür.
          </p>
        )}
      </form>
    </Modal>
  )
}

import { useId, useMemo, useState, type FormEvent } from 'react'
import { ArrowRight, CalendarPlus, Save, Trash2 } from 'lucide-react'
import { ApiRequestError, errorMessage } from '../../services/apiClient'
import {
  MASTER_LIMITS,
  createShiftEntries,
  deleteShiftEntry,
  previewShiftLoad,
  updateShiftEntry,
  weekRange,
} from '../../services/masterDataService'
import { NOT_CALCULABLE_LABEL, type KpiValue, type MachineMasterRow, type ShiftCalendarRow } from '../../types/erp'
import { formatDate, formatDecimal, formatPercent, parseNumberInput, toNumberInput } from '../../utils/format'
import { CapacityStatusBadge, NotCalculableBadge } from '../status/StatusBadges'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'

type FieldErrors = Record<string, string>

/** Yük % + durum badge'i (spec §4.4); kullanılabilir saat yoksa "Hesaplanamaz" (R18). */
export function LoadValue({ loadPct, status }: Pick<ShiftCalendarRow, 'loadPct' | 'status'>) {
  if (loadPct === 'hesaplanamaz' || status === 'hesaplanamaz') return <NotCalculableBadge />
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className="font-medium tabular-nums">{formatPercent(loadPct)}</span>
      <CapacityStatusBadge status={status} />
    </span>
  )
}

function formatLoad(value: KpiValue): string {
  return value === 'hesaplanamaz' ? NOT_CALCULABLE_LABEL : formatPercent(value)
}

function hoursErrors(plannedText: string, downtimeText: string): { errors: FieldErrors; planned: number | null; downtime: number | null } {
  const errors: FieldErrors = {}
  let planned: number | null = null
  let downtime: number | null = null
  if (!plannedText.trim()) errors.plannedHours = 'Planlı saati girin, ör. 80.'
  else {
    planned = parseNumberInput(plannedText, 2)
    if (planned === null) errors.plannedHours = 'Planlı saat sayı olmalı (en fazla 2 ondalık).'
    else if (planned <= 0 || planned > MASTER_LIMITS.maxWeeklyHours) {
      errors.plannedHours = `Planlı saat 0'dan büyük ve en fazla ${MASTER_LIMITS.maxWeeklyHours} olmalı.`
      planned = null
    }
  }
  if (!downtimeText.trim()) errors.plannedDowntimeHours = 'Planlı duruşu girin; duruş yoksa 0 yazın.'
  else {
    downtime = parseNumberInput(downtimeText, 2)
    if (downtime === null) errors.plannedDowntimeHours = 'Planlı duruş sayı olmalı (en fazla 2 ondalık).'
    else if (planned !== null && downtime > planned) {
      errors.plannedDowntimeHours = 'Planlı duruş, planlı saatten büyük olamaz.'
      downtime = null
    }
  }
  return { errors, planned, downtime }
}

function weekText(week: number, start?: string, end?: string): string {
  return start && end ? `${week}. hafta (${formatDate(start)} – ${formatDate(end)})` : `${week}. hafta`
}

// ---- Düzenleme ----

export interface ShiftEditModalProps {
  row: ShiftCalendarRow
  onClose: () => void
  onSaved: (message: string) => void
}

/**
 * Makine-hafta planlı saat / duruş düzenleme (spec §3.17). Kaydetmeden önce kullanılabilir saat ve
 * yük önizlemesi gösterilir; kayıt sonrası Kapasite ısı haritası ve Pano yeni değerle hesaplanır.
 */
export function ShiftEditModal({ row, onClose, onSaved }: ShiftEditModalProps) {
  const baseId = useId()
  const formId = `${baseId}-form`
  const fieldId = (key: string) => `${baseId}-${key}`
  const [planned, setPlanned] = useState(toNumberInput(row.plannedHours))
  const [downtime, setDowntime] = useState(toNumberInput(row.plannedDowntimeHours))
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [pending, setPending] = useState<'save' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const parsed = useMemo(() => hoursErrors(planned, downtime), [planned, downtime])
  const errors: FieldErrors = { ...(submitted ? parsed.errors : {}), ...serverErrors }
  const preview =
    parsed.planned !== null && parsed.downtime !== null
      ? previewShiftLoad(row.requiredHours, parsed.planned, parsed.downtime)
      : null
  const unchanged = parsed.planned === row.plannedHours && parsed.downtime === row.plannedDowntimeHours
  const busy = pending !== null

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    setSubmitError(null)
    if (parsed.planned === null || parsed.downtime === null) {
      const first = Object.keys(parsed.errors)[0]
      if (first) document.getElementById(fieldId(first))?.focus()
      return
    }
    setPending('save')
    try {
      await updateShiftEntry({
        machineCode: row.machineCode,
        week: row.week,
        plannedHours: parsed.planned,
        plannedDowntimeHours: parsed.downtime,
      })
      onSaved(
        `${row.machineCode} ${row.week}. hafta kaydedildi: kullanılabilir ${formatDecimal(parsed.planned - parsed.downtime)} saat. Kapasite ve Pano güncellendi.`,
      )
    } catch (error) {
      if (error instanceof ApiRequestError && error.fieldErrors) setServerErrors(error.fieldErrors)
      setSubmitError(errorMessage(error))
      setPending(null)
    }
  }

  async function handleDelete() {
    setPending('delete')
    setSubmitError(null)
    try {
      await deleteShiftEntry(row.machineCode, row.week)
      onSaved(`${row.machineCode} ${row.week}. hafta kaydı silindi.`)
    } catch (error) {
      setSubmitError(errorMessage(error))
      setConfirmDelete(false)
      setPending(null)
    }
  }

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={`${row.machineCode} ${row.week}. hafta planlı saatleri`}
      description={`${row.machineName ?? row.machineCode}, ${weekText(row.week, row.weekStart, row.weekEnd)}`}
      footer={
        confirmDelete ? (
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={busy}>
              Vazgeç
            </Button>
            <Button variant="danger" icon={Trash2} loading={pending === 'delete'} loadingText="Siliniyor…" onClick={handleDelete}>
              Kaydı kalıcı olarak sil
            </Button>
          </>
        ) : (
          <>
            {row.orderCount === 0 && (
              <Button variant="ghost" icon={Trash2} onClick={() => setConfirmDelete(true)} disabled={busy} className="text-rose-700 sm:mr-auto dark:text-rose-400">
                Kaydı sil
              </Button>
            )}
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Vazgeç
            </Button>
            <Button type="submit" form={formId} icon={Save} loading={pending === 'save'} loadingText="Kaydediliyor…" disabled={unchanged}>
              Değişiklikleri kaydet
            </Button>
          </>
        )
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        {submitError && (
          <Alert tone="danger" title="Takvim kaydı kaydedilmedi.">
            {submitError}
          </Alert>
        )}
        {confirmDelete && (
          <Alert tone="danger" title={`${row.machineCode} ${row.week}. hafta kaydı silinsin mi?`}>
            Bu makine-haftada planlı sipariş yok. Kayıt silinince hafta bu makine için sipariş girişinde seçilemez.
          </Alert>
        )}
        <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2" disabled={busy}>
          <legend className="sr-only">Planlı saat ve duruş</legend>
          <Input
            id={fieldId('plannedHours')}
            label="Planlı Saat"
            required
            inputMode="decimal"
            value={planned}
            onChange={(event) => {
              setPlanned(event.target.value)
              setServerErrors({})
            }}
            hint="ör. 5 gün × 2 vardiya × 8 saat = 80"
            error={errors.plannedHours}
            className="text-right tabular-nums"
          />
          <Input
            id={fieldId('plannedDowntimeHours')}
            label="Planlı Duruş (saat)"
            required
            inputMode="decimal"
            value={downtime}
            onChange={(event) => {
              setDowntime(event.target.value)
              setServerErrors({})
            }}
            hint="Bakım, tatil vb.; planlı saatten büyük olamaz."
            error={errors.plannedDowntimeHours}
            className="text-right tabular-nums"
          />
        </fieldset>

        <section
          aria-label="Yük önizlemesi"
          aria-live="polite"
          className="rounded-lg border border-slate-200 bg-slate-100/70 p-4 text-sm dark:border-slate-800 dark:bg-slate-800/60"
        >
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Kullanılabilir saat</dt>
              <dd className="mt-0.5 flex items-center gap-1.5 font-semibold tabular-nums">
                {formatDecimal(row.availableHours)}
                <ArrowRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span className="sr-only">yeni değer</span>
                {preview ? formatDecimal(preview.availableHours) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Gereken saat (siparişler)</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{formatDecimal(row.requiredHours)}</dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Yük</dt>
              <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 font-semibold tabular-nums">
                {formatLoad(row.loadPct)}
                <ArrowRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span className="sr-only">yeni değer</span>
                {preview ? <LoadValue loadPct={preview.loadPct} status={preview.status} /> : '—'}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-slate-600 dark:text-slate-400">
            Kullanılabilir saat = planlı saat − planlı duruş; yük = gereken saat ÷ kullanılabilir saat. Kesin değer kayıtta
            sunucuda hesaplanır.
          </p>
        </section>
        {preview?.status === 'asiri_yuk' && row.status !== 'asiri_yuk' && (
          <Alert tone="warning" title="Kayıt bu makine-haftayı aşırı yüke taşır">
            Yük aşırı yük eşiğini aşınca kritik kapasite uyarısı oluşur; bu haftaya girilen yeni siparişler yönetici kararına düşer.
          </Alert>
        )}
      </form>
    </Modal>
  )
}

// ---- Yeni kayıt ----

export interface ShiftCreateModalProps {
  machines: readonly MachineMasterRow[]
  rows: readonly ShiftCalendarRow[]
  onClose: () => void
  onSaved: (message: string) => void
}

const ALL_MACHINES = '__tum__'

/** Yeni hafta / makine-hafta kaydı (spec §3.17). Makine + hafta benzersizdir. */
export function ShiftCreateModal({ machines, rows, onClose, onSaved }: ShiftCreateModalProps) {
  const baseId = useId()
  const formId = `${baseId}-form`
  const fieldId = (key: string) => `${baseId}-${key}`
  const activeMachines = machines.filter((m) => m.active)
  const nextWeek = rows.reduce((max, row) => Math.max(max, row.week), 0) + 1

  const [machineCode, setMachineCode] = useState(ALL_MACHINES)
  const [week, setWeek] = useState(String(nextWeek))
  const [planned, setPlanned] = useState('')
  const [downtime, setDowntime] = useState('0')
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const allMachines = machineCode === ALL_MACHINES
  const selected = machines.find((m) => m.machineCode === machineCode)
  const weekNumber = /^\d+$/.test(week.trim()) ? Number(week.trim()) : null
  const range = weekNumber !== null ? weekRange(weekNumber) : null
  const existingForWeek = weekNumber === null ? [] : rows.filter((row) => row.week === weekNumber)

  const validation = (() => {
    const errors: FieldErrors = {}
    if (weekNumber === null || weekNumber < 1 || weekNumber > MASTER_LIMITS.maxWeek) {
      errors.week = `Hafta 1 ile ${MASTER_LIMITS.maxWeek} arasında bir tam sayı olmalı.`
    } else if (!allMachines && rows.some((row) => row.machineCode === machineCode && row.week === weekNumber)) {
      errors.week = `${machineCode} için ${weekNumber}. hafta zaten tanımlı. Listeden mevcut kaydı düzenleyin.`
    } else if (allMachines && activeMachines.every((m) => existingForWeek.some((row) => row.machineCode === m.machineCode))) {
      errors.week = `${weekNumber}. hafta tüm aktif makineler için zaten tanımlı.`
    }
    if (allMachines && activeMachines.length === 0) errors.machineCode = 'Aktif makine yok. Önce Makineler ekranından bir makine etkinleştirin.'

    // Planlı saat boşsa makinenin varsayılan saati kullanılır.
    const plannedText = planned.trim() || (allMachines ? '' : toNumberInput(selected?.defaultWeeklyHours ?? 80))
    let plannedValue: number | null = null
    let downtimeValue: number | null = null
    if (plannedText) {
      const hours = hoursErrors(plannedText, downtime)
      Object.assign(errors, hours.errors)
      plannedValue = hours.planned
      downtimeValue = hours.downtime
    } else {
      const hours = hoursErrors('168', downtime)
      if (hours.errors.plannedDowntimeHours) errors.plannedDowntimeHours = hours.errors.plannedDowntimeHours
      downtimeValue = hours.downtime
      const tooShort = activeMachines.find((m) => downtimeValue !== null && downtimeValue > m.defaultWeeklyHours)
      if (tooShort) errors.plannedDowntimeHours = `Planlı duruş, ${tooShort.machineCode} varsayılan planlı saatinden (${formatDecimal(tooShort.defaultWeeklyHours)}) büyük olamaz.`
    }
    return { errors, plannedValue, downtimeValue }
  })()

  const errors: FieldErrors = { ...(submitted ? validation.errors : {}), ...serverErrors }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    setSubmitError(null)
    if (Object.keys(validation.errors).length > 0 || weekNumber === null || validation.downtimeValue === null) {
      const first = Object.keys(validation.errors)[0]
      if (first) document.getElementById(fieldId(first))?.focus()
      return
    }
    setPending(true)
    try {
      const result = await createShiftEntries({
        machineCode: allMachines ? null : machineCode,
        week: weekNumber,
        plannedHours: planned.trim() ? validation.plannedValue : allMachines ? null : validation.plannedValue,
        plannedDowntimeHours: validation.downtimeValue,
      })
      const created = result.created.length
      const skipped = result.skippedMachineCodes.length
      onSaved(
        allMachines
          ? `${weekNumber}. hafta ${created > 0 ? `${created} makine için` : 'aktif makineler için'} eklendi.` +
              (skipped > 0 ? ` Zaten tanımlı olan ${result.skippedMachineCodes.join(', ')} atlandı.` : '')
          : `${machineCode} için ${weekNumber}. hafta eklendi.`,
      )
    } catch (error) {
      if (error instanceof ApiRequestError && error.fieldErrors) setServerErrors(error.fieldErrors)
      setSubmitError(errorMessage(error))
      setPending(false)
    }
  }

  return (
    <Modal
      open
      onClose={pending ? () => undefined : onClose}
      title="Takvime hafta ekle"
      description="Tek makine veya tüm aktif makineler için planlı saat ve duruş tanımlayın."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Vazgeç
          </Button>
          <Button type="submit" form={formId} icon={CalendarPlus} loading={pending} loadingText="Ekleniyor…">
            Haftayı ekle
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        {submitError && (
          <Alert tone="danger" title="Hafta eklenmedi.">
            {submitError}
          </Alert>
        )}
        <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2" disabled={pending}>
          <legend className="sr-only">Yeni takvim kaydı</legend>
          <Select
            id={fieldId('machineCode')}
            label="Makine"
            required
            value={machineCode}
            onChange={(event) => {
              setMachineCode(event.target.value)
              setServerErrors({})
            }}
            error={errors.machineCode}
            containerClassName="sm:col-span-2"
          >
            <option value={ALL_MACHINES}>Tüm aktif makineler ({activeMachines.length})</option>
            {machines.map((machine) => (
              <option key={machine.machineCode} value={machine.machineCode}>
                {machine.machineCode} {machine.name}
                {!machine.active ? ' (pasif)' : ''}
              </option>
            ))}
          </Select>
          <Input
            id={fieldId('week')}
            label="Hafta"
            required
            inputMode="numeric"
            value={week}
            onChange={(event) => {
              setWeek(event.target.value)
              setServerErrors({})
            }}
            hint={range ? `${formatDate(range.start)} – ${formatDate(range.end)}` : 'Dönem içi hafta sırası.'}
            error={errors.week}
            className="text-right tabular-nums"
          />
          <Input
            id={fieldId('plannedHours')}
            label="Planlı Saat"
            inputMode="decimal"
            value={planned}
            onChange={(event) => {
              setPlanned(event.target.value)
              setServerErrors({})
            }}
            placeholder={allMachines ? 'Makine varsayılanı' : toNumberInput(selected?.defaultWeeklyHours ?? 80)}
            hint={
              allMachines
                ? 'Boş bırakırsanız her makinenin varsayılan haftalık saati kullanılır.'
                : `Boş bırakırsanız varsayılan ${formatDecimal(selected?.defaultWeeklyHours ?? 80)} saat kullanılır.`
            }
            error={errors.plannedHours}
            className="text-right tabular-nums"
          />
          <Input
            id={fieldId('plannedDowntimeHours')}
            label="Planlı Duruş (saat)"
            required
            inputMode="decimal"
            value={downtime}
            onChange={(event) => {
              setDowntime(event.target.value)
              setServerErrors({})
            }}
            hint="Planlı saatten büyük olamaz."
            error={errors.plannedDowntimeHours}
            className="text-right tabular-nums"
          />
        </fieldset>
        {allMachines && existingForWeek.length > 0 && !errors.week && (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {weekNumber}. hafta {existingForWeek.map((row) => row.machineCode).join(', ')} için zaten tanımlı; bu makineler atlanır.
          </p>
        )}
      </form>
    </Modal>
  )
}

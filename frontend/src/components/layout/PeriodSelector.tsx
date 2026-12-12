import { useId } from 'react'
import { Clock } from 'lucide-react'
import { usePeriod } from '../../context/period-context'
import { formatDateTime } from '../../utils/format'
import { Input } from '../ui/Input'

/** Üst çubuktaki dönem seçici (Başlangıç / Bitiş). */
export function PeriodSelector() {
  const { period, setPeriod } = usePeriod()
  const fromId = useId()
  const toId = useId()

  return (
    <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <legend className="sr-only">Dönem</legend>
      <div className="flex items-center gap-2">
        <label htmlFor={fromId} className="text-sm text-slate-600 dark:text-slate-400">
          Başlangıç
        </label>
        <div className="w-40">
          <Input
            id={fromId}
            type="date"
            size="sm"
            value={period.from}
            max={period.to}
            onChange={(event) => setPeriod({ from: event.target.value, to: period.to })}
            className="tabular-nums"
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={toId} className="text-sm text-slate-600 dark:text-slate-400">
          Bitiş
        </label>
        <div className="w-40">
          <Input
            id={toId}
            type="date"
            size="sm"
            value={period.to}
            min={period.from}
            onChange={(event) => setPeriod({ from: period.from, to: event.target.value })}
            className="tabular-nums"
          />
        </div>
      </div>
    </fieldset>
  )
}

/** Veri yaşı: "Son güncelleme" zamanı (spec §1.1, H7). */
export function DataFreshness() {
  const { dataAsOf } = usePeriod()
  return (
    <p className="flex items-center gap-1.5 text-sm whitespace-nowrap text-slate-600 dark:text-slate-400">
      <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
      Son güncelleme:
      <time dateTime={dataAsOf} className="font-medium text-slate-900 tabular-nums dark:text-slate-100">
        {formatDateTime(dataAsOf)}
      </time>
    </p>
  )
}

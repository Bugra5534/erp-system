import { useId, useState, type KeyboardEvent } from 'react'
import { CalendarDays, ChevronDown, Clock } from 'lucide-react'
import { usePeriod } from '../../context/period-context'
import { cn } from '../../lib/cn'
import { formatDate, formatDateTime } from '../../utils/format'
import { Input } from '../ui/Input'
import { focusRing } from '../ui/styles'

export interface PeriodSelectorProps {
  /** `inline`: üst çubukta etiket solda · `stacked`: mobil panelde iki sütun, etiket üstte. */
  layout?: 'inline' | 'stacked'
}

/** Üst çubuktaki dönem seçici (Başlangıç / Bitiş). */
export function PeriodSelector({ layout = 'inline' }: PeriodSelectorProps) {
  const { period, setPeriod } = usePeriod()
  const fromId = useId()
  const toId = useId()
  const stacked = layout === 'stacked'

  return (
    <fieldset className={cn(stacked ? 'grid grid-cols-2 gap-3' : 'flex flex-wrap items-center gap-x-3 gap-y-2')}>
      <legend className="sr-only">Dönem</legend>
      <div className={cn(stacked ? 'flex min-w-0 flex-col gap-1.5' : 'flex items-center gap-2')}>
        <label htmlFor={fromId} className="text-sm text-slate-600 dark:text-slate-400">
          Başlangıç
        </label>
        <div className={stacked ? 'w-full' : 'w-40'}>
          <Input
            id={fromId}
            type="date"
            size={stacked ? 'md' : 'sm'}
            value={period.from}
            max={period.to}
            onChange={(event) => setPeriod({ from: event.target.value, to: period.to })}
            className="tabular-nums"
          />
        </div>
      </div>
      <div className={cn(stacked ? 'flex min-w-0 flex-col gap-1.5' : 'flex items-center gap-2')}>
        <label htmlFor={toId} className="text-sm text-slate-600 dark:text-slate-400">
          Bitiş
        </label>
        <div className={stacked ? 'w-full' : 'w-40'}>
          <Input
            id={toId}
            type="date"
            size={stacked ? 'md' : 'sm'}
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

/**
 * Telefon (< md): dönem tek satırlık özet butonudur; dokununca Başlangıç / Bitiş alanları ve
 * "Son güncelleme" açılır. Üst çubuğun dikey alanı kapalıyken tek satıra iner.
 */
export function CompactPeriodSelector() {
  const { period } = usePeriod()
  const [open, setOpen] = useState(false)
  const panelId = useId()

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && open) {
      event.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div onKeyDown={handleKeyDown}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'flex min-h-10 w-full items-center gap-2 rounded-md px-1 text-left text-sm transition-colors duration-150 hover:bg-slate-100 motion-reduce:transition-none dark:hover:bg-slate-800',
          focusRing,
        )}
      >
        <CalendarDays className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
        <span className="text-slate-600 dark:text-slate-400">Dönem</span>
        <span className="min-w-0 truncate font-medium text-slate-900 tabular-nums dark:text-slate-100">
          {formatDate(period.from)} – {formatDate(period.to)}
        </span>
        <span className="sr-only">{open ? ', dönem alanlarını gizle' : ', dönemi değiştir'}</span>
        <ChevronDown
          className={cn(
            'ml-auto h-4 w-4 shrink-0 text-slate-500 transition-transform duration-150 motion-reduce:transition-none dark:text-slate-400',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div id={panelId} className="flex flex-col gap-3 pt-2 pb-2">
          <PeriodSelector layout="stacked" />
          <DataFreshness />
        </div>
      )}
    </div>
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

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Info } from 'lucide-react'
import { cn } from '../../lib/cn'
import { scrapLevel } from '../../services/productionService'
import {
  KPI_LABELS,
  KPI_ORDER,
  OEE_COMPONENT_FORMULAS,
  OEE_COMPONENT_LABELS,
  type KpiCard,
  type KpiValue,
  type OeeComponentKey,
} from '../../types/erp'
import { formatDate, formatDateTime, formatKpiValue } from '../../utils/format'
import { NotCalculableBadge, ScrapLevelBadge } from '../status/StatusBadges'
import { Skeleton } from '../ui/Skeleton'
import { focusRing } from '../ui/styles'

const COMPONENT_KEYS: readonly OeeComponentKey[] = ['availability', 'performance', 'quality']

const GRID = 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
const CARD = 'relative flex min-w-0 flex-col rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900'

function KpiNumber({ value, unit, size }: { value: KpiValue; unit: KpiCard['unit']; size: 'lg' | 'sm' }) {
  if (value === 'hesaplanamaz') return <NotCalculableBadge />
  return (
    <span
      className={cn(
        'text-slate-900 tabular-nums dark:text-slate-100',
        size === 'lg' ? 'text-2xl font-semibold' : 'text-sm font-semibold',
      )}
    >
      {formatKpiValue(value, unit)}
    </span>
  )
}

/** Fire oranı tek eşikli KPI'dır (spec §4.2, §6 madde 13): eşik düzeyi badge'le gösterilir. */
function DeviationStatus({ card }: { card: KpiCard }) {
  if (card.key !== 'fire_orani' || card.value === 'hesaplanamaz') return null
  return <ScrapLevelBadge level={scrapLevel(card.value)} />
}

export interface KpiStatCardProps {
  card: KpiCard
  /** Kartın altına eklenen kısa not, ör. "Tesis geneli". */
  note?: ReactNode
}

/**
 * Tek KPI kartı (spec §3.2, §3.11): değer veya "Hesaplanamaz" (R18), formül açıklaması
 * (bilgi düğmesiyle açılan katman; Escape veya dışarı dokunma kapatır, satırdaki diğer kartları
 * uzatmaz), dönem ve son güncelleme. OEE kartında A, P, Q.
 */
export function KpiStatCard({ card, note }: KpiStatCardProps) {
  const [open, setOpen] = useState(false)
  const formulaId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const label = KPI_LABELS[card.key]

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && open) {
      event.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <li className={CARD}>
      <div ref={rootRef} onKeyDown={handleKeyDown} className="flex flex-col">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-medium text-slate-600 dark:text-slate-400">{label}</h3>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={formulaId}
            aria-label={`${label} formülünü ${open ? 'gizle' : 'göster'}`}
            title="Formül"
            onClick={() => setOpen((value) => !value)}
            className={cn(
              '-mt-1 -mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 motion-reduce:transition-none dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100',
              open && 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100',
              focusRing,
            )}
          >
            <Info className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-2 flex min-h-8 flex-wrap items-center gap-2">
          <KpiNumber value={card.value} unit={card.unit} size="lg" />
          <DeviationStatus card={card} />
        </div>

        {card.components && (
          <dl className="mt-3 flex flex-col gap-1 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
            {COMPONENT_KEYS.map((key) => (
              <div key={key} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <dt className="text-slate-600 dark:text-slate-400">{OEE_COMPONENT_LABELS[key]}</dt>
                <dd>
                  <KpiNumber value={card.components?.[key] ?? 'hesaplanamaz'} unit="%" size="sm" />
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div
          id={formulaId}
          role="region"
          aria-label={`${label} formülü`}
          hidden={!open}
          className="absolute inset-x-2 top-12 z-20 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 shadow-md dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <p className="font-medium text-slate-900 dark:text-slate-100">Formül</p>
          <p className="mt-0.5">{card.formula}</p>
          {card.components && (
            <ul className="mt-2 flex flex-col gap-1">
              {COMPONENT_KEYS.map((key) => (
                <li key={key}>
                  <span className="font-medium">{OEE_COMPONENT_LABELS[key]}:</span> {OEE_COMPONENT_FORMULAS[key]}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <dl className="mt-auto flex flex-col gap-0.5 pt-3 text-sm text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap gap-x-1">
          <dt>Dönem:</dt>
          <dd className="text-slate-900 tabular-nums dark:text-slate-100">
            {formatDate(card.period.from)} – {formatDate(card.period.to)}
          </dd>
        </div>
        <div className="flex flex-wrap gap-x-1">
          <dt>Son güncelleme:</dt>
          <dd>
            <time dateTime={card.lastUpdated} className="text-slate-900 tabular-nums dark:text-slate-100">
              {formatDateTime(card.lastUpdated)}
            </time>
          </dd>
        </div>
        {note && <div className="text-slate-600 dark:text-slate-400">{note}</div>}
      </dl>
    </li>
  )
}

export interface KpiCardGridProps {
  /** Yüklenirken undefined: iskelet gösterilir. */
  cards: readonly KpiCard[] | undefined
  /** Grup başlığı (ekran okuyucu), ör. "Dönem KPI kartları". */
  label: string
  /** Kart bazında not, ör. makine filtresinden etkilenmeyen kartlar için. */
  noteFor?: (card: KpiCard) => ReactNode
}

/** 5 KPI kartı, spec sırasıyla (OEE · Kullanım · Fire · Stok Devir Hızı · Zamanında Teslim). */
export function KpiCardGrid({ cards, label, noteFor }: KpiCardGridProps) {
  if (!cards) {
    return (
      <ul className={GRID} aria-label={label} aria-busy="true">
        {KPI_ORDER.map((key) => (
          <li key={key} className={CARD}>
            <p className="text-sm font-medium text-slate-600 dark:text-slate-400">{KPI_LABELS[key]}</p>
            <Skeleton className="mt-3 h-7 w-24" />
            {key === 'oee' && <Skeleton className="mt-3 h-9 w-full" />}
            <Skeleton className="mt-4 h-4 w-40" />
            <Skeleton className="mt-1.5 h-4 w-32" />
          </li>
        ))}
      </ul>
    )
  }
  const ordered = KPI_ORDER.map((key) => cards.find((card) => card.key === key)).filter(
    (card): card is KpiCard => card !== undefined,
  )
  return (
    <ul className={GRID} aria-label={label}>
      {ordered.map((card) => (
        <KpiStatCard key={card.key} card={card} note={noteFor?.(card)} />
      ))}
    </ul>
  )
}

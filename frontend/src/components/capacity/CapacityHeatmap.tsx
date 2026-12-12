import { Minus, TrendingUp } from 'lucide-react'
import { cn } from '../../lib/cn'
import {
  CAPACITY_STATUS_LABELS,
  NOT_CALCULABLE_LABEL,
  type CapacityCell,
  type CapacityStatus,
  type CapacityWeek,
  type MachineOption,
} from '../../types/erp'
import { useThresholds } from '../../hooks/useThresholds'
import { formatDecimal, formatPercent, formatThresholdPct } from '../../utils/format'
import { CAPACITY_STATUS_ICONS } from '../status/capacity-icons'
import { CapacityStatusBadge, PeakMachineBadge } from '../status/StatusBadges'
import { focusRing } from '../ui/styles'

/** spec §4.4: ısı haritası hücreleri badge paletinin dolgu tonlarını kullanır. Aşırı yük kalın çerçeveyle öne çıkar. */
const CELL_TONES: Record<CapacityStatus, string> = {
  normal:
    'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30',
  yuk_uyarisi:
    'bg-amber-100 text-amber-900 ring-1 ring-amber-600/30 dark:bg-amber-500/15 dark:text-amber-200 dark:ring-amber-500/40',
  asiri_yuk:
    'bg-rose-100 text-rose-800 ring-2 ring-rose-500 dark:bg-rose-500/20 dark:text-rose-200 dark:ring-rose-400',
}

const CELL_HOVER: Record<CapacityStatus, string> = {
  normal: 'hover:bg-emerald-100 dark:hover:bg-emerald-500/20',
  yuk_uyarisi: 'hover:bg-amber-200/70 dark:hover:bg-amber-500/25',
  asiri_yuk: 'hover:bg-rose-200/70 dark:hover:bg-rose-500/30',
}

/** `default`: Kapasite ekranı · `compact`: Pano makine paneli (mini ısı haritası, saat satırı gizli). */
export type HeatmapDensity = 'default' | 'compact'

const CELL_BASE =
  'flex w-full flex-col items-center justify-center gap-0.5 rounded-md px-1 text-center tabular-nums ring-inset sm:px-1.5'

const CELL_DENSITY: Record<HeatmapDensity, string> = {
  default: 'min-h-14 py-2',
  compact: 'min-h-10 py-1.5',
}

function shortRange(week: CapacityWeek): string | null {
  if (!week.start || !week.end) return null
  const fmt = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
  return `${fmt(week.start)}–${fmt(week.end)}`
}

export interface CapacityHeatmapProps {
  cells: readonly CapacityCell[]
  machines: readonly MachineOption[]
  weeks: readonly CapacityWeek[]
  peakMachineCode: string | null
  /** Verilirse hücreler buton olur (Planlamacı, Yönetici: o makine-haftanın siparişleri). */
  onSelectCell?: (cell: CapacityCell) => void
  density?: HeatmapDensity
}

/** Makine × hafta yük ısı haritası (spec §3.9): saf Tailwind tablo, hücrede yük % + simge + durum rengi. */
export function CapacityHeatmap({
  cells,
  machines,
  weeks,
  peakMachineCode,
  onSelectCell,
  density = 'default',
}: CapacityHeatmapProps) {
  const compact = density === 'compact'
  const byKey = new Map(cells.map((cell) => [`${cell.machineCode}|${cell.week}`, cell]))

  return (
    <div className="flex flex-col gap-3">
      <div className="relative w-full overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full border-collapse text-sm text-slate-900 dark:text-slate-100">
          <caption className="sr-only">
            Makine × hafta yük ısı haritası. Satırlar makineler, sütunlar haftalar; hücrede yük yüzdesi ve durum.
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 border-b border-slate-200 bg-slate-100 px-3 py-2.5 text-left font-medium whitespace-nowrap text-slate-600 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300"
              >
                Makine
              </th>
              {weeks.map((week) => {
                const range = shortRange(week)
                return (
                  <th
                    key={week.week}
                    scope="col"
                    className={cn(
                      'min-w-16 border-b border-slate-200 bg-slate-100 px-1 py-2 text-center text-xs font-medium whitespace-nowrap text-slate-600 sm:px-1.5 sm:text-sm dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300',
                      compact ? 'sm:min-w-20' : 'sm:min-w-28',
                    )}
                  >
                    <span className="block tabular-nums">{week.week}. hafta</span>
                    {range && !compact && (
                      <span className="hidden text-xs font-normal text-slate-500 tabular-nums sm:block dark:text-slate-400">
                        {range}
                      </span>
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {machines.map((machine) => {
              const isPeak = machine.machineCode === peakMachineCode
              return (
                <tr key={machine.machineCode} className="border-b border-slate-200 last:border-b-0 dark:border-slate-800">
                  <th
                    scope="row"
                    className={cn(
                      'sticky left-0 z-[5] min-w-20 border-r border-slate-200 px-2 py-2 text-left align-middle font-normal sm:min-w-24 sm:px-3 dark:border-slate-800',
                      // Yapışkan sütun kaydırılan hücrelerin üstünde kalır: zemin opak olmalı.
                      isPeak
                        ? 'bg-sky-50 shadow-[inset_3px_0_0_var(--color-sky-500)] dark:bg-sky-950 dark:shadow-[inset_3px_0_0_var(--color-sky-400)]'
                        : 'bg-white dark:bg-slate-900',
                    )}
                  >
                    <span className="block font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {machine.machineCode}
                    </span>
                    {!compact && (
                      <span className="hidden text-xs text-slate-600 sm:block dark:text-slate-400">{machine.name}</span>
                    )}
                    {isPeak && (
                      <>
                        <span className="mt-1 hidden sm:block">
                          <PeakMachineBadge />
                        </span>
                        {/* Telefonda dar sütun: yalnızca simge; metin ekran okuyucuya ve üst karta verilir. */}
                        <span className="mt-1 inline-flex text-sky-700 sm:hidden dark:text-sky-400" title="En Yüklü">
                          <TrendingUp className="h-4 w-4" aria-hidden="true" />
                          <span className="sr-only">En Yüklü</span>
                        </span>
                      </>
                    )}
                  </th>
                  {weeks.map((week) => {
                    const cell = byKey.get(`${machine.machineCode}|${week.week}`)
                    return (
                      <td key={week.week} className={cn('align-middle', compact ? 'p-1' : 'p-1 sm:p-1.5')}>
                        <HeatmapCell cell={cell} onSelect={onSelectCell} density={density} />
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <CapacityLegend />
    </div>
  )
}

interface HeatmapCellProps {
  cell?: CapacityCell
  onSelect?: (cell: CapacityCell) => void
  density: HeatmapDensity
}

function HeatmapCell({ cell, onSelect, density }: HeatmapCellProps) {
  const base = cn(CELL_BASE, CELL_DENSITY[density])
  if (!cell) {
    return (
      <div className={cn(base, 'text-slate-400 dark:text-slate-500')}>
        <span aria-hidden="true">—</span>
        <span className="sr-only">Vardiya takviminde tanımlı değil</span>
      </div>
    )
  }

  if (cell.notComputable) {
    return (
      <div
        className={cn(
          base,
          'bg-slate-100 text-slate-700 ring-1 ring-slate-500/20 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-500/30',
        )}
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
        <span className="text-xs font-medium">{NOT_CALCULABLE_LABEL}</span>
      </div>
    )
  }

  const Icon = CAPACITY_STATUS_ICONS[cell.status]
  const label = CAPACITY_STATUS_LABELS[cell.status]
  const content = (
    <>
      <span className="flex flex-col items-center gap-0.5 sm:flex-row sm:gap-1">
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className={cn('text-sm sm:text-base', cell.status === 'asiri_yuk' ? 'font-bold' : 'font-semibold')}>
          {formatPercent(cell.loadPct)}
        </span>
      </span>
      {density === 'default' && (
        <span className="hidden text-xs opacity-80 sm:block">
          {formatDecimal(cell.requiredHours)} / {formatDecimal(cell.availableHours)} sa
        </span>
      )}
    </>
  )

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={() => onSelect(cell)}
        aria-label={`${cell.machineCode}, ${cell.week}. hafta: yük ${formatPercent(cell.loadPct)}, ${label}. Bu makine-haftanın siparişlerini aç.`}
        title={`${label}: siparişleri göster`}
        className={cn(
          base,
          CELL_TONES[cell.status],
          CELL_HOVER[cell.status],
          'cursor-pointer transition-colors duration-150 motion-reduce:transition-none',
          focusRing,
        )}
      >
        {content}
      </button>
    )
  }

  return (
    <div className={cn(base, CELL_TONES[cell.status])} title={label}>
      {content}
      <span className="sr-only">{label}</span>
    </div>
  )
}

/** Renk tek bilgi taşıyıcısı değildir: simge + metin + eşik aralığı (R13). */
function CapacityLegend() {
  const { capacityWarnPct, capacityCriticalPct } = useThresholds()
  const warn = formatThresholdPct(capacityWarnPct)
  const critical = formatThresholdPct(capacityCriticalPct)
  const items: { status: CapacityStatus; range: string }[] = [
    { status: 'normal', range: `< ${warn}` },
    { status: 'yuk_uyarisi', range: `${warn}–${critical}` },
    { status: 'asiri_yuk', range: `> ${critical}` },
  ]
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-600 dark:text-slate-400" aria-label="Isı haritası açıklaması">
      {items.map((item) => (
        <li key={item.status} className="flex items-center gap-1.5">
          <CapacityStatusBadge status={item.status} />
          <span className="tabular-nums">{item.range}</span>
        </li>
      ))}
    </ul>
  )
}

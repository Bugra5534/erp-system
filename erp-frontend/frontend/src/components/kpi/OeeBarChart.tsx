import { NOT_CALCULABLE_LABEL, type MachineKpiRow } from '../../types/erp'
import { formatPercent } from '../../utils/format'
import { NotCalculableBadge } from '../status/StatusBadges'

const TICKS = [0, 25, 50, 75, 100] as const

/** Eksen etiketlerinin konumu: statik sınıflar (satır içi stil yok). */
const TICK_POSITION: Record<(typeof TICKS)[number], string> = {
  0: 'left-0',
  // Telefonda dar çubuk sütununda %25 ve %75 etiketleri çakışır: yalnızca sm ve üstünde.
  25: 'left-1/4 hidden -translate-x-1/2 sm:block',
  50: 'left-1/2 -translate-x-1/2',
  75: 'left-3/4 hidden -translate-x-1/2 sm:block',
  100: 'right-0',
}

/** Çubuk uzunluğu en fazla %100'de kesilir; etiket gerçek değeri gösterir. */
function barWidth(pct: number): string {
  return `${Math.max(0, Math.min(pct, 100))}%`
}

export interface OeeBarChartProps {
  rows: readonly MachineKpiRow[]
  /** Başlık id'si (figure aria-labelledby). */
  titleId: string
}

/**
 * Makine bazlı OEE çubuk grafiği (spec §3.11): saf SVG + Tailwind, açık/koyu tema.
 * Tek seri → tek renk, lejant yok; her çubukta değer etiketi; makineler kod sırasıyla (sıralamaya
 * göre yeniden boyanmaz). Verisi olmayan makinede çubuk yerine "Hesaplanamaz" badge'i (R18).
 * Değerlerin tablo görünümü sayfadaki makine tablosudur.
 */
export function OeeBarChart({ rows, titleId }: OeeBarChartProps) {
  return (
    <figure aria-labelledby={titleId} className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <ul className="flex flex-col gap-2.5">
        {rows.map((row) => {
          const value = row.oeePct
          const text = value === 'hesaplanamaz' ? NOT_CALCULABLE_LABEL : formatPercent(value)
          return (
            <li
              key={row.machineCode}
              className="grid grid-cols-[4.5rem_minmax(0,1fr)_6.5rem] items-center gap-3 sm:grid-cols-[11rem_minmax(0,1fr)_6.5rem]"
            >
              <span className="min-w-0 text-sm">
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {row.machineCode}
                </span>
                {row.machineName && (
                  <span className="ml-2 hidden truncate text-slate-600 sm:inline dark:text-slate-400">
                    {row.machineName}
                  </span>
                )}
                <span className="sr-only">: OEE {text}</span>
              </span>
              <svg className="block h-6 w-full overflow-visible" aria-hidden="true" focusable="false">
                <rect x="0" y="4" width="100%" height="16" rx="4" className="fill-slate-100 dark:fill-slate-800/70" />
                {TICKS.slice(1, -1).map((tick) => (
                  <line
                    key={tick}
                    x1={`${tick}%`}
                    x2={`${tick}%`}
                    y1="2"
                    y2="22"
                    className="stroke-slate-300 dark:stroke-slate-700"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                  />
                ))}
                {value !== 'hesaplanamaz' && value > 0 && (
                  <rect x="0" y="4" width={barWidth(value)} height="16" rx="4" className="fill-indigo-500 dark:fill-indigo-400">
                    <title>{`${row.machineCode} OEE ${text}`}</title>
                  </rect>
                )}
              </svg>
              <span className="text-right text-sm font-semibold whitespace-nowrap text-slate-900 tabular-nums dark:text-slate-100" aria-hidden="true">
                {value === 'hesaplanamaz' ? <NotCalculableBadge /> : text}
              </span>
            </li>
          )
        })}
      </ul>
      {/* Eksen: çubuk sütunuyla hizalı yüzde etiketleri */}
      <div className="mt-2 grid grid-cols-[4.5rem_minmax(0,1fr)_6.5rem] gap-3 sm:grid-cols-[11rem_minmax(0,1fr)_6.5rem]" aria-hidden="true">
        <span />
        <div className="relative h-4 text-xs text-slate-500 tabular-nums dark:text-slate-400">
          {TICKS.map((tick) => (
            <span key={tick} className={`absolute top-0 ${TICK_POSITION[tick]}`}>
              {formatPercent(tick).replace(',0', '')}
            </span>
          ))}
        </div>
        <span />
      </div>
    </figure>
  )
}

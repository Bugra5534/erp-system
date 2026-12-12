import { CircleCheck, Clock, Info } from 'lucide-react'
import { cn } from '../../lib/cn'
import {
  ORDER_RULE_LABELS,
  ORDER_STATUS_LABELS,
  type OrderEvaluation,
  type OrderMaterialCheck,
  type OrderRuleCode,
  type OrderRuleOutcome,
} from '../../types/erp'
import { formatDecimal, formatPercent } from '../../utils/format'
import { RuleOutcomeBadge } from '../status/StatusBadges'
import { Badge } from '../ui/Badge'
import { Quantity } from '../stock/Quantity'

const RULE_ORDER: readonly OrderRuleCode[] = ['V', 'M', 'C']

const CODE_TONES: Record<OrderRuleOutcome, string> = {
  gecti: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300',
  uyari: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300',
  basarisiz: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300',
  bilinmiyor: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
}

/** Kural kodu kutusu (V / M / C): sonuç rengini taşır, metin kod harfidir. */
export function RuleCode({ rule, outcome }: { rule: OrderRuleCode; outcome: OrderRuleOutcome }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border font-mono text-sm font-semibold',
        CODE_TONES[outcome],
      )}
    >
      {rule}
    </span>
  )
}

export interface OrderEvaluationPanelProps {
  evaluation: OrderEvaluation
  /** `precheck`: kaydetmeden önce (açılış durumu gösterilir) · `current`: kayıtlı siparişin güncel durumu. */
  mode: 'precheck' | 'current'
  /** Ön kontrol yenilenirken soluklaştırılır. */
  stale?: boolean
  /** false: V/M/C satırları başka yerde (ör. bayrak kartları) gösteriliyorsa yalnızca ayrıntı tabloları. */
  showRules?: boolean
  className?: string
}

/** V/M/C kural sonuçları + malzeme ve kapasite ayrıntısı (spec §3.7 sonuç kutusu, §3.8 gerekçe). */
export function OrderEvaluationPanel({ evaluation, mode, stale = false, showRules = true, className }: OrderEvaluationPanelProps) {
  const pending = evaluation.resultingStatus === 'KARAR_BEKLIYOR'
  return (
    <div className={cn('flex flex-col gap-4', stale && 'opacity-60', className)} aria-busy={stale || undefined}>
      {mode === 'precheck' && (
        <div
          className={cn(
            'flex items-start gap-3 rounded-lg border px-4 py-3',
            pending
              ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-100'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-100',
          )}
        >
          {pending ? (
            <Clock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          ) : (
            <CircleCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          )}
          <div className="min-w-0 text-sm">
            <p className="font-semibold">
              Sipariş “{ORDER_STATUS_LABELS[evaluation.resultingStatus]}” olarak açılacak.
            </p>
            <p className="mt-0.5">
              {pending
                ? 'En az bir kural bayrak üretti; sipariş yöneticinin Karar Bekleyenler listesine düşer.'
                : evaluation.complete
                  ? 'V, M ve C kontrollerinin hiçbiri bayrak üretmedi; sipariş otomatik onaylanır.'
                  : 'Bilinen kontroller bayrak üretmedi. Kesin sonuç kayıt sırasında sunucudan gelir.'}
            </p>
          </div>
        </div>
      )}

      {showRules && (
      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {RULE_ORDER.map((rule) => {
          const check = evaluation.checks[rule]
          return (
            <li key={rule} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
              <div className="flex items-center gap-2 sm:w-36 sm:shrink-0">
                <RuleCode rule={rule} outcome={check.outcome} />
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{ORDER_RULE_LABELS[rule]}</span>
              </div>
              <p className="min-w-0 flex-1 text-sm text-slate-700 tabular-nums dark:text-slate-300">{check.summary}</p>
              <div className="sm:shrink-0">
                <RuleOutcomeBadge outcome={check.outcome} />
              </div>
            </li>
          )
        })}
      </ul>
      )}

      {evaluation.materials.length > 0 && <MaterialTable materials={evaluation.materials} />}

      {evaluation.capacity && evaluation.capacity.status !== 'hesaplanamaz' && (
        <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-4 text-sm sm:grid-cols-4 dark:border-slate-800">
          <Stat label="Kullanılabilir" value={`${formatDecimal(evaluation.capacity.availableHours)} saat`} />
          <Stat label={mode === 'precheck' ? 'Mevcut yük' : 'Bu sipariş hariç'} value={loadText(evaluation.capacity.baseLoadPct)} />
          <Stat label="Sipariş yükü" value={`+${formatDecimal(evaluation.capacity.addedHours)} saat`} />
          <Stat label={mode === 'precheck' ? 'Sipariş sonrası' : 'Bu siparişle'} value={loadText(evaluation.capacity.newLoadPct)} strong />
        </dl>
      )}

      {!evaluation.complete && (
        <p className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-400">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Ayrıntılı ön kontrol sunucuda henüz açık değil; “Kayıtta kontrol edilir” işaretli kurallar kayıt sırasında
          uygulanır.
        </p>
      )}
    </div>
  )
}

function loadText(value: number | 'hesaplanamaz'): string {
  return value === 'hesaplanamaz' ? 'Hesaplanamaz' : formatPercent(value)
}

function Stat({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-slate-600 dark:text-slate-400">{label}</dt>
      <dd className={cn('mt-0.5 tabular-nums text-slate-900 dark:text-slate-100', strong ? 'text-base font-semibold' : 'font-medium')}>
        {value}
      </dd>
    </div>
  )
}

function MaterialStatus({ material }: { material: OrderMaterialCheck }) {
  if (material.short) return <Badge tone="rose">Yetersiz</Badge>
  if (material.reachesRop) return <Badge tone="amber">ROP’a iner</Badge>
  return <Badge tone="emerald">Yeterli</Badge>
}

/** Kural M ayrıntısı (spec §3.8 "Gereken Malzeme / Serbest Stok"). */
function MaterialTable({ materials }: { materials: readonly OrderMaterialCheck[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
      <table className="w-full text-sm text-slate-900 dark:text-slate-100">
        <caption className="sr-only">Ürün ağacı malzemeleri: gereken miktar ve serbest stok</caption>
        <thead className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-medium">Malzeme</th>
            <th scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">Gereken</th>
            <th scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">Serbest Stok</th>
            <th scope="col" className="px-3 py-2 text-left font-medium">Durum</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
          {materials.map((m) => (
            <tr key={m.materialCode}>
              <td className="px-3 py-2">
                <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{m.materialCode}</span>{' '}
                <span>{m.materialName}</span>
              </td>
              <td className="px-3 py-2 text-right">
                <Quantity value={m.requiredQty} unit={m.unit} />
              </td>
              <td className="px-3 py-2 text-right">
                <Quantity value={m.freeQty} unit={m.unit} />
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                <MaterialStatus material={m} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

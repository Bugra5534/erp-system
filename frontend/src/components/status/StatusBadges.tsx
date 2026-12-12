// spec §4.4: durum → renk / simge / etiket eşlemesi. Ekranlar renk veya simgeyi
// kendileri seçmez; her zaman bu bileşenleri kullanır.
import {
  BellRing,
  CircleAlert,
  CircleArrowRight,
  CircleCheck,
  CirclePause,
  CircleX,
  Clock,
  Eye,
  Info,
  Layers,
  Package,
  Minus,
  TrendingUp,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { Badge, type BadgeTone } from '../ui/Badge'
import {
  ALERT_LEVEL_LABELS,
  ALERT_TYPE_LABELS,
  ITEM_TYPE_LABELS,
  CAPACITY_STATUS_LABELS,
  NOT_CALCULABLE_LABEL,
  ORDER_FLAG_LABELS,
  ORDER_STATUS_LABELS,
  ROLE_LABELS,
  SCRAP_LEVEL_LABELS,
  STOCK_STATUS_LABELS,
  STOCK_TX_KIND_LABELS,
  type AlertLevel,
  type AlertType,
  type ItemType,
  type CapacityStatus,
  type OrderFlag,
  type OrderRuleOutcome,
  type OrderStatus,
  type Role,
  type ScrapLevel,
  type StockStatus,
  type StockTxKind,
} from '../../types/erp'
import { formatPercent } from '../../utils/format'
import { ALERT_TYPE_ICONS } from './alert-icons'
import { CAPACITY_STATUS_ICONS, SCRAP_LEVEL_ICONS } from './capacity-icons'
import { ORDER_FLAG_META, RULE_OUTCOME_META } from './order-flags'
import { ROLE_ICONS } from './role-icons'
import { STOCK_TX_KIND_ICONS } from './stock-tx-icons'

interface BadgeSpec {
  tone: BadgeTone
  icon: LucideIcon
}

const ORDER_STATUS_BADGES: Record<OrderStatus, BadgeSpec> = {
  KARAR_BEKLIYOR: { tone: 'amber', icon: Clock },
  ONAYLANDI: { tone: 'emerald', icon: CircleCheck },
  BEKLEMEDE: { tone: 'slate', icon: CirclePause },
  IPTAL: { tone: 'rose', icon: CircleX },
  URETIME_VERILDI: { tone: 'sky', icon: CircleArrowRight },
  URETIMDE: { tone: 'sky', icon: CircleArrowRight },
  STOKTA: { tone: 'sky', icon: Info },
  TESLIM_EDILDI: { tone: 'emerald', icon: CircleCheck },
}

const STOCK_STATUS_BADGES: Record<StockStatus, BadgeSpec> = {
  normal: { tone: 'emerald', icon: CircleCheck },
  dusuk_stok: { tone: 'amber', icon: TriangleAlert },
  kritik: { tone: 'rose', icon: CircleAlert },
}

/** Stok hareket türü: giren hareketler sky, çıkanlar slate, düzeltme (ters kayıt) amber. */
const STOCK_TX_KIND_BADGES: Record<StockTxKind, BadgeSpec> = {
  giris: { tone: 'sky', icon: STOCK_TX_KIND_ICONS.giris },
  mamul_girisi: { tone: 'sky', icon: STOCK_TX_KIND_ICONS.mamul_girisi },
  cikis: { tone: 'slate', icon: STOCK_TX_KIND_ICONS.cikis },
  teslim: { tone: 'slate', icon: STOCK_TX_KIND_ICONS.teslim },
  ters_kayit: { tone: 'amber', icon: STOCK_TX_KIND_ICONS.ters_kayit },
}

const CAPACITY_STATUS_BADGES: Record<CapacityStatus, BadgeSpec> = {
  normal: { tone: 'emerald', icon: CAPACITY_STATUS_ICONS.normal },
  yuk_uyarisi: { tone: 'amber', icon: CAPACITY_STATUS_ICONS.yuk_uyarisi },
  asiri_yuk: { tone: 'rose', icon: CAPACITY_STATUS_ICONS.asiri_yuk },
}

const SCRAP_LEVEL_TONES: Record<ScrapLevel, BadgeTone> = {
  normal: 'emerald',
  uyari: 'amber',
  kritik: 'rose',
}

const ALERT_LEVEL_BADGES: Record<AlertLevel, BadgeSpec> = {
  uyari: { tone: 'amber', icon: TriangleAlert },
  kritik: { tone: 'rose', icon: CircleAlert },
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const { tone, icon } = ORDER_STATUS_BADGES[status]
  return (
    <Badge tone={tone} icon={icon}>
      {ORDER_STATUS_LABELS[status]}
    </Badge>
  )
}

export function StockStatusBadge({ status }: { status: StockStatus }) {
  const { tone, icon } = STOCK_STATUS_BADGES[status]
  return (
    <Badge tone={tone} icon={icon}>
      {STOCK_STATUS_LABELS[status]}
    </Badge>
  )
}

export function StockTxKindBadge({ kind }: { kind: StockTxKind }) {
  const { tone, icon } = STOCK_TX_KIND_BADGES[kind]
  return (
    <Badge tone={tone} icon={icon}>
      {STOCK_TX_KIND_LABELS[kind]}
    </Badge>
  )
}

export function CapacityStatusBadge({ status }: { status: CapacityStatus }) {
  const { tone, icon } = CAPACITY_STATUS_BADGES[status]
  return (
    <Badge tone={tone} icon={icon}>
      {CAPACITY_STATUS_LABELS[status]}
    </Badge>
  )
}

export function AlertLevelBadge({ level }: { level: AlertLevel }) {
  const { tone, icon } = ALERT_LEVEL_BADGES[level]
  return (
    <Badge tone={tone} icon={icon}>
      {ALERT_LEVEL_LABELS[level]}
    </Badge>
  )
}

/**
 * Sipariş bayrağı (spec §3.7). `full`: "Malzeme Yetersiz" · `compact`: kural kodu + kısa metin
 * ("M Malzeme"); her iki biçimde açıklama tooltip'te ve ekran okuyucuda verilir.
 */
export function OrderFlagBadge({ flag, variant = 'full' }: { flag: OrderFlag; variant?: 'full' | 'compact' }) {
  const meta = ORDER_FLAG_META[flag]
  return (
    <span title={meta.description} className="inline-flex">
      <Badge tone={meta.tone} icon={meta.icon}>
        {variant === 'compact' && meta.code ? (
          <>
            <span className="font-mono font-semibold" aria-hidden="true">
              {meta.code}
            </span>
            <span aria-hidden="true">{meta.short}</span>
            <span className="sr-only">{ORDER_FLAG_LABELS[flag]}</span>
          </>
        ) : (
          ORDER_FLAG_LABELS[flag]
        )}
        <span className="sr-only">: {meta.description}</span>
      </Badge>
    </span>
  )
}

/** V/M/C kural sonucu: Geçti · Uyarı · Bayrak · Kayıtta kontrol edilir. */
export function RuleOutcomeBadge({ outcome }: { outcome: OrderRuleOutcome }) {
  const meta = RULE_OUTCOME_META[outcome]
  return (
    <Badge tone={meta.tone} icon={meta.icon}>
      {meta.label}
    </Badge>
  )
}

/** Eksik veride KPI değeri yerine gösterilir (R18). */
export function NotCalculableBadge() {
  return (
    <Badge tone="slate" icon={Minus}>
      {NOT_CALCULABLE_LABEL}
    </Badge>
  )
}

export function SeenBadge() {
  return (
    <Badge tone="slate" icon={Eye}>
      Görüldü
    </Badge>
  )
}

export function RoleBadge({ role }: { role: Role }) {
  return (
    <Badge tone="slate" icon={ROLE_ICONS[role]}>
      {ROLE_LABELS[role]}
    </Badge>
  )
}

/** Fire % (spec §4.2): > %5 amber, > %10 rose. Düzey simge + ekran okuyucu metniyle de verilir. */
export function ScrapRateBadge({ pct, level }: { pct: number; level: ScrapLevel }) {
  return (
    <Badge tone={SCRAP_LEVEL_TONES[level]} icon={SCRAP_LEVEL_ICONS[level]} className="tabular-nums">
      {formatPercent(pct)}
      {level !== 'normal' && <span className="sr-only"> ({SCRAP_LEVEL_LABELS[level]})</span>}
    </Badge>
  )
}

/** Fire oranının eşik düzeyi (spec §4.2): Normal · Fire Uyarısı (> %5) · Kritik Fire (> %10). */
export function ScrapLevelBadge({ level }: { level: ScrapLevel }) {
  return (
    <Badge tone={SCRAP_LEVEL_TONES[level]} icon={SCRAP_LEVEL_ICONS[level]}>
      {SCRAP_LEVEL_LABELS[level]}
    </Badge>
  )
}

/** Dönemin en yüklü makinesi (spec §3.9). */
export function PeakMachineBadge() {
  return (
    <Badge tone="sky" icon={TrendingUp}>
      En Yüklü
    </Badge>
  )
}

/** Uyarı türü (spec §3.12): Düşük Stok · Kapasite · Kalite. Önem rengiyle karışmaması için sky tonu. */
export function AlertTypeBadge({ type }: { type: AlertType }) {
  return (
    <Badge tone="sky" icon={ALERT_TYPE_ICONS[type]}>
      {ALERT_TYPE_LABELS[type]}
    </Badge>
  )
}

/** Henüz görülmemiş uyarı. */
export function UnseenBadge() {
  return (
    <Badge tone="sky" icon={BellRing}>
      Yeni
    </Badge>
  )
}

/** Ana veri kaydının durumu: Aktif (emerald) · Pasif (slate). */
export function ActiveBadge({ active }: { active: boolean }) {
  return active ? (
    <Badge tone="emerald" icon={CircleCheck}>
      Aktif
    </Badge>
  ) : (
    <Badge tone="slate" icon={CirclePause}>
      Pasif
    </Badge>
  )
}

/** Kalem türü: Hammadde · Mamul. */
export function ItemTypeBadge({ type }: { type: ItemType }) {
  return (
    <Badge tone="slate" icon={type === 'mamul' ? Package : Layers}>
      {ITEM_TYPE_LABELS[type]}
    </Badge>
  )
}

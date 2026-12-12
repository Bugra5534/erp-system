import { CalendarX, CircleAlert, CircleCheck, CircleHelp, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { OrderFlag, OrderRuleCode, OrderRuleOutcome } from '../../types/erp'
import type { BadgeTone } from '../ui/Badge'

export interface OrderFlagMeta {
  /** Kural kodu: V Termin · M Malzeme · C Kapasite; Kalite İşareti kodsuzdur (Kural Q durum değiştirmez). */
  code: OrderRuleCode | null
  /** Sıkı tablolarda kodun yanındaki kısa metin. */
  short: string
  tone: BadgeTone
  icon: LucideIcon
  /** Tooltip ve ekran okuyucu açıklaması. */
  description: string
}

/** Sipariş bayrakları (spec §3.7, §4.4): renk + simge + metin; açıklama tooltip olarak da verilir. */
export const ORDER_FLAG_META: Record<OrderFlag, OrderFlagMeta> = {
  dueDateRisk: {
    code: 'V',
    short: 'Termin',
    tone: 'rose',
    icon: CalendarX,
    description: 'Teslim tarihi planlı haftanın başlangıcından önce; sipariş zamanında yetişmeyebilir. Yönetici kararı gerekir.',
  },
  materialShort: {
    code: 'M',
    short: 'Malzeme',
    tone: 'rose',
    icon: CircleX,
    description: 'Ürün ağacındaki en az bir malzemenin serbest stoğu gereken miktarı karşılamıyor. Yönetici kararı gerekir.',
  },
  overload: {
    code: 'C',
    short: 'Aşırı Yük',
    tone: 'rose',
    icon: CircleAlert,
    description: 'Makine-hafta yükü aşırı yük eşiğini aşıyor (Eşik Parametreleri). Yönetici kararı gerekir.',
  },
  capacityWarning: {
    code: 'C',
    short: 'Yük Uyarısı',
    tone: 'amber',
    icon: TriangleAlert,
    description: 'Makine-hafta yükü uyarı eşiği ile aşırı yük eşiği arasında. Onayı engellemez.',
  },
  qualityFlag: {
    code: null,
    short: 'Kalite İşareti',
    tone: 'amber',
    icon: TriangleAlert,
    description: 'Siparişin toplam fire oranı %5’i aştı. Sipariş durumu değişmez; yönetici inceler.',
  },
}

export interface RuleOutcomeMeta {
  label: string
  tone: BadgeTone
  icon: LucideIcon
}

/** V/M/C kural sonucu rozetleri. */
export const RULE_OUTCOME_META: Record<OrderRuleOutcome, RuleOutcomeMeta> = {
  gecti: { label: 'Geçti', tone: 'emerald', icon: CircleCheck },
  uyari: { label: 'Uyarı', tone: 'amber', icon: TriangleAlert },
  basarisiz: { label: 'Bayrak', tone: 'rose', icon: CircleAlert },
  bilinmiyor: { label: 'Kayıtta kontrol edilir', tone: 'slate', icon: CircleHelp },
}

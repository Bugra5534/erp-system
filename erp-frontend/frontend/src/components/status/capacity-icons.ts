import { CircleAlert, CircleCheck, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { CapacityStatus, ScrapLevel } from '../../types/erp'

/** Kapasite durumu simgeleri (spec §4.4); badge ve ısı haritası hücresinde aynı simge kullanılır. */
export const CAPACITY_STATUS_ICONS: Record<CapacityStatus, LucideIcon> = {
  normal: CircleCheck,
  yuk_uyarisi: TriangleAlert,
  asiri_yuk: CircleAlert,
}

/** Fire düzeyi simgeleri (spec §4.2, §4.4). */
export const SCRAP_LEVEL_ICONS: Record<ScrapLevel, LucideIcon> = {
  normal: CircleCheck,
  uyari: TriangleAlert,
  kritik: CircleAlert,
}

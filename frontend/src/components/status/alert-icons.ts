import { Gauge, PackageMinus, ShieldAlert, type LucideIcon } from 'lucide-react'
import type { AlertType } from '../../types/erp'

/** Uyarı türü simgeleri (spec §3.12); tür simge + metinle verilir, önem düzeyi ayrı badge'dedir. */
export const ALERT_TYPE_ICONS: Record<AlertType, LucideIcon> = {
  dusuk_stok: PackageMinus,
  kapasite: Gauge,
  kalite: ShieldAlert,
}

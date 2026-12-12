import { ClipboardList, Factory, ShieldCheck, Warehouse, type LucideIcon } from 'lucide-react'
import type { Role } from '../../types/erp'

export const ROLE_ICONS: Record<Role, LucideIcon> = {
  planlamaci: ClipboardList,
  yonetici: ShieldCheck,
  depo_sorumlusu: Warehouse,
  vardiya_amiri: Factory,
}

import { ROLES, type Role } from '../types/erp'

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

export function hasRole(role: Role, allowed: readonly Role[]): boolean {
  return allowed.includes(role)
}

/** Rol grupları; spec §1.3 yetki matrisi ve §2.2 route tablosu. */
export const ALL_ROLES: readonly Role[] = ROLES
export const OFFICE_ROLES: readonly Role[] = ['planlamaci', 'yonetici']
export const STOCK_VIEW_ROLES: readonly Role[] = ['planlamaci', 'yonetici', 'depo_sorumlusu']
export const CAPACITY_VIEW_ROLES: readonly Role[] = ['planlamaci', 'yonetici', 'vardiya_amiri']
export const MANAGER_ONLY: readonly Role[] = ['yonetici']
export const WAREHOUSE_ONLY: readonly Role[] = ['depo_sorumlusu']
export const SHIFT_ONLY: readonly Role[] = ['vardiya_amiri']

/** Pano bölümleri (spec §1.3, §3.2): Planlamacı/Yönetici üç panel, Depo stok, Vardiya Amiri makine. */
export const DASHBOARD_STOCK_ROLES: readonly Role[] = STOCK_VIEW_ROLES
export const DASHBOARD_CAPACITY_ROLES: readonly Role[] = CAPACITY_VIEW_ROLES
export const DASHBOARD_KPI_ROLES: readonly Role[] = OFFICE_ROLES

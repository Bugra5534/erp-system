import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/auth-context'
import type { Role } from '../types/erp'
import { hasRole } from './permissions'

/** Oturum yoksa `/giris`e yönlendirir (oturum düştüğünde de, spec §3.1). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/giris" replace />
  return children
}

/** Rol yetkisizse `/yetkisiz` ekranına yönlendirir (spec §1.3). */
export function RequireRole({ roles, children }: { roles: readonly Role[]; children: ReactNode }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/giris" replace />
  if (!hasRole(user.role, roles)) return <Navigate to="/yetkisiz" replace />
  return children
}

/** Oturum açıkken giriş ekranı yerine panoyu açar. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (user) return <Navigate to="/pano" replace />
  return children
}

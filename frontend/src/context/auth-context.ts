import { createContext, useContext } from 'react'
import type { User } from '../types/erp'

export interface AuthContextValue {
  user: User | null
  /** Başarısız girişte kullanıcıya gösterilecek Türkçe mesajla hata fırlatır. */
  login: (username: string, password: string) => Promise<User>
  logout: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth yalnızca AuthProvider içinde kullanılabilir.')
  return ctx
}

/** Korumalı route'lar içinde oturumlu kullanıcıyı döndürür. */
export function useCurrentUser(): User {
  const { user } = useAuth()
  if (!user) throw new Error('useCurrentUser yalnızca oturum açılmış route içinde kullanılabilir.')
  return user
}

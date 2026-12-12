import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { mockLogin } from '../mocks/auth'
import { isRole } from '../auth/permissions'
import { setSessionActor } from '../services/sessionActor'
import type { User } from '../types/erp'
import { AuthContext } from './auth-context'

const SESSION_KEY = 'erp-session'

function readSession(): User | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<User>
    if (
      typeof data.id === 'string' &&
      typeof data.username === 'string' &&
      typeof data.createdAt === 'string' &&
      isRole(data.role)
    ) {
      return { id: data.id, username: data.username, role: data.role, createdAt: data.createdAt }
    }
  } catch {
    // Bozuk oturum kaydı yok sayılır; kullanıcı yeniden giriş yapar.
  }
  return null
}

/**
 * Oturum ve rol bilgisini sağlar. Oturum sekme kapanana kadar sessionStorage'da
 * tutulur. Sunucu tarafı yetki denetimi ayrıca yapılmalıdır (R9, R17).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(readSession)

  // Mock sunucunun oturumu: denetim kaydı ve yazma işlemleri kullanıcıyı buradan alır (R14).
  useEffect(() => setSessionActor(user), [user])

  const login = useCallback(async (username: string, password: string) => {
    const authenticated = await mockLogin({ username, password })
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(authenticated))
    } catch {
      // Depolama kapalıysa oturum yalnızca bellekte tutulur.
    }
    setUser(authenticated)
    return authenticated
  }, [])

  const logout = useCallback(() => {
    try {
      sessionStorage.removeItem(SESSION_KEY)
    } catch {
      // yok sayılır
    }
    setUser(null)
  }, [])

  const value = useMemo(() => ({ user, login, logout }), [user, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

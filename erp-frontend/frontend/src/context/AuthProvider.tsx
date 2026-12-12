import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { USE_MOCK } from '../config'
import { INVALID_CREDENTIALS_MESSAGE, mockLogin } from '../mocks/auth'
import { isRole } from '../auth/permissions'
import { setSessionActor } from '../services/sessionActor'
import type { Role, User } from '../types/erp'
import { AuthContext } from './auth-context'

const SESSION_KEY = 'erp-session'
const TOKEN_KEY = 'erp-auth-token'

export type SessionUser = User & { token?: string }

function mapApiRole(rawRole: unknown): Role | null {
  const normalized = typeof rawRole === 'string' ? rawRole.trim().toLowerCase() : ''
  if (isRole(normalized)) return normalized
  switch (normalized.toUpperCase()) {
    case 'PLANNER':
      return 'planlamaci'
    case 'MANAGER':
      return 'yonetici'
    case 'CLERK':
      return 'depo_sorumlusu'
    case 'SUPERVISOR':
      return 'vardiya_amiri'
    default:
      return null
  }
}

export function getStoredAuthToken(): string | null {
  try {
    const direct = sessionStorage.getItem(TOKEN_KEY)
    if (direct && direct.trim() !== '') return direct
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { token?: unknown }
    return typeof parsed.token === 'string' && parsed.token.trim() !== '' ? parsed.token : null
  } catch {
    return null
  }
}

function readSession(): SessionUser | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<SessionUser>
    if (
      typeof data.id === 'string' &&
      typeof data.username === 'string' &&
      typeof data.createdAt === 'string' &&
      isRole(data.role)
    ) {
      return {
        id: data.id,
        username: data.username,
        role: data.role,
        createdAt: data.createdAt,
        ...(typeof data.token === 'string' && data.token ? { token: data.token } : {}),
      }
    }
  } catch {
    // Bozuk oturum kaydı yok sayılır; kullanıcı yeniden giriş yapar.
  }
  return null
}

async function apiLogin(username: string, password: string): Promise<SessionUser> {
  const response = await fetch('/api/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ username, password }),
  })

  if (!response.ok) {
    let message = INVALID_CREDENTIALS_MESSAGE
    try {
      const err = (await response.json()) as { message?: string }
      if (response.status !== 401 && typeof err.message === 'string' && err.message.trim() !== '') {
        message = err.message
      }
    } catch {
      // JSON parse edilemezse varsayılan mesaj kullanılır.
    }
    throw new Error(message)
  }

  const payload = (await response.json()) as {
    token?: string
    user?: {
      user_id?: number | string
      id?: number | string
      username?: string
      role_code?: string
      role?: string
      created_at?: string
      createdAt?: string
    }
  }

  const apiUser = payload.user ?? {}
  const mappedRole = mapApiRole(apiUser.role_code ?? apiUser.role)
  if (!mappedRole) {
    throw new Error('Kullanıcı rolü tanınamadı.')
  }

  return {
    id: String(apiUser.user_id ?? apiUser.id ?? apiUser.username ?? username),
    username: String(apiUser.username ?? username),
    role: mappedRole,
    createdAt: String(apiUser.created_at ?? apiUser.createdAt ?? new Date().toISOString()),
    ...(typeof payload.token === 'string' && payload.token ? { token: payload.token } : {}),
  }
}

/**
 * Oturum ve rol bilgisini sağlar. Oturum sekme kapanana kadar sessionStorage'da
 * tutulur. Sunucu tarafı yetki denetimi ayrıca yapılmalıdır (R9, R17).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(readSession)

  // Mock sunucunun oturumu: denetim kaydı ve yazma işlemleri kullanıcıyı buradan alır (R14).
  useEffect(() => setSessionActor(user), [user])

  const login = useCallback(async (username: string, password: string) => {
    const authenticated: SessionUser = USE_MOCK
      ? await mockLogin({ username, password })
      : await apiLogin(username, password)

    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(authenticated))
      if (authenticated.token) {
        sessionStorage.setItem(TOKEN_KEY, authenticated.token)
      } else {
        sessionStorage.removeItem(TOKEN_KEY)
      }
    } catch {
      // Depolama kapalıysa oturum yalnızca bellekte tutulur.
    }
    setUser(authenticated)
    return authenticated
  }, [])

  const logout = useCallback(() => {
    const token = getStoredAuthToken()
    if (!USE_MOCK && token) {
      void fetch('/api/logout', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      }).catch(() => {})
    }
    try {
      sessionStorage.removeItem(SESSION_KEY)
      sessionStorage.removeItem(TOKEN_KEY)
    } catch {
      // yok sayılır
    }
    setUser(null)
  }, [])

  const value = useMemo(() => ({ user, login, logout }), [user, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

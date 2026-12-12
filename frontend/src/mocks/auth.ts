// Arka uç kimlik doğrulama uç noktası tanımlanana kadar (spec §6 madde 2)
// kullanılan mock. Takma adlı test hesapları; kişisel veri yok (Ö2 §4.2).
import type { LoginRequest, Role, User } from '../types/erp'

export interface DemoAccount {
  role: Role
  username: string
  password: string
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { role: 'planlamaci', username: 'planlamaci01', password: 'prototip' },
  { role: 'yonetici', username: 'yonetici01', password: 'prototip' },
  { role: 'depo_sorumlusu', username: 'depo01', password: 'prototip' },
  { role: 'vardiya_amiri', username: 'vardiya01', password: 'prototip' },
]

export const INVALID_CREDENTIALS_MESSAGE =
  'Kullanıcı adı veya parola hatalı. Bilgilerinizi kontrol edip yeniden deneyin.'

const MOCK_LATENCY_MS = 400

export async function mockLogin({ username, password }: LoginRequest): Promise<User> {
  await new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS))

  const normalized = username.trim().toLowerCase()
  const index = DEMO_ACCOUNTS.findIndex(
    (account) => account.username === normalized && account.password === password,
  )
  if (index === -1) throw new Error(INVALID_CREDENTIALS_MESSAGE)

  const account = DEMO_ACCOUNTS[index]
  return {
    id: `u${index + 1}`,
    username: account.username,
    role: account.role,
    createdAt: '2026-11-29T09:00:00+03:00',
  }
}

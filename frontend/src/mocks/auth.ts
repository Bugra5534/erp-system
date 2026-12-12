// Arka uç kimlik doğrulama uç noktası tanımlanana kadar (spec §6 madde 2)
// kullanılan mock. Takma adlı test hesapları; kişisel veri yok (Ö2 §4.2).
import { MOCK_PASSWORD, mockDb } from '../data/mockDb'
import { applyLogin } from '../services/mockUserBackend'
import type { LoginRequest, Role, User } from '../types/erp'

export interface DemoAccount {
  role: Role
  username: string
  password: string
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { role: 'planlamaci', username: 'planlamaci01', password: MOCK_PASSWORD },
  { role: 'yonetici', username: 'yonetici01', password: MOCK_PASSWORD },
  { role: 'depo_sorumlusu', username: 'depo01', password: MOCK_PASSWORD },
  { role: 'vardiya_amiri', username: 'vardiya01', password: MOCK_PASSWORD },
]

export const INVALID_CREDENTIALS_MESSAGE =
  'Kullanıcı adı veya parola hatalı. Bilgilerinizi kontrol edip yeniden deneyin.'

export const INACTIVE_ACCOUNT_MESSAGE =
  'Bu hesap pasife alınmış. Yeniden etkinleştirilmesi için yöneticinize başvurun.'

const MOCK_LATENCY_MS = 400

/**
 * Kullanıcı Yönetimi'ndeki hesaplarla (mock depo) giriş: parola özeti ve hesap durumu denetlenir,
 * başarılı girişte "Son Giriş" zamanı yazılır.
 */
export async function mockLogin({ username, password }: LoginRequest): Promise<User> {
  await new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS))
  const normalized = username.trim().toLowerCase()
  if (!normalized || !password) throw new Error(INVALID_CREDENTIALS_MESSAGE)

  const result = mockDb.get().users.some((user) => user.username === normalized)
    ? mockDb.update((draft) => applyLogin(draft, normalized, password, new Date().toISOString()))
    : null
  if (result === 'pasif') throw new Error(INACTIVE_ACCOUNT_MESSAGE)
  if (!result) throw new Error(INVALID_CREDENTIALS_MESSAGE)
  return { id: result.id, username: result.username, role: result.role, createdAt: result.createdAt }
}

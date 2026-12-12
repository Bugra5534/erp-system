// Mock sunucunun "oturum" bilgisi: gerçek arka uç işlemi yapan kullanıcıyı oturumdan alır.
// Mock modunda AuthProvider oturum değiştikçe buraya yazar; denetim kaydı (R14) ve yazma
// işlemlerinde kullanıcı alanı buradan okunur. Gerçek API modunda kullanılmaz.
import type { Role, User } from '../types/erp'

export interface SessionActor {
  username: string
  role: Role
}

let actor: SessionActor | null = null

export function setSessionActor(user: Pick<User, 'username' | 'role'> | null): void {
  actor = user ? { username: user.username, role: user.role } : null
}

export function getSessionActor(): SessionActor | null {
  return actor
}

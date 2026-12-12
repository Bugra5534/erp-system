// Kullanıcı uç noktalarının mock sunucu davranışı (spec §3.19, VITE_USE_MOCK=true).
// Parola istemciye hiç dönmez; mock depoda yalnızca tuzlanmış özet tutulur (R17). Özet işlevi
// kriptografik değildir — yalnızca prototip davranışını taklit eder; gerçek sunucu bcrypt/argon2 kullanır.
// Fonksiyonlar mockDb.update() içinde çağrılır; hata fırlatılırsa hiçbir değişiklik kaydedilmez.
import type { MockDbState } from '../data/mockDb'
import { ROLES, ROLE_LABELS, type ManagedUser, type Role, type UserCreateInput, type UserUpdateInput } from '../types/erp'
import { ApiRequestError } from './apiClient'

export interface MockUserRecord extends ManagedUser {
  passwordDigest: string
}

export const USER_LIMITS = {
  username: /^[a-z][a-z0-9._-]{2,31}$/,
  fullNameMax: 80,
  passwordMin: 8,
  passwordMax: 64,
} as const

/** Mock tuzlanmış özet (FNV-1a, tuz = kullanıcı adı). Gerçek sistemde sunucuda güçlü özet kullanılır. */
export function digestPassword(username: string, password: string): string {
  const input = `atolye:${username}:${password}`
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `mock$${hash.toString(16).padStart(8, '0')}`
}

export function toManagedUser(record: MockUserRecord): ManagedUser {
  // Özet alanı istemciye dönmez.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { passwordDigest, ...user } = record
  return { ...user }
}

type FieldErrors = Record<string, string>

function fail(errors: FieldErrors, message?: string): never {
  throw new ApiRequestError(422, message ?? Object.values(errors)[0] ?? 'Girilen bilgilerde hata var.', errors)
}

export function passwordError(password: string): string | undefined {
  if (!password) return 'Parolayı girin.'
  if (password.length < USER_LIMITS.passwordMin) return `Parola en az ${USER_LIMITS.passwordMin} karakter olmalı.`
  if (password.length > USER_LIMITS.passwordMax) return `Parola en fazla ${USER_LIMITS.passwordMax} karakter olabilir.`
  if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(password) || !/\d/.test(password)) return 'Parola en az bir harf ve bir rakam içermeli.'
  return undefined
}

function validateCommon(errors: FieldErrors, input: { fullName: string; role: Role }): void {
  const fullName = input.fullName.trim()
  if (!fullName) errors.fullName = 'Ad soyad veya görev adını girin.'
  else if (fullName.length > USER_LIMITS.fullNameMax) errors.fullName = `En fazla ${USER_LIMITS.fullNameMax} karakter girin.`
  if (!ROLES.includes(input.role)) errors.role = 'Dört rolden birini seçin.'
}

function activeManagers(state: Readonly<MockDbState>): MockUserRecord[] {
  return state.users.filter((user) => user.role === 'yonetici' && user.status === 'aktif')
}

/** `POST /api/users` */
export function applyCreateUser(state: MockDbState, input: UserCreateInput, at: string, actor: string): ManagedUser {
  const errors: FieldErrors = {}
  const username = input.username.trim().toLowerCase()
  if (!username) errors.username = 'Kullanıcı adını girin, ör. planlamaci03.'
  else if (!USER_LIMITS.username.test(username)) {
    errors.username = 'Kullanıcı adı harfle başlamalı, 3–32 karakter olmalı; küçük harf, rakam, ".", "-" ve "_" kullanın.'
  } else if (state.users.some((user) => user.username === username)) {
    errors.username = `${username} kullanıcı adı kullanılıyor. Benzersiz bir ad girin.`
  }
  validateCommon(errors, input)
  const pwd = passwordError(input.password)
  if (pwd) errors.password = pwd
  if (Object.keys(errors).length > 0) fail(errors)

  state.seq.user += 1
  const record: MockUserRecord = {
    id: `u${state.seq.user}`,
    username,
    fullName: input.fullName.trim(),
    role: input.role,
    status: 'aktif',
    createdAt: at,
    updatedAt: at,
    updatedBy: actor,
    passwordDigest: digestPassword(username, input.password),
  }
  state.users.push(record)
  return toManagedUser(record)
}

function findUser(state: MockDbState, id: string): MockUserRecord {
  const user = state.users.find((candidate) => candidate.id === id)
  if (!user) throw new ApiRequestError(404, 'Kullanıcı bulunamadı. Listeyi yenileyip yeniden deneyin.')
  return user
}

export interface UserChange {
  user: ManagedUser
  /** Değişen alanların okunur özeti, ör. "Rol: Planlamacı → Yönetici". */
  changes: string[]
}

/**
 * `PATCH /api/users/{id}`. Kurallar [Karar]: son aktif Yönetici pasife alınamaz veya rolü değiştirilemez
 * (sistem yönetimsiz kalmasın); kullanıcı kendi hesabını pasife alamaz.
 */
export function applyUpdateUser(state: MockDbState, id: string, input: UserUpdateInput, at: string, actor: string): UserChange {
  const user = findUser(state, id)
  const errors: FieldErrors = {}
  validateCommon(errors, input)
  if (input.status !== 'aktif' && input.status !== 'pasif') errors.status = 'Durumu seçin.'

  const losesManager = user.role === 'yonetici' && user.status === 'aktif' && (input.role !== 'yonetici' || input.status === 'pasif')
  if (losesManager && activeManagers(state).length <= 1) {
    const message = 'Sistemde en az bir aktif Yönetici kalmalı. Önce başka bir kullanıcıyı Yönetici yapın.'
    if (input.status === 'pasif') errors.status = message
    else errors.role = message
  }
  if (user.username === actor && input.status === 'pasif') {
    errors.status = 'Kendi hesabınızı pasife alamazsınız. Başka bir yönetici bu işlemi yapabilir.'
  }
  if (Object.keys(errors).length > 0) fail(errors)

  const changes: string[] = []
  const fullName = input.fullName.trim()
  if (fullName !== user.fullName) changes.push(`Ad: ${user.fullName} → ${fullName}`)
  if (input.role !== user.role) changes.push(`Rol: ${ROLE_LABELS[user.role]} → ${ROLE_LABELS[input.role]}`)
  if (input.status !== user.status) changes.push(`Durum: ${user.status === 'aktif' ? 'Aktif' : 'Pasif'} → ${input.status === 'aktif' ? 'Aktif' : 'Pasif'}`)
  if (changes.length === 0) fail({}, 'Değişiklik yok. Kaydetmek için en az bir alanı değiştirin.')

  user.fullName = fullName
  user.role = input.role
  user.status = input.status
  user.updatedAt = at
  user.updatedBy = actor
  return { user: toManagedUser(user), changes }
}

/** `POST /api/users/{id}/reset-password` */
export function applyResetPassword(state: MockDbState, id: string, password: string, at: string, actor: string): ManagedUser {
  const user = findUser(state, id)
  const pwd = passwordError(password)
  if (pwd) fail({ password: pwd })
  if (digestPassword(user.username, password) === user.passwordDigest) {
    fail({ password: 'Yeni parola mevcut paroladan farklı olmalı.' })
  }
  user.passwordDigest = digestPassword(user.username, password)
  user.updatedAt = at
  user.updatedBy = actor
  return toManagedUser(user)
}

/** Mock giriş: kullanıcı adı + parola özeti + aktiflik. Başarılıysa son giriş zamanı yazılır. */
export function applyLogin(state: MockDbState, username: string, password: string, at: string): ManagedUser | 'pasif' | null {
  const user = state.users.find((candidate) => candidate.username === username)
  if (!user || user.passwordDigest !== digestPassword(user.username, password)) return null
  if (user.status !== 'aktif') return 'pasif'
  user.lastLoginAt = at
  return toManagedUser(user)
}

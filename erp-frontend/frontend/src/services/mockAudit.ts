// Denetim kaydı (R14) mock sunucu davranışı. Kayıtlar yalnızca eklenir; düzenleme veya silme yoktur.
// Yazma işlemleri mockDb.update(mutator, audit) ile aynı atomik adımda kayıt düşer: işlem başarısız
// olursa denetim kaydı da yazılmaz (spec §4.6 I2).
import type { MockDbState } from '../data/mockDb'
import type { AuditEntry, Role } from '../types/erp'
import { getSessionActor } from './sessionActor'

/** Denetim kaydı taslağı: kullanıcı ve rol verilmezse oturumdan, zaman verilmezse şimdiden alınır. */
export type AuditDraft = Omit<AuditEntry, 'id' | 'at' | 'user' | 'role'> & {
  at?: string
  user?: string
  role?: Role
}

const SYSTEM_USER = 'sistem'

function roleOf(state: Readonly<MockDbState>, username: string): Role | undefined {
  return state.users.find((user) => user.username === username)?.role
}

export function appendAudit(state: MockDbState, draft: AuditDraft): AuditEntry {
  const session = getSessionActor()
  const user = draft.user ?? session?.username ?? SYSTEM_USER
  const role = draft.role ?? (session && session.username === user ? session.role : roleOf(state, user))
  state.seq.audit += 1
  const entry: AuditEntry = {
    ...draft,
    id: `DK-${String(state.seq.audit).padStart(5, '0')}`,
    at: draft.at ?? new Date().toISOString(),
    user,
    ...(role && { role }),
  }
  state.auditLogs.push(entry)
  return entry
}

import { useId, useState, type FormEvent } from 'react'
import { Copy, Eye, EyeOff, KeyRound, Save, Sparkles, UserPlus } from 'lucide-react'
import {
  USER_LIMITS,
  createUser,
  generateTemporaryPassword,
  passwordError,
  resetUserPassword,
  updateUser,
} from '../../services/adminService'
import { ApiRequestError, errorMessage } from '../../services/apiClient'
import {
  ROLES,
  ROLE_LABELS,
  USER_STATUS_LABELS,
  type ManagedUser,
  type Role,
  type UserStatus,
} from '../../types/erp'
import { ROLE_ICONS } from '../status/role-icons'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { SegmentedControl } from '../ui/SegmentedControl'
import { Textarea } from '../ui/Textarea'

type FieldErrors = Record<string, string>

const ROLE_HINTS: Record<Role, string> = {
  planlamaci: 'Pano, stok, sipariş, kapasite, KPI, ana veri, CSV içe aktarma.',
  yonetici: 'Planlamacı yetkileri + onay kararı, eşikler, kullanıcılar, denetim kaydı.',
  depo_sorumlusu: 'Stok girişi/çıkışı, mamul girişi, teslim; yalnızca stok uyarıları.',
  vardiya_amiri: 'Üretim kaydı, kapasite ve makine paneli.',
}

// ---- Parola alanı (oluşturma ve sıfırlama) ----

function PasswordField({
  id,
  value,
  onChange,
  error,
  label,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  error?: string
  label: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Input
          id={id}
          label={label}
          required
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          hint={`En az ${USER_LIMITS.passwordMin} karakter; en az bir harf ve bir rakam.`}
          error={error}
          className="pr-11 font-mono"
        />
        <Button
          variant="ghost"
          size="icon"
          icon={visible ? EyeOff : Eye}
          aria-label={visible ? 'Parolayı gizle' : 'Parolayı göster'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
          className="absolute top-[1.625rem] right-0.5"
        />
      </div>
      <div>
        <Button
          variant="secondary"
          size="sm"
          icon={Sparkles}
          onClick={() => {
            onChange(generateTemporaryPassword())
            setVisible(true)
          }}
        >
          Geçici parola oluştur
        </Button>
      </div>
    </div>
  )
}

// ---- Kullanıcı oluştur / düzenle ----

export interface UserFormModalProps {
  /** Verilmezse yeni kullanıcı oluşturulur. */
  user?: ManagedUser
  users: readonly ManagedUser[]
  currentUsername: string
  onClose: () => void
  onSaved: (message: string) => void
}

/** Yeni Kullanıcı ve Düzenle (spec §3.19). Son aktif Yönetici ve kendi hesabı pasife alınamaz. */
export function UserFormModal({ user, users, currentUsername, onClose, onSaved }: UserFormModalProps) {
  const formId = useId()
  const editing = Boolean(user)
  const [username, setUsername] = useState(user?.username ?? '')
  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [role, setRole] = useState<Role>(user?.role ?? 'planlamaci')
  const [status, setStatus] = useState<UserStatus>(user?.status ?? 'aktif')
  const [password, setPassword] = useState('')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const activeManagers = users.filter((u) => u.role === 'yonetici' && u.status === 'aktif')
  const isLastManager = Boolean(user && user.role === 'yonetici' && user.status === 'aktif' && activeManagers.length <= 1)
  const isSelf = user?.username === currentUsername
  const statusLocked = isLastManager || isSelf
  const lockReason = isLastManager
    ? 'Sistemdeki tek aktif Yönetici; pasife alınamaz ve rolü değiştirilemez. Önce başka bir kullanıcıyı Yönetici yapın.'
    : isSelf
      ? 'Kendi hesabınızı pasife alamazsınız.'
      : undefined

  const fieldId = (key: string) => `${formId}-${key}`

  function validate(): FieldErrors {
    const next: FieldErrors = {}
    if (!editing) {
      const name = username.trim().toLowerCase()
      if (!name) next.username = 'Kullanıcı adını girin, ör. planlamaci03.'
      else if (!USER_LIMITS.username.test(name)) {
        next.username = 'Harfle başlamalı, 3–32 karakter; küçük harf, rakam, ".", "-" ve "_" kullanın.'
      } else if (users.some((u) => u.username === name)) next.username = `${name} kullanıcı adı kullanılıyor.`
      const pwd = passwordError(password)
      if (pwd) next.password = pwd
    }
    if (!fullName.trim()) next.fullName = 'Ad soyad veya görev adını girin.'
    else if (fullName.trim().length > USER_LIMITS.fullNameMax) next.fullName = `En fazla ${USER_LIMITS.fullNameMax} karakter girin.`
    if (isLastManager && role !== 'yonetici') next.role = lockReason ?? ''
    if (statusLocked && status === 'pasif') next.status = lockReason ?? ''
    return next
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const next = validate()
    setErrors(next)
    setFormError(null)
    const first = Object.keys(next)[0]
    if (first) {
      document.getElementById(fieldId(first))?.focus()
      return
    }
    setSaving(true)
    try {
      if (user) {
        const saved = await updateUser(user.id, { fullName, role, status }, reason)
        onSaved(`${saved.username} güncellendi.`)
      } else {
        const saved = await createUser({ username, fullName, role, password })
        onSaved(`${saved.username} oluşturuldu (${ROLE_LABELS[saved.role]}). Geçici parolayı kullanıcıya güvenli bir kanaldan iletin.`)
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.fieldErrors) setErrors(err.fieldErrors)
      setFormError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={() => (saving ? undefined : onClose())}
      title={user ? `Kullanıcıyı düzenle: ${user.username}` : 'Yeni kullanıcı'}
      description={
        user
          ? 'Ad, rol ve durum değişiklikleri denetim kaydına yazılır. Parola bu formda değişmez; "Parolayı sıfırla" aksiyonunu kullanın.'
          : 'Prototipte takma adlı test hesapları kullanılır; kişisel veri girmeyin.'
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Vazgeç
          </Button>
          <Button
            type="submit"
            form={formId}
            icon={user ? Save : UserPlus}
            loading={saving}
            loadingText="Kaydediliyor…"
          >
            {user ? 'Değişiklikleri kaydet' : 'Kullanıcıyı oluştur'}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        {formError && (
          <Alert tone="danger" title="Kullanıcı kaydedilmedi.">
            {formError}
          </Alert>
        )}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input
            id={fieldId('username')}
            label="Kullanıcı adı"
            required={!editing}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            readOnly={editing}
            autoComplete="off"
            hint={editing ? 'Kullanıcı adı oluşturulduktan sonra değiştirilemez.' : 'Benzersiz; ör. planlamaci03.'}
            error={errors.username}
            className="font-mono"
          />
          <Input
            id={fieldId('fullName')}
            label="Ad soyad / görev adı"
            required
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            hint="Ör. Planlama Sorumlusu C"
            error={errors.fullName}
            maxLength={USER_LIMITS.fullNameMax}
          />
        </div>

        <SegmentedControl<Role>
          id={fieldId('role')}
          label="Rol"
          required
          value={role}
          onChange={(value) => setRole(value)}
          options={ROLES.map((value) => ({ value, label: ROLE_LABELS[value], icon: ROLE_ICONS[value] }))}
          optionsClassName="grid grid-cols-1 sm:grid-cols-2"
          error={errors.role}
        />
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400">{ROLE_HINTS[role]}</p>
        {isLastManager && !errors.role && (
          <p className="-mt-2 text-sm text-amber-800 dark:text-amber-300">{lockReason}</p>
        )}

        {editing && (
          <SegmentedControl<UserStatus>
            id={fieldId('status')}
            label="Durum"
            value={status}
            onChange={(value) => setStatus(value)}
            options={(['aktif', 'pasif'] as const).map((value) => ({ value, label: USER_STATUS_LABELS[value] }))}
            error={errors.status}
          />
        )}
        {editing && statusLocked && !errors.status && !isLastManager && (
          <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400">{lockReason}</p>
        )}
        {editing && status === 'pasif' && user?.status === 'aktif' && !errors.status && (
          <Alert tone="warning" title="Pasif kullanıcı giriş yapamaz.">
            Geçmiş kayıtları (stok işlemi, karar, üretim kaydı) korunur ve denetim kaydında görünmeye devam eder.
          </Alert>
        )}

        {!editing && (
          <PasswordField id={fieldId('password')} label="Geçici parola" value={password} onChange={setPassword} error={errors.password} />
        )}

        {editing && (
          <Textarea
            label="Değişiklik gerekçesi"
            hint="İsteğe bağlı; denetim kaydında görünür."
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            maxLength={240}
          />
        )}
      </form>
    </Modal>
  )
}

// ---- Parola sıfırlama ----

export interface PasswordResetModalProps {
  user: ManagedUser
  onClose: () => void
  onDone: (message: string) => void
}

/** Parolayı sıfırla: yeni parola yalnızca bu diyalogda bir kez gösterilir (R17). */
export function PasswordResetModal({ user, onClose, onDone }: PasswordResetModalProps) {
  const formId = useId()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [copied, setCopied] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const message = passwordError(password)
    setError(message)
    setFormError(null)
    if (message) {
      document.getElementById(`${formId}-password`)?.focus()
      return
    }
    setSaving(true)
    try {
      await resetUserPassword(user.id, password)
      setDone(true)
    } catch (err) {
      if (err instanceof ApiRequestError && err.fieldErrors?.password) setError(err.fieldErrors.password)
      setFormError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(password)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const close = () => (done ? onDone(`${user.username} parolası sıfırlandı.`) : onClose())

  return (
    <Modal
      open
      onClose={() => (saving ? undefined : close())}
      title={`Parolayı sıfırla: ${user.username}`}
      description="Kullanıcı bir sonraki girişte yeni parolayı kullanır. İşlem denetim kaydına yazılır; parola kaydedilmez, yalnızca özeti saklanır."
      footer={
        done ? (
          <Button onClick={close}>Tamam</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Vazgeç
            </Button>
            <Button type="submit" form={formId} icon={KeyRound} loading={saving} loadingText="Sıfırlanıyor…">
              Parolayı sıfırla
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="flex flex-col gap-3">
          <Alert tone="success" title="Parola sıfırlandı.">
            Yeni parolayı kullanıcıya güvenli bir kanaldan iletin. Bu diyalog kapandıktan sonra parola yeniden gösterilmez.
          </Alert>
          <div className="flex flex-col gap-2 rounded-md border border-slate-200 bg-slate-100/70 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-800/60">
            <code className="font-mono text-base break-all text-slate-900 dark:text-slate-100">{password}</code>
            <Button variant="secondary" size="sm" icon={Copy} onClick={copy}>
              {copied ? 'Kopyalandı' : 'Panoya kopyala'}
            </Button>
          </div>
        </div>
      ) : (
        <form id={formId} noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          {formError && (
            <Alert tone="danger" title="Parola sıfırlanmadı.">
              {formError}
            </Alert>
          )}
          <PasswordField
            id={`${formId}-password`}
            label="Yeni parola"
            value={password}
            onChange={(value) => {
              setPassword(value)
              setError(undefined)
            }}
            error={error}
          />
        </form>
      )}
    </Modal>
  )
}

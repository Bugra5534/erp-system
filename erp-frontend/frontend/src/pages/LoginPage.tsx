import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { CircleAlert } from 'lucide-react'
import { APP_FULL_NAME, APP_NAME, DEMO_LOGIN_ENABLED } from '../config'
import { useAuth } from '../context/auth-context'
import { usePageTitle } from '../hooks/usePageTitle'
import { DEMO_ACCOUNTS, type DemoAccount } from '../mocks/auth'
import { ROLE_LABELS, type Role } from '../types/erp'
import { ROLE_ICONS } from '../components/status/role-icons'
import { PrototypeNotice } from '../components/layout/PrototypeNotice'
import { ThemeToggle } from '../components/layout/ThemeToggle'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'

interface FieldErrors {
  username?: string
  password?: string
}

/** Hangi buton giriş isteğini başlattı: form veya bir demo rolü. */
type PendingSource = 'form' | Role | null

/** Giriş ekranı (spec §3.1). Halka açık kayıt ekranı yoktur; hesapları yönetici açar. */
export function LoginPage() {
  usePageTitle('Giriş')
  const { login } = useAuth()
  const navigate = useNavigate()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingSource>(null)

  async function attemptLogin(user: string, pass: string, source: Exclude<PendingSource, null>) {
    setFormError(null)
    setPending(source)
    try {
      await login(user, pass)
      navigate('/pano', { replace: true })
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'Giriş tamamlanamadı. Bağlantınızı kontrol edip yeniden deneyin.',
      )
      setPending(null)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const errors: FieldErrors = {}
    if (!username.trim()) errors.username = 'Kullanıcı adı boş olamaz.'
    if (!password) errors.password = 'Parola boş olamaz.'
    setFieldErrors(errors)
    if (errors.username || errors.password) return
    void attemptLogin(username, password, 'form')
  }

  function handleDemoLogin(account: DemoAccount) {
    setUsername(account.username)
    setPassword(account.password)
    setFieldErrors({})
    void attemptLogin(account.username, account.password, account.role)
  }

  const busy = pending !== null

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="flex h-14 items-center justify-between px-4 md:px-6">
        <span className="text-base font-semibold" title={APP_FULL_NAME}>
          {APP_NAME}
        </span>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold">Giriş yap</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Size verilen hesapla oturum açın. Ekranlar rolünüze göre açılır.
          </p>

          <form
            noValidate
            onSubmit={handleSubmit}
            className="mt-6 flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300"
              >
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}
            <Input
              label="Kullanıcı adı"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              error={fieldErrors.username}
              disabled={busy}
            />
            <Input
              label="Parola"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={fieldErrors.password}
              disabled={busy}
            />
            <Button
              type="submit"
              className="w-full"
              loading={pending === 'form'}
              loadingText="Giriş yapılıyor…"
              disabled={busy}
            >
              Giriş Yap
            </Button>
          </form>

          {DEMO_LOGIN_ENABLED && (
            <section aria-labelledby="demo-hesaplar" className="mt-6">
              <h2 id="demo-hesaplar" className="text-sm font-medium">
                Prototip test hesapları
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Takma adlı test hesabını doldurup tek tıkla giriş yapar.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {DEMO_ACCOUNTS.map((account) => (
                  <Button
                    key={account.role}
                    variant="secondary"
                    icon={ROLE_ICONS[account.role]}
                    loading={pending === account.role}
                    loadingText="Giriş yapılıyor…"
                    disabled={busy}
                    onClick={() => handleDemoLogin(account)}
                    className="justify-start"
                  >
                    {ROLE_LABELS[account.role]}
                  </Button>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>

      <PrototypeNotice />
    </div>
  )
}

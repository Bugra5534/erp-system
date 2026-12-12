import { Link } from 'react-router-dom'
import { LayoutDashboard, ShieldAlert } from 'lucide-react'
import { useCurrentUser } from '../context/auth-context'
import { usePageTitle } from '../hooks/usePageTitle'
import { ROLE_LABELS } from '../types/erp'
import { EmptyState } from '../components/ui/EmptyState'
import { buttonClasses } from '../components/ui/styles'

/** Doğrudan URL ile yetkisiz route'a girildiğinde gösterilir (spec §1.3). */
export function UnauthorizedPage() {
  usePageTitle('Yetkisiz Erişim')
  const user = useCurrentUser()

  return (
    <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <EmptyState
        icon={ShieldAlert}
        title="Bu sayfaya erişim yetkiniz yok"
        description={`${ROLE_LABELS[user.role]} rolü bu ekranı açamaz. Erişim gerekiyorsa yöneticinizden rol değişikliği isteyin.`}
        action={
          <Link to="/pano" className={buttonClasses({ variant: 'primary' })}>
            <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
            Panoya dön
          </Link>
        }
      />
    </section>
  )
}

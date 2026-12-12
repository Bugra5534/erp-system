import { Link, useNavigate } from 'react-router-dom'
import { LogOut, Menu } from 'lucide-react'
import { APP_FULL_NAME, APP_NAME } from '../../config'
import { useAuth, useCurrentUser } from '../../context/auth-context'
import { RoleBadge } from '../status/StatusBadges'
import { Button } from '../ui/Button'
import { focusRing } from '../ui/styles'
import { CompactPeriodSelector, DataFreshness, PeriodSelector } from './PeriodSelector'
import { ThemeToggle } from './ThemeToggle'

export interface TopbarProps {
  onOpenMenu: () => void
  menuOpen: boolean
  menuId: string
}

/**
 * Üst çubuk (spec §2.1): uygulama adı, dönem seçici, son güncelleme, tema,
 * kullanıcı + rol, Çıkış. xl altı ekranlarda dönem satırı ikinci sıraya iner; telefonda (< md)
 * bu satır tek satırlık açılır dönem özetine dönüşür.
 */
export function Topbar({ onOpenMenu, menuOpen, menuId }: TopbarProps) {
  const user = useCurrentUser()
  const { logout } = useAuth()
  const navigate = useNavigate()

  function handleLogout() {
    logout()
    navigate('/giris', { replace: true })
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex h-14 items-center gap-2 px-4 md:px-6 lg:px-8">
        <Button
          variant="ghost"
          size="icon"
          icon={Menu}
          aria-label="Menüyü aç"
          aria-expanded={menuOpen}
          aria-controls={menuId}
          onClick={onOpenMenu}
          className="-ml-2 lg:hidden"
        />
        <Link
          to="/pano"
          title={APP_FULL_NAME}
          className={`truncate rounded-md text-base font-semibold text-slate-900 dark:text-slate-100 ${focusRing}`}
        >
          {APP_NAME}
        </Link>

        <div className="ml-6 hidden items-center gap-5 xl:flex">
          <PeriodSelector />
          <DataFreshness />
        </div>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <ThemeToggle />
          <div className="ml-1 hidden min-w-0 items-center gap-2 border-l border-slate-200 pl-3 sm:flex dark:border-slate-800">
            <span className="max-w-40 truncate text-sm font-medium text-slate-900 dark:text-slate-100">
              {user.username}
            </span>
            <RoleBadge role={user.role} />
          </div>
          <Button variant="ghost" icon={LogOut} onClick={handleLogout} className="px-2.5 md:px-3">
            <span className="sr-only md:not-sr-only">Çıkış</span>
          </Button>
        </div>
      </div>

      <div className="border-t border-slate-200 px-3 py-1 md:hidden dark:border-slate-800">
        <CompactPeriodSelector />
      </div>

      <div className="hidden flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-200 px-6 py-2 md:flex lg:px-8 xl:hidden dark:border-slate-800">
        <PeriodSelector />
        <DataFreshness />
      </div>
    </header>
  )
}

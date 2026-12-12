import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { APP_NAME } from '../../config'
import { useCurrentUser } from '../../context/auth-context'
import { cn } from '../../lib/cn'
import { RoleBadge } from '../status/StatusBadges'
import { Button } from '../ui/Button'
import { Drawer } from '../ui/Drawer'
import { PrototypeNotice } from './PrototypeNotice'
import { SidebarNav } from './SidebarNav'
import { Topbar } from './Topbar'

const COLLAPSED_KEY = 'erp-sidebar-collapsed'
const DESKTOP_QUERY = '(min-width: 1024px)'
const MOBILE_NAV_ID = 'mobil-menu'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'true'
  } catch {
    return false
  }
}

/**
 * Uygulama iskeleti (spec §2.1, §2.3):
 * - lg+: daraltılabilir sabit sidebar (w-64 / w-16)
 * - md tablet ve telefon: hamburger ile açılan çekmece
 * - sticky üst çubuk, kaydırılabilir içerik, sabit prototip şeridi
 */
export function AppShell() {
  const user = useCurrentUser()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(readCollapsed)

  // Ekran masaüstü genişliğine çıkarsa açık çekmeceyi kapat (kaydırma kilidi kalmasın).
  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY)
    function handleChange(event: MediaQueryListEvent) {
      if (event.matches) setDrawerOpen(false)
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  function toggleCollapsed() {
    const next = !collapsed
    setCollapsed(next)
    try {
      localStorage.setItem(COLLAPSED_KEY, String(next))
    } catch {
      // yok sayılır
    }
  }

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 lg:flex dark:bg-slate-950 dark:text-slate-100">
      <a
        href="#ana-icerik"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-slate-900 focus:ring-2 focus:ring-indigo-500 dark:focus:bg-slate-900 dark:focus:text-slate-100"
      >
        İçeriğe geç
      </a>

      <aside
        aria-label="Yan menü"
        className={cn(
          'hidden border-r border-slate-200 bg-white transition-[width] duration-150 motion-reduce:transition-none lg:sticky lg:top-0 lg:flex lg:h-dvh lg:shrink-0 lg:flex-col dark:border-slate-800 dark:bg-slate-900',
          collapsed ? 'lg:w-16' : 'lg:w-64',
        )}
      >
        <div className="scrollbar-subtle flex-1 overflow-x-hidden overflow-y-auto px-2 py-4">
          <SidebarNav collapsed={collapsed} />
        </div>
        <div className="border-t border-slate-200 p-2 dark:border-slate-800">
          <Button
            variant="ghost"
            icon={collapsed ? PanelLeftOpen : PanelLeftClose}
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Menüyü genişlet' : undefined}
            title={collapsed ? 'Menüyü genişlet' : undefined}
            className={cn('w-full', collapsed ? 'justify-center px-0' : 'justify-start px-3')}
          >
            {!collapsed && 'Menüyü daralt'}
          </Button>
        </div>
      </aside>

      <Drawer
        id={MOBILE_NAV_ID}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={APP_NAME}
        className="lg:hidden"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium">{user.username}</span>
            <RoleBadge role={user.role} />
          </div>
        }
      >
        <div className="px-2 py-4">
          <SidebarNav collapsed={false} onNavigate={() => setDrawerOpen(false)} />
        </div>
      </Drawer>

      <div className="flex min-h-dvh min-w-0 flex-1 flex-col overflow-x-clip">
        <Topbar
          onOpenMenu={() => setDrawerOpen(true)}
          menuOpen={drawerOpen}
          menuId={MOBILE_NAV_ID}
        />
        <main
          id="ana-icerik"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-6 pb-8 focus:outline-none md:px-6 md:pt-8 lg:px-8"
        >
          <Outlet />
        </main>
        <PrototypeNotice />
      </div>
    </div>
  )
}

import { useId } from 'react'
import { NavLink } from 'react-router-dom'
import { useCurrentUser } from '../../context/auth-context'
import { cn } from '../../lib/cn'
import { NAV_GROUPS, navRoutesFor, type AppRoute } from '../../navigation/routes'
import { focusRing } from '../ui/styles'

export interface SidebarNavProps {
  /** Masaüstü dar ray: yalnızca simgeler. */
  collapsed: boolean
  /** Çekmecede bir öğeye tıklanınca çekmeceyi kapatmak için. */
  onNavigate?: () => void
}

/** Yalnızca aktif rolün yetkili olduğu menü öğelerini listeler (spec §2.2, R9). */
export function SidebarNav({ collapsed, onNavigate }: SidebarNavProps) {
  const user = useCurrentUser()
  const routes = navRoutesFor(user.role)
  const topLevel = routes.filter((route) => !route.group)
  const sections = NAV_GROUPS.map((group) => ({
    ...group,
    items: routes.filter((route) => route.group === group.key),
  })).filter((section) => section.items.length > 0)

  return (
    <nav aria-label="Ana menü" className="flex flex-col gap-4">
      <ul className="flex flex-col gap-0.5">
        {topLevel.map((route) => (
          <NavItem key={route.path} route={route} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
      </ul>
      {sections.map((section) => (
        <NavSection
          key={section.key}
          label={section.label}
          items={section.items}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      ))}
    </nav>
  )
}

function NavSection({
  label,
  items,
  collapsed,
  onNavigate,
}: {
  label: string
  items: AppRoute[]
  collapsed: boolean
  onNavigate?: () => void
}) {
  const headingId = useId()
  return (
    <div className={cn(collapsed && 'border-t border-slate-200 pt-4 dark:border-slate-800')}>
      <p
        id={headingId}
        className={cn(
          'mb-1 px-3 text-xs font-medium text-slate-500 dark:text-slate-400',
          collapsed && 'sr-only',
        )}
      >
        {label}
      </p>
      <ul aria-labelledby={headingId} className="flex flex-col gap-0.5">
        {items.map((route) => (
          <NavItem key={route.path} route={route} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
      </ul>
    </div>
  )
}

function NavItem({
  route,
  collapsed,
  onNavigate,
}: {
  route: AppRoute
  collapsed: boolean
  onNavigate?: () => void
}) {
  const Icon = route.icon
  return (
    <li>
      <NavLink
        to={route.path}
        end
        onClick={onNavigate}
        title={collapsed ? route.title : undefined}
        className={({ isActive }) =>
          cn(
            'flex min-h-10 items-center gap-3 rounded-md text-sm font-medium transition-colors duration-150 motion-reduce:transition-none',
            focusRing,
            collapsed ? 'justify-center px-0' : 'px-3',
            isActive
              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300'
              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
          )
        }
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className={cn('truncate', collapsed && 'sr-only')}>{route.title}</span>
      </NavLink>
    </li>
  )
}

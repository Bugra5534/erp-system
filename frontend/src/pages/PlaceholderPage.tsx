import type { ReactNode } from 'react'
import { usePageTitle } from '../hooks/usePageTitle'
import type { AppRoute } from '../navigation/routes'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'

export interface PlaceholderPageProps {
  route: AppRoute
  /** Başlıkla yer tutucu arasına eklenecek içerik (ör. sipariş no). */
  children?: ReactNode
}

/** Modül ekranı yazılana kadar route'un başlık ve açıklamasını gösterir. */
export function PlaceholderPage({ route, children }: PlaceholderPageProps) {
  usePageTitle(route.title)
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={route.title} description={route.description} />
      {children}
      <section className="rounded-lg border border-dashed border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
        <EmptyState
          icon={route.icon}
          title="Bu ekranın içeriği sonraki adımda eklenecek"
          description={
            <>
              Ekran tanımı: <span className="font-mono text-xs">docs/erp-spec.md {route.specRef}</span>
            </>
          }
        />
      </section>
    </div>
  )
}

import { useParams } from 'react-router-dom'
import type { AppRoute } from '../navigation/routes'
import { PlaceholderPage } from './PlaceholderPage'

export function OrderDetailPage({ route }: { route: AppRoute }) {
  const { id = '' } = useParams()
  return (
    <PlaceholderPage route={route}>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Sipariş No:{' '}
        <span className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">{id}</span>
      </p>
    </PlaceholderPage>
  )
}

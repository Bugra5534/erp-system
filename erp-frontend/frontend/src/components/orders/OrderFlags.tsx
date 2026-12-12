import { Link } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { orderDetailPath } from '../../navigation/routes'
import { activeFlags } from '../../services/orderRules'
import type { Order } from '../../types/erp'
import { OrderFlagBadge } from '../status/StatusBadges'
import { focusRing } from '../ui/styles'

/** Siparişte açık bayraklar (V → M → C → Kalite); yoksa "Bayrak yok". */
export function OrderFlagList({
  flags,
  variant = 'compact',
  className,
}: {
  flags: Order['flags']
  variant?: 'full' | 'compact'
  className?: string
}) {
  const list = activeFlags(flags)
  if (list.length === 0) {
    return <span className="text-sm text-slate-500 dark:text-slate-400">Bayrak yok</span>
  }
  return (
    <span className={cn('flex flex-wrap gap-1', className)}>
      {list.map((flag) => (
        <OrderFlagBadge key={flag} flag={flag} variant={variant} />
      ))}
    </span>
  )
}

/** Sipariş numarası → Sipariş Detayı bağlantısı (font-mono). */
export function OrderLink({ orderId, className }: { orderId: string; className?: string }) {
  return (
    <Link
      to={orderDetailPath(orderId)}
      className={cn(
        'inline-flex min-h-8 items-center rounded-md font-mono text-xs font-semibold whitespace-nowrap text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300',
        focusRing,
        className,
      )}
    >
      {orderId}
    </Link>
  )
}

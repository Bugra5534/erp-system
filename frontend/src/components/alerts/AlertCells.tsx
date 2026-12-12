import { Link } from 'react-router-dom'
import { BookOpenText } from 'lucide-react'
import { cn } from '../../lib/cn'
import { canAccessPath, orderDetailPath, stockLedgerPath } from '../../navigation/routes'
import type { Alert, Role } from '../../types/erp'
import { formatDateTime, formatQuantityWithUnit, formatRop } from '../../utils/format'
import { focusRing } from '../ui/styles'

// Uyarı Listesi'nde tablo ve mobil kartın paylaştığı hücre içerikleri.

const linkClass = cn(
  'rounded-sm font-medium text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300',
  focusRing,
)

function capacityPath(machineCode: string, week?: number): string {
  const params = new URLSearchParams({ makine: machineCode })
  if (week !== undefined) params.set('hafta', String(week))
  return `/kapasite?${params.toString()}`
}

/**
 * İlgili kayda git (spec §3.12): kalem → Stok Bakiyeleri (+ İşlem Defteri), makine-hafta → Kapasite,
 * sipariş → Sipariş Detayı. Rolün açamadığı ekrana bağlantı verilmez; kod düz metin gösterilir.
 */
export function AlertReference({ alert, role }: { alert: Alert; role: Role }) {
  const canStock = canAccessPath(role, '/stok')
  const canLedger = canAccessPath(role, '/stok/islemler')
  const canCapacity = canAccessPath(role, '/kapasite')
  const canOrders = canAccessPath(role, '/siparisler')
  const parts = []

  if (alert.itemCode) {
    const code = <span className="font-mono text-xs">{alert.itemCode}</span>
    parts.push(
      <span key="item" className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {canStock ? (
          <Link
            to={`/stok?q=${encodeURIComponent(alert.itemCode)}`}
            className={linkClass}
            title="Stok bakiyesini aç"
          >
            {code}
            {alert.itemName && <span className="ml-1.5 text-sm">{alert.itemName}</span>}
          </Link>
        ) : (
          <span>
            {code}
            {alert.itemName && <span className="ml-1.5">{alert.itemName}</span>}
          </span>
        )}
        {canLedger && (
          <Link
            to={stockLedgerPath(alert.itemCode)}
            className={cn('inline-flex items-center gap-1 text-xs', linkClass)}
          >
            <BookOpenText className="h-3.5 w-3.5" aria-hidden="true" />
            İşlem defteri
            <span className="sr-only"> ({alert.itemCode})</span>
          </Link>
        )}
      </span>,
    )
  }

  if (alert.orderId) {
    const label = <span className="font-mono text-xs">{alert.orderId}</span>
    parts.push(
      <span key="order">
        {canOrders ? (
          <Link to={orderDetailPath(alert.orderId)} className={linkClass} title="Sipariş detayını aç">
            {label}
          </Link>
        ) : (
          label
        )}
      </span>,
    )
  }

  if (alert.machineCode) {
    const text = (
      <>
        <span className="font-mono text-xs">{alert.machineCode}</span>
        {alert.week !== undefined && <span className="ml-1 text-sm tabular-nums">{alert.week}. hafta</span>}
        {alert.week === undefined && alert.machineName && <span className="ml-1 text-sm">{alert.machineName}</span>}
      </>
    )
    parts.push(
      <span key="machine">
        {canCapacity ? (
          <Link to={capacityPath(alert.machineCode, alert.week)} className={linkClass} title="Makine-hafta yükünü aç">
            {text}
          </Link>
        ) : (
          text
        )}
      </span>,
    )
  }

  if (parts.length === 0) return <span className="text-slate-500 dark:text-slate-400">—</span>
  return <span className="flex flex-col gap-1">{parts}</span>
}

/** Düşük stok uyarısının oluştuğu andaki bakiye / ROP / önerilen miktar (v_open_alerts). */
export function AlertRaiseDetail({ alert }: { alert: Alert }) {
  if (alert.balanceAtRaise === undefined && alert.ropAtRaise === undefined && alert.suggestedQty === undefined) {
    return null
  }
  const unit = alert.unit ?? ''
  return (
    <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-600 tabular-nums dark:text-slate-400">
      {alert.balanceAtRaise !== undefined && (
        <div className="flex gap-1">
          <dt>Oluştuğunda bakiye:</dt>
          <dd className="font-medium text-slate-800 dark:text-slate-200">{formatQuantityWithUnit(alert.balanceAtRaise, unit)}</dd>
        </div>
      )}
      {alert.ropAtRaise !== undefined && (
        <div className="flex gap-1">
          <dt>ROP:</dt>
          <dd className="font-medium text-slate-800 dark:text-slate-200">
            {formatRop(alert.ropAtRaise)} {unit}
          </dd>
        </div>
      )}
      {alert.suggestedQty !== undefined && (
        <div className="flex gap-1">
          <dt>Önerilen sipariş:</dt>
          <dd className="font-medium text-slate-800 dark:text-slate-200">{formatQuantityWithUnit(alert.suggestedQty, unit)}</dd>
        </div>
      )}
    </dl>
  )
}

/** Görüldü bilgisi: gören kullanıcı + zaman. */
export function AlertSeenInfo({ alert }: { alert: Alert }) {
  if (!alert.seen) return <span className="text-sm text-slate-600 dark:text-slate-400">Henüz görülmedi</span>
  return (
    <span className="flex flex-col text-sm">
      <span>{alert.seenBy ?? 'Bilinmeyen kullanıcı'}</span>
      {alert.seenAt && (
        <time dateTime={alert.seenAt} className="text-xs text-slate-600 tabular-nums dark:text-slate-400">
          {formatDateTime(alert.seenAt)}
        </time>
      )}
    </span>
  )
}

export function AlertTime({ iso }: { iso: string }) {
  if (!iso) return <span className="text-slate-500 dark:text-slate-400">—</span>
  return (
    <time dateTime={iso} className="whitespace-nowrap tabular-nums">
      {formatDateTime(iso)}
    </time>
  )
}

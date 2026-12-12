import type { ReactNode, Ref } from 'react'
import { STOCK_TX_KIND_LABELS, type StockTxResult } from '../../types/erp'
import { formatQuantityWithUnit } from '../../utils/format'
import { AlertLevelBadge, StockStatusBadge } from '../status/StatusBadges'
import { Alert } from '../ui/Alert'

export interface StockTxResultAlertProps {
  result: StockTxResult
  actions?: ReactNode
  ref?: Ref<HTMLDivElement>
}

/** Kayıt sonrası: yeni bakiye ve oluştuysa uyarı badge'i (spec §3.4, R3). */
export function StockTxResultAlert({ result, actions, ref }: StockTxResultAlertProps) {
  const { tx, alert, alertChange } = result
  return (
    <Alert
      ref={ref}
      tone={alert ? 'warning' : 'success'}
      title={`${STOCK_TX_KIND_LABELS[tx.kind]} kaydedildi.`}
      actions={actions}
    >
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap items-center gap-2">
          <span>
            <span className="font-mono text-xs">{tx.itemCode}</span> yeni bakiye:{' '}
            <span className="font-semibold tabular-nums">{formatQuantityWithUnit(result.newBalance, result.unit)}</span>
          </span>
          <StockStatusBadge status={result.status} />
        </p>
        {alert && (
          <p className="flex flex-wrap items-center gap-2">
            <AlertLevelBadge level={alert.level} />
            <span>
              {alertChange === 'escalated' ? 'Açık düşük stok uyarısı kritik düzeye yükseltildi: ' : 'Düşük stok uyarısı oluşturuldu: '}
              {alert.message}
            </span>
          </p>
        )}
      </div>
    </Alert>
  )
}

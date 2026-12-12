import { useId, useState, type FormEvent } from 'react'
import { ArrowRight, CircleCheck, CirclePause, CircleX, type LucideIcon } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { ApiRequestError, errorMessage } from '../../services/apiClient'
import { decideOrder } from '../../services/orderService'
import {
  DECISION_RESULT_STATUS,
  type OfferedDecision,
  type Order,
  type OrderRow,
} from '../../types/erp'
import { formatQuantityWithUnit } from '../../utils/format'
import { OrderStatusBadge } from '../status/StatusBadges'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { Textarea } from '../ui/Textarea'
import type { ButtonVariant } from '../ui/styles'

interface DecisionCopy {
  title: (id: string) => string
  consequence: string
  submit: string
  pending: string
  icon: LucideIcon
  variant: ButtonVariant
  reasonRequired: boolean
  reasonHint: string
}

const COPY: Record<OfferedDecision, DecisionCopy> = {
  onayla: {
    title: (id) => `${id} siparişini onayla`,
    consequence:
      'Sipariş “Onaylandı” durumuna geçer ve tetiklenen bayraklarıyla birlikte kayda alınır. Planlamacı siparişi üretime verebilir.',
    submit: 'Siparişi onayla',
    pending: 'Onaylanıyor…',
    icon: CircleCheck,
    variant: 'primary',
    reasonRequired: false,
    reasonHint: 'Opsiyonel. Örn. “Fazla mesaiyle karşılanacak.” Durum geçiş kaydında görünür.',
  },
  beklet: {
    title: (id) => `${id} siparişini beklet`,
    consequence:
      'Sipariş “Beklemede” durumuna geçer ve kapasite tüketmez. Stok veya kapasite değişip malzeme (M) ve kapasite (C) yeniden sağlanınca sistem siparişi tekrar karar listesine alır; otomatik onay yoktur.',
    submit: 'Siparişi beklet',
    pending: 'Bekletiliyor…',
    icon: CirclePause,
    variant: 'secondary',
    reasonRequired: true,
    reasonHint: 'Zorunlu. Örn. “Profil stoğu gelene kadar bekletildi.”',
  },
  reddet: {
    title: (id) => `${id} siparişini iptal et`,
    consequence:
      'Sipariş “İptal” durumuna geçer, kapasiteden düşer ve yeniden açılamaz. Gerekirse yeni sipariş girilmelidir.',
    submit: 'Siparişi iptal et',
    pending: 'İptal ediliyor…',
    icon: CircleX,
    variant: 'danger',
    reasonRequired: true,
    reasonHint: 'Zorunlu. Örn. “Müşteri siparişi geri çekti.”',
  },
}

export interface OrderDecisionModalProps {
  order: Pick<OrderRow, 'id' | 'apiId' | 'status' | 'productCode' | 'productName' | 'qty' | 'unit'>
  decision: OfferedDecision
  onClose: () => void
  onDecided: (order: Order, decision: OfferedDecision) => void
}

/**
 * Yönetici kararı onay diyaloğu (spec §3.8). Beklet ve İptal Et'te gerekçe zorunlu, Onayla'da opsiyonel.
 * Koşullu olarak bağlanır (`{target && <OrderDecisionModal … />}`): her açılışta form temiz başlar.
 */
export function OrderDecisionModal({ order, decision, onClose, onDecided }: OrderDecisionModalProps) {
  const user = useCurrentUser()
  const copy = COPY[decision]
  const reasonId = useId()
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | undefined>()
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (copy.reasonRequired && !reason.trim()) {
      setReasonError(decision === 'beklet' ? 'Bekletme gerekçesini yazın.' : 'İptal gerekçesini yazın.')
      document.getElementById(reasonId)?.focus()
      return
    }
    setPending(true)
    setSubmitError(null)
    try {
      const updated = await decideOrder({ orderId: order.id, decision, reason: reason.trim() }, user.username, order.apiId)
      onDecided(updated, decision)
    } catch (error) {
      if (error instanceof ApiRequestError && error.fieldErrors?.reason) {
        setReasonError(error.fieldErrors.reason)
        document.getElementById(reasonId)?.focus()
      } else {
        setSubmitError(errorMessage(error))
      }
      setPending(false)
    }
  }

  const formId = `${reasonId}-form`
  const Icon = copy.icon

  return (
    <Modal
      open
      onClose={pending ? () => undefined : onClose}
      title={copy.title(order.id)}
      description="Karar destek ekranıdır; son karar yöneticiye aittir."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Vazgeç
          </Button>
          <Button type="submit" form={formId} variant={copy.variant} icon={Icon} loading={pending} loadingText={copy.pending}>
            {copy.submit}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        {submitError && (
          <Alert tone="danger" title="Karar kaydedilmedi.">
            {submitError}
          </Alert>
        )}
        <dl className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-4 text-sm sm:grid-cols-2 dark:border-slate-800">
          <div>
            <dt className="text-slate-600 dark:text-slate-400">Ürün</dt>
            <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
              <span className="font-mono text-xs">{order.productCode}</span> {order.productName}
            </dd>
          </div>
          <div>
            <dt className="text-slate-600 dark:text-slate-400">Miktar</dt>
            <dd className="mt-0.5 font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {formatQuantityWithUnit(order.qty, order.unit)}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-600 dark:text-slate-400">Durum değişikliği</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2">
              <OrderStatusBadge status={order.status} />
              <ArrowRight className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span className="sr-only">yeni durum:</span>
              <OrderStatusBadge status={DECISION_RESULT_STATUS[decision]} />
            </dd>
          </div>
        </dl>
        <p className="text-sm text-slate-700 dark:text-slate-300">{copy.consequence}</p>
        <Textarea
          id={reasonId}
          label={copy.reasonRequired ? 'Gerekçe' : 'Gerekçe / not'}
          required={copy.reasonRequired}
          value={reason}
          maxLength={500}
          onChange={(event) => {
            setReason(event.target.value)
            setReasonError(undefined)
          }}
          error={reasonError}
          hint={copy.reasonHint}
        />
      </form>
    </Modal>
  )
}

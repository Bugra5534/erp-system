import { useId, useState, type FormEvent } from 'react'
import { ArrowRight, Factory } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { errorMessage } from '../../services/apiClient'
import { releaseOrder } from '../../services/orderService'
import type { OrderMaterialCheck, OrderReleaseResult, OrderRow } from '../../types/erp'
import { formatQuantityWithUnit } from '../../utils/format'
import { OrderStatusBadge } from '../status/StatusBadges'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { Textarea } from '../ui/Textarea'

export interface ReleaseOrderModalProps {
  order: Pick<OrderRow, 'id' | 'apiId' | 'productCode' | 'productName' | 'qty' | 'unit' | 'machineCode' | 'week'>
  /** Güncel kural değerlendirmesinden düşülecek malzemeler (bilinmiyorsa boş). */
  materials: readonly OrderMaterialCheck[]
  onClose: () => void
  onReleased: (result: OrderReleaseResult) => void
}

/** Üretime Ver onay diyaloğu (spec §3.7): ONAYLANDI → ÜRETİME VERİLDİ, malzeme stok çıkışıyla düşülür. */
export function ReleaseOrderModal({ order, materials, onClose, onReleased }: ReleaseOrderModalProps) {
  const user = useCurrentUser()
  const noteId = useId()
  const [note, setNote] = useState('')
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const short = materials.filter((m) => m.short)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setSubmitError(null)
    try {
      onReleased(await releaseOrder(order.id, user.username, { apiId: order.apiId, note }))
    } catch (error) {
      setSubmitError(errorMessage(error))
      setPending(false)
    }
  }

  const formId = `${noteId}-form`
  return (
    <Modal
      open
      onClose={pending ? () => undefined : onClose}
      title={`${order.id} siparişini üretime ver`}
      description={`${order.machineCode} makinesi, ${order.week}. hafta: ${order.productCode} ${order.productName}, ${formatQuantityWithUnit(order.qty, order.unit)}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Vazgeç
          </Button>
          <Button type="submit" form={formId} icon={Factory} loading={pending} loadingText="Üretime veriliyor…">
            Üretime ver
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        {submitError && (
          <Alert tone="danger" title="Sipariş üretime verilmedi.">
            {submitError}
          </Alert>
        )}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <OrderStatusBadge status="ONAYLANDI" />
          <ArrowRight className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          <span className="sr-only">yeni durum:</span>
          <OrderStatusBadge status="URETIME_VERILDI" />
        </div>
        <p className="text-sm text-slate-700 dark:text-slate-300">
          Ürün ağacındaki malzemeler stok çıkışıyla düşülür ve İşlem Defteri’ne sipariş numarasıyla yazılır. Vardiya amiri
          bu siparişe ilk üretim kaydını girdiğinde durum “Üretimde” olur.
        </p>
        {materials.length > 0 && (
          <section aria-labelledby={`${noteId}-materials`}>
            <h3 id={`${noteId}-materials`} className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Düşülecek malzemeler
            </h3>
            <ul className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
              {materials.map((m) => (
                <li key={m.materialCode} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0">
                    <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{m.materialCode}</span>{' '}
                    {m.materialName}
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="font-medium">−{formatQuantityWithUnit(m.requiredQty, m.unit)}</span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      stok {formatQuantityWithUnit(m.freeQty, m.unit)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {short.length > 0 && (
          <Alert tone="warning" title="Malzeme stoğu yetersiz görünüyor.">
            {short.map((m) => m.materialCode).join(', ')} için stok gereken miktarın altında. Sunucu çıkışı reddeder;
            malzeme girişi yapıldıktan sonra yeniden deneyin.
          </Alert>
        )}
        <Textarea
          id={noteId}
          label="Not"
          value={note}
          maxLength={300}
          onChange={(event) => setNote(event.target.value)}
          hint="Opsiyonel; durum geçiş kaydında görünür."
          rows={2}
        />
      </form>
    </Modal>
  )
}

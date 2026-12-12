import { RotateCcw } from 'lucide-react'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'

export interface QueryErrorProps {
  /** Ne yüklenemedi, ör. "Stok bakiyeleri yüklenemedi". */
  title: string
  message: string
  onRetry: () => void
}

/** Veri hiç yüklenemediğinde: ne başarısız oldu + yeniden deneme. */
export function QueryError({ title, message, onRetry }: QueryErrorProps) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <EmptyState
        variant="error"
        title={title}
        description={message}
        action={
          <Button variant="secondary" icon={RotateCcw} onClick={onRetry}>
            Yeniden dene
          </Button>
        }
      />
    </section>
  )
}

/** Eski veri ekranda dururken yenileme başarısız olduğunda gösterilen şerit. */
export function StaleDataWarning({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Alert
      tone="warning"
      title="Liste güncellenemedi; ekrandaki veriler eski olabilir."
      actions={
        <Button variant="secondary" size="sm" icon={RotateCcw} onClick={onRetry}>
          Yeniden dene
        </Button>
      }
    >
      {message}
    </Alert>
  )
}

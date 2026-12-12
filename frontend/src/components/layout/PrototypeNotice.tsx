import { TriangleAlert } from 'lucide-react'
import { PROTOTYPE_NOTICE } from '../../config'

/** Her sayfanın altında sabit duran prototip etiketi (spec §1.1, §2.1). */
export function PrototypeNotice() {
  return (
    <div
      role="note"
      className="sticky bottom-0 z-20 border-t border-amber-200 bg-amber-50 px-4 py-2 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950 dark:text-amber-300"
    >
      <p className="mx-auto flex max-w-[1600px] items-start justify-center gap-2 text-center text-sm">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{PROTOTYPE_NOTICE}</span>
      </p>
    </div>
  )
}

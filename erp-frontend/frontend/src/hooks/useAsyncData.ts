import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { errorMessage } from '../services/apiClient'

export interface AsyncData<T> {
  data: T | undefined
  /** Son isteğin Türkçe hata mesajı. */
  error: string | null
  /** Geçerli anahtar için yanıt bekleniyor. */
  loading: boolean
  /** Aynı anahtarla yeniden dener ("Yeniden dene" butonu). */
  reload: () => void
}

export interface AsyncDataOptions {
  /** İsteği bu kadar geciktirir; anahtar değişirse önceki bekleyen istek iptal edilir. */
  delayMs?: number
  /**
   * true (varsayılan): yeni anahtar yüklenirken önceki veri gösterilmeye devam eder
   * (kayıt sonrası yenilemede tablo boşalmaz). false: yalnızca geçerli anahtarın verisi döner.
   */
  keepPreviousData?: boolean
}

interface State<T> {
  key: string
  data: T | undefined
  error: string | null
}

/**
 * Servis çağrısını anahtara bağlar: anahtar değişince (filtre, revizyon…) yeniden yükler.
 * `key === null` iken istek yapılmaz. Eski yanıtlar yeni anahtarın üzerine yazılmaz.
 */
export function useAsyncData<T>(
  key: string | null,
  loader: () => Promise<T>,
  { delayMs = 0, keepPreviousData = true }: AsyncDataOptions = {},
): AsyncData<T> {
  const loaderRef = useRef(loader)
  useLayoutEffect(() => {
    loaderRef.current = loader
  })

  const [state, setState] = useState<State<T> | null>(null)
  const [attempt, setAttempt] = useState(0)
  const requestKey = key === null ? null : `${key}#${attempt}`

  useEffect(() => {
    if (requestKey === null) return
    let cancelled = false
    const run = () => {
      loaderRef.current().then(
        (data) => {
          if (!cancelled) setState({ key: requestKey, data, error: null })
        },
        (error: unknown) => {
          if (!cancelled) {
            setState((prev) => ({
              key: requestKey,
              data: keepPreviousData ? prev?.data : undefined,
              error: errorMessage(error),
            }))
          }
        },
      )
    }
    const timer = window.setTimeout(run, delayMs)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [requestKey, delayMs, keepPreviousData])

  const reload = useCallback(() => setAttempt((value) => value + 1), [])

  const isCurrent = state !== null && requestKey !== null && state.key === requestKey
  const data = requestKey === null ? undefined : keepPreviousData || isCurrent ? state?.data : undefined

  return {
    data,
    error: isCurrent ? state.error : null,
    loading: requestKey !== null && !isCurrent,
    reload,
  }
}

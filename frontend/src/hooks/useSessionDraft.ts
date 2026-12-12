import { useCallback, useEffect, useState } from 'react'

export interface SessionDraft<T> {
  draft: T
  setDraft: (update: (current: T) => T) => void
  /** Taslağı siler ve formu başlangıç değerlerine döndürür. */
  clearDraft: () => void
  /** Sayfa açılırken sessionStorage'dan dolu bir taslak geri yüklendi. */
  restored: boolean
}

interface Options<T> {
  initial: () => T
  /** Depodan okunan değerin beklenen biçimde olup olmadığı. */
  isValid: (value: unknown) => value is T
  /** Boş taslak saklanmaz (formdan dokunulmadan çıkılınca "geri yüklendi" denmez). */
  isEmpty: (value: T) => boolean
}

function read<T>(storageKey: string, { initial, isValid, isEmpty }: Options<T>) {
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (isValid(parsed) && !isEmpty(parsed)) return { draft: parsed, restored: true }
    }
  } catch {
    // Bozuk taslak yok sayılır.
  }
  return { draft: initial(), restored: false }
}

/**
 * Saha formları için taslak koruma (spec §3.4, Ö2 §3.2): formdan çıkılıp geri
 * dönüldüğünde girilen değerler sekme kapanana kadar korunur.
 */
export function useSessionDraft<T>(storageKey: string, options: Options<T>): SessionDraft<T> {
  const [state, setState] = useState(() => read(storageKey, options))
  const { initial, isEmpty } = options

  useEffect(() => {
    try {
      if (isEmpty(state.draft)) sessionStorage.removeItem(storageKey)
      else sessionStorage.setItem(storageKey, JSON.stringify(state.draft))
    } catch {
      // Depolama kapalı: taslak yalnızca bu sayfa açıkken korunur.
    }
  }, [storageKey, state.draft, isEmpty])

  const setDraft = useCallback((update: (current: T) => T) => {
    setState((prev) => ({ ...prev, draft: update(prev.draft) }))
  }, [])

  const clearDraft = useCallback(() => {
    setState({ draft: initial(), restored: false })
  }, [initial])

  return { draft: state.draft, setDraft, clearDraft, restored: state.restored }
}

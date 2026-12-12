import { useEffect } from 'react'
import { APP_NAME } from '../config'

/** Tarayıcı sekmesi başlığını sayfa adıyla günceller. */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} — ${APP_NAME}`
  }, [title])
}

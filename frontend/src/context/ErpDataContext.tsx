import { useCallback, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { USE_MOCK } from '../config'
import { mockDb } from '../data/mockDb'
import { getRevision, subscribeRevision } from '../services/dataRevision'
import { ErpDataContext } from './erp-data-context'
import { usePeriod } from './period-context'

/**
 * Tüm modüllerin paylaştığı veri durumu. Kayıtlar servis katmanından geçer
 * (src/services/*); bu sağlayıcı yalnızca "veri değişti" sinyalini ekranlara dağıtır
 * ve üst çubuktaki "Son güncelleme" zamanını yeniler. PeriodProvider içinde kullanılır.
 */
export function ErpDataProvider({ children }: { children: ReactNode }) {
  const revision = useSyncExternalStore(subscribeRevision, getRevision, getRevision)
  const { setDataAsOf } = usePeriod()

  // Gerçek API bağlanınca bu değer yanıttaki `dataAsOf` ile güncellenecek.
  useEffect(
    () => subscribeRevision(() => setDataAsOf(new Date().toISOString())),
    [setDataAsOf],
  )

  const resetMockData = useCallback(() => {
    if (USE_MOCK) mockDb.reset()
  }, [])

  const value = useMemo(
    () => ({ revision, usingMock: USE_MOCK, resetMockData }),
    [revision, resetMockData],
  )

  return <ErpDataContext.Provider value={value}>{children}</ErpDataContext.Provider>
}

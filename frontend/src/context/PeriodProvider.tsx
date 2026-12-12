import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { toIsoDate } from '../utils/format'
import { PeriodContext, type Period } from './period-context'

function currentMonthToDate(): Period {
  const now = new Date()
  return {
    from: toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: toIsoDate(now),
  }
}

/**
 * Üst çubuktaki dönem seçici ve "Son güncelleme" zamanı için paylaşılan durum.
 * Varsayılan dönem: bu ayın başından bugüne.
 */
export function PeriodProvider({ children }: { children: ReactNode }) {
  const [period, setPeriodState] = useState<Period>(currentMonthToDate)
  const [dataAsOf, setDataAsOf] = useState<string>(() => new Date().toISOString())

  const setPeriod = useCallback((next: Period) => {
    if (!next.from || !next.to || next.from > next.to) return
    setPeriodState(next)
    // Gerçek API bağlanınca bu değer yanıttaki `dataAsOf` ile güncellenecek.
    setDataAsOf(new Date().toISOString())
  }, [])

  const value = useMemo(
    () => ({ period, setPeriod, dataAsOf, setDataAsOf }),
    [period, setPeriod, dataAsOf],
  )

  return <PeriodContext.Provider value={value}>{children}</PeriodContext.Provider>
}

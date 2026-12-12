import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { USE_MOCK } from '../config'
import { REFERENCE_PERIOD } from '../data/mockDb'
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
 * Mock modda varsayılan dönem, spec §4.1 çözümlü örneklerinin dönemidir (hafta 1–4,
 * 16.11–12.12.2026): kapasite ısı haritası dört haftayı ve M3 4. hafta %106,0 örneğini gösterir.
 */
function initialPeriod(): Period {
  return USE_MOCK ? { ...REFERENCE_PERIOD } : currentMonthToDate()
}

/**
 * Üst çubuktaki dönem seçici ve "Son güncelleme" zamanı için paylaşılan durum.
 * Varsayılan dönem: bu ayın başından bugüne (mock modda §4.1 referans dönemi).
 */
export function PeriodProvider({ children }: { children: ReactNode }) {
  const [period, setPeriodState] = useState<Period>(initialPeriod)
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

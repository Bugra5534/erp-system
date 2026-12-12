import { createContext, useContext } from 'react'

/** Dönem filtresi; değerler `yyyy-aa-gg` (API `from` / `to` parametreleri). */
export interface Period {
  from: string
  to: string
}

export interface PeriodContextValue {
  period: Period
  /** Başlangıç bitişten sonraysa veya alan boşsa değişiklik yok sayılır. */
  setPeriod: (period: Period) => void
  /** Ekrandaki verinin son güncellenme zamanı (ISO 8601). */
  dataAsOf: string
  setDataAsOf: (iso: string) => void
}

export const PeriodContext = createContext<PeriodContextValue | null>(null)

export function usePeriod(): PeriodContextValue {
  const ctx = useContext(PeriodContext)
  if (!ctx) throw new Error('usePeriod yalnızca PeriodProvider içinde kullanılabilir.')
  return ctx
}

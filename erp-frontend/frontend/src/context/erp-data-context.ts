import { createContext, useContext } from 'react'

export interface ErpDataContextValue {
  /**
   * Veri revizyonu: her başarılı kayıttan sonra artar. Sorgu anahtarına eklenince
   * ekran ilgili veriyi otomatik yeniler (spec §4.5).
   */
  revision: number
  /** true: servisler mock veri deposundan çalışıyor (VITE_USE_MOCK). */
  usingMock: boolean
  /** Mock veriyi tohum durumuna döndürür (yalnızca mock modunda etkilidir). */
  resetMockData: () => void
}

export const ErpDataContext = createContext<ErpDataContextValue | null>(null)

export function useErpData(): ErpDataContextValue {
  const ctx = useContext(ErpDataContext)
  if (!ctx) throw new Error('useErpData yalnızca ErpDataProvider içinde kullanılabilir.')
  return ctx
}

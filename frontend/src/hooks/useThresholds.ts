import { USE_MOCK } from '../config'
import { useErpData } from '../context/erp-data-context'
import { currentThresholds, getThresholds } from '../services/adminService'
import type { ThresholdParams } from '../types/erp'
import { useAsyncData } from './useAsyncData'

/**
 * Güncel eşik parametreleri (spec §3.18, §4.2). Yönetici eşikleri kaydettiğinde revizyon artar;
 * bu kancayı kullanan açıklama metinleri ve eşik badge'leri hemen yeni değerlerle çizilir.
 * Mock: depodan anlık okunur. API: `GET /api/settings/parameters`, okunana kadar varsayılanlar.
 */
export function useThresholds(): ThresholdParams {
  const { revision } = useErpData()
  const remote = useAsyncData(USE_MOCK ? null : `esik-parametreleri:${revision}`, getThresholds)
  return remote.data?.params ?? currentThresholds()
}

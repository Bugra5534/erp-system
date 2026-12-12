// Durum bazlı sipariş sorgusu: stok işlemi ve üretim kaydı formlarındaki sipariş seçicileri kullanır.
// orderService.ts'ten ayrı tutulur (orderService stok/üretim servislerini içe aktarır; döngü oluşmaz).
//
// Arka uç hatası: Laravel `GET /api/production-orders?status=` filtresi `status` sütununu arıyor, tablo
// sütunu `status_code` → SQL hatası. Durum parametresi gönderilmez; filtre istemcide, eşlenmiş Türkçe koda
// göre uygulanır. Arka uç düzeltilince SERVER_STATUS_FILTER true yapılabilir (istemci filtresi kalır).
import { USE_MOCK } from '../config'
import { mockDb } from '../data/mockDb'
import type { Order, OrderStatus } from '../types/erp'
import { apiGetList } from './apiClient'
import { ORDER_STATUS_TO_API, mapOrder } from './mappers'

export const ORDERS_ENDPOINT = '/production-orders'

/** Arka uçtaki `?status=` hatası giderilene kadar false. */
export const SERVER_STATUS_FILTER = false

const MOCK_LATENCY_MS = 300

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Tek durum istenirse ve sunucu filtresi güvenliyse sorgu parametresi; aksi halde yok. */
export function statusQuery(statuses?: readonly OrderStatus[]) {
  return SERVER_STATUS_FILTER && statuses?.length === 1 ? { status: ORDER_STATUS_TO_API[statuses[0]] } : undefined
}

/** Belirli durumlardaki siparişler, en yakın teslim tarihi önce. */
export async function listOrdersByStatus(statuses: readonly OrderStatus[]): Promise<Order[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb
      .get()
      .orders.filter((order) => statuses.includes(order.status))
      .map((order) => ({ ...order, flags: { ...order.flags } }))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  }
  const { data } = await apiGetList(ORDERS_ENDPOINT, statusQuery(statuses))
  return data
    .map(mapOrder)
    .filter((order) => order.id !== '' && statuses.includes(order.status))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}

// Stok modülü servisi. Ekranlar yalnızca bu fonksiyonları çağırır; bakiye, ROP durumu,
// önizleme ve uyarı hesapları ekranda yapılmaz (spec §1.1 "Ön yüz kuralı").
//   VITE_USE_MOCK=true  → mock sunucu (src/services/mockStockBackend.ts + src/data/mockDb.ts)
//   VITE_USE_MOCK=false → Laravel: GET /api/stock (v_stock_status), GET /api/items, POST /api/stock-tx …
import { USE_MOCK } from '../config'
import { mockDb } from '../data/mockDb'
import type {
  Item,
  Order,
  StockBalance,
  StockTxFilter,
  StockTxKind,
  StockTxPreview,
  StockTxRequest,
  StockTxResult,
  StockTxRow,
} from '../types/erp'
import { STOCK_TX_KIND_LABELS } from '../types/erp'
import { formatQuantityWithUnit, todayIso } from '../utils/format'
import { ApiRequestError, apiGetList, apiPost } from './apiClient'
import { bumpRevision } from './dataRevision'
import { compareBelowRop, stockStatusOf, directionOf, roundTo } from './domainRules'
import {
  STOCK_TX_KIND_TO_API,
  mapItem,
  mapStockRows,
  mapStockTxPreview,
  mapStockTxResult,
  mapStockTxRows,
  toApiStockTxRequest,
} from './mappers'
import {
  ORDER_STATUS_FOR_KIND,
  applyStockTx,
  listTxRows,
  previewStockTx as mockPreview,
  toStockBalance,
  type MockStockTxRequest,
} from './mockStockBackend'
import { recheckOnHoldOrders } from './mockOrderBackend'
import { listOrdersByStatus } from './orderLookup'

const MOCK_LATENCY_MS = 300
const MOCK_PREVIEW_LATENCY_MS = 150

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ---- Okuma ----

/** Kalem ana verisi (`GET /api/items`). */
export async function listItems(): Promise<Item[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.get().items.map((item) => ({ ...item }))
  }
  const { data } = await apiGetList('/items')
  return data.map(mapItem)
}

/** Güncel bakiye ve ROP durumu (spec §3.3): `GET /api/stock` + `GET /api/items`. */
export async function listStockBalances(): Promise<StockBalance[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    const db = mockDb.get()
    return db.items.map((item) => toStockBalance(db, item))
  }
  const [stock, items] = await Promise.all([apiGetList('/stock'), listItems()])
  return mapStockRows(stock.data, items)
}

/** Bakiyesi ≤ ROP olan kalemler: kritik önce, sonra bakiye/ROP oranı artan (spec §3.6). */
export async function listBelowRop(): Promise<StockBalance[]> {
  const balances = await listStockBalances()
  return balances.filter((row) => row.status !== 'normal').sort(compareBelowRop)
}

/** Stok İşlem Defteri, en yeni kayıt önce (spec §3.5). */
export async function listStockTxs(filter: StockTxFilter = {}): Promise<StockTxRow[]> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return listTxRows(mockDb.get(), filter)
  }
  const [txs, items] = await Promise.all([
    apiGetList('/stock-tx', {
      from: filter.from,
      to: filter.to,
      q: filter.itemQuery?.trim(),
      kind: filter.kind ? STOCK_TX_KIND_TO_API[filter.kind] : undefined,
    }),
    listItems(),
  ])
  return mapStockTxRows(txs.data, items).sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  )
}

/** Mamul Girişi → ÜRETİMDE, Teslim → STOKTA durumundaki siparişler (spec §3.4). */
export async function listOrdersForStockTx(kind: StockTxKind): Promise<Order[]> {
  const status = ORDER_STATUS_FOR_KIND[kind]
  if (!status) return []
  // API: /production-orders; `?status=` arka uç hatası nedeniyle durum istemcide süzülür.
  return listOrdersByStatus([status])
}

// ---- Önizleme ----

/** Ters kayıtta düzeltilen kaydın türü, API yedeğinde yönü belirlemek için taşınır. */
type PreviewRequest = MockStockTxRequest & { reversedKind?: StockTxKind }

/**
 * Kaydetmeden önce "Mevcut bakiye → Yeni bakiye" (spec §3.4). Geçersiz istekte
 * alan hatalarıyla `ApiRequestError` fırlatır; hiçbir şey kaydedilmez.
 */
export async function previewStockTx(request: PreviewRequest): Promise<StockTxPreview> {
  if (USE_MOCK) {
    await delay(MOCK_PREVIEW_LATENCY_MS)
    return mockPreview(mockDb.get(), request, new Date().toISOString())
  }
  try {
    return mapStockTxPreview(await apiPost('/stock-tx/preview', toApiStockTxRequest(request)))
  } catch (error) {
    // Dry-run uç noktası henüz yoksa (spec §6 madde 4) sunucudaki güncel bakiye + miktar gösterilir.
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 405)) {
      return previewFromBalances(request)
    }
    throw error
  }
}

async function previewFromBalances(request: PreviewRequest): Promise<StockTxPreview> {
  const balances = await listStockBalances()
  const row = balances.find((balance) => balance.itemCode === request.itemCode)
  if (!row) {
    throw new ApiRequestError(422, 'Tanımlı olmayan kalem. Listeden bir kalem seçin.', {
      itemCode: 'Tanımlı olmayan kalem. Listeden bir kalem seçin.',
    })
  }
  const newBalance = roundTo(row.balance + directionOf(request.kind, request.reversedKind) * request.qty, 2)
  return {
    itemCode: row.itemCode,
    unit: row.unit,
    rop: row.rop,
    currentBalance: row.balance,
    newBalance,
    currentStatus: row.status,
    newStatus: stockStatusOf(newBalance, row.rop),
  }
}

// ---- Yazma ----

/**
 * `POST /api/stock-tx`: kayıt + bakiye güncellemesi + uyarı kontrolü (spec §4.6 I2).
 * `actor` yalnızca mock modunda kaydeden kullanıcı olarak yazılır; gerçek API oturumdan alır.
 */
export async function recordStockTx(request: StockTxRequest, actor: string): Promise<StockTxResult> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.update((draft) => {
      const createdAt = new Date().toISOString()
      const result = applyStockTx(draft, request, { actor, createdAt })
      // Stok değişti: BEKLEMEDE siparişlerde M ve C yeniden kontrol edilir (spec §4.5 [Karar]).
      recheckOnHoldOrders(draft, createdAt)
      return result
    }, (result) => ({
      user: actor,
      module: 'stok',
      action: 'ekleme',
      entity: 'Stok İşlemi',
      entityId: result.tx.id,
      summary: `${STOCK_TX_KIND_LABELS[result.tx.kind]}: ${result.tx.itemCode} ${formatQuantityWithUnit(result.tx.qty, result.unit)}; yeni bakiye ${formatQuantityWithUnit(result.newBalance, result.unit)}.`,
    }))
  }
  const raw = await apiPost('/stock-tx', toApiStockTxRequest(request))
  const items = await listItems().catch(() => [] as Item[])
  bumpRevision()
  return mapStockTxResult(raw, request, items.find((item) => item.itemCode === request.itemCode))
}

/**
 * Ters kayıt (spec §3.5): orijinal kayıt silinmez; aynı miktarda karşı işlem eklenir.
 * İşlem tarihi bugündür.
 */
export async function reverseStockTx(txId: string, actor: string): Promise<StockTxResult> {
  if (USE_MOCK) {
    await delay(MOCK_LATENCY_MS)
    return mockDb.update((draft) => {
      const original = draft.stockTxs.find((tx) => tx.id === txId)
      const createdAt = new Date().toISOString()
      const result = applyStockTx(
        draft,
        {
          itemCode: original?.itemCode ?? '',
          qty: original?.qty ?? 0,
          kind: 'ters_kayit',
          date: todayIso(),
          reversesTxId: txId,
        },
        { actor, createdAt },
      )
      recheckOnHoldOrders(draft, createdAt)
      return result
    }, (result) => ({
      user: actor,
      module: 'stok',
      action: 'ters_kayit',
      entity: 'Stok İşlemi',
      entityId: result.tx.id,
      summary: `${result.tx.reversesTxId} kaydının ters kaydı: ${result.tx.itemCode} ${formatQuantityWithUnit(result.tx.qty, result.unit)}; yeni bakiye ${formatQuantityWithUnit(result.newBalance, result.unit)}.`,
      reason: 'Hatalı stok işlemi ters kayıtla düzeltildi (H1).',
    }))
  }
  const raw = await apiPost(`/stock-tx/${encodeURIComponent(txId)}/reverse`)
  bumpRevision()
  const request: StockTxRequest = { itemCode: '', qty: 0, kind: 'ters_kayit', date: todayIso() }
  return mapStockTxResult(raw, request)
}

/** Ters kayıt önizlemesi: onay diyaloğunda "Mevcut → Yeni bakiye". */
export async function previewReversal(tx: StockTxRow): Promise<StockTxPreview> {
  return previewStockTx({
    itemCode: tx.itemCode,
    qty: tx.qty,
    kind: 'ters_kayit',
    date: todayIso(),
    reversesTxId: tx.id,
    reversedKind: tx.kind,
  })
}


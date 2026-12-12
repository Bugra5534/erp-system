// Tüm modüllerin paylaştığı mock veri deposu (spec §3 "Ortak UI kuralları", Ö2 §8.2).
// Arka uç hazır olana kadar I1 tanımına uyan veri kaynağıdır; §4.1 çözümlü örneklerini birebir içerir:
//   - ROP, ITM001: d = 7,71 · σd = 1,57 · L = 7 · z = 1,65 → 60,82
//   - Yük, M3 4. hafta: 84,81 ÷ 80 → %106,0 (Aşırı Yük)
//   - OEE, M1: planlı 18.180 dk · çalışma 15.337,8 dk · çevrim 1,393 · 9.670 / 9.436 → %72,3
//   - Zamanında teslim: 89 ÷ 110 → %80,9 (REFERENCE_PERIOD içinde)
// Durum sekme kapanana kadar sessionStorage'da tutulur. `update()` atomiktir: değiştirici hata
// fırlatırsa hiçbir değişiklik kaydedilmez (tek veritabanı işlemi, spec §4.6 I2).
import type {
  Alert,
  AuditEntry,
  BomLine,
  ImportRecord,
  CapacityCell,
  Item,
  Machine,
  Order,
  OrderStatus,
  OrderTransition,
  ProductionRecord,
  ShiftCalendar,
  StockTx,
  StockTxKind,
  ThresholdParams,
} from '../types/erp'
import { bumpRevision } from '../services/dataRevision'
import {
  DEFAULT_THRESHOLDS as BASE_THRESHOLDS,
  capacityStatusOf,
  computeLoadPct,
  computeRop,
  computeScrapRatePct,
  roundTo,
} from '../services/domainRules'
import { appendAudit, type AuditDraft } from '../services/mockAudit'
import { applyStockTx } from '../services/mockStockBackend'
import { digestPassword, type MockUserRecord } from '../services/mockUserBackend'
import { formatDecimal, formatInteger, formatPercent } from '../utils/format'

// ---- Sabitler ----

/** Takma adlı test hesapları (src/mocks/auth.ts ile aynı). */
export const MOCK_USERS = {
  planner: 'planlamaci01',
  manager: 'yonetici01',
  warehouse: 'depo01',
  shift: 'vardiya01',
} as const

/** Sistemin (kural motoru) yaptığı otomatik geçişlerde kullanıcı alanı. */
export const SYSTEM_ACTOR = 'sistem'

export interface MockWeek {
  week: number // API: hafta biçimi (spec §6 madde 10) — burada dönem içi sıra
  start: string // Pazartesi
  end: string // Pazar
}

export const MOCK_WEEKS: readonly MockWeek[] = [
  { week: 1, start: '2026-11-16', end: '2026-11-22' },
  { week: 2, start: '2026-11-23', end: '2026-11-29' },
  { week: 3, start: '2026-11-30', end: '2026-12-06' },
  { week: 4, start: '2026-12-07', end: '2026-12-13' },
  { week: 5, start: '2026-12-14', end: '2026-12-20' },
  { week: 6, start: '2026-12-21', end: '2026-12-27' },
]

const WEEK_ONE_START = MOCK_WEEKS[0].start

/**
 * Hafta numarasının tarih aralığı. Tohumdaki 1–6. haftalar MOCK_WEEKS'ten gelir; Vardiya Takvimi'nden
 * eklenen yeni haftalar 1. haftadan itibaren 7'şer gün ilerletilerek bulunur (API: hafta biçimi, spec §6.10).
 */
export function mockWeek(week: number): MockWeek {
  const seeded = MOCK_WEEKS.find((w) => w.week === week)
  if (seeded) return seeded
  const start = addDays(WEEK_ONE_START, (week - 1) * 7)
  return { week, start, end: addDays(start, 6) }
}

/** §4.1 KPI örneklerinin hesaplandığı dönem (hafta 1–4, bugüne kadar). */
export const REFERENCE_PERIOD = { from: '2026-11-16', to: '2026-12-12' } as const

/** Çözümlü örneklerin beklenen değerleri; testler bu değerlerle karşılaştırır (spec §4.1). */
export const SOLVED_EXAMPLES = {
  ropItm001: 60.82,
  loadM3Week4Pct: 106.0,
  oeeM1Pct: 72.3,
  otdPct: 80.9,
} as const

/** spec §4.2 varsayılan eşikleri; tek kaynak domainRules.ts. */
export const DEFAULT_THRESHOLDS: ThresholdParams = BASE_THRESHOLDS

// ---- Durum ----

export interface MockDbState {
  schemaVersion: number
  items: Item[]
  bom: BomLine[]
  machines: Machine[]
  shiftCalendar: ShiftCalendar[]
  stockTxs: StockTx[]
  orders: Order[]
  orderTransitions: OrderTransition[]
  productionRecords: ProductionRecord[]
  alerts: Alert[]
  thresholds: ThresholdParams
  /** Eşik parametrelerinin revizyonu ve son değiştiren (spec §3.18). */
  thresholdsMeta: { revision: number; updatedBy?: string; updatedAt?: string }
  /** Kalem → açık düşük stok uyarısı (eşik geçişi başına tek uyarı, R3). */
  lowStockAlertByItem: Record<string, string>
  /** Takma adlı test hesapları; parola yalnızca özet olarak (R17). */
  users: MockUserRecord[]
  /** Değiştirilemez denetim kaydı (R14): yalnızca eklenir. */
  auditLogs: AuditEntry[]
  /** CSV içe aktarmaları (geri alma için, H6). */
  imports: ImportRecord[]
  seq: { tx: number; alert: number; production: number; order: number; audit: number; user: number; import: number }
}

// 2: M5 makinesi ve M5 siparişleri/üretim kayıtları eklendi (eski oturum verisi yeniden tohumlanır).
// 3: Sipariş bayraklarına V Termin (dueDateRisk) eklendi; SP-2026-0115 miktarı üretime verilebilir düzeye indirildi.
// 4: Ana veri yönetimi: kalem/makine `active`, makine `defaultWeeklyHours`; düşük stok uyarısına oluşma anı bakiye/ROP/EOQ.
// 5: Yönetim ve veri aktarımı: kullanıcılar, denetim kaydı, eşik revizyonu, içe aktarma kayıtları.
const SCHEMA_VERSION = 5
const STORAGE_KEY = 'erp-mock-db'

// ---- Tohum: yardımcılar ----

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + days))
  return date.toISOString().slice(0, 10)
}

/** Türkiye saatiyle zaman damgası: "2026-12-08T10:15:00+03:00" */
function at(date: string, time: string): string {
  return `${date}T${time}:00+03:00`
}

function weekOf(week: number): MockWeek {
  return mockWeek(week)
}

// ---- Tohum: ana veri ----

interface ItemSeed extends Omit<Item, 'rop' | 'openingBalance'> {
  /** Tohum hareketlerinden sonra ulaşılacak bakiye; açılış bakiyesi bundan türetilir. */
  targetBalance: number
}

const ITEM_SEEDS: readonly ItemSeed[] = [
  // §4.1 örneği: ROP 60,82 → bakiye 48 ile Düşük Stok
  { itemCode: 'ITM001', name: 'Çelik Sac 2 mm (1000×2000)', unit: 'adet', itemType: 'malzeme', avgDailyDemand: 7.71, demandStdDev: 1.57, leadTimeDays: 7, serviceLevel: 0.95, unitCost: 1850, orderCost: 450, holdingCostPerYear: 12, targetBalance: 48 },
  // Kritik: bakiye 0
  { itemCode: 'ITM002', name: 'Alüminyum Profil 40×40', unit: 'm', itemType: 'malzeme', avgDailyDemand: 12.5, demandStdDev: 3.2, leadTimeDays: 10, serviceLevel: 0.95, unitCost: 210, orderCost: 600, holdingCostPerYear: 25, targetBalance: 0 },
  { itemCode: 'ITM003', name: 'Rulman 6204', unit: 'adet', itemType: 'malzeme', avgDailyDemand: 20, demandStdDev: 4, leadTimeDays: 5, serviceLevel: 0.95, unitCost: 95, orderCost: 300, holdingCostPerYear: 6, targetBalance: 640 },
  // Düşük stok, ondalıklı birim
  { itemCode: 'ITM004', name: 'Toz Boya RAL 7035', unit: 'kg', itemType: 'malzeme', avgDailyDemand: 3.4, demandStdDev: 0.9, leadTimeDays: 6, serviceLevel: 0.95, unitCost: 340, orderCost: 250, holdingCostPerYear: 30, targetBalance: 18.5 },
  { itemCode: 'ITM005', name: 'Cıvata M8×25', unit: 'adet', itemType: 'malzeme', avgDailyDemand: 150, demandStdDev: 35, leadTimeDays: 4, serviceLevel: 0.95, unitCost: 2.4, orderCost: 180, holdingCostPerYear: 0.4, targetBalance: 4200 },
  // Kritik, ondalıklı birim
  { itemCode: 'ITM006', name: 'Kaynak Teli 1,0 mm', unit: 'kg', itemType: 'malzeme', avgDailyDemand: 2.1, demandStdDev: 0.6, leadTimeDays: 8, serviceLevel: 0.95, unitCost: 160, orderCost: 200, holdingCostPerYear: 18, targetBalance: 0 },
  // ROP'un hemen üstünde (50,73): küçük bir çıkışla eşik geçişi denenebilir
  { itemCode: 'ITM007', name: 'Conta Seti', unit: 'adet', itemType: 'malzeme', avgDailyDemand: 6, demandStdDev: 2, leadTimeDays: 7, serviceLevel: 0.95, unitCost: 75, orderCost: 150, holdingCostPerYear: 8, targetBalance: 51 },
  { itemCode: 'ITM008', name: 'Bağlantı Braketi', unit: 'adet', itemType: 'mamul', avgDailyDemand: 25, demandStdDev: 6, leadTimeDays: 3, serviceLevel: 0.95, unitCost: 140, orderCost: 900, holdingCostPerYear: 20, targetBalance: 310 },
  { itemCode: 'ITM009', name: 'Montaj Plakası', unit: 'adet', itemType: 'mamul', avgDailyDemand: 10, demandStdDev: 3, leadTimeDays: 4, serviceLevel: 0.95, unitCost: 420, orderCost: 900, holdingCostPerYear: 55, targetBalance: 35 },
  { itemCode: 'ITM010', name: 'Raf Ayağı', unit: 'adet', itemType: 'mamul', avgDailyDemand: 8, demandStdDev: 2, leadTimeDays: 3, serviceLevel: 0.95, unitCost: 260, orderCost: 900, holdingCostPerYear: 35, targetBalance: 120 },
]

const BOM: BomLine[] = [
  { productCode: 'ITM008', materialCode: 'ITM001', qtyPerUnit: 0.05 },
  { productCode: 'ITM008', materialCode: 'ITM005', qtyPerUnit: 4 },
  { productCode: 'ITM009', materialCode: 'ITM001', qtyPerUnit: 0.25 },
  { productCode: 'ITM009', materialCode: 'ITM004', qtyPerUnit: 0.08 },
  { productCode: 'ITM010', materialCode: 'ITM002', qtyPerUnit: 0.8 },
  { productCode: 'ITM010', materialCode: 'ITM005', qtyPerUnit: 2 },
  { productCode: 'ITM010', materialCode: 'ITM004', qtyPerUnit: 0.05 },
]

const MACHINES: Machine[] = [
  { machineCode: 'M1', name: 'CNC Abkant Pres', idealCycleTimeMin: 1.393, processTimeHoursPerUnit: 0.025 },
  { machineCode: 'M2', name: 'Fiber Lazer Kesim', idealCycleTimeMin: 0.9, processTimeHoursPerUnit: 0.018 },
  { machineCode: 'M3', name: 'Kaynak Robotu', idealCycleTimeMin: 1.2, processTimeHoursPerUnit: 0.0257 },
  { machineCode: 'M4', name: 'Toz Boya Hattı', idealCycleTimeMin: 0.6, processTimeHoursPerUnit: 0.012 },
  { machineCode: 'M5', name: 'Montaj İstasyonu', idealCycleTimeMin: 1.0, processTimeHoursPerUnit: 0.02 },
]

/** Planlı duruş (saat), hafta 1–6. Planlı saat her hafta 5 gün × 2 vardiya × 8 saat = 80. */
const DOWNTIME: Record<string, readonly number[]> = {
  M1: [4, 4, 5, 4, 4, 4], // hafta 1–4 kullanılabilir: 76 + 76 + 75 + 76 = 303 saat = 18.180 dk (OEE örneği)
  M2: [6, 4, 4, 8, 4, 4],
  M3: [4, 4, 4, 0, 4, 4], // hafta 4 kullanılabilir 80 saat (yük örneği)
  M4: [2, 2, 2, 2, 2, 2],
  M5: [3, 3, 3, 3, 3, 3],
}

function buildShiftCalendar(): ShiftCalendar[] {
  return MACHINES.flatMap((machine) =>
    MOCK_WEEKS.map((week, index) => ({
      machineCode: machine.machineCode,
      week: week.week,
      plannedHours: 80,
      plannedDowntimeHours: DOWNTIME[machine.machineCode][index],
    })),
  )
}

// ---- Tohum: siparişler ----

const NO_FLAGS: Order['flags'] = {
  dueDateRisk: false,
  materialShort: false,
  capacityWarning: false,
  overload: false,
  qualityFlag: false,
}

interface ActiveOrderSeed {
  id: string
  productCode: string
  qty: number
  machineCode: string
  week: number
  dueDate: string
  status: OrderStatus
  flags?: Partial<Order['flags']>
}

/**
 * Açık siparişler. Termini bugünden (12.12.2026) önce olup teslim edilmemiş 5 sipariş
 * (0106, 0107, 0108, 0110, 0113) zamanında teslim paydasına girer.
 * M3 4. hafta: 1.800 × 0,0257 + 1.500 × 0,0257 = 84,81 saat → %106,0.
 */
const ACTIVE_ORDERS: readonly ActiveOrderSeed[] = [
  { id: 'SP-2026-0106', productCode: 'ITM009', qty: 220, machineCode: 'M1', week: 3, dueDate: '2026-12-04', status: 'URETIMDE' },
  { id: 'SP-2026-0107', productCode: 'ITM010', qty: 180, machineCode: 'M2', week: 3, dueDate: '2026-12-09', status: 'STOKTA' },
  { id: 'SP-2026-0108', productCode: 'ITM008', qty: 1300, machineCode: 'M4', week: 3, dueDate: '2026-12-08', status: 'URETIMDE', flags: { qualityFlag: true } },
  { id: 'SP-2026-0109', productCode: 'ITM008', qty: 300, machineCode: 'M1', week: 4, dueDate: '2026-12-15', status: 'STOKTA' },
  { id: 'SP-2026-0110', productCode: 'ITM009', qty: 150, machineCode: 'M2', week: 4, dueDate: '2026-12-10', status: 'STOKTA' },
  { id: 'SP-2026-0111', productCode: 'ITM008', qty: 1800, machineCode: 'M3', week: 4, dueDate: '2026-12-18', status: 'URETIMDE' },
  { id: 'SP-2026-0112', productCode: 'ITM010', qty: 1500, machineCode: 'M3', week: 4, dueDate: '2026-12-21', status: 'KARAR_BEKLIYOR', flags: { overload: true } },
  { id: 'SP-2026-0113', productCode: 'ITM009', qty: 140, machineCode: 'M4', week: 4, dueDate: '2026-12-11', status: 'URETIMDE' },
  { id: 'SP-2026-0114', productCode: 'ITM008', qty: 600, machineCode: 'M1', week: 5, dueDate: '2026-12-23', status: 'URETIME_VERILDI' },
  // Malzemesi stokta (ITM001 37,5 / 48 · ITM004 12 / 18,5): "Üretime Ver" akışı denenebilir.
  { id: 'SP-2026-0115', productCode: 'ITM009', qty: 150, machineCode: 'M2', week: 5, dueDate: '2026-12-24', status: 'ONAYLANDI' },
  { id: 'SP-2026-0116', productCode: 'ITM009', qty: 900, machineCode: 'M2', week: 6, dueDate: '2026-12-30', status: 'KARAR_BEKLIYOR', flags: { materialShort: true } },
  { id: 'SP-2026-0117', productCode: 'ITM010', qty: 300, machineCode: 'M4', week: 6, dueDate: '2026-12-31', status: 'BEKLEMEDE', flags: { materialShort: true } },
  { id: 'SP-2026-0118', productCode: 'ITM008', qty: 200, machineCode: 'M1', week: 6, dueDate: '2026-12-31', status: 'IPTAL' },
  // M5 (geçmiş kovası yok): terminler bugün ve sonrası → zamanında teslim paydasını değiştirmez.
  // Yük: 2.600 · 3.000 · 2.800 · 3.400 adet × 0,02 sa ÷ 77 sa → %67,5 · %77,9 · %72,7 · %88,3 (Yük Uyarısı)
  { id: 'SP-2026-0119', productCode: 'ITM010', qty: 2600, machineCode: 'M5', week: 1, dueDate: '2026-12-14', status: 'STOKTA' },
  { id: 'SP-2026-0120', productCode: 'ITM008', qty: 3000, machineCode: 'M5', week: 2, dueDate: '2026-12-16', status: 'STOKTA' },
  { id: 'SP-2026-0121', productCode: 'ITM009', qty: 2800, machineCode: 'M5', week: 3, dueDate: '2026-12-17', status: 'URETIMDE' },
  { id: 'SP-2026-0122', productCode: 'ITM010', qty: 3400, machineCode: 'M5', week: 4, dueDate: '2026-12-22', status: 'URETIMDE' },
]

/**
 * Teslim edilmiş geçmiş siparişler: 15 makine-hafta kovası × 7 = 105 sipariş, 89'u zamanında.
 * Kova toplam miktarı (açık siparişler dahil) makine-hafta yükünü belirler.
 */
const HISTORY_BUCKETS: readonly { machineCode: string; week: number; totalQty: number }[] = [
  { machineCode: 'M1', week: 1, totalQty: 2190 }, // %72,0
  { machineCode: 'M1', week: 2, totalQty: 2680 }, // %88,2 Yük Uyarısı
  { machineCode: 'M1', week: 3, totalQty: 2370 },
  { machineCode: 'M1', week: 4, totalQty: 1950 },
  { machineCode: 'M2', week: 1, totalQty: 3000 },
  { machineCode: 'M2', week: 2, totalQty: 3300 },
  { machineCode: 'M2', week: 3, totalQty: 3900 }, // %92,4 Yük Uyarısı
  { machineCode: 'M2', week: 4, totalQty: 2800 },
  { machineCode: 'M3', week: 1, totalQty: 2100 },
  { machineCode: 'M3', week: 2, totalQty: 2500 },
  { machineCode: 'M3', week: 3, totalQty: 2300 },
  { machineCode: 'M4', week: 1, totalQty: 4000 },
  { machineCode: 'M4', week: 2, totalQty: 5000 },
  { machineCode: 'M4', week: 3, totalQty: 5600 }, // %86,2 Yük Uyarısı
  { machineCode: 'M4', week: 4, totalQty: 4800 },
]

const ORDERS_PER_BUCKET = 7
const PRODUCTS = ['ITM008', 'ITM009', 'ITM010'] as const

function isLateDelivery(index: number): boolean {
  return index % ORDERS_PER_BUCKET === 3 || index === 50 // 15 + 1 = 16 gecikmiş, 89 zamanında
}

function buildOrders(): { orders: Order[]; transitions: OrderTransition[] } {
  const orders: Order[] = []
  const transitions: OrderTransition[] = []
  const { planner, warehouse, shift } = MOCK_USERS

  HISTORY_BUCKETS.forEach((bucket, bucketIndex) => {
    const activeQty = ACTIVE_ORDERS.filter(
      (o) => o.machineCode === bucket.machineCode && o.week === bucket.week,
    ).reduce((sum, o) => sum + o.qty, 0)
    const historyQty = bucket.totalQty - activeQty
    const baseQty = Math.floor(historyQty / ORDERS_PER_BUCKET)

    for (let j = 0; j < ORDERS_PER_BUCKET; j += 1) {
      const index = bucketIndex * ORDERS_PER_BUCKET + j
      const dayOffset = j % 4 // Pazartesi–Perşembe
      const dueDate = addDays(weekOf(bucket.week).start, dayOffset)
      const deliveredAt = isLateDelivery(index)
        ? addDays(dueDate, 2)
        : addDays(dueDate, -Math.min(dayOffset, index % 2))
      const qty = j === ORDERS_PER_BUCKET - 1 ? historyQty - baseQty * (ORDERS_PER_BUCKET - 1) : baseQty
      const id = `SP-2026-${String(index + 1).padStart(4, '0')}`

      orders.push({
        id,
        productCode: PRODUCTS[index % PRODUCTS.length],
        qty,
        dueDate,
        machineCode: bucket.machineCode,
        week: bucket.week,
        status: 'TESLIM_EDILDI',
        flags: { ...NO_FLAGS },
        deliveredAt,
      })
      transitions.push(
        { orderId: id, from: null, to: 'ONAYLANDI', byUser: planner, at: at(addDays(dueDate, -12), '09:00') },
        { orderId: id, from: 'ONAYLANDI', to: 'URETIME_VERILDI', byUser: planner, at: at(addDays(dueDate, -9), '10:30') },
        { orderId: id, from: 'URETIME_VERILDI', to: 'URETIMDE', byUser: shift, at: at(addDays(dueDate, -7), '16:45') },
        { orderId: id, from: 'URETIMDE', to: 'STOKTA', byUser: warehouse, at: at(addDays(deliveredAt, -1), '15:20') },
        { orderId: id, from: 'STOKTA', to: 'TESLIM_EDILDI', byUser: warehouse, at: at(deliveredAt, '11:00'), reason: `Teslim tarihi ${deliveredAt}` },
      )
    }
  })

  const path: OrderStatus[] = ['ONAYLANDI', 'URETIME_VERILDI', 'URETIMDE', 'STOKTA']
  for (const seed of ACTIVE_ORDERS) {
    orders.push({
      id: seed.id,
      productCode: seed.productCode,
      qty: seed.qty,
      dueDate: seed.dueDate,
      machineCode: seed.machineCode,
      week: seed.week,
      status: seed.status,
      flags: { ...NO_FLAGS, ...seed.flags },
    })
    const created = at(addDays(weekOf(seed.week).start, -10), '09:15')
    if (seed.status === 'KARAR_BEKLIYOR' || seed.status === 'BEKLEMEDE' || seed.status === 'IPTAL') {
      transitions.push({ orderId: seed.id, from: null, to: 'KARAR_BEKLIYOR', byUser: planner, at: created })
      if (seed.status !== 'KARAR_BEKLIYOR') {
        transitions.push({
          orderId: seed.id,
          from: 'KARAR_BEKLIYOR',
          to: seed.status,
          byUser: MOCK_USERS.manager,
          // Karar, açılışla aynı gün verilir: 6. hafta siparişlerinde bile zaman damgası bugünü geçmez.
          at: at(addDays(weekOf(seed.week).start, -10), '14:00'),
          reason: seed.status === 'BEKLEMEDE' ? 'Profil stoğu gelene kadar bekletildi.' : 'Müşteri siparişi geri çekti.',
        })
      }
      continue
    }
    const steps = path.slice(0, path.indexOf(seed.status) + 1)
    steps.forEach((status, step) => {
      transitions.push({
        orderId: seed.id,
        from: step === 0 ? null : steps[step - 1],
        to: status,
        byUser: status === 'URETIMDE' ? shift : status === 'STOKTA' ? warehouse : planner,
        at: at(addDays(weekOf(seed.week).start, -10 + step * 3), '10:00'),
      })
    })
  }
  return { orders, transitions }
}

// ---- Tohum: stok hareketleri ----

interface TxSeed {
  date: string
  time: string
  itemCode: string
  kind: StockTxKind
  qty: number
  orderId?: string
  /** Ters kayıtta düzeltilen tohum hareketinin dizideki sırası. */
  reverses?: number
}

/**
 * Kronolojik tohum hareketleri. Açılış bakiyesi = hedef bakiye − net hareket.
 * Eşik geçişleri gerçek kayıt akışından (applyStockTx) üretilir; böylece geçmiş uyarılar
 * ve "Uyarı Zamanı" verisiyle tutarlıdır.
 */
const TX_SEEDS: readonly TxSeed[] = [
  { date: '2026-11-17', time: '08:40', itemCode: 'ITM001', kind: 'cikis', qty: 40 },
  { date: '2026-11-18', time: '09:10', itemCode: 'ITM005', kind: 'cikis', qty: 800 },
  { date: '2026-11-19', time: '10:05', itemCode: 'ITM002', kind: 'cikis', qty: 100 },
  { date: '2026-11-20', time: '14:30', itemCode: 'ITM003', kind: 'giris', qty: 500 },
  { date: '2026-11-21', time: '11:20', itemCode: 'ITM007', kind: 'cikis', qty: 30 },
  { date: '2026-11-23', time: '13:45', itemCode: 'ITM004', kind: 'cikis', qty: 12.5 },
  { date: '2026-11-24', time: '09:00', itemCode: 'ITM001', kind: 'giris', qty: 150 },
  { date: '2026-11-25', time: '08:55', itemCode: 'ITM006', kind: 'cikis', qty: 15 },
  { date: '2026-11-25', time: '16:10', itemCode: 'ITM008', kind: 'mamul_girisi', qty: 240 },
  { date: '2026-11-26', time: '10:30', itemCode: 'ITM002', kind: 'giris', qty: 300 },
  { date: '2026-11-26', time: '15:40', itemCode: 'ITM009', kind: 'mamul_girisi', qty: 120 },
  { date: '2026-11-27', time: '09:25', itemCode: 'ITM007', kind: 'giris', qty: 40 },
  { date: '2026-11-27', time: '11:50', itemCode: 'ITM008', kind: 'teslim', qty: 180 },
  { date: '2026-11-30', time: '15:15', itemCode: 'ITM010', kind: 'mamul_girisi', qty: 150 },
  { date: '2026-12-01', time: '08:35', itemCode: 'ITM003', kind: 'cikis', qty: 180 },
  { date: '2026-12-01', time: '10:00', itemCode: 'ITM005', kind: 'giris', qty: 2000 },
  { date: '2026-12-02', time: '13:20', itemCode: 'ITM001', kind: 'cikis', qty: 95 },
  { date: '2026-12-03', time: '09:40', itemCode: 'ITM002', kind: 'cikis', qty: 280 },
  { date: '2026-12-03', time: '14:05', itemCode: 'ITM009', kind: 'teslim', qty: 150 },
  { date: '2026-12-04', time: '10:15', itemCode: 'ITM003', kind: 'cikis', qty: 40 }, // [19] hatalı giriş
  { date: '2026-12-04', time: '10:22', itemCode: 'ITM003', kind: 'ters_kayit', qty: 40, reverses: 19 },
  { date: '2026-12-04', time: '15:30', itemCode: 'ITM008', kind: 'teslim', qty: 220 },
  { date: '2026-12-05', time: '11:10', itemCode: 'ITM004', kind: 'cikis', qty: 9 },
  { date: '2026-12-06', time: '09:30', itemCode: 'ITM006', kind: 'cikis', qty: 12.4 },
  { date: '2026-12-07', time: '08:50', itemCode: 'ITM005', kind: 'cikis', qty: 1200 },
  { date: '2026-12-07', time: '14:45', itemCode: 'ITM010', kind: 'teslim', qty: 100 },
  { date: '2026-12-08', time: '10:40', itemCode: 'ITM001', kind: 'cikis', qty: 60 },
  { date: '2026-12-09', time: '09:05', itemCode: 'ITM002', kind: 'cikis', qty: 120 },
  { date: '2026-12-09', time: '11:30', itemCode: 'ITM007', kind: 'cikis', qty: 25 },
  { date: '2026-12-09', time: '16:20', itemCode: 'ITM009', kind: 'teslim', qty: 40 },
  { date: '2026-12-10', time: '08:45', itemCode: 'ITM003', kind: 'cikis', qty: 120 },
  { date: '2026-12-10', time: '13:55', itemCode: 'ITM004', kind: 'cikis', qty: 6.5 },
  { date: '2026-12-11', time: '09:15', itemCode: 'ITM006', kind: 'cikis', qty: 8.6 },
  { date: '2026-12-11', time: '15:50', itemCode: 'ITM008', kind: 'mamul_girisi', qty: 300, orderId: 'SP-2026-0109' },
]

const SEED_DIRECTION: Record<Exclude<StockTxKind, 'ters_kayit'>, number> = {
  giris: 1,
  mamul_girisi: 1,
  cikis: -1,
  teslim: -1,
}

function seedDirection(seed: TxSeed): number {
  if (seed.kind !== 'ters_kayit') return SEED_DIRECTION[seed.kind]
  const original = TX_SEEDS[seed.reverses ?? -1]
  return original && original.kind !== 'ters_kayit' ? -SEED_DIRECTION[original.kind] : 1
}

function buildItems(): Item[] {
  return ITEM_SEEDS.map(({ targetBalance, ...seed }) => {
    const net = TX_SEEDS.filter((tx) => tx.itemCode === seed.itemCode).reduce(
      (sum, tx) => sum + seedDirection(tx) * tx.qty,
      0,
    )
    return { ...seed, openingBalance: roundTo(targetBalance - net, 2), rop: computeRop(seed), active: true }
  })
}

/** Mamul hareketlerine, ürünü eşleşen teslim edilmiş geçmiş siparişleri bağlar. */
function orderForSeed(seed: TxSeed, orders: Order[], used: Set<string>): string | undefined {
  if (seed.orderId) return seed.orderId
  if (seed.kind !== 'mamul_girisi' && seed.kind !== 'teslim') return undefined
  const match = orders.find(
    (order) =>
      order.status === 'TESLIM_EDILDI' && order.productCode === seed.itemCode && !used.has(order.id) && order.dueDate <= seed.date,
  )
  if (match) used.add(match.id)
  return match?.id
}

// ---- Tohum: üretim kayıtları ----

interface ProductionSeed {
  machineCode: string
  date: string
  runTimeMin: number
  totalUnits: number
  goodUnits: number
  downtimeMin?: number
  orderId?: string
}

/** M1 toplamları: çalışma 15.337,8 dk · toplam 9.670 · sağlam 9.436 (OEE %72,3). */
const PRODUCTION_SEEDS: readonly ProductionSeed[] = [
  { machineCode: 'M1', date: '2026-11-20', runTimeMin: 3900, totalUnits: 2460, goodUnits: 2402, downtimeMin: 45 },
  { machineCode: 'M1', date: '2026-11-27', runTimeMin: 3850.5, totalUnits: 2430, goodUnits: 2371, downtimeMin: 60 },
  { machineCode: 'M1', date: '2026-12-04', runTimeMin: 3790.3, totalUnits: 2390, goodUnits: 2332, downtimeMin: 80, orderId: 'SP-2026-0106' },
  { machineCode: 'M1', date: '2026-12-11', runTimeMin: 3797, totalUnits: 2390, goodUnits: 2331, downtimeMin: 70 },
  { machineCode: 'M2', date: '2026-11-20', runTimeMin: 3720, totalUnits: 3050, goodUnits: 3012, downtimeMin: 50 },
  { machineCode: 'M2', date: '2026-11-27', runTimeMin: 3810, totalUnits: 3280, goodUnits: 3221, downtimeMin: 35 },
  { machineCode: 'M2', date: '2026-12-04', runTimeMin: 4010, totalUnits: 3860, goodUnits: 3790, downtimeMin: 40 },
  { machineCode: 'M2', date: '2026-12-11', runTimeMin: 3550, totalUnits: 2790, goodUnits: 2752, downtimeMin: 90 },
  { machineCode: 'M3', date: '2026-11-20', runTimeMin: 3600, totalUnits: 2080, goodUnits: 2041, downtimeMin: 55 },
  { machineCode: 'M3', date: '2026-11-27', runTimeMin: 3980, totalUnits: 2470, goodUnits: 2418, downtimeMin: 30 },
  { machineCode: 'M3', date: '2026-12-04', runTimeMin: 3700, totalUnits: 2290, goodUnits: 2247, downtimeMin: 45 },
  { machineCode: 'M3', date: '2026-12-11', runTimeMin: 2950, totalUnits: 1650, goodUnits: 1622, downtimeMin: 25, orderId: 'SP-2026-0111' },
  { machineCode: 'M4', date: '2026-11-20', runTimeMin: 2800, totalUnits: 3980, goodUnits: 3931, downtimeMin: 20 },
  { machineCode: 'M4', date: '2026-11-27', runTimeMin: 3400, totalUnits: 4960, goodUnits: 4897, downtimeMin: 25 },
  // Fire 74 / 1.200 = %6,2 > %5 → SP-2026-0108 Kalite İşareti (Kural Q)
  { machineCode: 'M4', date: '2026-12-04', runTimeMin: 960, totalUnits: 1200, goodUnits: 1126, downtimeMin: 15, orderId: 'SP-2026-0108' },
  { machineCode: 'M4', date: '2026-12-04', runTimeMin: 2700, totalUnits: 4300, goodUnits: 4251, downtimeMin: 15 },
  { machineCode: 'M4', date: '2026-12-11', runTimeMin: 3200, totalUnits: 4750, goodUnits: 4690, downtimeMin: 30, orderId: 'SP-2026-0113' },
  { machineCode: 'M5', date: '2026-11-20', runTimeMin: 3100, totalUnits: 2580, goodUnits: 2531, downtimeMin: 40 },
  { machineCode: 'M5', date: '2026-11-27', runTimeMin: 3550, totalUnits: 2990, goodUnits: 2902, downtimeMin: 35 },
  { machineCode: 'M5', date: '2026-12-04', runTimeMin: 3300, totalUnits: 2790, goodUnits: 2723, downtimeMin: 50, orderId: 'SP-2026-0121' },
  // Fire 165 / 1.500 = %11,0 > %10: siparişsiz kayıt, listede kritik fire örneği
  { machineCode: 'M5', date: '2026-12-11', runTimeMin: 1980, totalUnits: 1500, goodUnits: 1335, downtimeMin: 120 },
]

function buildProductionRecords(): ProductionRecord[] {
  return PRODUCTION_SEEDS.map((seed, index) => ({
    ...seed,
    id: `UK-${String(index + 1).padStart(4, '0')}`,
    scrapUnits: seed.totalUnits - seed.goodUnits,
    scrapRatePct: computeScrapRatePct(seed.totalUnits, seed.goodUnits),
    createdBy: MOCK_USERS.shift,
    createdAt: at(seed.date, '17:30'),
  }))
}

// ---- Kapasite (sunucu hesabı taklidi) ----

/** Yük hesabına girmeyen sipariş durumları: iptal ve bekletilen siparişler kapasite tüketmez. */
export const LOAD_EXCLUDED: ReadonlySet<OrderStatus> = new Set(['IPTAL', 'BEKLEMEDE'])

/** Makine × hafta yükü (spec §4.1). Kapasite modülü de bu fonksiyonu kullanır. */
export function computeCapacityCells(state: MockDbState): CapacityCell[] {
  return state.shiftCalendar.map((entry) => {
    const machine = state.machines.find((m) => m.machineCode === entry.machineCode)
    const requiredHours = roundTo(
      state.orders
        .filter((o) => o.machineCode === entry.machineCode && o.week === entry.week && !LOAD_EXCLUDED.has(o.status))
        .reduce((sum, o) => sum + o.qty * (machine?.processTimeHoursPerUnit ?? 0), 0),
      2,
    )
    const availableHours = entry.plannedHours - entry.plannedDowntimeHours
    const load = computeLoadPct(requiredHours, availableHours)
    const loadPct = load === 'hesaplanamaz' ? 0 : load
    const week = mockWeek(entry.week)
    return {
      ...entry,
      availableHours,
      requiredHours,
      loadPct,
      status: capacityStatusOf(loadPct, state.thresholds),
      machineName: machine?.name,
      weekStart: week.start,
      weekEnd: week.end,
      ...(load === 'hesaplanamaz' && { notComputable: true }),
    }
  })
}

function buildCapacityAndQualityAlerts(state: MockDbState): void {
  const seenCutoffWeek = 3 // 1–3. haftaların uyarıları planlamacı tarafından görülmüş
  for (const cell of computeCapacityCells(state)) {
    if (cell.status === 'normal' || cell.week > 4) continue
    const seen = cell.week <= seenCutoffWeek
    const createdAt = at(addDays(weekOf(cell.week).start, -3), '08:00')
    state.seq.alert += 1
    state.alerts.push({
      id: `UY-${String(state.seq.alert).padStart(4, '0')}`,
      type: 'kapasite',
      level: cell.status === 'asiri_yuk' ? 'kritik' : 'uyari',
      machineCode: cell.machineCode,
      week: cell.week,
      message: `${cell.machineCode} ${cell.week}. hafta yükü ${formatPercent(cell.loadPct)} (${formatDecimal(cell.requiredHours)} / ${formatDecimal(cell.availableHours)} saat).`,
      createdAt,
      seen,
      ...(seen && { seenBy: MOCK_USERS.planner, seenAt: at(addDays(weekOf(cell.week).start, -2), '09:30') }),
    })
  }
  for (const record of state.productionRecords) {
    if (!record.orderId || record.scrapRatePct <= state.thresholds.scrapWarnPct) continue
    state.seq.alert += 1
    state.alerts.push({
      id: `UY-${String(state.seq.alert).padStart(4, '0')}`,
      type: 'kalite',
      level: record.scrapRatePct > state.thresholds.scrapCriticalPct ? 'kritik' : 'uyari',
      machineCode: record.machineCode,
      orderId: record.orderId,
      message: `${record.orderId} fire oranı ${formatPercent(record.scrapRatePct)} (${formatInteger(record.scrapUnits)} / ${formatInteger(record.totalUnits)} adet).`,
      createdAt: record.createdAt,
      seen: false,
    })
  }
}

/** Vardiya takviminde tanımlı haftalar, tarihleriyle (tohum + sonradan eklenen haftalar). */
export function mockWeeksOf(state: Readonly<MockDbState>): MockWeek[] {
  return [...new Set(state.shiftCalendar.map((entry) => entry.week))].sort((a, b) => a - b).map(mockWeek)
}

// ---- Tohum: kullanıcılar ----

/** Tüm tohum hesaplarının parolası (girişteki demo butonları, src/mocks/auth.ts). */
export const MOCK_PASSWORD = 'prototip'

const USER_SEEDS: readonly Omit<MockUserRecord, 'passwordDigest'>[] = [
  { id: 'u1', username: MOCK_USERS.planner, fullName: 'Planlama Sorumlusu A', role: 'planlamaci', status: 'aktif', createdAt: at('2026-11-02', '09:00'), lastLoginAt: at('2026-12-12', '08:05') },
  { id: 'u2', username: MOCK_USERS.manager, fullName: 'Tesis Yöneticisi', role: 'yonetici', status: 'aktif', createdAt: at('2026-11-02', '09:00'), lastLoginAt: at('2026-12-11', '17:40') },
  { id: 'u3', username: MOCK_USERS.warehouse, fullName: 'Depo Sorumlusu A', role: 'depo_sorumlusu', status: 'aktif', createdAt: at('2026-11-02', '09:10'), lastLoginAt: at('2026-12-11', '15:48') },
  { id: 'u4', username: MOCK_USERS.shift, fullName: 'Vardiya Amiri A', role: 'vardiya_amiri', status: 'aktif', createdAt: at('2026-11-02', '09:15'), lastLoginAt: at('2026-12-11', '17:32') },
  { id: 'u5', username: 'vardiya02', fullName: 'Vardiya Amiri B (gece)', role: 'vardiya_amiri', status: 'aktif', createdAt: at('2026-11-09', '10:00'), lastLoginAt: at('2026-12-10', '23:55') },
  { id: 'u6', username: 'depo02', fullName: 'Depo Sorumlusu B', role: 'depo_sorumlusu', status: 'aktif', createdAt: at('2026-11-09', '10:05') },
  { id: 'u7', username: 'planlamaci02', fullName: 'Planlama Sorumlusu B', role: 'planlamaci', status: 'pasif', createdAt: at('2026-11-03', '11:20'), lastLoginAt: at('2026-11-27', '16:10'), updatedAt: at('2026-11-30', '09:00'), updatedBy: MOCK_USERS.manager },
]

function buildUsers(): MockUserRecord[] {
  return USER_SEEDS.map((user) => ({ ...user, passwordDigest: digestPassword(user.username, MOCK_PASSWORD) }))
}

// ---- Tohum: denetim kaydı ----

/**
 * Tohum verisinden geçmiş denetim kaydı (R14): stok hareketleri, sipariş açılışları ve kararları,
 * üretim kayıtları ve birkaç yönetim işlemi. Kayıtlar zaman sırasına göre eklenir.
 */
function seedAuditLog(state: MockDbState): void {
  const drafts: (AuditDraft & { at: string; user: string })[] = [
    { at: at('2026-11-02', '09:00'), user: MOCK_USERS.manager, module: 'yonetim', action: 'ekleme', entity: 'Kullanıcı', entityId: MOCK_USERS.planner, summary: 'Kullanıcı oluşturuldu: Planlamacı.' },
    { at: at('2026-11-02', '09:10'), user: MOCK_USERS.manager, module: 'yonetim', action: 'ekleme', entity: 'Kullanıcı', entityId: MOCK_USERS.warehouse, summary: 'Kullanıcı oluşturuldu: Depo Sorumlusu.' },
    { at: at('2026-11-02', '09:15'), user: MOCK_USERS.manager, module: 'yonetim', action: 'ekleme', entity: 'Kullanıcı', entityId: MOCK_USERS.shift, summary: 'Kullanıcı oluşturuldu: Vardiya Amiri.' },
    { at: at('2026-11-02', '09:30'), user: MOCK_USERS.manager, module: 'yonetim', action: 'guncelleme', entity: 'Eşik Parametreleri', entityId: 'parametreler', summary: 'Varsayılan eşikler yüklendi: kapasite %85 / %100, fire %5 / %10, hizmet düzeyi %95 (z = 1,65).' },
    { at: at('2026-11-30', '09:00'), user: MOCK_USERS.manager, module: 'yonetim', action: 'guncelleme', entity: 'Kullanıcı', entityId: 'planlamaci02', summary: 'Durum: Aktif → Pasif', reason: 'Görev değişikliği.' },
  ]
  for (const tx of state.stockTxs) {
    const item = state.items.find((i) => i.itemCode === tx.itemCode)
    const reversal = tx.kind === 'ters_kayit'
    drafts.push({
      at: tx.createdAt,
      user: tx.createdBy,
      module: 'stok',
      action: reversal ? 'ters_kayit' : 'ekleme',
      entity: 'Stok İşlemi',
      entityId: tx.id,
      summary: `${tx.itemCode}${item ? ` ${item.name}` : ''}: ${formatDecimal(tx.qty)} ${item?.unit ?? ''}`.trim() + (reversal ? ` (${tx.reversesTxId} düzeltmesi)` : ''),
      ...(reversal && { reason: 'Hatalı miktar girişi düzeltildi.' }),
    })
  }
  for (const tr of state.orderTransitions) {
    const opened = tr.from === null && !tr.orderId.match(/^SP-2026-0(0|10[0-5])/)
    const decision = tr.from === 'KARAR_BEKLIYOR' && tr.byUser === MOCK_USERS.manager
    if (!opened && !decision) continue
    drafts.push({
      at: tr.at,
      user: tr.byUser,
      module: 'siparis',
      action: decision ? 'karar' : 'ekleme',
      entity: 'Sipariş',
      entityId: tr.orderId,
      summary: decision ? `Karar: ${tr.to === 'IPTAL' ? 'İptal' : tr.to === 'BEKLEMEDE' ? 'Beklet' : 'Onayla'}` : `Sipariş açıldı (${tr.to === 'ONAYLANDI' ? 'otomatik onay' : 'karar bekliyor'}).`,
      ...(tr.reason && decision && { reason: tr.reason }),
    })
  }
  for (const record of state.productionRecords.slice(-10)) {
    drafts.push({
      at: record.createdAt,
      user: record.createdBy,
      module: 'uretim',
      action: 'ekleme',
      entity: 'Üretim Kaydı',
      entityId: record.id,
      summary: `${record.machineCode}: ${formatInteger(record.totalUnits)} adet, fire ${formatPercent(record.scrapRatePct)}.`,
    })
  }
  drafts.push({ at: at('2026-12-08', '11:30'), user: MOCK_USERS.planner, module: 'ana_veri', action: 'guncelleme', entity: 'Vardiya Takvimi', entityId: 'M3#4', summary: 'Planlı duruş: 4 → 0 saat (bakım ertelendi).' })
  drafts.push({ at: at('2026-12-09', '14:20'), user: MOCK_USERS.planner, module: 'ana_veri', action: 'guncelleme', entity: 'Kalem', entityId: 'ITM007', summary: 'Tedarik süresi: 6 → 7 gün; ROP yeniden hesaplandı.' })
  drafts.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  for (const draft of drafts) appendAudit(state, draft)
}

// ---- Tohum kurulumu ----

function buildSeed(): MockDbState {
  const { orders, transitions } = buildOrders()
  const state: MockDbState = {
    schemaVersion: SCHEMA_VERSION,
    items: buildItems(),
    bom: BOM.map((line) => ({ ...line })),
    machines: MACHINES.map((machine) => ({ ...machine, defaultWeeklyHours: 80, active: true })),
    shiftCalendar: buildShiftCalendar(),
    stockTxs: [],
    orders,
    orderTransitions: transitions,
    productionRecords: buildProductionRecords(),
    alerts: [],
    thresholds: { ...DEFAULT_THRESHOLDS },
    thresholdsMeta: { revision: 1, updatedBy: MOCK_USERS.manager, updatedAt: at('2026-11-02', '09:30') },
    lowStockAlertByItem: {},
    users: buildUsers(),
    auditLogs: [],
    imports: [],
    seq: { tx: 0, alert: 0, production: PRODUCTION_SEEDS.length, order: 122, audit: 0, user: USER_SEEDS.length, import: 0 },
  }

  // Stok hareketleri gerçek kayıt akışından geçer: bakiye, eşik geçişi ve uyarılar tutarlı oluşur.
  const usedOrders = new Set<string>()
  const createdIds: string[] = []
  for (const seed of TX_SEEDS) {
    const createdAt = at(seed.date, seed.time)
    const result = applyStockTx(
      state,
      {
        itemCode: seed.itemCode,
        qty: seed.qty,
        kind: seed.kind,
        date: seed.date,
        orderId: orderForSeed(seed, state.orders, usedOrders),
        deliveredAt: seed.kind === 'teslim' ? seed.date : undefined,
        reversesTxId: seed.reverses !== undefined ? createdIds[seed.reverses] : undefined,
      },
      { actor: MOCK_USERS.warehouse, createdAt, seed: true },
    )
    createdIds.push(result.tx.id)
  }

  // Kapanmış (bakiye ROP üstüne dönmüş) geçişlerin uyarıları planlamacı tarafından görülmüş sayılır.
  const openIds = new Set(Object.values(state.lowStockAlertByItem))
  for (const alert of state.alerts) {
    if (openIds.has(alert.id)) continue
    alert.seen = true
    alert.seenBy = MOCK_USERS.planner
    alert.seenAt = at(alert.createdAt.slice(0, 10), '17:00')
  }

  buildCapacityAndQualityAlerts(state)
  seedAuditLog(state)
  return state
}

// ---- Depo ----

function load(): MockDbState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MockDbState>
      if (parsed.schemaVersion === SCHEMA_VERSION) return parsed as MockDbState
    }
  } catch {
    // Bozuk veya erişilemeyen kayıt: tohumdan yeniden kurulur.
  }
  return buildSeed()
}

function persist(next: MockDbState): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Depolama kapalı veya dolu: veri yalnızca bellekte kalır.
  }
}

let state: MockDbState | null = null

function current(): MockDbState {
  state ??= load()
  return state
}

export const mockDb = {
  /** Salt okunur anlık görüntü. Döndürülen nesneyi değiştirmeyin; `update` kullanın. */
  get(): Readonly<MockDbState> {
    return current()
  },

  /**
   * Atomik güncelleme: değiştirici bir kopya üzerinde çalışır; hata fırlatırsa hiçbir şey
   * kaydedilmez. Başarılı güncellemeden sonra revizyon artar ve ekranlar sorgularını yeniler.
   * `audit` verilirse dönen taslaklar aynı adımda denetim kaydına eklenir (R14).
   */
  update<T>(
    mutator: (draft: MockDbState) => T,
    audit?: (result: T, draft: MockDbState) => AuditDraft | readonly AuditDraft[] | null,
  ): T {
    const draft = structuredClone(current())
    const result = mutator(draft)
    const entries = audit?.(result, draft)
    if (entries) {
      const list = (Array.isArray(entries) ? entries : [entries]) as readonly AuditDraft[]
      for (const entry of list) appendAudit(draft, entry)
    }
    state = draft
    persist(draft)
    bumpRevision()
    return result
  },

  /** Mock veriyi tohum durumuna döndürür. */
  reset(): void {
    try {
      sessionStorage.removeItem(STORAGE_KEY)
    } catch {
      // yok sayılır
    }
    state = buildSeed()
    bumpRevision()
  },
}

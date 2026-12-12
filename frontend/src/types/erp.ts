// Kaynak: docs/erp-spec.md §5 (Örnek Veri Şemaları).
// Alan adları İngilizce, UI etiketleri Türkçedir. Tarihler API'de ISO 8601, UI'da gg.aa.yyyy.
// "API:" notu = biçimi API sözleşmesinde kesinleşecek alan (spec §6).

// ---- Roller ----
export type Role = 'planlamaci' | 'yonetici' | 'depo_sorumlusu' | 'vardiya_amiri'

export const ROLES: readonly Role[] = ['planlamaci', 'yonetici', 'depo_sorumlusu', 'vardiya_amiri']

export const ROLE_LABELS: Record<Role, string> = {
  planlamaci: 'Planlamacı',
  yonetici: 'Yönetici',
  depo_sorumlusu: 'Depo Sorumlusu',
  vardiya_amiri: 'Vardiya Amiri',
}

export interface User {
  id: string
  username: string
  role: Role
  createdAt: string
  // parola istemciye hiç gelmez; sunucuda tuzlanmış özet (R17)
}

export interface LoginRequest {
  username: string
  password: string
}

// ---- Ana veri ----
/** Kalem tipi (spec §6.7). API: RAW → malzeme, FINISHED → mamul. */
export type ItemType = 'malzeme' | 'mamul'

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  malzeme: 'Malzeme',
  mamul: 'Mamul',
}

export interface Item {
  itemCode: string // "ITM001"
  name: string
  unit: string // API: birim listesi
  openingBalance: number
  avgDailyDemand: number // d, birim/gün
  demandStdDev: number // σd
  leadTimeDays: number // L, gün
  serviceLevel: number // 0.95 → z = 1.65
  rop: number // sunucuda hesaplanır, salt-okunur
  // API (spec §6.7): kalem tipi, birim değer ve EOQ girdileri
  itemType?: ItemType
  unitCost?: number // birim değer (TL), stok devir hızı için
  orderCost?: number // S: sipariş başına maliyet (TL)
  holdingCostPerYear?: number // H: birim başına yıllık elde tutma maliyeti (TL)
}

export interface BomLine {
  // tek seviyeli ürün ağacı (Kural M)
  productCode: string
  materialCode: string
  qtyPerUnit: number
}

export interface Machine {
  machineCode: string // "M1"
  name: string
  idealCycleTimeMin: number // dk/adet
  processTimeHoursPerUnit: number // saat/adet (API: ürün bazlı olabilir)
}

export interface ShiftCalendar {
  machineCode: string
  week: number // API: hafta biçimi
  plannedHours: number
  plannedDowntimeHours: number
}

// ---- Stok ----
export type StockTxKind = 'giris' | 'cikis' | 'mamul_girisi' | 'teslim' | 'ters_kayit' // API: kesin liste

export const STOCK_TX_KIND_LABELS: Record<StockTxKind, string> = {
  giris: 'Giriş',
  cikis: 'Çıkış',
  mamul_girisi: 'Mamul Girişi',
  teslim: 'Teslim',
  ters_kayit: 'Ters Kayıt',
}

export interface StockTxRequest {
  // POST /api/stock-tx
  itemCode: string
  qty: number // > 0
  kind: StockTxKind
  date: string
  orderId?: string // mamul girişi / teslim
  deliveredAt?: string // teslim
}

export interface StockTx extends StockTxRequest {
  id: string
  reversesTxId?: string // ters kayıt bağlantısı
  createdBy: string
  createdAt: string
}

export interface StockTxResponse {
  newBalance: number
  alert: Alert | null
}

export type StockStatus = 'normal' | 'dusuk_stok' | 'kritik'

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  normal: 'Normal',
  dusuk_stok: 'Düşük Stok',
  kritik: 'Kritik',
}

export interface StockBalance {
  itemCode: string
  name: string
  unit: string
  balance: number
  rop: number
  status: StockStatus // kritik: balance = 0; dusuk_stok: 0 < balance ≤ rop
  suggestedOrderQty?: number // EOQ (R15)
  lastTxBy?: string
  lastTxAt?: string
  itemType?: ItemType
  /** Açık düşük stok uyarısının zamanı (ROP Altındaki Kalemler, spec §3.6). */
  alertAt?: string
}

/** Hareketin bakiyeye etkisi: +1 artırır, −1 azaltır. Sunucu/servis katmanı belirler. */
export type StockTxDirection = 1 | -1

/** Stok İşlem Defteri satırı (spec §3.5): işlem + kalem bilgisi. */
export interface StockTxRow extends StockTx {
  itemName: string
  unit: string
  direction: StockTxDirection
  /** Bu kaydı düzelten ters kaydın id'si; varsa yeniden ters kayıt alınamaz. */
  reversedByTxId?: string
}

export interface StockTxFilter {
  from?: string // yyyy-aa-gg, işlem tarihi
  to?: string
  /** Kalem kodu veya adında geçen metin. */
  itemQuery?: string
  kind?: StockTxKind
}

/** Kaydetmeden önce sunucudan gelen bakiye önizlemesi (spec §3.4, §6 madde 4). */
export interface StockTxPreview {
  itemCode: string
  unit: string
  rop: number
  currentBalance: number
  newBalance: number
  currentStatus: StockStatus
  newStatus: StockStatus
}

/** Uyarının bu kayıtla oluşturulduğunu mu, düzeyinin mi yükseldiğini belirtir. */
export type AlertChange = 'created' | 'escalated'

/** `POST /api/stock-tx` yanıtı + ekranda gösterilen ek alanlar. */
export interface StockTxResult extends StockTxResponse {
  tx: StockTx
  unit: string
  rop: number
  status: StockStatus
  alertChange: AlertChange | null
}

// ---- Sipariş ----
export type OrderStatus =
  | 'KARAR_BEKLIYOR'
  | 'ONAYLANDI'
  | 'BEKLEMEDE'
  | 'IPTAL'
  | 'URETIME_VERILDI'
  | 'URETIMDE'
  | 'STOKTA'
  | 'TESLIM_EDILDI'

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  KARAR_BEKLIYOR: 'Karar Bekliyor',
  ONAYLANDI: 'Onaylandı',
  BEKLEMEDE: 'Beklemede',
  IPTAL: 'İptal',
  URETIME_VERILDI: 'Üretime Verildi',
  URETIMDE: 'Üretimde',
  STOKTA: 'Stokta',
  TESLIM_EDILDI: 'Teslim Edildi',
}

export interface OrderRequest {
  productCode: string
  qty: number
  dueDate: string // termin
  machineCode: string
  week: number
}

export interface Order extends OrderRequest {
  id: string // API: sipariş no biçimi
  status: OrderStatus
  flags: {
    /** V Termin: teslim tarihi planlı haftanın başlangıcından önce (ön yüz eki, [Karar] 12.12.2026). */
    dueDateRisk: boolean
    materialShort: boolean // Malzeme Yetersiz
    capacityWarning: boolean // %85–100
    overload: boolean // > %100
    qualityFlag: boolean // fire > %5
  }
  deliveredAt?: string
}

export type OrderFlag = keyof Order['flags']

export const ORDER_FLAG_LABELS: Record<OrderFlag, string> = {
  dueDateRisk: 'Termin Riski',
  materialShort: 'Malzeme Yetersiz',
  capacityWarning: 'Yük Uyarısı',
  overload: 'Aşırı Yük',
  qualityFlag: 'Kalite İşareti',
}

/** Ekranda gösterim sırası: V → M → C → Kalite. */
export const ORDER_FLAG_ORDER: readonly OrderFlag[] = [
  'dueDateRisk',
  'materialShort',
  'overload',
  'capacityWarning',
  'qualityFlag',
]

/** Otomatik onayı engelleyen bayraklar: en az biri varsa sipariş KARAR_BEKLIYOR açılır. */
export const BLOCKING_ORDER_FLAGS: readonly OrderFlag[] = ['dueDateRisk', 'materialShort', 'overload']

export interface OrderTransition {
  orderId: string
  from: OrderStatus | null
  to: OrderStatus
  byUser: string
  at: string
  reason?: string
}

export type ManagerDecision = 'onayla' | 'tasi' | 'beklet' | 'reddet'

export const MANAGER_DECISION_LABELS: Record<ManagerDecision, string> = {
  onayla: 'Onayla',
  tasi: 'Başka Hafta veya Makineye Taşı',
  beklet: 'Beklet',
  reddet: 'Reddet',
}

export interface ManagerDecisionRequest {
  orderId: string
  decision: ManagerDecision
  /** Beklet ve Reddet'te zorunlu; Onayla'da opsiyonel ([Karar] 12.12.2026). */
  reason: string
  newWeek?: number // tasi
  newMachineCode?: string // tasi
}

/** Ekranda sunulan yönetici kararları (Taşı bu sürümde sunulmaz). */
export type OfferedDecision = Exclude<ManagerDecision, 'tasi'>

/** Karar aksiyonlarının buton etiketleri (Reddet → "İptal Et", sonuç İPTAL). */
export const DECISION_ACTION_LABELS: Record<OfferedDecision, string> = {
  onayla: 'Onayla',
  beklet: 'Beklet',
  reddet: 'İptal Et',
}

/** Kararın siparişi taşıyacağı durum (spec §4.5). */
export const DECISION_RESULT_STATUS: Record<ManagerDecision, OrderStatus> = {
  onayla: 'ONAYLANDI',
  tasi: 'ONAYLANDI',
  beklet: 'BEKLEMEDE',
  reddet: 'IPTAL',
}

/** Yönetici kararı verilebilen durumlar. */
export const DECIDABLE_STATUSES: readonly OrderStatus[] = ['KARAR_BEKLIYOR', 'BEKLEMEDE']

/** Sipariş Listesi / Karar Bekleyenler satırı: sipariş + ürün adı + son durum geçişi (spec §3.7 "Son Geçiş"). */
export interface OrderRow extends Order {
  productName: string
  unit: string
  machineName?: string
  weekStart?: string // yyyy-aa-gg
  weekEnd?: string
  lastTransition?: Pick<OrderTransition, 'to' | 'byUser' | 'at' | 'reason'>
  createdBy?: string
  createdAt?: string
  /** Sunucu kayıt kimliği; sipariş numarasından farklıysa (API) aksiyon URL'lerinde kullanılır. */
  apiId?: string
}

/** Sipariş kuralları: V Termin · M Malzeme · C Kapasite. */
export type OrderRuleCode = 'V' | 'M' | 'C'

export const ORDER_RULE_LABELS: Record<OrderRuleCode, string> = {
  V: 'Termin',
  M: 'Malzeme',
  C: 'Kapasite',
}

/** `basarisiz`: onayı engeller (KARAR_BEKLIYOR) · `uyari`: engellemez · `bilinmiyor`: sunucu kayıtta kontrol eder. */
export type OrderRuleOutcome = 'gecti' | 'uyari' | 'basarisiz' | 'bilinmiyor'

export interface OrderRuleCheck {
  rule: OrderRuleCode
  outcome: OrderRuleOutcome
  /** Tek satırlık gerekçe, ör. "M3 4. hafta yükü %57,8 → %106,0". */
  summary: string
}

/** Kural M: ürün ağacındaki bir malzemenin gereken miktarı ve serbest stoğu. */
export interface OrderMaterialCheck {
  materialCode: string
  materialName: string
  unit: string
  requiredQty: number
  /** Serbest stok (API: tanımı sözleşmede kesinleşecek; mock: güncel bakiye). */
  freeQty: number
  rop: number
  short: boolean
  /** Sipariş karşılanırsa bakiye ROP'a veya altına iner (düşük stok uyarısı beklenir). */
  reachesRop: boolean
}

/** Kural C: makine-hafta yükü bu sipariş olmadan ve bu siparişle. */
export interface OrderCapacityCheck {
  machineCode: string
  week: number
  availableHours: number
  baseRequiredHours: number
  addedHours: number
  baseLoadPct: KpiValue
  newLoadPct: KpiValue
  status: CapacityStatus | 'hesaplanamaz'
}

/** V/M/C ön kontrolü (kaydetmeden önce) veya kayıtlı siparişin güncel kural durumu. */
export interface OrderEvaluation {
  checks: Record<OrderRuleCode, OrderRuleCheck>
  /** Kuralların ürettiği bayraklar (Kalite İşareti üretim kaydından gelir, burada false). */
  flags: Order['flags']
  resultingStatus: Extract<OrderStatus, 'ONAYLANDI' | 'KARAR_BEKLIYOR'>
  materials: OrderMaterialCheck[]
  capacity: OrderCapacityCheck | null
  weekStart?: string
  weekEnd?: string
  /** false: ön kontrol uç noktası yok; M ve C sonucu kayıtta sunucudan gelir. */
  complete: boolean
}

export interface OrderCreateResult {
  order: Order
  evaluation: OrderEvaluation
}

/** Üretime vermede düşülen malzeme (spec §3.7 "malzeme stok çıkışıyla düşülür"). */
export interface MaterialIssue {
  txId: string
  materialCode: string
  materialName: string
  unit: string
  qty: number
  newBalance: number
  alert: Alert | null
}

export interface OrderReleaseResult {
  order: Order
  issues: MaterialIssue[]
}

/** Karar Bekleyenler satırı: sipariş + güncel V/M/C gerekçesi (spec §3.8). */
export interface DecisionQueueRow extends OrderRow {
  evaluation: OrderEvaluation
}

/** Sipariş Detayı (spec §3.7): alanlar + geçiş kaydı + bağlı üretim ve stok kayıtları. */
export interface OrderDetail {
  order: OrderRow
  transitions: OrderTransition[]
  productionRecords: ProductionRecord[]
  production: {
    totalUnits: number
    goodUnits: number
    scrapUnits: number
    /** Üretim kaydı yoksa null. */
    scrapRatePct: number | null
  }
  stockTxs: StockTx[]
  stock: {
    /** Mamul girişi yapılan sağlam adet. */
    receivedQty: number
    deliveredQty: number
    /** Üretime vermede düşülen malzemeler. */
    materialIssuedTxCount: number
  }
  /** Açık siparişlerde güncel V/M/C durumu; kapanmış siparişlerde null. */
  evaluation: OrderEvaluation | null
}

// ---- Üretim ----
export interface ProductionRecordRequest {
  machineCode: string
  date: string
  runTimeMin: number
  totalUnits: number // tam sayı
  goodUnits: number // ≤ totalUnits
  downtimeMin?: number
  orderId?: string // opsiyonel (Q kuralı)
}

export interface ProductionRecord extends ProductionRecordRequest {
  id: string
  scrapUnits: number // = totalUnits − goodUnits (otomatik)
  scrapRatePct: number
  createdBy: string
  createdAt: string
  // operatör kimliği yok (H8)
}

/** Üretim Kayıtları filtresi (spec §3.10): dönem + makine. */
export interface ProductionRecordFilter {
  from?: string // yyyy-aa-gg, üretim tarihi
  to?: string
  machineCode?: string
}

/** Fire oranı eşik düzeyi (spec §4.2): uyarı > %5, kritik > %10. */
export type ScrapLevel = 'normal' | 'uyari' | 'kritik'

export const SCRAP_LEVEL_LABELS: Record<ScrapLevel, string> = {
  normal: 'Normal',
  uyari: 'Fire Uyarısı',
  kritik: 'Kritik Fire',
}

/** Formdaki salt-okunur hurda adet ve anlık fire oranı (spec §3.10 [Karar]). */
export interface ScrapPreview {
  scrapUnits: number
  scrapRatePct: number
  level: ScrapLevel
}

/** Kaydedilen üretim kaydı + Kural Q sonucu (spec §4.2, §4.5). */
export interface ProductionRecordResult {
  record: ProductionRecord
  /** Kayıtla oluşan veya düzeyi yükselen kalite uyarısı. */
  qualityAlert: Alert | null
  alertChange: AlertChange | null
  /** Bağlı siparişin bu kayıttan sonraki toplam fire oranı (%). */
  orderScrapRatePct?: number
  /** Siparişe bu kayıtla Kalite İşareti eklendi. */
  qualityFlagAdded: boolean
  /** İlk üretim kaydıyla sipariş ÜRETİME VERİLDİ → ÜRETİMDE geçti (spec §4.5). */
  orderStatusChange?: { from: OrderStatus; to: OrderStatus }
}

// ---- Kapasite ----
export type CapacityStatus = 'normal' | 'yuk_uyarisi' | 'asiri_yuk'

export const CAPACITY_STATUS_LABELS: Record<CapacityStatus, string> = {
  normal: 'Normal',
  yuk_uyarisi: 'Yük Uyarısı',
  asiri_yuk: 'Aşırı Yük',
}

export interface CapacityCell {
  machineCode: string
  week: number
  plannedHours: number
  plannedDowntimeHours: number
  availableHours: number
  requiredHours: number
  loadPct: number
  status: CapacityStatus // yuk_uyarisi: 85–100; asiri_yuk: > 100
  // Ön yüz ekleri (v_machine_week_load'da varsa doldurulur):
  machineName?: string
  weekStart?: string // yyyy-aa-gg; dönem filtresi için (API: hafta biçimi, spec §6.10)
  weekEnd?: string
  /** Kullanılabilir saat yok: yük yerine "Hesaplanamaz" gösterilir (R18). */
  notComputable?: boolean
}

export interface CapacityWeek {
  week: number
  start?: string
  end?: string
}

export interface MachineOption {
  machineCode: string
  name: string
}

/** Kapasite ekranının üst kartları (spec §3.9). */
export interface CapacitySummary {
  /** Dönem ortalaması en yüksek makine; veri yoksa null. */
  peakMachineCode: string | null
  peakAvgLoadPct: number | null
  /** En yüklü makinenin en yüksek yüklü haftası. */
  peakWeek: { week: number; loadPct: number } | null
  /** Yük > %100 makine-hafta sayısı. */
  overloadCount: number
  /** %85 ≤ yük ≤ %100 makine-hafta sayısı. */
  warningCount: number
}

export interface CapacityOverview {
  cells: CapacityCell[]
  machines: MachineOption[]
  weeks: CapacityWeek[]
  summary: CapacitySummary
}

// ---- KPI ----
export type KpiValue = number | 'hesaplanamaz'

export const NOT_CALCULABLE_LABEL = 'Hesaplanamaz'

export interface KpiCard {
  key: 'oee' | 'kullanim_orani' | 'fire_orani' | 'stok_devir_hizi' | 'zamaninda_teslim'
  label: string
  value: KpiValue
  unit: '%' | 'kez'
  formula: string
  period: { from: string; to: string }
  lastUpdated: string
  components?: {
    availability: KpiValue
    performance: KpiValue
    quality: KpiValue
  } // OEE
}

export type KpiKey = KpiCard['key']

export const KPI_LABELS: Record<KpiKey, string> = {
  oee: 'OEE',
  kullanim_orani: 'Kullanım Oranı',
  fire_orani: 'Fire Oranı',
  stok_devir_hizi: 'Stok Devir Hızı',
  zamaninda_teslim: 'Zamanında Teslim',
}

/** Kartların ekrandaki sırası (spec §3.2, §3.11). */
export const KPI_ORDER: readonly KpiKey[] = [
  'oee',
  'kullanim_orani',
  'fire_orani',
  'stok_devir_hizi',
  'zamaninda_teslim',
]

export const KPI_UNITS: Record<KpiKey, KpiCard['unit']> = {
  oee: '%',
  kullanim_orani: '%',
  fire_orani: '%',
  stok_devir_hizi: 'kez',
  zamaninda_teslim: '%',
}

/** spec §4.1 formül metinleri. Sunucu `formula` göndermezse kartta bu metin gösterilir. */
export const KPI_FORMULAS: Record<KpiKey, string> = {
  oee: 'OEE = Kullanılabilirlik × Performans × Kalite',
  kullanim_orani: 'Üretim süresi ÷ planlanmış zaman (planlı duruş hariç)',
  fire_orani: 'Hurda adet ÷ toplam adet (hurda adet = toplam − sağlam)',
  stok_devir_hizi: 'Dönem tüketim değeri ÷ ((açılış + kapanış envanter değeri) ÷ 2)',
  zamaninda_teslim:
    'Termininde veya önce teslim edilen ÷ dönemde teslim edilen tüm siparişler; açık kalan gecikmiş siparişler paydaya dahildir, zamanında sayılmaz',
}

export type OeeComponentKey = keyof NonNullable<KpiCard['components']>

export const OEE_COMPONENT_LABELS: Record<OeeComponentKey, string> = {
  availability: 'Kullanılabilirlik',
  performance: 'Performans',
  quality: 'Kalite',
}

export const OEE_COMPONENT_FORMULAS: Record<OeeComponentKey, string> = {
  availability: 'Çalışma süresi ÷ planlanan üretim süresi',
  performance: '(İdeal çevrim süresi × toplam adet) ÷ çalışma süresi',
  quality: 'Sağlam adet ÷ toplam adet',
}

export interface MachineKpiRow {
  machineCode: string
  plannedMin: number
  runTimeMin: number
  idealCycleTimeMin: number
  totalUnits: number
  goodUnits: number
  availabilityPct: KpiValue
  performancePct: KpiValue
  qualityPct: KpiValue
  oeePct: KpiValue
  utilizationPct: KpiValue
  // Ön yüz eki (yanıtta varsa doldurulur). Operatör kimliği bu satırda yer almaz (H8).
  machineName?: string
}

/** KPI Özeti ekranı (spec §3.11): tesis geneli kartlar + makine satırları. */
export interface KpiOverview {
  cards: KpiCard[]
  machines: MachineKpiRow[]
  period: { from: string; to: string }
  dataAsOf: string
}

// ---- Uyarı ----
export type AlertType = 'dusuk_stok' | 'kapasite' | 'kalite'
export type AlertLevel = 'uyari' | 'kritik'

export const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  dusuk_stok: 'Düşük Stok',
  kapasite: 'Kapasite',
  kalite: 'Kalite',
}

export const ALERT_LEVEL_LABELS: Record<AlertLevel, string> = {
  uyari: 'Uyarı',
  kritik: 'Kritik',
}

export interface Alert {
  id: string
  type: AlertType
  level: AlertLevel
  itemCode?: string
  machineCode?: string
  week?: number
  orderId?: string
  message: string
  createdAt: string
  seen: boolean
  seenBy?: string
  seenAt?: string
}

// ---- Pano ----
/** Kalite işareti çıkan sipariş + panoda gösterilen fire özeti (Kural Q, spec §3.2). */
export interface QualityFlaggedOrder extends Order {
  // Ön yüz ekleri (yanıtta varsa doldurulur):
  producedUnits?: number // siparişe bağlı üretim kayıtlarının toplam adedi
  scrapUnits?: number
  scrapRatePct?: number // siparişin toplam fire oranı
}

export interface DashboardResponse {
  // GET /api/dashboard?from=&to=
  stock?: { belowRop: StockBalance[]; activeAlertCount: number } // planlamaci, yonetici, depo
  capacity?: {
    cells: CapacityCell[]
    peakMachineCode: string
    /** Ön yüz eki: görülmemiş aktif kapasite uyarısı sayısı. */
    activeAlertCount?: number
  } // planlamaci, yonetici, vardiya
  kpis?: KpiCard[] // planlamaci, yonetici
  qualityFlaggedOrders?: QualityFlaggedOrder[]
  dataAsOf: string
}

// ---- Parametreler ----
export interface ThresholdParams {
  capacityWarnPct: number // 85
  capacityCriticalPct: number // 100
  scrapWarnPct: number // 5
  scrapCriticalPct: number // 10
  defaultServiceLevel: number // 0.95
}

// ---- CSV ----
export interface ImportPreview {
  totalRows: number
  validRows: number
  errors: { row: number; field?: string; message: string }[]
}

export interface ImportResult {
  importId: string // geri alma için
  acceptedRows: number
  errors: { row: number; field?: string; message: string }[]
}

// ---- Denetim ----
export type AuditAction = 'ekleme' | 'guncelleme'

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  ekleme: 'Ekleme',
  guncelleme: 'Güncelleme',
}

export interface AuditEntry {
  id: string
  user: string
  action: AuditAction
  entity: string
  entityId: string
  at: string
}

// ---- Hata yanıtı ----
export interface ApiError {
  // API: kesin biçim
  message: string // kullanıcıya gösterilecek Türkçe mesaj (R8)
  fieldErrors?: Record<string, string>
}

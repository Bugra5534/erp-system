// Route, menü ve yetki için tek kaynak (spec §2.2). Sol menü, rol korumalı
// route'lar ve yer tutucu sayfalar bu listeden üretilir.
import {
  ArrowLeftRight,
  BellRing,
  BookOpenText,
  Boxes,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  ClipboardPen,
  Factory,
  FileDown,
  FilePlus,
  FileText,
  FileUp,
  Gauge,
  Gavel,
  History,
  LayoutDashboard,
  Package,
  PackageSearch,
  SlidersHorizontal,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { Role } from '../types/erp'
import {
  ALL_ROLES,
  CAPACITY_VIEW_ROLES,
  MANAGER_ONLY,
  MASTER_DATA_ROLES,
  OFFICE_ROLES,
  SHIFT_ONLY,
  STOCK_VIEW_ROLES,
  WAREHOUSE_ONLY,
} from '../auth/permissions'

export type NavGroupKey =
  | 'stok'
  | 'siparisler'
  | 'kapasite'
  | 'uretim'
  | 'kpi'
  | 'uyarilar'
  | 'aktarim'
  | 'ana_veri'
  | 'yonetim'

/** Menüdeki grup sırası ve başlıkları. */
export const NAV_GROUPS: readonly { key: NavGroupKey; label: string }[] = [
  { key: 'stok', label: 'Stok' },
  { key: 'siparisler', label: 'Siparişler' },
  { key: 'kapasite', label: 'Kapasite' },
  { key: 'uretim', label: 'Üretim' },
  { key: 'kpi', label: 'KPI' },
  { key: 'uyarilar', label: 'Uyarılar' },
  { key: 'aktarim', label: 'Veri Aktarımı' },
  { key: 'ana_veri', label: 'Ana Veri' },
  { key: 'yonetim', label: 'Yönetim' },
]

export interface AppRoute {
  path: string
  /** Menü etiketi ve sayfa başlığı. */
  title: string
  /** Sayfa başlığı altındaki kısa açıklama. */
  description: string
  roles: readonly Role[]
  icon: LucideIcon
  /** Yoksa menünün en üstünde tek öğe olarak gösterilir. */
  group?: NavGroupKey
  /** false: route var ama menüde görünmez (ör. sipariş detayı). */
  inNav: boolean
  /** docs/erp-spec.md içindeki ekran bölümü. */
  specRef: string
}

export const APP_ROUTES: readonly AppRoute[] = [
  {
    path: '/pano',
    title: 'Pano',
    description:
      'Ne eksik, hangi makine aşırı yüklü, hangi KPI sapıyor: üç soruya tek bakışta yanıt.',
    roles: ALL_ROLES,
    icon: LayoutDashboard,
    inNav: true,
    specRef: '§3.2',
  },

  // ---- Stok ----
  {
    path: '/stok',
    title: 'Stok Bakiyeleri',
    description: 'Kalem bazında güncel bakiye ve yeniden sipariş noktası (ROP) durumu.',
    roles: STOCK_VIEW_ROLES,
    icon: Package,
    group: 'stok',
    inNav: true,
    specRef: '§3.3',
  },
  {
    path: '/stok/rop-alti',
    title: 'ROP Altındaki Kalemler',
    description: "Bakiyesi ROP'ta veya altında olan kalemler; kritik olanlar önce listelenir.",
    roles: STOCK_VIEW_ROLES,
    icon: PackageSearch,
    group: 'stok',
    inNav: true,
    specRef: '§3.6',
  },
  {
    path: '/stok/islem/yeni',
    title: 'Stok İşlemi Gir',
    description: 'Giriş, çıkış, mamul girişi veya teslim işlemini kısa formla kaydedin.',
    roles: WAREHOUSE_ONLY,
    icon: ArrowLeftRight,
    group: 'stok',
    inNav: true,
    specRef: '§3.4',
  },
  {
    path: '/stok/islemler',
    title: 'Stok İşlem Defteri',
    description:
      'Tüm stok hareketlerinin değiştirilemez kaydı; düzeltmeler ters kayıtla yapılır.',
    roles: STOCK_VIEW_ROLES,
    icon: BookOpenText,
    group: 'stok',
    inNav: true,
    specRef: '§3.5',
  },

  // ---- Siparişler ----
  {
    path: '/siparisler',
    title: 'Sipariş Listesi',
    description: 'Siparişleri durum, makine, hafta ve termine göre izleyin.',
    roles: OFFICE_ROLES,
    icon: ClipboardList,
    group: 'siparisler',
    inNav: true,
    specRef: '§3.7',
  },
  {
    path: '/siparisler/yeni',
    title: 'Yeni Sipariş',
    description:
      'Yeni sipariş girin; termin (V), malzeme (M) ve kapasite (C) ön kontrolü kaydetmeden önce gösterilir.',
    roles: OFFICE_ROLES,
    icon: FilePlus,
    group: 'siparisler',
    inNav: true,
    specRef: '§3.7',
  },
  {
    path: '/siparisler/karar',
    title: 'Karar Bekleyenler',
    description:
      'Termin, malzeme veya kapasite kontrolünü geçemeyen siparişler için onay, bekletme veya iptal kararı verin.',
    roles: MANAGER_ONLY,
    icon: Gavel,
    group: 'siparisler',
    inNav: true,
    specRef: '§3.8',
  },
  {
    path: '/siparisler/:id',
    title: 'Sipariş Detayı',
    description: 'Sipariş alanları, bayrakları, durum geçiş kaydı ve bağlı üretim/stok kayıtları.',
    roles: OFFICE_ROLES,
    icon: FileText,
    group: 'siparisler',
    inNav: false,
    specRef: '§3.7',
  },

  // ---- Kapasite ----
  {
    path: '/kapasite',
    title: 'Makine-Hafta Yükü',
    description: 'Makine ve hafta bazında yük yüzdeleri; aşırı yüklü makine-haftalar vurgulanır.',
    roles: CAPACITY_VIEW_ROLES,
    icon: Gauge,
    group: 'kapasite',
    inNav: true,
    specRef: '§3.9',
  },

  // ---- Üretim ----
  {
    path: '/uretim/yeni',
    title: 'Üretim Kaydı Gir',
    description: 'Vardiya sonunda çalışma süresi, adetler ve duruşu kaydedin.',
    roles: SHIFT_ONLY,
    icon: ClipboardPen,
    group: 'uretim',
    inNav: true,
    specRef: '§3.10',
  },
  {
    path: '/uretim',
    title: 'Üretim Kayıtları',
    description: 'Girilen üretim kayıtları; hurda adet ve fire oranıyla birlikte.',
    roles: CAPACITY_VIEW_ROLES,
    icon: Factory,
    group: 'uretim',
    inNav: true,
    specRef: '§3.10',
  },

  // ---- KPI ----
  {
    path: '/kpi',
    title: 'KPI Özeti',
    description:
      'OEE, kullanım oranı, fire oranı, stok devir hızı ve zamanında teslim; formül ve dönemiyle.',
    roles: OFFICE_ROLES,
    icon: ChartColumn,
    group: 'kpi',
    inNav: true,
    specRef: '§3.11',
  },

  // ---- Uyarılar ----
  {
    path: '/uyarilar',
    title: 'Uyarı Listesi',
    description:
      'Düşük stok, kapasite ve kalite uyarıları; görülmemiş ve görülen uyarılar ayrı listelenir.',
    roles: ALL_ROLES,
    icon: BellRing,
    group: 'uyarilar',
    inNav: true,
    specRef: '§3.12',
  },

  // ---- Veri Aktarımı ----
  {
    path: '/aktarim/ice',
    title: 'CSV İçe Aktarma',
    description: 'CSV dosyasını önizleyin, hatalı satırları görün ve verileri içe aktarın.',
    roles: OFFICE_ROLES,
    icon: FileUp,
    group: 'aktarim',
    inNav: true,
    specRef: '§3.13',
  },
  {
    path: '/aktarim/disa',
    title: 'Rapor Dışa Aktarma',
    description: 'Yetkili olduğunuz tabloları seçili dönem için CSV olarak indirin.',
    roles: ALL_ROLES,
    icon: FileDown,
    group: 'aktarim',
    inNav: true,
    specRef: '§3.14',
  },

  // ---- Ana Veri ----
  {
    path: '/ana-veri/kalemler',
    title: 'Kalemler',
    description:
      'Hammadde ve mamul tanımları: talep, tedarik süresi ve hizmet düzeyinden ROP; EOQ girdileri ve ürün ağacı.',
    roles: MASTER_DATA_ROLES,
    icon: Boxes,
    group: 'ana_veri',
    inNav: true,
    specRef: '§3.15',
  },
  {
    path: '/ana-veri/makineler',
    title: 'Makineler',
    description:
      'Makine kodu, adı, ideal çevrim süresi, planlanmış işlem süresi ve varsayılan haftalık planlı saat.',
    roles: MASTER_DATA_ROLES,
    icon: Wrench,
    group: 'ana_veri',
    inNav: true,
    specRef: '§3.16',
  },
  {
    path: '/ana-veri/vardiya-takvimi',
    title: 'Vardiya Takvimi',
    description:
      'Makine ve hafta bazında planlı saat ve planlı duruş; kullanılabilir saat ve güncel yük önizlemesiyle.',
    roles: MASTER_DATA_ROLES,
    icon: CalendarDays,
    group: 'ana_veri',
    inNav: true,
    specRef: '§3.17',
  },

  // ---- Yönetim ----
  {
    path: '/yonetim/parametreler',
    title: 'Eşik Parametreleri',
    description: 'Kapasite ve fire uyarı eşikleri ile varsayılan hizmet düzeyi.',
    roles: MANAGER_ONLY,
    icon: SlidersHorizontal,
    group: 'yonetim',
    inNav: true,
    specRef: '§3.18',
  },
  {
    path: '/yonetim/kullanicilar',
    title: 'Kullanıcılar ve Roller',
    description: 'Kullanıcı hesaplarını ve rollerini yönetin.',
    roles: MANAGER_ONLY,
    icon: Users,
    group: 'yonetim',
    inNav: true,
    specRef: '§3.19',
  },
  {
    path: '/yonetim/denetim-kaydi',
    title: 'Denetim Kaydı',
    description: 'Ekleme ve güncelleme işlemlerinin kim tarafından, ne zaman yapıldığı.',
    roles: MANAGER_ONLY,
    icon: History,
    group: 'yonetim',
    inNav: true,
    specRef: '§3.20',
  },
]

/** Rolün menüde göreceği route'lar, tanım sırasıyla. */
export function navRoutesFor(role: Role): AppRoute[] {
  return APP_ROUTES.filter((route) => route.inNav && route.roles.includes(role))
}

/** Statik path'e sahip route'un rol tarafından açılıp açılamayacağı. */
export function canAccessPath(role: Role, path: string): boolean {
  const route = APP_ROUTES.find((r) => r.path === path)
  return route ? route.roles.includes(role) : false
}

/** Kalem filtreli Stok İşlem Defteri bağlantısı (spec §3.3 "satırdan İşlem Defteri'ne git"). */
export function stockLedgerPath(itemCode: string): string {
  return `/stok/islemler?kalem=${encodeURIComponent(itemCode)}`
}

/** Makine ve haftaya süzülmüş Sipariş Listesi (spec §3.9 "hücreye tıkla → siparişler"). */
export function ordersPath(filter: { machineCode?: string; week?: number }): string {
  const params = new URLSearchParams()
  if (filter.machineCode) params.set('makine', filter.machineCode)
  if (filter.week !== undefined) params.set('hafta', String(filter.week))
  const qs = params.toString()
  return qs ? `/siparisler?${qs}` : '/siparisler'
}

/** Sipariş Detayı bağlantısı (spec §3.7). */
export function orderDetailPath(orderId: string): string {
  return `/siparisler/${encodeURIComponent(orderId)}`
}

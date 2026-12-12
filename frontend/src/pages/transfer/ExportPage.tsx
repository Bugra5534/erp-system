import { useState } from 'react'
import {
  Bell,
  Boxes,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  Download,
  Factory,
  Gauge,
  Package,
  PackageSearch,
  BookOpenText,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import {
  ALL_ROLES,
  CAPACITY_VIEW_ROLES,
  MASTER_DATA_ROLES,
  OFFICE_ROLES,
  STOCK_VIEW_ROLES,
  hasRole,
} from '../../auth/permissions'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { usePeriod, type Period } from '../../context/period-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import type { AppRoute } from '../../navigation/routes'
import { listAlerts } from '../../services/alertService'
import { errorMessage } from '../../services/apiClient'
import { listCapacityCells } from '../../services/capacityService'
import { getKpiOverview } from '../../services/kpiService'
import { listItemMasterRows, listMachineMasterRows, listShiftCalendar } from '../../services/masterDataService'
import { listOrders } from '../../services/orderService'
import { listProductionRecords } from '../../services/productionService'
import { listBelowRop, listStockBalances, listStockTxs } from '../../services/stockService'
import { fetchExportCsv, type ExportTable } from '../../services/transferService'
import { USE_MOCK } from '../../config'
import type { Role } from '../../types/erp'
import { csvFileName, downloadCsv, downloadCsvText, type CsvColumn } from '../../utils/csv'
import { formatDate, formatInteger } from '../../utils/format'
import { ALERT_CSV_COLUMNS } from '../../components/alerts/alertCsv'
import { CAPACITY_CSV_COLUMNS } from '../../components/capacity/capacityCsv'
import { PeriodFields } from '../../components/data/PeriodFields'
import { KPI_CARD_CSV_COLUMNS } from '../../components/kpi/kpiCsv'
import { PageHeader } from '../../components/layout/PageHeader'
import { ITEM_CSV_COLUMNS, MACHINE_CSV_COLUMNS, SHIFT_CSV_COLUMNS } from '../../components/master-data/masterDataCsv'
import { ORDER_CSV_COLUMNS } from '../../components/orders/orderCsv'
import { PRODUCTION_RECORD_CSV_COLUMNS } from '../../components/production/productionCsv'
import {
  BELOW_ROP_CSV_COLUMNS,
  STOCK_BALANCE_CSV_COLUMNS,
  STOCK_LEDGER_CSV_COLUMNS,
} from '../../components/stock/stockCsv'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'

interface Report {
  table: ExportTable
  title: string
  description: string
  icon: LucideIcon
  roles: readonly Role[]
  fileBase: string
  /** true: içerik üstteki döneme göre süzülür; false: güncel durum (ilgili ekranla aynı). */
  usesPeriod: boolean
  headers: readonly string[]
  load: (period: Period, role: Role) => Promise<{ count: number; download: () => void }>
}

function report<T>(
  meta: Omit<Report, 'headers' | 'load'> & {
    columns: readonly CsvColumn<T>[]
    rows: (period: Period, role: Role) => Promise<readonly T[]>
  },
): Report {
  const { columns, rows, ...rest } = meta
  return {
    ...rest,
    headers: columns.map((column) => column.header),
    load: async (period, role) => {
      const data = await rows(period, role)
      return { count: data.length, download: () => downloadCsv(meta.fileBase, columns, data) }
    },
  }
}

const REPORTS: readonly Report[] = [
  report({ table: 'stok_bakiyeleri', title: 'Stok Bakiyeleri', description: 'Kalem bazında bakiye, ROP ve durum.', icon: Package, roles: STOCK_VIEW_ROLES, fileBase: 'stok-bakiyeleri', usesPeriod: false, columns: STOCK_BALANCE_CSV_COLUMNS, rows: () => listStockBalances() }),
  report({ table: 'stok_defteri', title: 'Stok İşlem Defteri', description: 'Dönemdeki tüm stok hareketleri ve ters kayıtlar.', icon: BookOpenText, roles: STOCK_VIEW_ROLES, fileBase: 'stok-islem-defteri', usesPeriod: true, columns: STOCK_LEDGER_CSV_COLUMNS, rows: (p) => listStockTxs({ from: p.from, to: p.to }) }),
  report({ table: 'rop_alti', title: 'ROP Altındaki Kalemler', description: "Bakiyesi ROP'ta veya altında olan kalemler.", icon: PackageSearch, roles: STOCK_VIEW_ROLES, fileBase: 'rop-alti-kalemler', usesPeriod: false, columns: BELOW_ROP_CSV_COLUMNS, rows: () => listBelowRop() }),
  report({ table: 'siparisler', title: 'Siparişler', description: 'Tüm siparişler, durum ve bayraklarıyla.', icon: ClipboardList, roles: OFFICE_ROLES, fileBase: 'siparisler', usesPeriod: false, columns: ORDER_CSV_COLUMNS, rows: () => listOrders() }),
  report({ table: 'kapasite', title: 'Makine-Hafta Yükü', description: 'Dönemle kesişen haftaların kapasite yükü.', icon: Gauge, roles: CAPACITY_VIEW_ROLES, fileBase: 'kapasite-yuku', usesPeriod: true, columns: CAPACITY_CSV_COLUMNS, rows: (p) => listCapacityCells(p) }),
  report({ table: 'uretim_kayitlari', title: 'Üretim Kayıtları', description: 'Dönemdeki üretim kayıtları, hurda ve fire.', icon: Factory, roles: CAPACITY_VIEW_ROLES, fileBase: 'uretim-kayitlari', usesPeriod: true, columns: PRODUCTION_RECORD_CSV_COLUMNS, rows: (p) => listProductionRecords({ from: p.from, to: p.to }) }),
  report({ table: 'kpi_ozeti', title: 'KPI Özeti', description: 'Beş KPI, formül ve dönemiyle.', icon: ChartColumn, roles: OFFICE_ROLES, fileBase: 'kpi-ozeti', usesPeriod: true, columns: KPI_CARD_CSV_COLUMNS, rows: async (p) => (await getKpiOverview(p)).cards }),
  report({ table: 'uyarilar', title: 'Uyarılar', description: 'Rolünüzün gördüğü aktif ve görülmüş uyarılar.', icon: Bell, roles: ALL_ROLES, fileBase: 'uyarilar', usesPeriod: false, columns: ALERT_CSV_COLUMNS, rows: (_p, role) => listAlerts(role) }),
  report({ table: 'kalemler', title: 'Ana Veri: Kalemler', description: 'Kalem tanımları, ROP ve EOQ.', icon: Boxes, roles: MASTER_DATA_ROLES, fileBase: 'ana-veri-kalemler', usesPeriod: false, columns: ITEM_CSV_COLUMNS, rows: () => listItemMasterRows() }),
  report({ table: 'makineler', title: 'Ana Veri: Makineler', description: 'Makine tanımları ve süreleri.', icon: Wrench, roles: MASTER_DATA_ROLES, fileBase: 'ana-veri-makineler', usesPeriod: false, columns: MACHINE_CSV_COLUMNS, rows: () => listMachineMasterRows() }),
  report({ table: 'vardiya_takvimi', title: 'Ana Veri: Vardiya Takvimi', description: 'Makine ve hafta bazında planlı saat ve duruş.', icon: CalendarDays, roles: MASTER_DATA_ROLES, fileBase: 'ana-veri-vardiya-takvimi', usesPeriod: false, columns: SHIFT_CSV_COLUMNS, rows: () => listShiftCalendar() }),
]

/** Rapor Dışa Aktarma (spec §3.14): rolün yetkili olduğu tablolar; değerler ekrandakiyle aynı (R12). */
export function ExportPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { role } = useCurrentUser()
  const { period } = usePeriod()
  const reports = REPORTS.filter((item) => hasRole(role, item.roles))

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={route.title} description={route.description} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:flex md:items-end md:gap-4">
        <PeriodFields />
      </div>
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {reports.map((item) => (
          <ReportCard key={item.table} item={item} period={period} role={role} />
        ))}
      </ul>
    </div>
  )
}

function ReportCard({ item, period, role }: { item: Report; period: Period; role: Role }) {
  const { revision } = useErpData()
  const periodKey = item.usesPeriod ? `${period.from}|${period.to}` : ''
  const { data, error, loading, reload } = useAsyncData(
    `disa-aktarim:${item.table}:${role}:${revision}:${periodKey}`,
    () => item.load(period, role),
    { keepPreviousData: false },
  )
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const Icon = item.icon

  async function download() {
    if (!data) return
    setDownloadError(null)
    setDownloading(true)
    try {
      const fromServer = USE_MOCK ? null : await fetchExportCsv(item.table, period)
      if (fromServer === null) data.download()
      else downloadCsvText(csvFileName(item.fileBase), fromServer)
    } catch (err) {
      setDownloadError(errorMessage(err))
    } finally {
      setDownloading(false)
    }
  }

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
          <Icon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          {item.title}
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{item.description}</p>
      </div>

      <div className="text-sm text-slate-900 tabular-nums dark:text-slate-100">
        {loading && !data ? (
          <Skeleton className="h-5 w-24" />
        ) : data ? (
          <span>
            <span className="text-lg font-semibold">{formatInteger(data.count)}</span> kayıt
          </span>
        ) : (
          <span className="text-slate-600 dark:text-slate-400">Kayıt sayısı alınamadı</span>
        )}
        <p className="text-slate-600 dark:text-slate-400">
          {item.usesPeriod ? `${formatDate(period.from)} – ${formatDate(period.to)}` : 'Güncel durum (döneme bağlı değil)'}
        </p>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer rounded-sm py-1 font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-300">
          {item.headers.length} sütun
        </summary>
        <p className="mt-1 text-slate-600 dark:text-slate-400">{item.headers.join(', ')}</p>
      </details>

      {(error || downloadError) && (
        <Alert
          tone="danger"
          title="Rapor hazırlanamadı."
          actions={
            error ? (
              <Button variant="secondary" size="sm" onClick={reload}>
                Yeniden dene
              </Button>
            ) : undefined
          }
        >
          {error ?? downloadError}
        </Alert>
      )}

      <Button
        variant="secondary"
        icon={Download}
        className="mt-auto w-full"
        disabled={!data || data.count === 0}
        loading={downloading}
        loadingText="Hazırlanıyor…"
        onClick={download}
        title={data?.count === 0 ? 'Dışa aktarılacak satır yok' : undefined}
      >
        CSV indir
        <span className="sr-only"> ({item.title})</span>
      </Button>
    </li>
  )
}

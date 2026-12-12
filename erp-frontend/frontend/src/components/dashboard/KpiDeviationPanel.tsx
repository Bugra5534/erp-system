import { Link } from 'react-router-dom'
import { ChartColumn, CircleCheck } from 'lucide-react'
import { cn } from '../../lib/cn'
import { orderDetailPath } from '../../navigation/routes'
import { scrapLevel } from '../../services/productionService'
import type { KpiCard, QualityFlaggedOrder } from '../../types/erp'
import { useThresholds } from '../../hooks/useThresholds'
import { formatInteger, formatKpiValue, formatThresholdPct } from '../../utils/format'
import { CsvExportButton } from '../data/CsvExportButton'
import {
  NotCalculableBadge,
  OrderFlagBadge,
  OrderStatusBadge,
  ScrapLevelBadge,
  ScrapRateBadge,
} from '../status/StatusBadges'
import { EmptyState } from '../ui/EmptyState'
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../ui/Table'
import { focusRing } from '../ui/styles'
import { DashboardPanel, PanelLink } from './DashboardPanel'
import { QUALITY_ORDERS_CSV_COLUMNS } from './dashboardCsv'

export interface KpiDeviationPanelProps {
  kpis: readonly KpiCard[]
  orders: readonly QualityFlaggedOrder[]
  canOpenOrders: boolean
  className?: string
}

function OrderLink({ order, canOpen }: { order: QualityFlaggedOrder; canOpen: boolean }) {
  if (!canOpen) return <span className="font-mono text-xs">{order.id}</span>
  return (
    <Link
      to={orderDetailPath(order.id)}
      className={cn(
        'inline-flex min-h-8 items-center rounded-md font-mono text-xs font-semibold text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300',
        focusRing,
      )}
    >
      {order.id}
    </Link>
  )
}

function OrderScrap({ order }: { order: QualityFlaggedOrder }) {
  if (order.scrapRatePct === undefined) return <NotCalculableBadge />
  return <ScrapRateBadge pct={order.scrapRatePct} level={scrapLevel(order.scrapRatePct)} />
}

/**
 * Panel 3 – KPI: Hangi KPI sapıyor? (spec §3.2). Fire oranı dışındaki KPI'lar için hedef
 * tanımlı olmadığından (spec §6 madde 13) sapma fire eşiğine göre işaretlenir; kalite işareti
 * çıkan siparişler (fire > %5, Kural Q) listelenir. KPI değerleri panonun üstündeki kartlardadır.
 */
export function KpiDeviationPanel({ kpis, orders, canOpenOrders, className }: KpiDeviationPanelProps) {
  const scrap = kpis.find((card) => card.key === 'fire_orani')
  const scrapWarn = formatThresholdPct(useThresholds().scrapWarnPct)
  const notComputable = kpis.filter((card) => card.value === 'hesaplanamaz')

  return (
    <DashboardPanel
      id="pano-kpi"
      title="KPI"
      question="Hangi KPI sapıyor?"
      className={className}
      detail={`Fire oranı eşik kontrolü ve kalite işareti çıkan siparişler (fire > ${scrapWarn}). Diğer KPI'lar için hedef tanımlı değildir; değerleri üstteki kartlardadır.`}
      actions={
        <CsvExportButton
          fileBase="pano-kalite-isaretli-siparisler"
          columns={QUALITY_ORDERS_CSV_COLUMNS}
          rows={orders}
          context="kalite işaretli siparişler"
          size="sm"
        />
      }
      links={
        <PanelLink to="/kpi" icon={ChartColumn}>
          KPI özeti ve makine ayrıntısı
        </PanelLink>
      }
    >
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-md border border-slate-200 p-3 dark:border-slate-800">
          <dt className="text-sm text-slate-600 dark:text-slate-400">Fire oranı (eşik {scrapWarn})</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-2">
            {!scrap || scrap.value === 'hesaplanamaz' ? (
              <NotCalculableBadge />
            ) : (
              <>
                <span className="text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatKpiValue(scrap.value, scrap.unit)}
                </span>
                <ScrapLevelBadge level={scrapLevel(scrap.value)} />
              </>
            )}
          </dd>
        </div>
        <div className="rounded-md border border-slate-200 p-3 dark:border-slate-800">
          <dt className="text-sm text-slate-600 dark:text-slate-400">Kalite işaretli sipariş</dt>
          <dd
            className={cn(
              'mt-1 text-lg font-semibold tabular-nums',
              orders.length > 0 ? 'text-amber-800 dark:text-amber-300' : 'text-slate-900 dark:text-slate-100',
            )}
          >
            {orders.length}
          </dd>
        </div>
        <div className="rounded-md border border-slate-200 p-3 dark:border-slate-800">
          <dt className="text-sm text-slate-600 dark:text-slate-400">Hesaplanamayan KPI</dt>
          <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
            {notComputable.length === 0 ? (
              <span className="text-lg font-semibold tabular-nums">0</span>
            ) : (
              <span>
                <span className="text-lg font-semibold tabular-nums">{notComputable.length}</span>{' '}
                <span className="text-slate-600 dark:text-slate-400">({notComputable.map((card) => card.label).join(', ')})</span>
              </span>
            )}
          </dd>
        </div>
      </dl>

      {orders.length === 0 ? (
        <EmptyState
          icon={CircleCheck}
          title="Kalite işareti çıkan sipariş yok"
          description={`Seçili dönemde üretim kaydı girilen siparişlerin fire oranı ${scrapWarn} eşiğinin altında.`}
          className="py-8"
        />
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden" aria-label="Kalite işareti çıkan siparişler">
            {orders.map((order) => (
              <li key={order.id} className="rounded-md border border-slate-200 p-3 text-sm dark:border-slate-800">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <OrderLink order={order} canOpen={canOpenOrders} />
                    <p className="text-slate-600 dark:text-slate-400">
                      Ürün <span className="font-mono text-xs">{order.productCode}</span>, makine{' '}
                      <span className="font-mono text-xs">{order.machineCode}</span>,{' '}
                      <span className="tabular-nums">{order.week}. hafta</span>
                    </p>
                  </div>
                  <OrderScrap order={order} />
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <OrderStatusBadge status={order.status} />
                  <OrderFlagBadge flag="qualityFlag" />
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table caption="Kalite işareti çıkan siparişler; yüksek fire önce" maxHeightClass="max-h-80">
              <TableHead>
                <tr>
                  <TableHeaderCell>Sipariş No</TableHeaderCell>
                  <TableHeaderCell>Ürün</TableHeaderCell>
                  <TableHeaderCell>Makine</TableHeaderCell>
                  <TableHeaderCell variant="numeric">Hafta</TableHeaderCell>
                  <TableHeaderCell>Durum</TableHeaderCell>
                  <TableHeaderCell variant="numeric">Üretilen / Hurda</TableHeaderCell>
                  <TableHeaderCell>Fire %</TableHeaderCell>
                  <TableHeaderCell>İşaret</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {orders.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell className="whitespace-nowrap">
                      <OrderLink order={order} canOpen={canOpenOrders} />
                    </TableCell>
                    <TableCell variant="code">{order.productCode}</TableCell>
                    <TableCell variant="code">{order.machineCode}</TableCell>
                    <TableCell variant="numeric">{order.week}</TableCell>
                    <TableCell variant="status">
                      <OrderStatusBadge status={order.status} />
                    </TableCell>
                    <TableCell variant="numeric">
                      {order.producedUnits === undefined ? (
                        <span className="text-slate-500 dark:text-slate-400">—</span>
                      ) : (
                        <>
                          {formatInteger(order.producedUnits)} / {formatInteger(order.scrapUnits ?? 0)}{' '}
                          <span className="text-sm text-slate-500 dark:text-slate-400">adet</span>
                        </>
                      )}
                    </TableCell>
                    <TableCell variant="status">
                      <OrderScrap order={order} />
                    </TableCell>
                    <TableCell variant="status">
                      <OrderFlagBadge flag="qualityFlag" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </DashboardPanel>
  )
}

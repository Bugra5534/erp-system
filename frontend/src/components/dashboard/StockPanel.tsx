import { Link } from 'react-router-dom'
import { PackageCheck, PackageSearch } from 'lucide-react'
import { cn } from '../../lib/cn'
import { stockLedgerPath } from '../../navigation/routes'
import type { StockBalance } from '../../types/erp'
import { CsvExportButton } from '../data/CsvExportButton'
import { StockStatusBadge } from '../status/StatusBadges'
import { Quantity } from '../stock/Quantity'
import { LedgerLink } from '../stock/StockCells'
import { EmptyState } from '../ui/EmptyState'
import { focusRing } from '../ui/styles'
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../ui/Table'
import { DashboardPanel, PanelLink, UnseenAlertsLink } from './DashboardPanel'
import { STOCK_PANEL_CSV_COLUMNS } from './dashboardCsv'

/** Kalem kodu → kalem filtreli İşlem Defteri (panodan iki tık, spec §2.1). */
function ItemCode({ itemCode, canOpen }: { itemCode: string; canOpen: boolean }) {
  if (!canOpen) return <>{itemCode}</>
  return (
    <Link
      to={stockLedgerPath(itemCode)}
      title="İşlem defterini aç"
      aria-label={`${itemCode}, işlem defterini aç`}
      className={cn(
        'inline-flex min-h-8 items-center rounded-md font-semibold text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300',
        focusRing,
      )}
    >
      {itemCode}
    </Link>
  )
}

export interface StockPanelProps {
  stock: { belowRop: StockBalance[]; activeAlertCount: number }
  /** Rol ROP Altındaki Kalemler / İşlem Defteri ekranlarını açabiliyor mu. */
  canOpenStock: boolean
}

/**
 * Panel 1 – Stok: Ne eksik? (spec §3.2). ROP'ta veya altındaki kalemler, uyarılardan bağımsız (H2);
 * kritik (bakiye ≤ 0) satırlar üstte. Sıralama sunucudan/servisten gelir. Güncel durumdur, dönemden bağımsız.
 */
export function StockPanel({ stock, canOpenStock }: StockPanelProps) {
  const rows = stock.belowRop
  const critical = rows.filter((row) => row.status === 'kritik').length

  return (
    <DashboardPanel
      id="pano-stok"
      title="Stok"
      question="Ne eksik?"
      detail={
        rows.length === 0 ? (
          'Güncel bakiyelere göre ROP altında kalem yok.'
        ) : (
          <>
            ROP'ta veya altında <span className="font-medium text-slate-900 tabular-nums dark:text-slate-100">{rows.length}</span>{' '}
            kalem; <span className="font-medium text-slate-900 tabular-nums dark:text-slate-100">{critical}</span> kritik. Kritik
            kalemler üstte.
          </>
        )
      }
      actions={
        <CsvExportButton
          fileBase="pano-stok-rop-alti"
          columns={STOCK_PANEL_CSV_COLUMNS}
          rows={rows}
          context="stok paneli"
          size="sm"
        />
      }
      links={
        <>
          <UnseenAlertsLink count={stock.activeAlertCount} kind="düşük stok" />
          {canOpenStock && (
            <PanelLink to="/stok/rop-alti" icon={PackageSearch}>
              ROP altındaki kalemler
            </PanelLink>
          )}
        </>
      }
    >
      {rows.length === 0 ? (
        <EmptyState
          icon={PackageCheck}
          title="Eksik kalem yok"
          description="Tüm kalemlerin bakiyesi yeniden sipariş noktasının üzerinde."
          className="py-8"
        />
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden" aria-label="ROP'ta veya altındaki kalemler">
            {rows.map((row) => (
              <li
                key={row.itemCode}
                className="rounded-md border border-slate-200 p-3 dark:border-slate-800"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.itemCode}</p>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{row.name}</p>
                  </div>
                  <StockStatusBadge status={row.status} />
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 text-sm">
                  <div>
                    <dt className="text-slate-600 dark:text-slate-400">Bakiye</dt>
                    <dd>
                      <Quantity value={row.balance} unit={row.unit} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-600 dark:text-slate-400">ROP</dt>
                    <dd>
                      <Quantity value={row.rop} unit={row.unit} format="rop" />
                    </dd>
                  </div>
                </dl>
                {canOpenStock && (
                  <div className="mt-1 border-t border-slate-200 pt-1 dark:border-slate-800">
                    <LedgerLink itemCode={row.itemCode} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table caption="ROP'ta veya altındaki kalemler; kritik olanlar önce" maxHeightClass="max-h-96">
              <TableHead>
                <tr>
                  <TableHeaderCell>Kalem Kodu</TableHeaderCell>
                  <TableHeaderCell>Kalem Adı</TableHeaderCell>
                  <TableHeaderCell variant="numeric">Bakiye</TableHeaderCell>
                  <TableHeaderCell variant="numeric">ROP</TableHeaderCell>
                  <TableHeaderCell>Durum</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {rows.map((row) => (
                  <TableRow
                    key={row.itemCode}
                    className={row.status === 'kritik' ? 'bg-rose-50/60 dark:bg-rose-500/5' : undefined}
                  >
                    <TableCell variant="code">
                      <ItemCode itemCode={row.itemCode} canOpen={canOpenStock} />
                    </TableCell>
                    <TableCell>{row.name}</TableCell>
                    <TableCell variant="numeric">
                      <Quantity value={row.balance} unit={row.unit} />
                    </TableCell>
                    <TableCell variant="numeric">
                      <Quantity value={row.rop} unit={row.unit} format="rop" />
                    </TableCell>
                    <TableCell variant="status">
                      <StockStatusBadge status={row.status} />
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

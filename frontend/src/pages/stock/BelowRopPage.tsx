import { Link } from 'react-router-dom'
import { PackageCheck } from 'lucide-react'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import type { AppRoute } from '../../navigation/routes'
import { listBelowRop } from '../../services/stockService'
import { STOCK_STATUS_LABELS, type StockBalance } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDateTime, formatQuantity, formatRop } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { StockStatusBadge } from '../../components/status/StatusBadges'
import { Quantity } from '../../components/stock/Quantity'
import { LedgerLink, SuggestedQty } from '../../components/stock/StockCells'
import { EmptyState } from '../../components/ui/EmptyState'
import { TableSkeleton } from '../../components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../components/ui/Table'
import { buttonClasses } from '../../components/ui/styles'

const CSV_COLUMNS: readonly CsvColumn<StockBalance>[] = [
  { header: 'Kalem Kodu', value: (r) => r.itemCode },
  { header: 'Kalem Adı', value: (r) => r.name },
  { header: 'Birim', value: (r) => r.unit },
  { header: 'Güncel Bakiye', value: (r) => formatQuantity(r.balance, r.unit) },
  { header: 'ROP', value: (r) => formatRop(r.rop) },
  { header: 'Durum', value: (r) => STOCK_STATUS_LABELS[r.status] },
  {
    header: 'Önerilen Sipariş Miktarı',
    value: (r) => (r.suggestedOrderQty === undefined ? '' : formatQuantity(r.suggestedOrderQty, r.unit)),
  },
  { header: 'Uyarı Zamanı', value: (r) => (r.alertAt ? formatDateTime(r.alertAt) : '') },
]

function AlertTime({ iso }: { iso?: string }) {
  if (!iso) return <span className="text-slate-500 dark:text-slate-400">Uyarı kaydı yok</span>
  return (
    <time dateTime={iso} className="tabular-nums">
      {formatDateTime(iso)}
    </time>
  )
}

/**
 * ROP Altındaki Kalemler (spec §3.6): uyarılardan bağımsız, bakiyesi ≤ ROP olan kalemler.
 * Sıralama servis katmanından gelir: kritik önce, sonra bakiye/ROP oranı artan.
 */
export function BelowRopPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { revision } = useErpData()
  const { data, error, loading, reload } = useAsyncData(`rop-alti:${revision}`, listBelowRop)

  const criticalCount = data?.filter((row) => row.status === 'kritik').length ?? 0
  const lowCount = (data?.length ?? 0) - criticalCount

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="ROP altındaki kalemler yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={5} columns={7} label="ROP altındaki kalemler yükleniyor" />
    )
  } else if (data.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={PackageCheck}
          title="ROP altında kalem yok"
          description="Tüm kalemlerin bakiyesi yeniden sipariş noktasının üzerinde. Güncel bakiyeleri Stok Bakiyeleri ekranında izleyebilirsiniz."
          action={
            <Link to="/stok" className={buttonClasses({ variant: 'secondary' })}>
              Stok bakiyelerini aç
            </Link>
          }
        />
      </section>
    )
  } else {
    content = (
      <>
        <ul className="flex flex-col gap-3 md:hidden" aria-label="ROP altındaki kalemler">
          {data.map((row) => (
            <li
              key={row.itemCode}
              className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.itemCode}</p>
                  <p className="font-medium text-slate-900 dark:text-slate-100">{row.name}</p>
                </div>
                <StockStatusBadge status={row.status} />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Güncel Bakiye</dt>
                  <dd>
                    <Quantity value={row.balance} unit={row.unit} size="lg" />
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">ROP</dt>
                  <dd>
                    <Quantity value={row.rop} unit={row.unit} format="rop" size="lg" />
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Önerilen Sipariş</dt>
                  <dd>
                    <SuggestedQty row={row} />
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-600 dark:text-slate-400">Uyarı Zamanı</dt>
                  <dd>
                    <AlertTime iso={row.alertAt} />
                  </dd>
                </div>
              </dl>
              <div className="mt-2 border-t border-slate-200 pt-1 dark:border-slate-800">
                <LedgerLink itemCode={row.itemCode} />
              </div>
            </li>
          ))}
        </ul>

        <div className="hidden md:block">
          <Table caption="ROP altındaki kalemler; kritik olanlar önce" maxHeightClass="max-h-[70vh]">
            <TableHead>
              <tr>
                <TableHeaderCell>Kalem Kodu</TableHeaderCell>
                <TableHeaderCell>Kalem Adı</TableHeaderCell>
                <TableHeaderCell variant="numeric">Güncel Bakiye</TableHeaderCell>
                <TableHeaderCell variant="numeric">ROP</TableHeaderCell>
                <TableHeaderCell>Durum</TableHeaderCell>
                <TableHeaderCell variant="numeric">Önerilen Sipariş Miktarı</TableHeaderCell>
                <TableHeaderCell>Uyarı Zamanı</TableHeaderCell>
                <TableHeaderCell>
                  <span className="sr-only">İşlem defteri</span>
                </TableHeaderCell>
              </tr>
            </TableHead>
            <TableBody>
              {data.map((row) => (
                <TableRow key={row.itemCode}>
                  <TableCell variant="code">{row.itemCode}</TableCell>
                  <TableCell className="min-w-48">{row.name}</TableCell>
                  <TableCell variant="numeric">
                    <Quantity value={row.balance} unit={row.unit} />
                  </TableCell>
                  <TableCell variant="numeric">
                    <Quantity value={row.rop} unit={row.unit} format="rop" />
                  </TableCell>
                  <TableCell variant="status">
                    <StockStatusBadge status={row.status} />
                  </TableCell>
                  <TableCell variant="numeric">
                    <SuggestedQty row={row} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <AlertTime iso={row.alertAt} />
                  </TableCell>
                  <TableCell className="py-1 text-right">
                    <LedgerLink itemCode={row.itemCode} compact />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={<CsvExportButton fileBase="rop-altindaki-kalemler" columns={CSV_COLUMNS} rows={data} />}
      />

      {data && data.length > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          <span className="font-medium text-slate-900 tabular-nums dark:text-slate-100">{criticalCount}</span>{' '}
          kritik,{' '}
          <span className="font-medium text-slate-900 tabular-nums dark:text-slate-100">{lowCount}</span> düşük
          stoklu kalem. Kritik kalemler önce, ardından bakiyesi ROP'a oranla en düşük olanlar listelenir.
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}
    </div>
  )
}

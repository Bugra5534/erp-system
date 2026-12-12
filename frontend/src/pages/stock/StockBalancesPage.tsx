import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeftRight, Boxes, FilterX, Search } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { cn } from '../../lib/cn'
import { canAccessPath, type AppRoute } from '../../navigation/routes'
import { listStockBalances } from '../../services/stockService'
import { STOCK_STATUS_LABELS, type StockBalance, type StockStatus } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDateTime, formatQuantity, formatRop } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { StockStatusBadge } from '../../components/status/StatusBadges'
import { LastTx, LedgerLink, SuggestedQty } from '../../components/stock/StockCells'
import { Quantity } from '../../components/stock/Quantity'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Input } from '../../components/ui/Input'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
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

type StatusFilter = 'tumu' | StockStatus

const STATUS_FILTER_ORDER: readonly StatusFilter[] = ['tumu', 'normal', 'dusuk_stok', 'kritik']

function parseStatusFilter(value: string | null): StatusFilter {
  return STATUS_FILTER_ORDER.includes(value as StatusFilter) ? (value as StatusFilter) : 'tumu'
}

function matchesQuery(row: StockBalance, query: string): boolean {
  if (!query) return true
  const needle = query.toLocaleLowerCase('tr-TR')
  return (
    row.itemCode.toLocaleLowerCase('tr-TR').includes(needle) ||
    row.name.toLocaleLowerCase('tr-TR').includes(needle)
  )
}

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
  { header: 'Son İşlem Kullanıcısı', value: (r) => r.lastTxBy ?? '' },
  { header: 'Son İşlem Zamanı', value: (r) => (r.lastTxAt ? formatDateTime(r.lastTxAt) : '') },
]

/** Stok Bakiyeleri (spec §3.3): kalem bazında güncel bakiye ve ROP durumu. */
export function StockBalancesPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { role } = useCurrentUser()
  const { revision } = useErpData()
  const { data, error, loading, reload } = useAsyncData(`stok-bakiyeleri:${revision}`, listStockBalances)

  // Filtreler URL'de tutulur: İşlem Defteri'nden geri dönünce korunur.
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const statusFilter = parseStatusFilter(searchParams.get('durum'))

  function updateParams(next: { q?: string; durum?: StatusFilter }) {
    const params = new URLSearchParams(searchParams)
    if (next.q !== undefined) {
      if (next.q) params.set('q', next.q)
      else params.delete('q')
    }
    if (next.durum !== undefined) {
      if (next.durum === 'tumu') params.delete('durum')
      else params.set('durum', next.durum)
    }
    setSearchParams(params, { replace: true })
  }

  const searched = useMemo(() => (data ?? []).filter((row) => matchesQuery(row, query.trim())), [data, query])
  const rows = useMemo(
    () => (statusFilter === 'tumu' ? searched : searched.filter((row) => row.status === statusFilter)),
    [searched, statusFilter],
  )
  const counts = useMemo(() => {
    const result: Record<StatusFilter, number> = { tumu: searched.length, normal: 0, dusuk_stok: 0, kritik: 0 }
    for (const row of searched) result[row.status] += 1
    return result
  }, [searched])

  const canEnterTx = canAccessPath(role, '/stok/islem/yeni')
  const canManageItems = canAccessPath(role, '/ana-veri/kalemler')
  const filtersActive = query.trim() !== '' || statusFilter !== 'tumu'

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Stok bakiyeleri yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={8} columns={7} label="Stok bakiyeleri yükleniyor" />
    )
  } else if (data.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Boxes}
          title="Henüz tanımlı kalem yok"
          description={
            canManageItems
              ? 'Bakiyeleri izlemek için önce kalemleri ve açılış bakiyelerini tanımlayın.'
              : 'Kalemler planlamacı tarafından tanımlanır. Tanımlandığında bakiyeler burada listelenir.'
          }
          action={
            canManageItems && (
              <Link to="/ana-veri/kalemler" className={buttonClasses({ variant: 'primary' })}>
                Kalemleri tanımla
              </Link>
            )
          }
        />
      </section>
    )
  } else if (rows.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Search}
          title="Filtrelerle eşleşen kalem yok"
          description="Arama metnini kısaltın veya durum filtresini Tümü yapın."
          action={
            <Button variant="secondary" icon={FilterX} onClick={() => setSearchParams({}, { replace: true })}>
              Filtreleri temizle
            </Button>
          }
        />
      </section>
    )
  } else {
    content = (
      <>
        <StockBalanceCards rows={rows} />
        <div className="hidden md:block">
          <StockBalanceTable rows={rows} />
        </div>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={
          <>
            {canEnterTx && (
              <Link to="/stok/islem/yeni" className={buttonClasses({ variant: 'primary' })}>
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Stok İşlemi Gir
              </Link>
            )}
            <CsvExportButton fileBase="stok-bakiyeleri" columns={CSV_COLUMNS} rows={data ? rows : undefined} />
          </>
        }
      />

      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end md:gap-4">
        <div className="relative w-full md:w-72">
          <Input
            label="Kalem ara"
            type="search"
            placeholder="Kod veya ad, ör. ITM001"
            value={query}
            onChange={(event) => updateParams({ q: event.target.value })}
            className="pl-9"
          />
          <Search
            className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-slate-500 md:bottom-2.5 dark:text-slate-400"
            aria-hidden="true"
          />
        </div>
        <SegmentedControl
          label="Durum"
          value={statusFilter}
          onChange={(value) => updateParams({ durum: value })}
          options={STATUS_FILTER_ORDER.map((value) => ({
            value,
            label: value === 'tumu' ? 'Tümü' : STOCK_STATUS_LABELS[value],
            count: data ? counts[value] : undefined,
          }))}
        />
      </div>

      {data && (
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          {filtersActive
            ? `${rows.length} kalem gösteriliyor (toplam ${data.length}).`
            : `${data.length} kalem listeleniyor.`}
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}
    </div>
  )
}

function StockBalanceTable({ rows }: { rows: readonly StockBalance[] }) {
  return (
    <Table caption="Stok bakiyeleri" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell>Kalem Kodu</TableHeaderCell>
          <TableHeaderCell>Kalem Adı</TableHeaderCell>
          <TableHeaderCell>Birim</TableHeaderCell>
          <TableHeaderCell variant="numeric">Güncel Bakiye</TableHeaderCell>
          <TableHeaderCell variant="numeric">ROP</TableHeaderCell>
          <TableHeaderCell>Durum</TableHeaderCell>
          <TableHeaderCell variant="numeric">Önerilen Sipariş Miktarı</TableHeaderCell>
          <TableHeaderCell>Son İşlem</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">İşlem defteri</span>
          </TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.itemCode}>
            <TableCell variant="code">{row.itemCode}</TableCell>
            <TableCell className="min-w-48">{row.name}</TableCell>
            <TableCell>{row.unit}</TableCell>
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
              <LastTx row={row} />
            </TableCell>
            <TableCell className="py-1 text-right">
              <LedgerLink itemCode={row.itemCode} compact />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Telefon (< md): kod + ad başlık, bakiye/ROP büyük sayı, durum badge'i (spec §3.3). */
function StockBalanceCards({ rows }: { rows: readonly StockBalance[] }) {
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Stok bakiyeleri">
      {rows.map((row) => (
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
            {row.suggestedOrderQty !== undefined && (
              <div>
                <dt className="text-slate-600 dark:text-slate-400">Önerilen Sipariş</dt>
                <dd>
                  <SuggestedQty row={row} />
                </dd>
              </div>
            )}
            <div className={cn(row.suggestedOrderQty === undefined && 'col-span-2')}>
              <dt className="text-slate-600 dark:text-slate-400">Son İşlem</dt>
              <dd>
                <LastTx row={row} />
              </dd>
            </div>
          </dl>
          <div className="mt-2 border-t border-slate-200 pt-1 dark:border-slate-800">
            <LedgerLink itemCode={row.itemCode} />
          </div>
        </li>
      ))}
    </ul>
  )
}

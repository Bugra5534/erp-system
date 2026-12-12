import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeftRight, BookOpenText, FilterX, Search, Undo2 } from 'lucide-react'
import { WAREHOUSE_ONLY, hasRole } from '../../auth/permissions'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { usePeriod } from '../../context/period-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import type { AppRoute } from '../../navigation/routes'
import { errorMessage } from '../../services/apiClient'
import { listStockTxs, previewReversal, reverseStockTx } from '../../services/stockService'
import {
  STOCK_TX_KIND_LABELS,
  type StockTxKind,
  type StockTxResult,
  type StockTxRow,
} from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDate, formatDateTime, formatQuantity, formatQuantityWithUnit } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { StockTxKindBadge } from '../../components/status/StatusBadges'
import { BalancePreview } from '../../components/stock/BalancePreview'
import { Quantity } from '../../components/stock/Quantity'
import { StockTxResultAlert } from '../../components/stock/StockTxResultAlert'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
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

const KIND_ORDER: readonly StockTxKind[] = ['giris', 'cikis', 'mamul_girisi', 'teslim', 'ters_kayit']

function parseKind(value: string | null): StockTxKind | undefined {
  return KIND_ORDER.includes(value as StockTxKind) ? (value as StockTxKind) : undefined
}

const CSV_COLUMNS: readonly CsvColumn<StockTxRow>[] = [
  { header: 'Tarih', value: (r) => formatDate(r.date) },
  { header: 'Kalem Kodu', value: (r) => r.itemCode },
  { header: 'Kalem Adı', value: (r) => r.itemName },
  { header: 'İşlem Türü', value: (r) => STOCK_TX_KIND_LABELS[r.kind] },
  { header: 'Miktar', value: (r) => `${r.direction === 1 ? '+' : '-'}${formatQuantity(r.qty, r.unit)}` },
  { header: 'Birim', value: (r) => r.unit },
  { header: 'Kaydeden', value: (r) => r.createdBy },
  { header: 'Kayıt Zamanı', value: (r) => formatDateTime(r.createdAt) },
]

/**
 * Stok İşlem Defteri (spec §3.5): yalnızca ekleme yapılan defter. Düzenleme ve silme
 * yoktur; düzeltme yalnızca Depo Sorumlusu'nun onayla oluşturduğu ters kayıtla yapılır (H1).
 */
export function StockLedgerPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const user = useCurrentUser()
  const { revision } = useErpData()
  const { period, setPeriod } = usePeriod()
  const [searchParams, setSearchParams] = useSearchParams()
  const itemQuery = searchParams.get('kalem') ?? ''
  const kind = parseKind(searchParams.get('tur'))

  const filterKey = `${period.from}|${period.to}|${itemQuery.trim()}|${kind ?? ''}`
  const { data, error, loading, reload } = useAsyncData(
    `defter:${revision}:${filterKey}`,
    () => listStockTxs({ from: period.from, to: period.to, itemQuery, kind }),
    { delayMs: 200 },
  )

  const canReverse = hasRole(user.role, WAREHOUSE_ONLY)
  const [reverseTarget, setReverseTarget] = useState<StockTxRow | null>(null)
  const [lastResult, setLastResult] = useState<StockTxResult | null>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (lastResult) resultRef.current?.focus()
  }, [lastResult])

  function updateParams(next: { kalem?: string; tur?: StockTxKind | '' }) {
    const params = new URLSearchParams(searchParams)
    if (next.kalem !== undefined) {
      if (next.kalem) params.set('kalem', next.kalem)
      else params.delete('kalem')
    }
    if (next.tur !== undefined) {
      if (next.tur) params.set('tur', next.tur)
      else params.delete('tur')
    }
    setSearchParams(params, { replace: true })
  }

  const filtersActive = itemQuery.trim() !== '' || kind !== undefined
  const byId = useMemo(() => new Map((data ?? []).map((row) => [row.id, row])), [data])

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Stok işlem defteri yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={8} columns={7} label="Stok işlem defteri yükleniyor" />
    )
  } else if (data.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={BookOpenText}
          title="Bu dönemde ve filtrelerde stok hareketi yok"
          description={`${formatDate(period.from)} – ${formatDate(period.to)} aralığında kayıt bulunamadı. Başlangıç tarihini geriye alın${filtersActive ? ' veya filtreleri temizleyin' : ''}.`}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {filtersActive && (
                <Button
                  variant="secondary"
                  icon={FilterX}
                  onClick={() => setSearchParams({}, { replace: true })}
                >
                  Filtreleri temizle
                </Button>
              )}
              {canReverse && (
                <Link to="/stok/islem/yeni" className={buttonClasses({ variant: 'primary' })}>
                  <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  Stok İşlemi Gir
                </Link>
              )}
            </div>
          }
        />
      </section>
    )
  } else {
    const rowProps = { canReverse, byId, onReverse: setReverseTarget }
    content = (
      <>
        <ul className="flex flex-col gap-3 md:hidden" aria-label="Stok hareketleri">
          {data.map((row) => (
            <LedgerCard key={row.id} row={row} {...rowProps} />
          ))}
        </ul>
        <div className="hidden md:block">
          <Table caption="Stok işlem defteri, en yeni kayıt önce" maxHeightClass="max-h-[70vh]">
            <TableHead>
              <tr>
                <TableHeaderCell>Tarih</TableHeaderCell>
                <TableHeaderCell>Kalem Kodu</TableHeaderCell>
                <TableHeaderCell>Kalem Adı</TableHeaderCell>
                <TableHeaderCell>İşlem Türü</TableHeaderCell>
                <TableHeaderCell variant="numeric">Miktar</TableHeaderCell>
                <TableHeaderCell>Kaydeden</TableHeaderCell>
                <TableHeaderCell>Kayıt Zamanı</TableHeaderCell>
                {canReverse && (
                  <TableHeaderCell>
                    <span className="sr-only">Düzeltme</span>
                  </TableHeaderCell>
                )}
              </tr>
            </TableHead>
            <TableBody>
              {data.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap tabular-nums">{formatDate(row.date)}</TableCell>
                  <TableCell variant="code">{row.itemCode}</TableCell>
                  <TableCell className="min-w-44">{row.itemName}</TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <StockTxKindBadge kind={row.kind} />
                      <CorrectionNote row={row} byId={byId} />
                    </div>
                  </TableCell>
                  <TableCell variant="numeric">
                    <Quantity value={row.qty} unit={row.unit} direction={row.direction} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{row.createdBy}</TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time>
                  </TableCell>
                  {canReverse && (
                    <TableCell className="py-1 text-right whitespace-nowrap">
                      <ReverseAction row={row} onReverse={setReverseTarget} />
                    </TableCell>
                  )}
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
        actions={<CsvExportButton fileBase="stok-islem-defteri" columns={CSV_COLUMNS} rows={data} />}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end lg:gap-4">
        <Input
          label="Başlangıç"
          type="date"
          value={period.from}
          max={period.to}
          onChange={(event) => setPeriod({ from: event.target.value, to: period.to })}
          className="tabular-nums"
          containerClassName="lg:w-44"
        />
        <Input
          label="Bitiş"
          type="date"
          value={period.to}
          min={period.from}
          onChange={(event) => setPeriod({ from: period.from, to: event.target.value })}
          className="tabular-nums"
          containerClassName="lg:w-44"
        />
        <div className="relative lg:w-72">
          <Input
            label="Kalem"
            type="search"
            placeholder="Kod veya ad, ör. ITM001"
            value={itemQuery}
            onChange={(event) => updateParams({ kalem: event.target.value })}
            className="pl-9"
          />
          <Search
            className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-slate-500 md:bottom-2.5 dark:text-slate-400"
            aria-hidden="true"
          />
        </div>
        <Select
          label="İşlem Türü"
          value={kind ?? ''}
          onChange={(event) => updateParams({ tur: parseKind(event.target.value) ?? '' })}
          containerClassName="lg:w-48"
        >
          <option value="">Tümü</option>
          {KIND_ORDER.map((value) => (
            <option key={value} value={value}>
              {STOCK_TX_KIND_LABELS[value]}
            </option>
          ))}
        </Select>
        {filtersActive && (
          <Button
            variant="ghost"
            icon={FilterX}
            onClick={() => setSearchParams({}, { replace: true })}
            className="sm:col-span-2 sm:justify-self-start"
          >
            Filtreleri temizle
          </Button>
        )}
      </div>

      <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
        Dönem üst çubuktaki seçiciyle ortaktır.
        {data && ` ${data.length} kayıt listeleniyor.`}
        {loading && data && ' Güncelleniyor…'}
      </p>

      {lastResult && (
        <StockTxResultAlert
          ref={resultRef}
          result={lastResult}
          actions={
            <Button variant="ghost" size="sm" onClick={() => setLastResult(null)}>
              Bildirimi kapat
            </Button>
          }
        />
      )}
      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}

      {reverseTarget && (
        <ReverseModal
          tx={reverseTarget}
          actor={user.username}
          onClose={() => setReverseTarget(null)}
          onDone={(result) => {
            setReverseTarget(null)
            setLastResult(result)
          }}
        />
      )}
    </div>
  )
}

interface RowActionProps {
  row: StockTxRow
  onReverse: (row: StockTxRow) => void
}

/** Ters kayıt yalnızca henüz düzeltilmemiş, kendisi ters kayıt olmayan satırlarda sunulur. */
function ReverseAction({ row, onReverse, fullWidth = false }: RowActionProps & { fullWidth?: boolean }) {
  if (row.kind === 'ters_kayit') return null
  if (row.reversedByTxId) {
    return (
      <Badge tone="slate" icon={Undo2}>
        Ters kaydı alındı
      </Badge>
    )
  }
  return (
    <Button
      variant={fullWidth ? 'secondary' : 'ghost'}
      size={fullWidth ? 'touch' : 'sm'}
      icon={Undo2}
      onClick={() => onReverse(row)}
      aria-label={`${row.itemCode} ${formatDate(row.date)} ${STOCK_TX_KIND_LABELS[row.kind]} kaydı için ters kayıt oluştur`}
      className={fullWidth ? 'w-full' : undefined}
    >
      Ters Kayıt
    </Button>
  )
}

/** Ters kaydın hangi hareketi düzelttiğini, kayıt numarası göstermeden açıklar. */
function CorrectionNote({ row, byId }: { row: StockTxRow; byId: Map<string, StockTxRow> }) {
  if (row.kind !== 'ters_kayit') return null
  const original = row.reversesTxId ? byId.get(row.reversesTxId) : undefined
  return (
    <span className="text-xs text-slate-600 dark:text-slate-400">
      {original
        ? `${formatDate(original.date)} tarihli ${STOCK_TX_KIND_LABELS[original.kind].toLocaleLowerCase('tr-TR')} kaydını düzeltir`
        : 'Dönem dışındaki bir kaydı düzeltir'}
    </span>
  )
}

function LedgerCard({
  row,
  canReverse,
  byId,
  onReverse,
}: RowActionProps & { canReverse: boolean; byId: Map<string, StockTxRow> }) {
  const showAction = canReverse && row.kind !== 'ters_kayit'
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.itemCode}</p>
          <p className="font-medium text-slate-900 dark:text-slate-100">{row.itemName}</p>
        </div>
        <div className="flex flex-col items-end gap-1 text-right">
          <StockTxKindBadge kind={row.kind} />
          <CorrectionNote row={row} byId={byId} />
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-slate-600 dark:text-slate-400">Miktar</dt>
          <dd>
            <Quantity value={row.qty} unit={row.unit} direction={row.direction} size="lg" />
          </dd>
        </div>
        <div>
          <dt className="text-slate-600 dark:text-slate-400">Tarih</dt>
          <dd className="tabular-nums">{formatDate(row.date)}</dd>
        </div>
        <div>
          <dt className="text-slate-600 dark:text-slate-400">Kaydeden</dt>
          <dd>{row.createdBy}</dd>
        </div>
        <div>
          <dt className="text-slate-600 dark:text-slate-400">Kayıt Zamanı</dt>
          <dd className="tabular-nums">
            <time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time>
          </dd>
        </div>
      </dl>
      {showAction && (
        <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          <ReverseAction row={row} onReverse={onReverse} fullWidth />
        </div>
      )}
    </li>
  )
}

interface ReverseModalProps {
  tx: StockTxRow
  actor: string
  onClose: () => void
  onDone: (result: StockTxResult) => void
}

/** Ters kayıt onayı: aynı miktarda karşı işlem oluşturur; orijinal kayıt silinmez (spec §3.5). */
function ReverseModal({ tx, actor, onClose, onDone }: ReverseModalProps) {
  const preview = useAsyncData(`ters-kayit-onizleme:${tx.id}`, () => previewReversal(tx), {
    keepPreviousData: false,
  })
  const [pending, setPending] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  async function handleConfirm() {
    setPending(true)
    setSubmitError(null)
    try {
      onDone(await reverseStockTx(tx.id, actor))
    } catch (error) {
      setSubmitError(errorMessage(error))
      setPending(false)
    }
  }

  return (
    <Modal
      open
      onClose={pending ? () => undefined : onClose}
      title="Ters kayıt oluştur"
      description="Orijinal kayıt silinmez. Deftere aynı miktarda karşı işlem eklenir ve işlem tarihi bugün olarak kaydedilir."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Vazgeç
          </Button>
          <Button
            variant="danger"
            icon={Undo2}
            onClick={handleConfirm}
            loading={pending}
            loadingText="Ters kayıt oluşturuluyor…"
            disabled={!preview.data || Boolean(preview.error)}
          >
            Ters kaydı oluştur
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2">
            <dt className="text-slate-600 dark:text-slate-400">Kalem</dt>
            <dd className="font-medium">
              <span className="font-mono text-xs">{tx.itemCode}</span> {tx.itemName}
            </dd>
          </div>
          <div>
            <dt className="text-slate-600 dark:text-slate-400">Düzeltilecek işlem</dt>
            <dd className="mt-0.5">
              <StockTxKindBadge kind={tx.kind} />
            </dd>
          </div>
          <div>
            <dt className="text-slate-600 dark:text-slate-400">Miktar</dt>
            <dd>
              <Quantity value={tx.qty} unit={tx.unit} direction={tx.direction} />
            </dd>
          </div>
          <div>
            <dt className="text-slate-600 dark:text-slate-400">İşlem tarihi</dt>
            <dd className="tabular-nums">{formatDate(tx.date)}</dd>
          </div>
          <div>
            <dt className="text-slate-600 dark:text-slate-400">Kaydeden</dt>
            <dd>
              {tx.createdBy}, <span className="tabular-nums">{formatDateTime(tx.createdAt)}</span>
            </dd>
          </div>
        </dl>
        <p className="text-sm text-slate-700 dark:text-slate-300">
          Ters kayıt bakiyeyi{' '}
          <span className="font-medium tabular-nums">
            {tx.direction === 1 ? '−' : '+'}
            {formatQuantityWithUnit(tx.qty, tx.unit)}
          </span>{' '}
          değiştirir.
        </p>
        <BalancePreview preview={preview.data} loading={preview.loading} error={preview.error} />
        {submitError && <Alert tone="danger" title="Ters kayıt oluşturulamadı.">{submitError}</Alert>}
      </div>
    </Modal>
  )
}

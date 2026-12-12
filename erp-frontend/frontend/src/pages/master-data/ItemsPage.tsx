import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Boxes, FilterX, Lock, Pencil, Plus, Search } from 'lucide-react'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import type { AppRoute } from '../../navigation/routes'
import { listItemMasterRows, zValueFor } from '../../services/masterDataService'
import { ITEM_TYPE_LABELS, type ItemMasterRow, type ItemType } from '../../types/erp'
import { formatDecimal, formatFixed2, formatServiceLevel } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { SearchField } from '../../components/data/SearchField'
import { ItemFormModal } from '../../components/master-data/ItemFormModal'
import { ITEM_CSV_COLUMNS } from '../../components/master-data/masterDataCsv'
import { ActiveBadge, ItemTypeBadge } from '../../components/status/StatusBadges'
import { Quantity } from '../../components/stock/Quantity'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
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

type TypeFilter = 'tumu' | ItemType
type ActiveFilter = 'tumu' | 'aktif' | 'pasif'

const TYPE_FILTERS: readonly TypeFilter[] = ['tumu', 'malzeme', 'mamul']
const ACTIVE_FILTERS: readonly ActiveFilter[] = ['tumu', 'aktif', 'pasif']
const ACTIVE_LABELS: Record<ActiveFilter, string> = { tumu: 'Tümü', aktif: 'Aktif', pasif: 'Pasif' }

function parseOne<T extends string>(value: string | null, allowed: readonly T[]): T {
  return allowed.includes(value as T) ? (value as T) : allowed[0]
}

function matchesQuery(row: ItemMasterRow, query: string): boolean {
  if (!query) return true
  const needle = query.toLocaleLowerCase('tr-TR')
  return row.itemCode.toLocaleLowerCase('tr-TR').includes(needle) || row.name.toLocaleLowerCase('tr-TR').includes(needle)
}

/** Tablo/kartta tire: değer tanımlı değil. */
function Dash({ label }: { label: string }) {
  return (
    <span className="text-slate-500 dark:text-slate-400">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

type Editor = { mode: 'create' } | { mode: 'edit'; row: ItemMasterRow }

/** Ana Veri — Kalemler (spec §3.15): kalem tanımları, ROP girdileri, EOQ ve ürün ağacı. */
export function ItemsPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { revision } = useErpData()
  const { data, error, loading, reload } = useAsyncData(`ana-veri-kalemler:${revision}`, listItemMasterRows)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const typeFilter = parseOne(searchParams.get('tur'), TYPE_FILTERS)
  const activeFilter = parseOne(searchParams.get('durum'), ACTIVE_FILTERS)

  function updateParams(next: Partial<Record<'q' | 'tur' | 'durum', string>>) {
    const params = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(next)) {
      if (!value || value === 'tumu') params.delete(key)
      else params.set(key, value)
    }
    setSearchParams(params, { replace: true })
  }

  const searched = useMemo(
    () =>
      (data ?? []).filter(
        (row) =>
          matchesQuery(row, query.trim()) &&
          (activeFilter === 'tumu' || row.active === (activeFilter === 'aktif')),
      ),
    [data, query, activeFilter],
  )
  const rows = useMemo(
    () => (typeFilter === 'tumu' ? searched : searched.filter((row) => row.itemType === typeFilter)),
    [searched, typeFilter],
  )
  const typeCounts: Record<TypeFilter, number> = {
    tumu: searched.length,
    malzeme: searched.filter((row) => row.itemType === 'malzeme').length,
    mamul: searched.filter((row) => row.itemType === 'mamul').length,
  }
  const filtersActive = query.trim() !== '' || typeFilter !== 'tumu' || activeFilter !== 'tumu'
  const nameOf = useMemo(() => new Map((data ?? []).map((row) => [row.itemCode, row])), [data])

  function openEditor(next: Editor) {
    setNotice(null)
    setEditor(next)
  }

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Kalemler yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={8} columns={8} label="Kalemler yükleniyor" />
    )
  } else if (data.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={Boxes}
          title="Henüz tanımlı kalem yok"
          description="Stok bakiyeleri, ROP uyarıları ve siparişler kalem tanımlarıyla çalışır. İlk hammaddeyi veya mamulü tanımlayın."
          action={
            <Button icon={Plus} onClick={() => openEditor({ mode: 'create' })}>
              İlk kalemi tanımla
            </Button>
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
          description="Arama metnini kısaltın veya tür ve durum filtrelerini Tümü yapın."
          action={
            <Button variant="secondary" icon={FilterX} onClick={() => setSearchParams({}, { replace: true })}>
              Filtreleri temizle
            </Button>
          }
        />
      </section>
    )
  } else {
    const onEdit = (row: ItemMasterRow) => openEditor({ mode: 'edit', row })
    content = (
      <>
        <ItemCards rows={rows} nameOf={nameOf} onEdit={onEdit} />
        <div className="hidden md:block">
          <ItemTable rows={rows} onEdit={onEdit} />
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
            <Button icon={Plus} onClick={() => openEditor({ mode: 'create' })} disabled={data === undefined}>
              Yeni Kalem
            </Button>
            <CsvExportButton fileBase="ana-veri-kalemler" columns={ITEM_CSV_COLUMNS} rows={data ? rows : undefined} />
          </>
        }
      />

      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end md:gap-4">
        <SearchField
          label="Kalem ara"
          placeholder="Kod veya ad, ör. ITM001"
          value={query}
          onChange={(value) => updateParams({ q: value })}
        />
        <SegmentedControl
          label="Tür"
          value={typeFilter}
          onChange={(value) => updateParams({ tur: value })}
          options={TYPE_FILTERS.map((value) => ({
            value,
            label: value === 'tumu' ? 'Tümü' : ITEM_TYPE_LABELS[value],
            count: data ? typeCounts[value] : undefined,
          }))}
        />
        <SegmentedControl
          label="Durum"
          value={activeFilter}
          onChange={(value) => updateParams({ durum: value })}
          options={ACTIVE_FILTERS.map((value) => ({ value, label: ACTIVE_LABELS[value] }))}
        />
      </div>

      {data && (
        <p className="-mt-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          {filtersActive ? `${rows.length} kalem gösteriliyor (toplam ${data.length}).` : `${data.length} kalem listeleniyor.`}
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      <div aria-live="polite">
        {notice && (
          <Alert
            tone="success"
            title="Kalem kaydedildi."
            actions={
              <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
                Kapat
              </Button>
            }
          >
            {notice}
          </Alert>
        )}
      </div>

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}

      {editor && data && (
        <ItemFormModal
          row={editor.mode === 'edit' ? editor.row : undefined}
          rows={data}
          onClose={() => setEditor(null)}
          onSaved={(message) => {
            setEditor(null)
            setNotice(message)
          }}
        />
      )}
    </div>
  )
}

interface ListProps {
  rows: readonly ItemMasterRow[]
  onEdit: (row: ItemMasterRow) => void
}

function EditButton({ row, onEdit, className }: { row: ItemMasterRow; onEdit: (row: ItemMasterRow) => void; className?: string }) {
  return (
    <Button variant="ghost" size="sm" icon={Pencil} onClick={() => onEdit(row)} className={className}>
      Düzenle
      <span className="sr-only"> ({row.itemCode})</span>
    </Button>
  )
}

function ServiceLevel({ value }: { value: number }) {
  return (
    <span className="tabular-nums">
      {formatServiceLevel(value)}{' '}
      <span className="text-slate-500 dark:text-slate-400">(z = {formatFixed2(zValueFor(value))})</span>
    </span>
  )
}

function InUseHint({ row }: { row: ItemMasterRow }) {
  if (!row.inUse) return null
  return (
    <span
      className="inline-flex items-center text-slate-500 dark:text-slate-400"
      title="Hareketi veya bağlantısı var: kod, birim, tür ve açılış bakiyesi kilitli"
    >
      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">Kritik alanlar kilitli</span>
    </span>
  )
}

function ItemTable({ rows, onEdit }: ListProps) {
  return (
    <Table caption="Kalemler" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell className="sticky left-0 z-20">Kalem Kodu</TableHeaderCell>
          <TableHeaderCell>Kalem Adı</TableHeaderCell>
          <TableHeaderCell>Tür</TableHeaderCell>
          <TableHeaderCell>Birim</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>
            Ort. Günlük Talep (d̄)
          </TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>
            Talep Std. Sapması (σd)
          </TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>
            Tedarik Süresi (L, gün)
          </TableHeaderCell>
          <TableHeaderCell wrap>Hizmet Düzeyi (z)</TableHeaderCell>
          <TableHeaderCell variant="numeric">ROP</TableHeaderCell>
          <TableHeaderCell variant="numeric">EOQ</TableHeaderCell>
          <TableHeaderCell>Durum</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">Aksiyon</span>
          </TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.itemCode} className={row.active ? undefined : 'text-slate-500 dark:text-slate-400'}>
            <TableCell variant="code" className="sticky left-0 bg-white dark:bg-slate-900">
              <span className="inline-flex items-center gap-1.5">
                {row.itemCode}
                <InUseHint row={row} />
              </span>
            </TableCell>
            <TableCell className="min-w-48">
              {row.name}
              {row.itemType === 'mamul' && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {row.bom.length > 0 ? `Ürün ağacı: ${row.bom.length} bileşen` : 'Ürün ağacı tanımlı değil'}
                </p>
              )}
            </TableCell>
            <TableCell variant="status">
              <ItemTypeBadge type={row.itemType} />
            </TableCell>
            <TableCell>{row.unit}</TableCell>
            <TableCell variant="numeric">{formatDecimal(row.avgDailyDemand)}</TableCell>
            <TableCell variant="numeric">{formatDecimal(row.demandStdDev)}</TableCell>
            <TableCell variant="numeric">{formatDecimal(row.leadTimeDays)}</TableCell>
            <TableCell className="whitespace-nowrap">
              <ServiceLevel value={row.serviceLevel} />
            </TableCell>
            <TableCell variant="numeric">
              <Quantity value={row.rop} unit={row.unit} format="rop" />
            </TableCell>
            <TableCell variant="numeric">
              {row.eoq === undefined ? <Dash label="EOQ girdisi yok" /> : <Quantity value={row.eoq} unit={row.unit} />}
            </TableCell>
            <TableCell variant="status">
              <ActiveBadge active={row.active} />
            </TableCell>
            <TableCell className="py-1 text-right">
              <EditButton row={row} onEdit={onEdit} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Telefon (< md): kod + ad başlık, ROP/EOQ büyük sayı, girdiler ve ürün ağacı. */
function ItemCards({
  rows,
  nameOf,
  onEdit,
}: ListProps & { nameOf: ReadonlyMap<string, ItemMasterRow> }) {
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Kalemler">
      {rows.map((row) => (
        <li key={row.itemCode} className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                {row.itemCode}
                <InUseHint row={row} />
              </p>
              <p className="font-medium text-slate-900 dark:text-slate-100">{row.name}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <ActiveBadge active={row.active} />
              <ItemTypeBadge type={row.itemType} />
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">ROP</dt>
              <dd>
                <Quantity value={row.rop} unit={row.unit} format="rop" size="lg" />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">EOQ</dt>
              <dd>{row.eoq === undefined ? <Dash label="EOQ girdisi yok" /> : <Quantity value={row.eoq} unit={row.unit} size="lg" />}</dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">d̄ / σd</dt>
              <dd className="tabular-nums">
                {formatDecimal(row.avgDailyDemand)} / {formatDecimal(row.demandStdDev)} {row.unit}/gün
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Tedarik süresi</dt>
              <dd className="tabular-nums">{formatDecimal(row.leadTimeDays)} gün</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-slate-600 dark:text-slate-400">Hizmet düzeyi</dt>
              <dd>
                <ServiceLevel value={row.serviceLevel} />
              </dd>
            </div>
            {row.itemType === 'mamul' && (
              <div className="col-span-2">
                <dt className="text-slate-600 dark:text-slate-400">Ürün ağacı (1 {row.unit} için)</dt>
                <dd>
                  {row.bom.length === 0 ? (
                    'Tanımlı değil'
                  ) : (
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {row.bom.map((line) => {
                        const material = nameOf.get(line.materialCode)
                        return (
                          <li key={line.materialCode} className="flex justify-between gap-3">
                            <span className="min-w-0 truncate">
                              <span className="font-mono text-xs">{line.materialCode}</span> {material?.name}
                            </span>
                            <span className="shrink-0 tabular-nums">
                              {formatDecimal(line.qtyPerUnit)} {material?.unit}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </dd>
              </div>
            )}
          </dl>
          <div className="mt-3 border-t border-slate-200 pt-2 dark:border-slate-800">
            <EditButton row={row} onEdit={onEdit} className="w-full" />
          </div>
        </li>
      ))}
    </ul>
  )
}

import { useId, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  CircleAlert,
  CircleCheck,
  Download,
  FileSpreadsheet,
  FileUp,
  History,
  ListChecks,
  RotateCcw,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import { cn } from '../../lib/cn'
import type { AppRoute } from '../../navigation/routes'
import { errorMessage } from '../../services/apiClient'
import {
  IMPORT_LIMITS,
  IMPORT_TARGETS,
  commitImport,
  defaultServiceLevelText,
  downloadImportTemplate,
  importTargetDef,
  listImports,
  loadImportContext,
  previewImportFile,
  undoDescription,
  undoImport,
  type ImportCommitResult,
  type ImportPreviewResult,
} from '../../services/transferService'
import { IMPORT_TARGET_LABELS, type ImportRecord, type ImportTarget } from '../../types/erp'
import { downloadCsv, type CsvColumn } from '../../utils/csv'
import { formatDateTime, formatInteger } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { ImportErrorsTable, ImportRowCards, ImportRowsTable } from '../../components/transfer/ImportPreview'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Skeleton, TableSkeleton } from '../../components/ui/Skeleton'
import { buttonClasses, focusRing } from '../../components/ui/styles'

type PreviewFilter = 'tumu' | 'gecerli' | 'hatali' | 'hatalar'

const TARGET_PATHS: Record<ImportTarget, string> = {
  kalemler: '/ana-veri/kalemler',
  makineler: '/ana-veri/makineler',
  vardiya_takvimi: '/ana-veri/vardiya-takvimi',
  stok_hareketleri: '/stok/islemler',
}

/** Önizlemede ilk bu kadar satır çizilir; sayaçlar ve içe aktarma tüm dosyayı kapsar. */
const PREVIEW_ROW_LIMIT = 300

interface ErrorRow {
  row: number
  field?: string
  message: string
}

const ERROR_CSV_COLUMNS: readonly CsvColumn<ErrorRow>[] = [
  { header: 'Satır No', value: (e) => String(e.row) },
  { header: 'Alan', value: (e) => e.field ?? 'Satır' },
  { header: 'Hata Mesajı', value: (e) => e.message },
]

function counts(preview: ImportPreviewResult) {
  const invalid = preview.rows.filter((r) => r.errors.length > 0)
  return { total: preview.totalRows, valid: preview.validRows, invalid: invalid.length, errors: invalid.reduce((sum, r) => sum + r.errors.length, 0) }
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${formatInteger(Math.ceil(bytes / 1024))} KB`
}

/** CSV İçe Aktarma (spec §3.13): veri türü → şablon → dosya → satır satır önizleme → içe aktar → gerekirse geri al (H6). */
export function ImportPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { revision } = useErpData()
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [target, setTarget] = useState<ImportTarget>('kalemler')
  const [file, setFile] = useState<{ file: File; nonce: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [filter, setFilter] = useState<PreviewFilter>('tumu')
  const [confirming, setConfirming] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [result, setResult] = useState<(ImportCommitResult & { target: ImportTarget; fileName: string }) | null>(null)
  const [commitError, setCommitError] = useState<string | null>(null)
  const [undoTarget, setUndoTarget] = useState<ImportRecord | null>(null)
  const [undoing, setUndoing] = useState(false)
  const [undoFeedback, setUndoFeedback] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)

  const def = importTargetDef(target)
  const context = useAsyncData(`aktarim-baglam:${target}:${revision}`, () => loadImportContext(target), { keepPreviousData: false })
  const fileKey = file ? `${file.file.name}:${file.file.size}:${file.file.lastModified}:${file.nonce}` : null
  const preview = useAsyncData(
    file && context.data ? `aktarim-onizleme:${target}:${fileKey}:${revision}` : null,
    () => previewImportFile(target, file!.file, context.data!),
    { keepPreviousData: false },
  )
  const history = useAsyncData(`aktarim-gecmis:${revision}`, listImports)

  function chooseFile(next: File | undefined) {
    if (!next) return
    setFile({ file: next, nonce: Date.now() })
    setFilter('tumu')
    setResult(null)
    setCommitError(null)
    setUndoFeedback(null)
  }

  function clearFile() {
    setFile(null)
    setCommitError(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault()
    setDragging(false)
    chooseFile(event.dataTransfer.files[0])
  }

  async function runImport() {
    if (!preview.data) return
    setCommitting(true)
    setCommitError(null)
    try {
      const committed = await commitImport(preview.data)
      setResult({ ...committed, target, fileName: preview.data.fileName })
      setConfirming(false)
      clearFile()
    } catch (err) {
      setConfirming(false)
      setCommitError(errorMessage(err))
    } finally {
      setCommitting(false)
    }
  }

  async function runUndo(record: ImportRecord) {
    setUndoing(true)
    try {
      const { undoneRows } = await undoImport(record.importId)
      setUndoFeedback({
        tone: 'success',
        text: `${record.importId} geri alındı: ${undoneRows} satır ${record.target === 'stok_hareketleri' ? 'ters kayıtla düzeltildi' : 'silindi'}.`,
      })
      if (result?.importId === record.importId) setResult(null)
    } catch (err) {
      setUndoFeedback({ tone: 'danger', text: `${record.importId} geri alınamadı. ${errorMessage(err)}` })
    } finally {
      setUndoing(false)
      setUndoTarget(null)
    }
  }

  const data = preview.data
  const c = data ? counts(data) : null
  const canImport = Boolean(data && data.fileErrors.length === 0 && data.validRows > 0)
  const filteredRows = data
    ? data.rows.filter((r) => (filter === 'gecerli' ? r.errors.length === 0 : filter === 'hatali' || filter === 'hatalar' ? r.errors.length > 0 : true))
    : []
  const shownRows = filteredRows.slice(0, PREVIEW_ROW_LIMIT)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={route.title} description={route.description} />

      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {result && (
          <Alert
            tone="success"
            title={`${formatInteger(result.acceptedRows)} satır içe aktarıldı (${result.importId}).`}
            actions={
              <>
                <Link to={TARGET_PATHS[result.target]} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                  {IMPORT_TARGET_LABELS[result.target]} ekranını aç
                </Link>
                {result.undoable && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={Undo2}
                    onClick={() => {
                      const record = history.data?.find((r) => r.importId === result.importId)
                      if (record) setUndoTarget(record)
                    }}
                    disabled={!history.data?.some((r) => r.importId === result.importId)}
                  >
                    Geri al
                  </Button>
                )}
              </>
            }
          >
            {result.fileName} dosyasındaki kayıtlar kaydedildi; ilgili ekranlar güncellendi.
            {result.errors.length > 0 && ` ${new Set(result.errors.map((e) => e.row)).size} hatalı satır atlandı.`}
          </Alert>
        )}
        {undoFeedback && (
          <Alert
            tone={undoFeedback.tone}
            title={undoFeedback.tone === 'success' ? 'İçe aktarma geri alındı.' : 'Geri alma yapılmadı.'}
            actions={
              <Button variant="ghost" size="sm" onClick={() => setUndoFeedback(null)}>
                Kapat
              </Button>
            }
          >
            {undoFeedback.text}
          </Alert>
        )}
      </div>

      {/* 1. Veri türü ve şablon */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900" aria-labelledby={`${inputId}-tur`}>
        <h2 id={`${inputId}-tur`} className="text-base font-semibold text-slate-900 dark:text-slate-100">
          1. Hedef veri türünü seçin
        </h2>
        <SegmentedControl<ImportTarget>
          label="Veri türü"
          hideLabel
          value={target}
          onChange={(value) => {
            setTarget(value)
            setFilter('tumu')
            setResult(null)
            setCommitError(null)
          }}
          options={IMPORT_TARGETS.map((t) => ({ value: t.target, label: t.label }))}
          optionsClassName="grid grid-cols-2 md:flex"
          className="mt-3"
        />
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{def.description}</p>

        <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4 lg:flex-row lg:items-start lg:justify-between dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100">Sabit sütunlar (başlık satırı zorunlu)</h3>
            <ul className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              {def.columns.map((column) => (
                <li key={column.key} className="min-w-0">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{column.header}</span>
                  {column.required ? (
                    <span className="ml-1 text-rose-600 dark:text-rose-400" aria-label="zorunlu">*</span>
                  ) : (
                    <span className="ml-1 text-xs text-slate-500 dark:text-slate-400">(isteğe bağlı)</span>
                  )}
                  <span className="block text-slate-600 dark:text-slate-400">{column.hint}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
              UTF-8, ";" veya "," ayırıcı, tarih gg.aa.yyyy, ondalık virgül. En fazla {formatInteger(IMPORT_LIMITS.maxRows)} satır ve 1 MB.
              {target === 'kalemler' && ` Hizmet düzeyi boşsa varsayılan ${defaultServiceLevelText()} kullanılır.`}
            </p>
          </div>
          <Button variant="secondary" icon={Download} onClick={() => downloadImportTemplate(target)} className="shrink-0">
            Örnek şablonu indir
          </Button>
        </div>
      </section>

      {/* 2. Dosya */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900" aria-labelledby={`${inputId}-dosya`}>
        <h2 id={`${inputId}-dosya`} className="text-base font-semibold text-slate-900 dark:text-slate-100">
          2. CSV dosyasını yükleyin
        </h2>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(event) => chooseFile(event.target.files?.[0])}
        />
        {file ? (
          <div className="mt-3 flex flex-col gap-3 rounded-md border border-slate-200 bg-slate-100/70 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-800/60">
            <div className="flex min-w-0 items-center gap-3">
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-900 dark:text-slate-100">{file.file.name}</p>
                <p className="text-sm text-slate-600 tabular-nums dark:text-slate-400">
                  {formatBytes(file.file.size)}, hedef: {def.label}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <label htmlFor={inputId} className={cn(buttonClasses({ variant: 'secondary', size: 'sm' }), 'cursor-pointer')}>
                <Upload className="h-4 w-4" aria-hidden="true" />
                Dosyayı değiştir
              </label>
              <Button variant="ghost" size="sm" icon={X} onClick={clearFile}>
                Dosyayı kaldır
              </Button>
            </div>
          </div>
        ) : (
          <label
            htmlFor={inputId}
            onDragOver={(event) => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              'mt-3 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors duration-150 motion-reduce:transition-none',
              'has-focus-visible:ring-2 has-focus-visible:ring-indigo-500',
              dragging
                ? 'border-indigo-500 bg-indigo-50 dark:border-indigo-400 dark:bg-indigo-500/10'
                : 'border-slate-300 hover:border-slate-400 hover:bg-slate-50 dark:border-slate-700 dark:hover:border-slate-600 dark:hover:bg-slate-800/40',
              focusRing,
            )}
          >
            <FileUp className="h-8 w-8 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            <span className="font-medium text-slate-900 dark:text-slate-100">Dosyayı buraya sürükleyin veya seçmek için tıklayın</span>
            <span className="text-sm text-slate-600 dark:text-slate-400">.csv, en fazla 1 MB. Dosya seçilince satırlar hemen doğrulanır; henüz hiçbir şey kaydedilmez.</span>
          </label>
        )}
      </section>

      {/* 3. Önizleme */}
      {file && (
        <section className="flex flex-col gap-4" aria-labelledby={`${inputId}-onizleme`} aria-busy={preview.loading}>
          <h2 id={`${inputId}-onizleme`} className="text-base font-semibold text-slate-900 dark:text-slate-100">
            3. Önizleme ve doğrulama
          </h2>

          {context.error ? (
            <Alert
              tone="danger"
              title="Doğrulama için mevcut kayıtlar yüklenemedi."
              actions={
                <Button variant="secondary" size="sm" icon={RotateCcw} onClick={context.reload}>
                  Yeniden dene
                </Button>
              }
            >
              {context.error}
            </Alert>
          ) : preview.error ? (
            <Alert tone="danger" title="Dosya okunamadı.">
              {preview.error}
            </Alert>
          ) : !data ? (
            <div role="status" className="flex flex-col gap-3">
              <span className="sr-only">Dosya doğrulanıyor</span>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
              </div>
              <TableSkeleton rows={5} columns={6} label="Önizleme hazırlanıyor" />
            </div>
          ) : data.fileErrors.length > 0 ? (
            <Alert tone="danger" title="Dosya içe aktarılamaz; hiçbir satır kaydedilmedi.">
              <ul className="list-disc pl-5">
                {data.fileErrors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </Alert>
          ) : (
            <>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Doğrulama özeti">
                <li className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-400">
                    <ListChecks className="h-4 w-4" aria-hidden="true" />
                    Toplam satır
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{formatInteger(c!.total)}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-400">Ayırıcı: "{data.separator}"</p>
                </li>
                <li className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/40">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                    <CircleCheck className="h-4 w-4" aria-hidden="true" />
                    Geçerli
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-emerald-800 tabular-nums dark:text-emerald-300">{formatInteger(c!.valid)}</p>
                  <p className="text-sm text-emerald-800/90 dark:text-emerald-300/90">İçe aktarılabilir</p>
                </li>
                <li
                  className={cn(
                    'rounded-lg border p-4',
                    c!.invalid > 0
                      ? 'border-rose-200 bg-rose-50 dark:border-rose-800/60 dark:bg-rose-950/40'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
                  )}
                >
                  <p className={cn('flex items-center gap-1.5 text-sm font-medium', c!.invalid > 0 ? 'text-rose-800 dark:text-rose-300' : 'text-slate-600 dark:text-slate-400')}>
                    <CircleAlert className="h-4 w-4" aria-hidden="true" />
                    Hatalı
                  </p>
                  <p className={cn('mt-1 text-2xl font-semibold tabular-nums', c!.invalid > 0 && 'text-rose-800 dark:text-rose-300')}>
                    {formatInteger(c!.invalid)}
                  </p>
                  <p className={cn('text-sm', c!.invalid > 0 ? 'text-rose-800/90 dark:text-rose-300/90' : 'text-slate-600 dark:text-slate-400')}>
                    {c!.invalid > 0 ? `${formatInteger(c!.errors)} hata; içe aktarılmaz` : 'Hata yok'}
                  </p>
                </li>
              </ul>

              <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <SegmentedControl<PreviewFilter>
                  label="Gösterilen satırlar"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: 'tumu', label: 'Tümü', count: c!.total },
                    { value: 'gecerli', label: 'Geçerli', count: c!.valid },
                    { value: 'hatali', label: 'Hatalı', count: c!.invalid },
                    { value: 'hatalar', label: 'Hata tablosu', count: c!.errors },
                  ]}
                  optionsClassName="grid grid-cols-2 sm:flex"
                />
                {c!.invalid > 0 && (
                  <Button
                    variant="secondary"
                    icon={Download}
                    onClick={() =>
                      downloadCsv(
                        `ice-aktarma-hatalari-${target.replace('_', '-')}`,
                        ERROR_CSV_COLUMNS,
                        data.rows.flatMap((r) => r.errors.map((e) => ({ row: r.row, ...e }))),
                      )
                    }
                  >
                    Hata raporunu indir
                  </Button>
                )}
              </div>

              {filteredRows.length === 0 ? (
                <p className="rounded-lg border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  {filter === 'gecerli' ? 'Geçerli satır yok. Hata tablosundaki gerekçelere göre dosyayı düzeltin.' : 'Hatalı satır yok; tüm satırlar içe aktarılabilir.'}
                </p>
              ) : filter === 'hatalar' ? (
                <ImportErrorsTable rows={shownRows} />
              ) : (
                <>
                  <div className="md:hidden">
                    <ImportRowCards rows={shownRows} columns={def.columns} />
                  </div>
                  <div className="hidden md:block">
                    <ImportRowsTable rows={shownRows} columns={def.columns} />
                  </div>
                </>
              )}
              {filteredRows.length > shownRows.length && (
                <p className="text-sm text-slate-600 tabular-nums dark:text-slate-400">
                  İlk {PREVIEW_ROW_LIMIT} satır gösteriliyor ({formatInteger(filteredRows.length)} satırdan). Sayaçlar ve içe aktarma dosyanın tamamını kapsar.
                </p>
              )}

              {commitError && (
                <Alert tone="danger" title="İçe aktarma yapılmadı; hiçbir satır kaydedilmedi.">
                  {commitError}
                </Alert>
              )}

              <div className="flex flex-col-reverse gap-2 rounded-lg border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {c!.invalid === 0
                    ? 'Dosya hatasız. Tüm satırlar tek işlemde kaydedilir.'
                    : c!.valid > 0
                      ? `Hatalı ${formatInteger(c!.invalid)} satır atlanır; yalnızca geçerli ${formatInteger(c!.valid)} satır kaydedilir. İsterseniz önce dosyayı düzeltip yeniden yükleyin.`
                      : 'Geçerli satır yok. Hataları düzeltip dosyayı yeniden yükleyin.'}
                </p>
                <Button icon={FileUp} disabled={!canImport} onClick={() => setConfirming(true)} className="shrink-0">
                  {c!.invalid === 0 ? `${formatInteger(c!.valid)} satırı içe aktar` : `Yalnızca geçerli ${formatInteger(c!.valid)} satırı içe aktar`}
                </Button>
              </div>
            </>
          )}
        </section>
      )}

      <ImportHistory
        records={history.data}
        error={history.error}
        onRetry={history.reload}
        onUndo={(record) => setUndoTarget(record)}
        busy={undoing}
      />

      {confirming && data && (
        <Modal
          open
          onClose={() => (committing ? undefined : setConfirming(false))}
          title={`${formatInteger(data.validRows)} ${def.label.toLocaleLowerCase('tr-TR')} satırı içe aktarılsın mı?`}
          description="Kayıt tek işlemdir: sunucu bir satırı reddederse hiçbir satır yazılmaz. İşlem denetim kaydına yazılır ve bu oturumda geri alınabilir."
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirming(false)} disabled={committing}>
                Vazgeç
              </Button>
              <Button icon={FileUp} loading={committing} loadingText="İçe aktarılıyor…" onClick={runImport}>
                İçe aktar
              </Button>
            </>
          }
        >
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Dosya</dt>
              <dd className="font-medium break-all">{data.fileName}</dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Hedef</dt>
              <dd className="font-medium">{def.label}</dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Kaydedilecek</dt>
              <dd className="font-medium text-emerald-700 tabular-nums dark:text-emerald-400">{formatInteger(data.validRows)} satır</dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Atlanacak</dt>
              <dd className="font-medium tabular-nums">{formatInteger(data.totalRows - data.validRows)} hatalı satır</dd>
            </div>
          </dl>
        </Modal>
      )}

      {undoTarget && (
        <Modal
          open
          onClose={() => (undoing ? undefined : setUndoTarget(null))}
          title={`${undoTarget.importId} geri alınsın mı?`}
          description={undoDescription(undoTarget.target)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setUndoTarget(null)} disabled={undoing}>
                Vazgeç
              </Button>
              <Button variant="danger" icon={Undo2} loading={undoing} loadingText="Geri alınıyor…" onClick={() => runUndo(undoTarget)}>
                İçe aktarmayı geri al
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-700 dark:text-slate-300">
            {undoTarget.fileName} dosyasından {formatDateTime(undoTarget.createdAt)} tarihinde içe aktarılan{' '}
            <span className="font-semibold tabular-nums">{formatInteger(undoTarget.acceptedRows)}</span> {IMPORT_TARGET_LABELS[undoTarget.target].toLocaleLowerCase('tr-TR')} satırı.
          </p>
        </Modal>
      )}
    </div>
  )
}

function ImportHistory({
  records,
  error,
  onRetry,
  onUndo,
  busy,
}: {
  records: ImportRecord[] | undefined
  error: string | null
  onRetry: () => void
  onUndo: (record: ImportRecord) => void
  busy: boolean
}) {
  if (error) {
    return (
      <Alert
        tone="warning"
        title="İçe aktarma geçmişi yüklenemedi."
        actions={
          <Button variant="secondary" size="sm" icon={RotateCcw} onClick={onRetry}>
            Yeniden dene
          </Button>
        }
      >
        {error}
      </Alert>
    )
  }
  if (!records || records.length === 0) return null
  return (
    <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" aria-labelledby="ice-aktarma-gecmisi">
      <h2 id="ice-aktarma-gecmisi" className="flex items-center gap-2 border-b border-slate-200 px-5 py-3 text-base font-semibold dark:border-slate-800">
        <History className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
        Son içe aktarmalar
      </h2>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {records.slice(0, 8).map((record) => (
          <li key={record.importId} className="flex flex-col gap-2 px-5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{record.importId}</span>
                <span className="font-medium">{IMPORT_TARGET_LABELS[record.target]}</span>
                {record.undoneAt ? (
                  <Badge tone="slate" icon={Undo2}>
                    Geri alındı
                  </Badge>
                ) : (
                  <Badge tone="emerald">Kaydedildi</Badge>
                )}
              </p>
              <p className="mt-0.5 truncate text-slate-600 tabular-nums dark:text-slate-400">
                {record.fileName}, {formatInteger(record.acceptedRows)} satır, {record.createdBy}, {record.createdAt ? formatDateTime(record.createdAt) : '—'}
              </p>
            </div>
            {!record.undoneAt && (
              <Button variant="secondary" size="sm" icon={Undo2} disabled={busy} onClick={() => onUndo(record)} className="shrink-0">
                Geri al
                <span className="sr-only"> ({record.importId})</span>
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

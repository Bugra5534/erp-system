import { useEffect, useId, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChartColumn, Factory, FilterX } from 'lucide-react'
import { useErpData } from '../../context/erp-data-context'
import { usePeriod } from '../../context/period-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import type { AppRoute } from '../../navigation/routes'
import { getKpiOverview } from '../../services/kpiService'
import { formatDate } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { PeriodFields } from '../../components/data/PeriodFields'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { KpiCardGrid } from '../../components/kpi/KpiCards'
import { KPI_CARD_CSV_COLUMNS, MACHINE_KPI_CSV_COLUMNS } from '../../components/kpi/kpiCsv'
import { MachineKpiCards, MachineKpiTable } from '../../components/kpi/MachineKpiTable'
import { OeeBarChart } from '../../components/kpi/OeeBarChart'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Select } from '../../components/ui/Select'
import { Skeleton, TableSkeleton } from '../../components/ui/Skeleton'
import { buttonClasses } from '../../components/ui/styles'

/** Makine filtresi yalnızca makine düzeyindeki kartları değil, grafik ve tabloyu süzer. */
const PLANT_WIDE_NOTE = 'Tesis geneli; makine filtresinden etkilenmez.'

/**
 * KPI Özeti (spec §3.11). Görev: "OEE okumak". Değerler sunucudan gelir (kpiService);
 * ekran yalnızca gösterir, makineye göre süzer ve dışa aktarır. Üst çubuktaki dönemle senkron.
 */
export function KpiPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const { revision } = useErpData()
  const { period, setDataAsOf } = usePeriod()
  const chartTitleId = useId()

  const { data, error, loading, reload } = useAsyncData(
    `kpi:${revision}:${period.from}|${period.to}`,
    () => getKpiOverview(period),
    { delayMs: 150 },
  )

  // Veri yaşı: üst çubuktaki "Son güncelleme" yanıttaki zamanla eşlenir (H7).
  const dataAsOf = data?.dataAsOf
  useEffect(() => {
    if (dataAsOf) setDataAsOf(dataAsOf)
  }, [dataAsOf, setDataAsOf])

  // Makine filtresi URL'de: geri dönüşte ve paylaşılan bağlantıda korunur.
  const [searchParams, setSearchParams] = useSearchParams()
  const machineFilter = searchParams.get('makine') ?? ''
  const setMachineFilter = (value: string) => {
    const params = new URLSearchParams(searchParams)
    if (value) params.set('makine', value)
    else params.delete('makine')
    setSearchParams(params, { replace: true })
  }

  const machines = useMemo(
    () => data?.machines.filter((row) => !machineFilter || row.machineCode === machineFilter),
    [data, machineFilter],
  )
  const anyComputable = data?.machines.some((row) => row.oeePct !== 'hesaplanamaz') ?? false

  const noteFor = machineFilter ? () => PLANT_WIDE_NOTE : undefined

  let machineContent
  if (!data || !machines) {
    machineContent = error ? null : (
      <div className="flex flex-col gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900" role="status">
          <span className="sr-only">Makine bazlı OEE grafiği yükleniyor</span>
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="my-2 h-5 w-full" />
          ))}
        </div>
        <TableSkeleton rows={5} columns={6} label="Makine KPI tablosu yükleniyor" />
      </div>
    )
  } else if (data.machines.length === 0) {
    machineContent = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={ChartColumn}
          title="Bu dönem için makine verisi yok"
          description={`${formatDate(period.from)} – ${formatDate(period.to)} aralığında planlı süresi veya üretim kaydı olan makine bulunamadı. Dönemi genişletin ya da makine tanımlarını kontrol edin.`}
          action={
            <Link to="/ana-veri/makineler" className={buttonClasses({ variant: 'secondary' })}>
              Makineleri aç
            </Link>
          }
        />
      </section>
    )
  } else if (machines.length === 0) {
    machineContent = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={FilterX}
          title="Seçili makine bu dönemde yok"
          description="Makine filtresini Tüm makineler yaparak dönemdeki makineleri görün."
          action={
            <Button variant="secondary" icon={FilterX} onClick={() => setMachineFilter('')}>
              Filtreyi temizle
            </Button>
          }
        />
      </section>
    )
  } else {
    machineContent = (
      <>
        {!anyComputable && (
          <Alert
            tone="info"
            title="Bu dönemde üretim kaydı yok; makine KPI'ları hesaplanamıyor."
            actions={
              <Link to="/uretim" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                <Factory className="h-4 w-4" aria-hidden="true" />
                Üretim kayıtlarını aç
              </Link>
            }
          >
            Oranlar, dönemde girilmiş çalışma süresi ve adetlerden hesaplanır. Başlangıç tarihini geriye alın veya
            üretim kayıtlarını kontrol edin.
          </Alert>
        )}

        <section aria-labelledby={chartTitleId} className="flex flex-col gap-3">
          <div>
            <h2 id={chartTitleId} className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Makine Bazlı OEE
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Kullanılabilirlik × Performans × Kalite; çubuk %100 ölçeğinde. Ayrıntılar aşağıdaki tabloda.
            </p>
          </div>
          <OeeBarChart rows={machines} titleId={chartTitleId} />
        </section>

        <section aria-labelledby="makine-kpi-tablosu" className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="makine-kpi-tablosu" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Makine Tablosu
              </h2>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                Dönem toplamları; verisi olmayan oranlar "Hesaplanamaz" olarak gösterilir.
              </p>
            </div>
            <CsvExportButton
              fileBase="kpi-makine-tablosu"
              columns={MACHINE_KPI_CSV_COLUMNS}
              rows={machines}
              context="makine tablosu"
            />
          </div>
          <div className="md:hidden">
            <MachineKpiCards rows={machines} />
          </div>
          <div className="hidden md:block">
            <MachineKpiTable rows={machines} />
          </div>
        </section>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={route.title} description={route.description} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end lg:gap-4">
        <PeriodFields />
        <Select
          label="Makine"
          value={machineFilter}
          onChange={(event) => setMachineFilter(event.target.value)}
          containerClassName="lg:w-56"
        >
          <option value="">Tüm makineler</option>
          {data?.machines.map((row) => (
            <option key={row.machineCode} value={row.machineCode}>
              {row.machineCode} {row.machineName ?? ''}
            </option>
          ))}
          {machineFilter && data && !data.machines.some((row) => row.machineCode === machineFilter) && (
            <option value={machineFilter}>{machineFilter} (dönemde yok)</option>
          )}
        </Select>
        {machineFilter && (
          <Button
            variant="ghost"
            icon={FilterX}
            onClick={() => setMachineFilter('')}
            className="sm:col-span-2 sm:justify-self-start"
          >
            Filtreyi temizle
          </Button>
        )}
      </div>

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}

      {!data && error ? (
        <QueryError title="KPI'lar yüklenemedi" message={error} onRetry={reload} />
      ) : (
        <section aria-labelledby="kpi-kartlari" className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="kpi-kartlari" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Dönem KPI'ları
              </h2>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
                {formatDate(period.from)} – {formatDate(period.to)}, tesis geneli. Formülü görmek için kartın bilgi
                simgesine dokunun.
                {loading && data && ' Güncelleniyor…'}
              </p>
            </div>
            <CsvExportButton
              fileBase="kpi-ozeti"
              columns={KPI_CARD_CSV_COLUMNS}
              rows={data?.cards}
              context="KPI kartları"
            />
          </div>
          <KpiCardGrid cards={data?.cards} label="Dönem KPI kartları" noteFor={noteFor} />
        </section>
      )}

      {machineContent}
    </div>
  )
}

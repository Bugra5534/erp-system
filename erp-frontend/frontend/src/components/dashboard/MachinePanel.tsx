import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarDays, Gauge } from 'lucide-react'
import { ordersPath } from '../../navigation/routes'
import { machinesOf, summarizeCapacity, weeksOf } from '../../services/capacityService'
import type { CapacityCell } from '../../types/erp'
import { formatPercent } from '../../utils/format'
import { CapacityHeatmap } from '../capacity/CapacityHeatmap'
import { CAPACITY_CSV_COLUMNS } from '../capacity/capacityCsv'
import { CsvExportButton } from '../data/CsvExportButton'
import { PeakMachineBadge } from '../status/StatusBadges'
import { EmptyState } from '../ui/EmptyState'
import { DashboardPanel, PanelLink, UnseenAlertsLink } from './DashboardPanel'

export interface MachinePanelProps {
  capacity: { cells: CapacityCell[]; peakMachineCode: string; activeAlertCount?: number }
  /** Hücreye dokununca o makine-haftanın siparişleri (Planlamacı, Yönetici). */
  canOpenOrders: boolean
  canOpenCapacity: boolean
}

/**
 * Panel 2 – Makine: Hangi makine aşırı yüklü? (spec §3.2). Mini makine × hafta ısı haritası;
 * > %100 rose, %85–100 amber; dönemin en yüklü makinesi "En Yüklü" ile vurgulu (R4).
 */
export function MachinePanel({ capacity, canOpenOrders, canOpenCapacity }: MachinePanelProps) {
  const navigate = useNavigate()
  const { cells } = capacity

  const view = useMemo(() => {
    const summary = summarizeCapacity(cells)
    const peak = capacity.peakMachineCode || summary.peakMachineCode
    const machines = machinesOf(cells)
    return {
      machines,
      weeks: weeksOf(cells),
      peak,
      peakName: machines.find((m) => m.machineCode === peak)?.name,
      // Ortalama, sunucunun bildirdiği en yüklü makine için gösterilir.
      peakAvg: peak === summary.peakMachineCode ? summary.peakAvgLoadPct : null,
      overload: summary.overloadCount,
      warning: summary.warningCount,
    }
  }, [cells, capacity.peakMachineCode])

  const openOrders = canOpenOrders
    ? (cell: CapacityCell) => navigate(ordersPath({ machineCode: cell.machineCode, week: cell.week }))
    : undefined

  return (
    <DashboardPanel
      id="pano-makine"
      title="Makine"
      question="Hangi makine aşırı yüklü?"
      detail={
        cells.length === 0 ? (
          'Bu dönemde yük hesaplanan hafta yok.'
        ) : (
          <>
            <span className="font-medium text-slate-900 tabular-nums dark:text-slate-100">{view.overload}</span> aşırı yüklü,{' '}
            <span className="font-medium text-slate-900 tabular-nums dark:text-slate-100">{view.warning}</span> yük
            uyarısındaki makine-hafta.
            {canOpenOrders && ' Hücreye dokunarak siparişleri açın.'}
          </>
        )
      }
      actions={
        <CsvExportButton
          fileBase="pano-makine-hafta-yuku"
          columns={CAPACITY_CSV_COLUMNS}
          rows={cells}
          context="makine paneli"
          size="sm"
        />
      }
      links={
        <>
          {capacity.activeAlertCount !== undefined && (
            <UnseenAlertsLink count={capacity.activeAlertCount} kind="kapasite" />
          )}
          {canOpenCapacity && (
            <PanelLink to="/kapasite" icon={Gauge}>
              Makine-hafta yükü
            </PanelLink>
          )}
        </>
      }
    >
      {cells.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="Yük verisi yok"
          description="Seçili dönemde vardiya takviminde tanımlı hafta bulunamadı. Üst çubuktan dönemi genişletin."
          className="py-8"
        />
      ) : (
        <>
          {view.peak && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-sky-200 bg-sky-50/70 px-3 py-2 text-sm text-slate-700 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-slate-300">
              <PeakMachineBadge />
              <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{view.peak}</span>
              {view.peakName && <span>{view.peakName}</span>}
              {view.peakAvg !== null && (
                <span>
                  dönem ortalaması <span className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">{formatPercent(view.peakAvg)}</span>
                </span>
              )}
            </p>
          )}
          <CapacityHeatmap
            cells={cells}
            machines={view.machines}
            weeks={view.weeks}
            peakMachineCode={view.peak}
            onSelectCell={openOrders}
            density="compact"
          />
        </>
      )}
    </DashboardPanel>
  )
}

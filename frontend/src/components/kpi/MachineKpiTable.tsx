import { cn } from '../../lib/cn'
import type { KpiValue, MachineKpiRow } from '../../types/erp'
import { formatCycleTime, formatInteger, formatKpiValue, formatMinutes } from '../../utils/format'
import { NotCalculableBadge } from '../status/StatusBadges'
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '../ui/Table'

// Makine bazlı KPI tablosu (spec §3.11). Hücre metinleri CSV ile aynı biçimlendiricilerden gelir
// (src/components/kpi/kpiCsv.ts). Operatör kimliği hiçbir sütunda yer almaz (H8).

function ValueWithUnit({ text, unit }: { text: string; unit: string }) {
  return (
    <span className="whitespace-nowrap tabular-nums">
      <span className="font-medium">{text}</span>{' '}
      <span className="text-sm font-normal text-slate-500 dark:text-slate-400">{unit}</span>
    </span>
  )
}

function Pct({ value, emphasis = false }: { value: KpiValue; emphasis?: boolean }) {
  if (value === 'hesaplanamaz') return <NotCalculableBadge />
  return <span className={cn('tabular-nums', emphasis ? 'font-semibold' : 'font-medium')}>{formatKpiValue(value, '%')}</span>
}

function MachineName({ row }: { row: MachineKpiRow }) {
  return (
    <span className="flex flex-col">
      <span className="font-mono text-xs font-semibold">{row.machineCode}</span>
      {row.machineName && <span className="text-slate-600 dark:text-slate-400">{row.machineName}</span>}
    </span>
  )
}

/** Yapışkan ilk sütun: yatay kaydırmada makine görünür kalır; zemin opak olmalı. */
const STICKY_CELL = 'sticky left-0 z-[5] border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'

export function MachineKpiTable({ rows }: { rows: readonly MachineKpiRow[] }) {
  return (
    <Table caption="Makine bazlı KPI tablosu; dönem toplamları ve oranlar" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell className="left-0 z-20 border-r align-bottom">Makine</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>Planlı Süre (dk)</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>Çalışma Süresi (dk)</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>İdeal Çevrim Süresi (dk/adet)</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>Toplam Adet</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>Sağlam Adet</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>Kullanılabilirlik %</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>Performans %</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>Kalite %</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>OEE %</TableHeaderCell>
          <TableHeaderCell variant="numeric" wrap>Kullanım Oranı %</TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.machineCode}>
            <TableCell className={cn(STICKY_CELL, 'min-w-36')}>
              <MachineName row={row} />
            </TableCell>
            <TableCell variant="numeric">
              <ValueWithUnit text={formatMinutes(row.plannedMin)} unit="dk" />
            </TableCell>
            <TableCell variant="numeric">
              <ValueWithUnit text={formatMinutes(row.runTimeMin)} unit="dk" />
            </TableCell>
            <TableCell variant="numeric">
              <ValueWithUnit text={formatCycleTime(row.idealCycleTimeMin)} unit="dk/adet" />
            </TableCell>
            <TableCell variant="numeric">
              <ValueWithUnit text={formatInteger(row.totalUnits)} unit="adet" />
            </TableCell>
            <TableCell variant="numeric">
              <ValueWithUnit text={formatInteger(row.goodUnits)} unit="adet" />
            </TableCell>
            <TableCell variant="numeric">
              <Pct value={row.availabilityPct} />
            </TableCell>
            <TableCell variant="numeric">
              <Pct value={row.performancePct} />
            </TableCell>
            <TableCell variant="numeric">
              <Pct value={row.qualityPct} />
            </TableCell>
            <TableCell variant="numeric">
              <Pct value={row.oeePct} emphasis />
            </TableCell>
            <TableCell variant="numeric">
              <Pct value={row.utilizationPct} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Telefon (< md): makine başına kart; OEE büyük sayı, bileşenler ve süreler iki sütunda. */
export function MachineKpiCards({ rows }: { rows: readonly MachineKpiRow[] }) {
  const term = 'text-slate-600 dark:text-slate-400'
  return (
    <ul className="flex flex-col gap-3" aria-label="Makine bazlı KPI'lar">
      {rows.map((row) => (
        <li
          key={row.machineCode}
          className="rounded-lg border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-start justify-between gap-3">
            <MachineName row={row} />
            <div className="text-right">
              <p className={term}>OEE</p>
              {row.oeePct === 'hesaplanamaz' ? (
                <NotCalculableBadge />
              ) : (
                <p className="text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatKpiValue(row.oeePct, '%')}
                </p>
              )}
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
            <div>
              <dt className={term}>Kullanılabilirlik</dt>
              <dd>
                <Pct value={row.availabilityPct} />
              </dd>
            </div>
            <div>
              <dt className={term}>Performans</dt>
              <dd>
                <Pct value={row.performancePct} />
              </dd>
            </div>
            <div>
              <dt className={term}>Kalite</dt>
              <dd>
                <Pct value={row.qualityPct} />
              </dd>
            </div>
            <div>
              <dt className={term}>Kullanım Oranı</dt>
              <dd>
                <Pct value={row.utilizationPct} />
              </dd>
            </div>
          </dl>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div>
              <dt className={term}>Planlı Süre</dt>
              <dd>
                <ValueWithUnit text={formatMinutes(row.plannedMin)} unit="dk" />
              </dd>
            </div>
            <div>
              <dt className={term}>Çalışma Süresi</dt>
              <dd>
                <ValueWithUnit text={formatMinutes(row.runTimeMin)} unit="dk" />
              </dd>
            </div>
            <div>
              <dt className={term}>İdeal Çevrim Süresi</dt>
              <dd>
                <ValueWithUnit text={formatCycleTime(row.idealCycleTimeMin)} unit="dk/adet" />
              </dd>
            </div>
            <div>
              <dt className={term}>Toplam / Sağlam</dt>
              <dd className="tabular-nums">
                <span className="font-medium">{formatInteger(row.totalUnits)}</span> /{' '}
                <ValueWithUnit text={formatInteger(row.goodUnits)} unit="adet" />
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  )
}

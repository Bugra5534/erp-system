import { CircleCheck, CircleX } from 'lucide-react'
import { cn } from '../../lib/cn'
import type { ImportColumn, ImportRowPreview } from '../../services/transferService'
import { Badge } from '../ui/Badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../ui/Table'

// CSV İçe Aktarma önizlemesi (spec §3.13): satır satır doğrulama sonucu ve hata tablosu.

export function RowStatusBadge({ row }: { row: ImportRowPreview }) {
  return row.errors.length === 0 ? (
    <Badge tone="emerald" icon={CircleCheck}>
      Geçerli
    </Badge>
  ) : (
    <Badge tone="rose" icon={CircleX}>
      {row.errors.length === 1 ? 'Hatalı' : `${row.errors.length} hata`}
    </Badge>
  )
}

const ROW_TONES = {
  valid: 'bg-emerald-50/50 dark:bg-emerald-500/5',
  invalid: 'bg-rose-50/60 dark:bg-rose-500/5',
}

function ErrorList({ row }: { row: ImportRowPreview }) {
  if (row.errors.length === 0) return <span className="text-emerald-700 dark:text-emerald-400">—</span>
  return (
    <ul className="flex flex-col gap-0.5 text-rose-700 dark:text-rose-300">
      {row.errors.map((error, index) => (
        <li key={index}>
          {error.field && <span className="font-medium">{error.field}: </span>}
          {error.message}
        </li>
      ))}
    </ul>
  )
}

interface TableProps {
  rows: readonly ImportRowPreview[]
  columns: readonly ImportColumn[]
}

/** Masaüstü / tablet: sabit sütunlar + durum + hata gerekçesi; satır numarası dosyadakiyle aynı. */
export function ImportRowsTable({ rows, columns }: TableProps) {
  return (
    <Table caption="İçe aktarma önizlemesi" maxHeightClass="max-h-[60vh]">
      <TableHead>
        <tr>
          <TableHeaderCell variant="numeric" className="sticky left-0 z-20">
            Satır No
          </TableHeaderCell>
          <TableHeaderCell>Durum</TableHeaderCell>
          {columns.map((column) => (
            <TableHeaderCell key={column.key} wrap className="min-w-28">
              {column.header}
            </TableHeaderCell>
          ))}
          <TableHeaderCell className="min-w-72">Hata Gerekçesi</TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => {
          const invalid = row.errors.length > 0
          const fields = new Set(row.errors.map((e) => e.field))
          return (
            <TableRow key={row.row} className={invalid ? ROW_TONES.invalid : ROW_TONES.valid}>
              <TableCell
                variant="numeric"
                className={cn(
                  'sticky left-0 z-[5] align-top font-medium',
                  invalid ? 'bg-rose-50 dark:bg-slate-900' : 'bg-emerald-50 dark:bg-slate-900',
                )}
              >
                {row.row}
              </TableCell>
              <TableCell variant="status" className="align-top">
                <RowStatusBadge row={row} />
              </TableCell>
              {columns.map((column) => {
                const value = row.values[column.key] ?? ''
                const bad = fields.has(column.header)
                return (
                  <TableCell
                    key={column.key}
                    className={cn(
                      'align-top whitespace-nowrap',
                      bad && 'font-medium text-rose-700 underline decoration-rose-400 decoration-wavy underline-offset-4 dark:text-rose-300',
                    )}
                  >
                    {value || <span className="text-slate-400 dark:text-slate-500">boş</span>}
                  </TableCell>
                )
              })}
              <TableCell className="align-top text-sm">
                <ErrorList row={row} />
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

/** Hata tablosu (spec §3.13): Satır No · Alan · Hata Mesajı; her hata ayrı satır. */
export function ImportErrorsTable({ rows }: { rows: readonly ImportRowPreview[] }) {
  const errors = rows.flatMap((row) => row.errors.map((error, index) => ({ key: `${row.row}-${index}`, row: row.row, ...error })))
  return (
    <Table caption="Hata tablosu" maxHeightClass="max-h-[60vh]">
      <TableHead>
        <tr>
          <TableHeaderCell variant="numeric">Satır No</TableHeaderCell>
          <TableHeaderCell>Alan</TableHeaderCell>
          <TableHeaderCell>Hata Mesajı</TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {errors.map((error) => (
          <TableRow key={error.key}>
            <TableCell variant="numeric" className="font-medium">
              {error.row}
            </TableCell>
            <TableCell className="whitespace-nowrap">{error.field ?? 'Satır'}</TableCell>
            <TableCell className="text-rose-700 dark:text-rose-300">{error.message}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Telefon: satır başına kart; hatalı alanlar kırmızı, gerekçe altta. */
export function ImportRowCards({ rows, columns }: TableProps) {
  return (
    <ul className="flex flex-col gap-3" aria-label="İçe aktarma önizlemesi">
      {rows.map((row) => {
        const invalid = row.errors.length > 0
        const fields = new Set(row.errors.map((e) => e.field))
        return (
          <li
            key={row.row}
            className={cn(
              'rounded-lg border p-4 text-sm',
              invalid
                ? 'border-rose-200 bg-rose-50/60 dark:border-rose-800/60 dark:bg-rose-950/30'
                : 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-800/60 dark:bg-emerald-950/20',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-900 tabular-nums dark:text-slate-100">Satır {row.row}</span>
              <RowStatusBadge row={row} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
              {columns.map((column) => (
                <div key={column.key} className="min-w-0">
                  <dt className="text-slate-600 dark:text-slate-400">{column.header}</dt>
                  <dd
                    className={cn(
                      'truncate',
                      fields.has(column.header) ? 'font-medium text-rose-700 dark:text-rose-300' : 'text-slate-900 dark:text-slate-100',
                    )}
                  >
                    {row.values[column.key] || <span className="text-slate-400 dark:text-slate-500">boş</span>}
                  </dd>
                </div>
              ))}
            </dl>
            {invalid && (
              <div className="mt-3 border-t border-rose-200 pt-2 dark:border-rose-800/60">
                <ErrorList row={row} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

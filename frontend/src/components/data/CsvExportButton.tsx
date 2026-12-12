import { Download } from 'lucide-react'
import { downloadCsv, type CsvColumn } from '../../utils/csv'
import { Button } from '../ui/Button'

export interface CsvExportButtonProps<T> {
  /** Dosya adı kökü; tarih eklenir: "stok-bakiyeleri-2026-12-12.csv". */
  fileBase: string
  columns: readonly CsvColumn<T>[]
  /** Ekranda listelenen satırlar (filtre uygulanmış hâli, R12). */
  rows: readonly T[] | undefined
}

/** Ekranda görünen satırları, ekrandaki biçimle CSV olarak indirir (R12). */
export function CsvExportButton<T>({ fileBase, columns, rows }: CsvExportButtonProps<T>) {
  const disabled = !rows || rows.length === 0
  return (
    <Button
      variant="secondary"
      icon={Download}
      disabled={disabled}
      title={disabled ? 'Dışa aktarılacak satır yok' : undefined}
      onClick={() => rows && downloadCsv(fileBase, columns, rows)}
    >
      CSV Dışa Aktar
    </Button>
  )
}

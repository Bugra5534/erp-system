import { usePeriod } from '../../context/period-context'
import { Input } from '../ui/Input'

/**
 * Liste filtrelerindeki Başlangıç / Bitiş alanları. Üst çubuktaki dönem seçiciyle aynı
 * paylaşılan dönemi değiştirir (spec §2.1).
 */
export function PeriodFields({ containerClassName = 'lg:w-44' }: { containerClassName?: string }) {
  const { period, setPeriod } = usePeriod()
  return (
    <>
      <Input
        label="Başlangıç"
        type="date"
        value={period.from}
        max={period.to}
        onChange={(event) => setPeriod({ from: event.target.value, to: period.to })}
        className="tabular-nums"
        containerClassName={containerClassName}
      />
      <Input
        label="Bitiş"
        type="date"
        value={period.to}
        min={period.from}
        onChange={(event) => setPeriod({ from: period.from, to: event.target.value })}
        className="tabular-nums"
        containerClassName={containerClassName}
      />
    </>
  )
}

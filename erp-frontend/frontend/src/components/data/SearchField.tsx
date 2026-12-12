import { Search } from 'lucide-react'
import { cn } from '../../lib/cn'
import { Input } from '../ui/Input'

export interface SearchFieldProps {
  label: string
  placeholder?: string
  value: string
  onChange: (value: string) => void
  className?: string
}

/** Görünür etiketli arama kutusu; mobilde tam genişlik, tablet/masaüstünde `md:w-72`. */
export function SearchField({ label, placeholder, value, onChange, className }: SearchFieldProps) {
  return (
    <div className={cn('relative w-full md:w-72', className)}>
      <Input
        label={label}
        type="search"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="pl-9"
      />
      <Search
        className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-slate-500 md:bottom-2.5 dark:text-slate-400"
        aria-hidden="true"
      />
    </div>
  )
}

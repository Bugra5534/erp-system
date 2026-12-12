import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronsUpDown, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { Field } from './Field'
import { describedBy, fieldControlClasses, type FieldSize } from './styles'

export interface ComboboxOption {
  value: string
  /** Seçilince alanda görünen metin; aramada da kullanılır. */
  label: string
  /** Listede kodu ayrı göstermek için (ör. kalem kodu, font-mono). */
  code?: string
  /** Listede sağda gösterilen ek bilgi (ör. birim). */
  meta?: string
}

export interface ComboboxProps {
  id?: string
  label: string
  value: string | null
  onChange: (value: string | null) => void
  options: readonly ComboboxOption[]
  placeholder?: string
  hint?: string
  error?: string
  required?: boolean
  disabled?: boolean
  size?: FieldSize
  /** Arama sonuç vermeyince listede gösterilen metin. */
  emptyText?: string
  containerClassName?: string
}

function normalize(text: string): string {
  return text.toLocaleLowerCase('tr-TR').trim()
}

/**
 * Arama destekli tek seçim (WAI-ARIA combobox + listbox). Kod veya ada göre süzer;
 * ↑/↓ ile gezinir, Enter ile seçer, Escape ile kapatır.
 */
export function Combobox({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  hint,
  error,
  required,
  disabled,
  size = 'md',
  emptyText = 'Aramanızla eşleşen kayıt yok.',
  containerClassName,
}: ComboboxProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const listboxId = `${inputId}-listbox`
  const inputRef = useRef<HTMLInputElement>(null)

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  /** Kullanıcı yazmaya başlayana kadar tüm seçenekler listelenir. */
  const [typed, setTyped] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const selected = options.find((option) => option.value === value) ?? null
  const needle = typed ? normalize(query) : ''
  const filtered = needle
    ? options.filter(
        (option) =>
          normalize(option.label).includes(needle) ||
          (option.code !== undefined && normalize(option.code).includes(needle)),
      )
    : options
  const safeActive = Math.min(activeIndex, Math.max(filtered.length - 1, 0))
  const activeOption = open ? filtered[safeActive] : undefined
  const optionId = (index: number) => `${inputId}-option-${index}`

  function openList() {
    if (disabled) return
    setOpen(true)
    setTyped(false)
    setQuery(selected?.label ?? '')
    const index = selected ? options.indexOf(selected) : 0
    setActiveIndex(Math.max(index, 0))
  }

  function close() {
    setOpen(false)
    setTyped(false)
  }

  function choose(option: ComboboxOption) {
    onChange(option.value)
    close()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        if (!open) openList()
        else setActiveIndex(Math.min(safeActive + 1, filtered.length - 1))
        break
      case 'ArrowUp':
        event.preventDefault()
        if (open) setActiveIndex(Math.max(safeActive - 1, 0))
        break
      case 'Enter':
        if (open && activeOption) {
          event.preventDefault()
          choose(activeOption)
        }
        break
      case 'Escape':
        if (open) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
        break
      case 'Tab':
        close()
        break
    }
  }

  const control = (
    <div className="relative">
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={activeOption ? optionId(filtered.indexOf(activeOption)) : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(inputId, hint, error)}
        autoComplete="off"
        spellCheck={false}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        value={open ? query : (selected?.label ?? '')}
        onFocus={(event) => {
          openList()
          event.currentTarget.select()
        }}
        onClick={() => {
          if (!open) openList()
        }}
        onBlur={close}
        onChange={(event) => {
          setQuery(event.target.value)
          setTyped(true)
          setActiveIndex(0)
          if (!open) setOpen(true)
        }}
        onKeyDown={handleKeyDown}
        className={cn(fieldControlClasses(size, Boolean(error)), selected ? 'pr-16' : 'pr-9')}
      />
      <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
        {selected && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`${label} seçimini temizle`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange(null)
              inputRef.current?.focus()
            }}
            className="flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <ChevronsUpDown
          className="pointer-events-none mr-1.5 h-4 w-4 text-slate-500 dark:text-slate-400"
          aria-hidden="true"
        />
      </div>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={label}
          className="scrollbar-subtle absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2.5 text-slate-600 dark:text-slate-400">{emptyText}</li>
          ) : (
            filtered.map((option, index) => {
              const isActive = index === safeActive
              const isSelected = option.value === value
              return (
                <li
                  key={option.value}
                  id={optionId(index)}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(option)}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2',
                    isActive
                      ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-500/15 dark:text-indigo-100'
                      : 'text-slate-900 dark:text-slate-100',
                    isSelected && 'font-medium',
                  )}
                >
                  {option.code && (
                    <span className="shrink-0 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {option.code}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {option.code && option.label.startsWith(option.code)
                      ? option.label.slice(option.code.length).trim()
                      : option.label}
                  </span>
                  {option.meta && (
                    <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{option.meta}</span>
                  )}
                </li>
              )
            })
          )}
        </ul>
      )}
    </div>
  )

  return (
    <Field
      id={inputId}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={containerClassName}
    >
      {control}
    </Field>
  )
}

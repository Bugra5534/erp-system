/** Koşullu Tailwind sınıflarını birleştirir; false/null/undefined değerleri atlar. */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ')
}

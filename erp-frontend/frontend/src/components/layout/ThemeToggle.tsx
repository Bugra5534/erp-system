import { Moon, Sun } from 'lucide-react'
import { useTheme } from '../../context/theme-context'
import { Button } from '../ui/Button'

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'
  const label = isDark ? 'Açık temaya geç' : 'Koyu temaya geç'

  return (
    <Button
      variant="ghost"
      size="icon"
      icon={isDark ? Sun : Moon}
      aria-label={label}
      title={label}
      onClick={toggleTheme}
    />
  )
}

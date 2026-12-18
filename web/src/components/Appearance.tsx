import { useLayoutEffect } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { ChoiceMenu } from '@/components/ChoiceMenu'
import type { Session } from '@/pages/Session'
import { usePreference } from '@/hooks/usePreference'

type Theme = Session['theme']
const choices = {
  system: { label: 'System', Icon: Monitor },
  light: { label: 'Light', Icon: Sun },
  dark: { label: 'Dark', Icon: Moon },
}

export function Appearance({ defaultTheme }: { defaultTheme: Theme }) {
  const [saved, choose] = usePreference('saifu.theme')
  const mode = saved === 'system' || saved === 'dark' || saved === 'light' ? saved : defaultTheme

  useLayoutEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)')
    const root = document.documentElement
    const bars = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    function apply() {
      root.dataset.theme = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode
      const color = getComputedStyle(root).backgroundColor
      for (const bar of bars) bar.content = color
    }
    apply()
    if (mode !== 'system') return
    system.addEventListener('change', apply)
    return () => system.removeEventListener('change', apply)
  }, [mode])

  return <ChoiceMenu label="Appearance" choices={choices} value={mode} onChange={choose} />
}

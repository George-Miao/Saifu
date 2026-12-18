import { createContext, useContext, useLayoutEffect, useState } from 'react'

// The preview toolbar supplies the defaults. In-app toggles never write to localStorage.
export const Preferences = createContext<Record<string, string>>({})

export function usePreference(key: string) {
  const initial = useContext(Preferences)[key] ?? null
  const [value, setValue] = useState(initial)
  useLayoutEffect(() => setValue(initial), [initial])
  return [value, setValue] as const
}

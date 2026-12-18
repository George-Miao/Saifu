import { useEffect, useState } from 'react'

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function usePreference(key: string) {
  const [value, setValue] = useState(() => read(key))

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (!event.key || event.key === key) setValue(read(key))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])

  function save(next: string) {
    setValue(next)
    try {
      localStorage.setItem(key, next)
    } catch {
      // Keep the choice for this page when browser storage is unavailable.
    }
  }

  return [value, save] as const
}

import type { Entry } from '@/utils/ledger'

export function entryPath(entry: Pick<Entry, 'id' | 'bank'>) {
  // Bill counterparts carry only the ID: a manual number or schedule UUID:due-date.
  const source = entry.bank ? 'banks/items' : entry.id.includes(':') ? 'schedules' : 'entries'
  return `/api/${source}/${encodeURIComponent(entry.id)}`
}

export async function api(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, cache: 'no-store' })
  if (response.status === 401) window.dispatchEvent(new Event('saifu:expired'))
  return response
}

export async function createEntry<T extends { kind: string } | { frequency: string }>(entry: T) {
  const recurring = 'frequency' in entry
  try {
    const response = await api(recurring ? '/api/schedules' : '/api/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    })
    if (!response.ok) return 'Could not save. Check the details and try again.'
  } catch {
    const page = recurring || entry.kind === 'bill' ? 'Recurrings' : 'Transactions'
    return `Could not confirm the save. Check ${page} before trying again.`
  }
}

export async function saveCategory(edit: {
  name: string
  previous?: string
  emoji?: string | null
  limit?: number
}) {
  try {
    const response = await api('/api/categories', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(edit),
    })
    if (response.ok) return
    if (response.status === 404) return 'This category no longer exists. Refresh your categories.'
    if (response.status === 422)
      return 'Check the category name, emoji and budget. The name may already be in use.'
    return 'Could not save this category. Refresh and try again.'
  } catch {
    return 'Could not confirm the save. Check your categories before trying again.'
  }
}

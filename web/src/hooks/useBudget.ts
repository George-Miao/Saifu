import { useRef, useState } from 'react'
import { api } from '@/utils/api'
import type { SpendingRow } from '@/utils/categories'

export type BudgetSaved = (name: string, limit: number) => void

export function useBudget(item: SpendingRow | undefined, saved: BudgetSaved) {
  const [draft, setDraft] = useState<number>()
  const [failed, setFailed] = useState(false)
  const pending = useRef<number | null>(null)
  const category = item?.group ? undefined : item?.key

  async function commit(amount: number, details?: { event: Event }) {
    if (!category) return
    if (details?.event.type === 'pointercancel' || details?.event.type === 'touchcancel') {
      setDraft(pending.current ?? undefined)
      return
    }
    // Keep keyboard repeats in order, skipping superseded amounts while a write is in flight.
    if (pending.current !== null) {
      pending.current = amount
      return
    }
    if (amount === item?.budget) {
      setDraft(undefined)
      return
    }
    setFailed(false)
    pending.current = amount
    try {
      do {
        amount = pending.current
        const response = await api('/api/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: category, limit: amount }),
        })
        if (!response.ok) throw Error(String(response.status))
        saved(category, amount)
      } while (pending.current !== amount)
      setDraft((value) => (value === amount ? undefined : value))
    } catch {
      setDraft(undefined)
      setFailed(true)
    } finally {
      pending.current = null
    }
  }

  const error = failed
    ? `Could not confirm the ${category} budget. Refresh and try again.`
    : undefined
  return { category, draft, setDraft, commit, error }
}

function scale(largest: number) {
  if (!largest) return 50_000
  const step = largest >= 100_000 ? 10_000 : 1_000
  return Math.min(
    Number.MAX_SAFE_INTEGER,
    Math.max(10_000, Math.ceil((largest * 1.25) / step) * step),
  )
}

// Only expand for saved amounts. A moving scale would move the target under the pointer.
export function useBudgetCeiling(largest: number) {
  const [ceiling, setCeiling] = useState(() => scale(largest))
  if (largest >= ceiling && ceiling < Number.MAX_SAFE_INTEGER) setCeiling(scale(largest))
  return ceiling
}

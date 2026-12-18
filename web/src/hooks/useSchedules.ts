import { useEffect, useRef, useState } from 'react'
import type { Matching, ScheduleDraft } from '@/components/recurring/Matching'
import { api } from '@/utils/api'
import type { Month } from '@/utils/ledger'

const statuses = { pause: 'paused', resume: 'active', archive: 'archived' } as const
type Action = keyof typeof statuses
export type ScheduleEdit = ScheduleDraft & { matching: Matching; emoji?: string }
export type Schedule = ScheduleDraft & { id: string; status: (typeof statuses)[Action] }
type ScheduleList = { schedules: Schedule[]; suggestions: ScheduleDraft[]; matchDays: number }

export function useSchedules(month: Month | undefined, refresh: () => void) {
  const [list, setList] = useState<ScheduleList>()
  const [failed, setFailed] = useState(false)
  const read = useRef<AbortController>(null)

  useEffect(() => {
    setFailed(false)
    if (!month) {
      setList(undefined)
      return
    }
    const controller = new AbortController()
    read.current = controller
    api('/api/schedules', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw Error(String(response.status))
        return response.json()
      })
      .then((data) => {
        if (!controller.signal.aborted) setList(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
      .finally(() => {
        if (read.current === controller) read.current = null
      })
    return () => controller.abort()
  }, [month])

  async function change(id: string, update: Action | ScheduleEdit) {
    const status = typeof update === 'string'
    try {
      const response = await api(`/api/schedules/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(status ? { action: update } : { action: 'edit', ...update }),
      })
      if (!response.ok) return 'Could not update this recurring payment. Reload to check its status.'
    } catch {
      return 'Could not confirm the change. Reload before trying again.'
    }

    // A read from an earlier refresh must not undo a more recent confirmed write.
    read.current?.abort()
    const patch = status ? { status: statuses[update] } : update
    setList((current) => {
      if (!current) return current
      const schedules = current.schedules.map((bill) =>
        bill.id === id ? { ...bill, ...patch } : bill,
      )
      return { ...current, schedules }
    })
    refresh()
  }

  function deleted(id: string) {
    read.current?.abort()
    setList((current) =>
      current && { ...current, schedules: current.schedules.filter((bill) => bill.id !== id) },
    )
    refresh()
  }

  function dismissed({ name, amount }: ScheduleDraft) {
    // A pending response may also contain a newly confirmed rule.
    if (read.current && !read.current.signal.aborted) {
      read.current.abort()
      refresh()
    }
    setList((current) => {
      if (!current) return current
      const suggestions = current.suggestions.filter(
        (bill) => bill.name !== name || bill.amount !== amount,
      )
      return { ...current, suggestions }
    })
  }

  return { list, failed, change, deleted, dismissed, refresh }
}

export type ScheduleState = ReturnType<typeof useSchedules>

import type { Month } from '@/utils/ledger'

export function entryDates({ month, range }: Month, today: string) {
  const last = new Date(`${month}-01T12:00:00`)
  last.setMonth(last.getMonth() + 1, 0)
  const day = Math.min(Number(today.slice(-2)), last.getDate())
  return {
    date: `${month}-${String(day).padStart(2, '0')}`,
    start: range?.key === 'all' ? '0001-01-01' : range?.start ?? `${month}-01`,
    end: range?.end ?? `${month}-${last.getDate()}`,
  }
}

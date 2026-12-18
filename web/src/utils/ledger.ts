export const frequencies = {
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
}

type Counterpart = { id: string; name: string; date: string; account?: string }

export type ManualKind = 'expense' | 'income' | 'bill'
export type Entry = {
  id: string
  name: string
  amount: number
  date: string
  dueDate?: string
  category: string
  kind: ManualKind | 'refund' | 'credit' | 'transfer' | 'hold' | 'duplicate'
  reviewed: boolean
  frequency?: keyof typeof frequencies
  possiblePayment?: boolean
  bank?: {
    account: string
    nickname?: string
    credit: boolean
    byRule: boolean
    ignored: boolean
    choice?: string
    matched?: Counterpart
    candidates?: Counterpart[]
  }
}

export const transactionTypes: Record<Entry['kind'], string> = {
  expense: 'Regular (expense)',
  refund: 'Regular (refund)',
  income: 'Income',
  transfer: 'Internal Transfer',
  credit: 'Choose transaction type',
  bill: 'Bill',
  duplicate: 'Duplicate',
  hold: 'Possible duplicate',
}

type BankKind = Exclude<Entry['kind'], 'bill' | 'credit' | 'hold'>

function choices(...kinds: BankKind[]) {
  return kinds.map((value) => ({ value, label: transactionTypes[value] }))
}

const credits = choices('income', 'refund', 'transfer', 'duplicate')
const debits = choices('expense', 'transfer', 'duplicate')
const allTypes = choices('expense', 'refund', 'income', 'transfer', 'duplicate')

export function bankTypes(credit?: boolean) {
  return credit === undefined ? allTypes : credit ? credits : debits
}

export type Catalog = Record<string, string | null>

export type CategoryGroup = {
  id: string
  name: string
  categories: string[]
  unassigned: number
}

export const rangeLabels = { ytd: 'Year to date', year: 'Past 1 year', all: 'All time' }
export type RangeKey = keyof typeof rangeLabels

export function isRange(value: string): value is RangeKey {
  return Object.hasOwn(rangeLabels, value)
}

export type Month = {
  month: string
  range?: { key: RangeKey; start: string; end: string }
  catalog: Catalog
  categories: { name: string; limit: number }[]
  groups?: CategoryGroup[]
  entries: Entry[]
}

export type Ledger = {
  month: Month
  today: string
  totals: ReturnType<typeof summarize>
}

export function transactionName(entry: Entry) {
  return entry.bank?.nickname ?? entry.name
}

const names = new Intl.Collator('en-US', { numeric: true, sensitivity: 'base' })
const orders = {
  oldest: (a, b) => a.date.localeCompare(b.date),
  largest: (a, b) => b.amount - a.amount,
  smallest: (a, b) => a.amount - b.amount,
  nameAsc: (a, b) => names.compare(transactionName(a), transactionName(b)),
  nameDesc: (a, b) => names.compare(transactionName(b), transactionName(a)),
} satisfies Record<string, (a: Entry, b: Entry) => number>

export type TransactionOrder = 'newest' | keyof typeof orders

export function sortTransactions(newestFirst: Entry[], order: TransactionOrder) {
  // Stable sorting keeps the newest transaction first within equal amounts or names.
  if (order === 'newest' || newestFirst.length < 2) return newestFirst
  return newestFirst.toSorted(orders[order])
}

const dayMs = 86_400_000

function monthIndex(day: string) {
  return Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7))
}

function monthDays(month: string) {
  const last = new Date(`${month}-01`)
  last.setUTCMonth(last.getUTCMonth() + 1, 0)
  return last.getUTCDate()
}

export function summarize(month: Month, today: string) {
  const { range } = month
  // A rolling year touches up to 13 calendar months but covers 12 monthly budgets.
  const months = !range
    ? 1
    : range.key === 'year'
      ? 12
      : monthIndex(range.end) - monthIndex(range.start) + 1
  const inPeriod = (day: string) =>
    range ? day >= range.start && day <= range.end : day.startsWith(month.month)
  const categories = month.categories.map(({ name, limit }) => ({
    name,
    limit: limit * months,
    spent: 0,
    reserved: 0,
  }))
  const byName = new Map(categories.map((c) => [c.name, c]))
  const bills: Entry[] = []
  const payments: Entry[] = []
  const transactions: Entry[] = []
  let income = 0,
    spent = 0,
    cashSpent = 0,
    reserved = 0,
    unresolved = 0
  // ISO calendar dates parse at UTC midnight, independent of DST in the browser.
  const start = range ? Date.parse(range.start) : 0
  const days = range ? (Date.parse(range.end) - start) / dayMs + 1 : monthDays(month.month)
  const daily = Array<number>(days).fill(0)
  for (const entry of month.entries) {
    const { kind, category, amount, date, dueDate } = entry
    const allocation = dueDate ?? date
    const net = kind === 'refund' ? -amount : amount
    if (kind !== 'bill' && inPeriod(date)) {
      transactions.push(entry)
      if (kind === 'credit' || kind === 'hold') unresolved++
      if (date <= today) {
        if (kind === 'income') income += amount
        if (kind === 'expense' || kind === 'refund') cashSpent += net
      }
    }
    // A paid bill posts once, but consumes its original reservation in the due month.
    if (!inPeriod(allocation)) continue
    if (dueDate) payments.push(entry)
    if (kind !== 'bill' && kind !== 'expense' && kind !== 'refund') continue
    let group = byName.get(category)
    if (!group) {
      group = { name: category, spent: 0, reserved: 0, limit: 0 }
      categories.push(group)
      byName.set(category, group)
    }
    if (kind === 'bill') {
      bills.push(entry)
      group.reserved += amount
      reserved += amount
    } else {
      const index = range
        ? (Date.parse(allocation) - start) / dayMs
        : Number(allocation.slice(-2)) - 1
      daily[index] += net
      group.spent += net
      spent += net
    }
  }
  bills.sort((a, b) => a.date.localeCompare(b.date))
  payments.sort((a, b) => b.date.localeCompare(a.date))
  transactions.sort((a, b) => b.date.localeCompare(a.date))
  const unassigned = month.groups?.reduce((sum, group) => sum + group.unassigned, 0) ?? 0
  const budget = categories.reduce((total, c) => total + c.limit, unassigned * months)
  return {
    months,
    categories,
    bills,
    payments,
    transactions,
    budget,
    income,
    spent,
    cashSpent,
    reserved,
    unresolved,
    left: budget - spent - reserved,
    daily,
  }
}

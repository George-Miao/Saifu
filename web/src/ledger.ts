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

export type Month = {
  month: string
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

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const whole = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
export const money = (cents: number) => (cents % 100 ? currency : whole).format(cents / 100)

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

export function summarize(month: Month, today: string) {
  const categories = month.categories.map((c) => ({ ...c, spent: 0, reserved: 0 }))
  const byName = new Map(categories.map((c) => [c.name, c]))
  const bills: Entry[] = []
  const payments: Entry[] = []
  const transactions: Entry[] = []
  let income = 0,
    spent = 0,
    cashSpent = 0,
    reserved = 0,
    unresolved = 0
  const [year, number] = month.month.split('-').map(Number)
  const daily = Array<number>(new Date(year, number, 0).getDate()).fill(0)
  for (const entry of month.entries) {
    const { kind, category, amount, date, dueDate } = entry
    const allocation = dueDate ?? date
    const net = kind === 'refund' ? -amount : amount
    if (kind !== 'bill' && date.startsWith(month.month)) {
      transactions.push(entry)
      if (kind === 'credit' || kind === 'hold') unresolved++
      if (date <= today) {
        if (kind === 'income') income += amount
        if (kind === 'expense' || kind === 'refund') cashSpent += net
      }
    }
    // A paid bill posts once, but consumes its original reservation in the due month.
    if (!allocation.startsWith(month.month)) continue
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
      daily[Number(allocation.slice(-2)) - 1] += net
      group.spent += net
      spent += net
    }
  }
  bills.sort((a, b) => a.date.localeCompare(b.date))
  payments.sort((a, b) => b.date.localeCompare(a.date))
  transactions.sort((a, b) => b.date.localeCompare(a.date))
  const unassigned = month.groups?.reduce((sum, group) => sum + group.unassigned, 0) ?? 0
  const budget = categories.reduce((total, c) => total + c.limit, unassigned)
  return {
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

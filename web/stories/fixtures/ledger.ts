import { category, monthOffset, type History } from '@/utils/categories'
import { summarize, type Entry, type Ledger, type Month } from '@/utils/ledger'

export const today = '2026-05-18'
export const period = today.slice(0, 7)
export type MonthScenario =
  | 'full'
  | 'empty'
  | 'unbudgeted'
  | 'over'
  | 'reviewed'
  | 'paid'
  | 'long'
  | 'refunds'
  | 'balanced'

const limits = {
  Housing: 149500,
  Utilities: 16000,
  Groceries: 55000,
  Dining: 18000,
  Coffee: 5500,
  Transit: 11000,
  Books: 4500,
  Subscriptions: 5400,
  Health: 30000,
  Shopping: 22000,
  Gifts: 8000,
  Fitness: 6200,
  Phone: 4800,
}
const groups = [
  { id: 'home', name: 'Home', categories: ['Housing', 'Utilities'], unassigned: 15000 },
  { id: 'leisure', name: 'Leisure', categories: ['Subscriptions', 'Fitness'], unassigned: 0 },
]

function entry(
  id: string,
  name: string,
  amount: number,
  day: number,
  category: string,
  kind: Entry['kind'] = 'expense',
): Entry {
  return {
    id,
    name,
    amount,
    date: `${period}-${String(day).padStart(2, '0')}`,
    category,
    kind,
    reviewed: false,
  }
}

function posted(item: Entry, details?: Partial<NonNullable<Entry['bank']>>): Entry {
  const credit = ['refund', 'credit', 'income'].includes(item.kind)
  return {
    ...item,
    bank: {
      account: 'North Bank Checking (2468)',
      credit,
      byRule: false,
      ignored: false,
      ...details,
    },
  }
}

function bill(id: string, name: string, amount: number, day: number, category: string): Entry {
  const due = entry(id, name, amount, day, category, 'bill')
  return { ...due, id: `${id}:${due.date}`, frequency: 'monthly' }
}

const power = bill('power', 'City Power', 9240, 12, 'Utilities')
const stream = bill('stream', 'Streambox', 1599, 4, 'Subscriptions')
const transfer = entry('savings-in', 'Savings deposit', 50000, 15, '', 'transfer')
const card = 'Riverstone Rewards Signature Credit Card (1084)'

// Both detail stories and full pages use the same identifiers and counterpart records.
export const entries = {
  expense: posted(entry('grove', 'Grove Market', 8632, 18, 'Groceries')),
  credit: posted(entry('credit', 'Incoming bank credit', 4500, 18, '', 'credit')),
  nickname: posted(entry('latte', 'NORTHSTAR COFFEE ROASTERS STORE 0281', 625, 18, 'Coffee'), {
    nickname: 'Morning Coffee',
    byRule: true,
    account: card,
  }),
  manual: entry('manual', 'Harbor Noodles', 3485, 17, 'Dining'),
  uncategorized: posted(entry('kiosk', 'Station Kiosk', 1299, 17, '')),
  refund: posted(entry('refund', 'Dinner adjustment', 1234, 16, 'Dining', 'refund')),
  hold: posted(entry('hold', 'CITY POWER AUTOPAY', 9240, 15, '', 'hold'), {
    candidates: [{ id: power.id, date: power.date, name: power.name }],
  }),
  transfer: posted(entry('savings-out', 'Move to savings', 50000, 15, '', 'transfer'), {
    matched: {
      id: transfer.id,
      name: transfer.name,
      date: transfer.date,
      account: 'Savings (8842)',
    },
  }),
  incoming: posted(transfer, {
    account: 'Savings (8842)',
    credit: true,
    matched: {
      id: 'savings-out',
      name: 'Move to savings',
      date: transfer.date,
      account: 'North Bank Checking (2468)',
    },
  }),
  reviewed: { ...posted(entry('train', 'Metro pass', 7200, 14, 'Transit')), reviewed: true },
  duplicate: posted(entry('duplicate', 'Metro pass - duplicate', 7200, 14, '', 'duplicate')),
  income: posted(entry('payroll', 'Northwind Payroll', 458025, 13, '', 'income'), { byRule: true }),
  ignored: posted(entry('deli', 'Corner Deli', 5840, 11, 'Dining'), { ignored: true }),
  candidate: posted(entry('candidate', 'Online payment', 10210, 10, 'Shopping'), {
    candidates: [
      { id: 'card-credit', name: 'Card payment received', account: card, date: '2026-05-10' },
      { id: 'invoice', name: 'Workshop supplies', date: '2026-05-09' },
    ],
  }),
  stale: posted(entry('stale', 'Shared utilities', 3210, 9, '', 'hold'), {
    choice: 'removed-bill',
  }),
  unresolved: posted(entry('unresolved', 'Possible duplicate debit', 1900, 8, '', 'hold')),
  travel: posted(entry('travel', 'Bay Ferry', 1200, 7, 'Travel'), { account: card }),
  groceries: {
    ...posted(entry('produce', 'Orchard Produce', 12735, 6, 'Groceries')),
    reviewed: true,
  },
  paid: posted(
    {
      ...entry('stream-charge', 'Streambox', stream.amount, 4, 'Subscriptions'),
      dueDate: stream.date,
      frequency: stream.frequency,
    },
    {
      matched: { id: stream.id, name: stream.name, date: stream.date },
    },
  ),
  dinner: posted(entry('dinner', 'Lime and Sage', 14825, 3, 'Dining'), { account: card }),
  early: {
    ...entry('early', 'Studio membership', 4500, 2, 'Fitness'),
    dueDate: '2026-05-06',
    reviewed: true,
  },
  overdue: { ...power, possiblePayment: true },
  bill: bill('wireless', 'Juniper Wireless', 4800, 22, 'Phone'),
  oneTime: entry('dental', 'Dental visit', 12500, 25, 'Health', 'bill'),
  rent: bill('rent', 'Cedar Court', 149500, 28, 'Housing'),
} satisfies Record<string, Entry>

const pastNames = [
  'Spruce Foods',
  'Lantern Kitchen',
  'Eastside Grill',
  'Rail ticket',
  'Alpine Coffee',
  'Pine Street Payroll',
  'Cedar Court',
]

function pastEntries(date: string): Entry[] {
  const offset = Number(date.slice(0, 4)) * 12 + Number(date.slice(-2))
  return [
    entries.expense,
    entries.manual,
    entries.dinner,
    entries.reviewed,
    entries.nickname,
    entries.income,
    entries.rent,
  ].map((item, i) => ({
    ...item,
    name: pastNames[i],
    bank: item.bank && { ...item.bank, nickname: undefined },
    id: `${date}-${item.id}`,
    kind: item.kind === 'bill' ? 'expense' : item.kind,
    amount: item.amount + ((offset * (i + 11) * 73) % Math.ceil(item.amount / 2)),
    date: date + item.date.slice(7),
    reviewed: true,
  }))
}

export function getMonth(variant: MonthScenario = 'full', date = period): Month {
  const result: Month = { month: date, categories: [], entries: [], catalog: {}, groups: [] }
  if (variant === 'empty') return result
  result.catalog = Object.fromEntries(
    [...Object.keys(limits), 'Travel'].map((name) => [name, null]),
  )
  result.catalog.Fitness = category('Cycling').emoji
  if (variant !== 'unbudgeted') {
    result.groups = structuredClone(groups)
    result.categories = Object.entries(limits).map(([name, limit]) => ({ name, limit }))
  }
  if (date !== period) {
    result.entries =
      date < period
        ? pastEntries(date)
        : [entries.bill, entries.rent].map((bill) => ({
            ...bill,
            id: bill.id.replace(period, date),
            date: date + bill.date.slice(7),
          }))
    return result
  }
  const items: Entry[] = structuredClone(Object.values(entries))
  result.entries = items
  switch (variant) {
    case 'over':
      items.unshift(entry('repair', 'Emergency repairs', 465000, 18, 'Housing'))
      break
    case 'reviewed':
      result.entries = items.filter(({ kind }) => kind !== 'credit' && kind !== 'hold')
      for (const item of result.entries) {
        item.reviewed = true
        if (item.bank) delete item.bank.candidates
      }
      break
    case 'paid':
      result.entries = items.filter((item) => item.kind !== 'hold')
      for (const item of result.entries) {
        if (item.kind !== 'bill') continue
        item.dueDate = item.date
        item.date = today
        item.kind = 'expense'
      }
      break
    case 'long': {
      const label = 'Continuing education and professional development'
      result.catalog[label] = category('Education').emoji
      result.categories.push({ name: label, limit: 123456789 })
      items.unshift(
        posted(
          entry(
            'long',
            'THE INTERNATIONAL INSTITUTE OF DESIGN AND TECHNOLOGY / EXTENDED LEARNING - FALL SEMESTER 000375',
            103459977,
            18,
            label,
          ),
          { account: card },
        ),
      )
      for (let i = 0; i < 64; i++)
        items.push(entry(`shop-${i}`, `Market ${i + 1}`, 99 + 11 * i, (i % 18) + 1, 'Groceries'))
      break
    }
    case 'refunds':
      result.entries = items.filter((entry) => entry.id === 'refund' || entry.id === 'manual')
      result.entries.push(posted(entry('return', 'Returned tickets', 44500, 2, 'Travel', 'refund')))
      break
    case 'balanced': {
      const { left } = summarize(result, today)
      items.push(entry('final', 'Final payment', left, 18, 'Shopping'))
      break
    }
  }
  return result
}

export function getLedger(variant: MonthScenario = 'full', date = period): Ledger {
  const month = getMonth(variant, date)
  return { month, today, totals: summarize(month, today) }
}

export const ledger = getLedger()
export const month = ledger.month

export function spendingFor(snapshot: Month) {
  return Object.fromEntries(
    summarize(snapshot, today).categories.map(({ name, spent }) => [name, spent]),
  )
}

export const history: History = Object.fromEntries(
  Array.from({ length: 60 }, (_, index) => {
    const date = monthOffset(period, -index)
    return [
      date,
      spendingFor(index === 0 ? month : { ...month, month: date, entries: pastEntries(date) }),
    ]
  }),
)

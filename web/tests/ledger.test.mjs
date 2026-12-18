import assert from 'node:assert/strict'
import test from 'node:test'
import { sortTransactions, summarize } from '../src/utils/ledger.ts'

const rent = {
  id: '1',
  kind: 'expense',
  name: 'Rent',
  category: 'Home',
  date: '2025-01-02',
  dueDate: '2024-12-31',
  amount: 99000,
  reviewed: false,
}
const categories = [{ name: 'Home', limit: 110000 }]
const today = '2025-01-03'

test('year to date separates posting and budget dates at New Year and stops today', () => {
  const previous = { ...rent, id: '2', date: '2024-12-31', dueDate: '2025-01-01', amount: 400 }
  const current = { ...rent, id: '3', date: today, dueDate: undefined, amount: 800 }
  const future = { ...current, id: '4', date: '2025-01-04' }
  const totals = summarize(
    {
      month: '2025-01',
      range: { key: 'ytd', start: '2025-01-01', end: today },
      categories,
      entries: [previous, rent, current, future],
    },
    today,
  )

  assert.deepEqual(totals.transactions, [current, rent])
  assert.deepEqual(totals.payments, [previous])
  assert.deepEqual(totals.daily, [400, 0, 800])
  assert.equal(totals.cashSpent, 99800)
  assert.equal(totals.left, 108800)
})

test('a rolling year includes leap day but counts exactly 12 monthly limits and group reserves', () => {
  const entry = { ...rent, id: '2', date: '2024-02-29', dueDate: undefined, amount: 400 }
  const totals = summarize(
    {
      month: '2025-01',
      range: { key: 'year', start: '2024-01-04', end: today },
      categories,
      groups: [{ name: 'Household', unassigned: 1000, categories: ['Home'] }],
      entries: [entry, rent],
    },
    today,
  )

  assert.equal(totals.daily.length, 366)
  assert.equal(totals.daily[56], 400)
  assert.equal(totals.daily[362], 99000)
  assert.equal(totals.budget, 1332000)
  assert.equal(totals.categories[0].limit, 1320000)
  assert.equal(totals.spent, 99400)
  assert.equal(categories[0].limit, 110000)
})

test('all time counts one budget per calendar month including gaps and a partial current month', () => {
  const totals = summarize(
    {
      month: '2025-01',
      range: { key: 'all', start: '2023-12-01', end: today },
      categories,
      entries: [rent],
    },
    today,
  )
  assert.equal(totals.budget, 1540000)
  assert.equal(totals.daily.length, 400)
  assert.equal(totals.spent, rent.amount)
  assert.equal(totals.cashSpent, rent.amount)
})

test('a late bill replaces its December reservation without inventing a December payment', () => {
  const due = summarize({ month: '2024-12', categories, entries: [rent] }, today)
  const posted = summarize({ month: '2025-01', categories: [], entries: [rent] }, today)
  assert.deepEqual([due.reserved, due.left, due.cashSpent, due.daily[30]], [0, 11000, 0, 99000])
  assert.deepEqual(due.payments, [rent])
  assert.deepEqual(due.transactions, [])
  assert.deepEqual([posted.left, posted.spent, posted.cashSpent], [0, 0, 99000])
  assert.deepEqual(posted.transactions, [rent])
  assert.deepEqual(posted.categories, [])
})

test('early payment posts before the due month and same-month settlement counts once', () => {
  const early = { ...rent, dueDate: '2025-02-01' }
  const other = { ...rent, id: '2', amount: 500, dueDate: '2025-01-03' }
  const january = summarize({ month: '2025-01', categories, entries: [early, other] }, today)
  assert.deepEqual([january.left, january.spent, january.cashSpent], [109500, 500, 99500])
  assert.deepEqual(january.payments, [other])
  const february = summarize({ month: '2025-02', categories, entries: [early] }, today)
  assert.deepEqual([february.left, february.cashSpent], [11000, 0])
})

test('unknown debits count, but unresolved credits and possible duplicates stay out of totals', () => {
  const debit = { ...rent, dueDate: undefined, category: '', amount: 2010 }
  const result = summarize(
    {
      month: '2025-01',
      categories: [],
      entries: [
        debit,
        { ...debit, kind: 'credit' },
        { ...debit, kind: 'hold' },
        { ...debit, kind: 'refund', amount: 210 },
      ],
    },
    today,
  )
  assert.deepEqual(
    [result.left, result.cashSpent, result.income, result.unresolved],
    [-1800, 1800, 0, 2],
  )
  assert.equal(result.categories[0].spent, 1800)
})

test('future expenses use budget now, but cash spending and income stop at today', () => {
  const month = {
    month: '2025-01',
    categories,
    entries: [
      { date: today, kind: 'expense', category: 'Home', amount: 1200 },
      { date: today, kind: 'income', category: '', amount: 8000 },
      { date: '2025-01-04', kind: 'expense', category: 'Home', amount: 300 },
      { date: '2025-01-04', kind: 'income', category: '', amount: 2000 },
    ],
  }
  const totals = summarize(month, today)
  assert.deepEqual([totals.spent, totals.left], [1500, 108500])
  assert.deepEqual([totals.cashSpent, totals.income], [1200, 8000])
})

test('February ends on the right day and a net refund restores more than the original budget', () => {
  const purchase = { date: '2024-02-28', kind: 'expense', category: 'Home', amount: 500 }
  const refund = { date: '2024-02-29', kind: 'refund', category: 'Home', amount: 700 }
  const leap = summarize(
    { month: '2024-02', categories, entries: [purchase, refund] },
    '2024-02-29',
  )
  assert.deepEqual(leap.daily.slice(27), [500, -700])
  assert.deepEqual([leap.spent, leap.cashSpent, leap.left], [-200, -200, 110200])

  const regular = summarize({ month: '2025-02', categories, entries: [] }, '2025-02-28')
  assert.equal(regular.daily.length, 28)
})

test('transaction sorting uses posted dates, keeps ties stable and leaves dashboard order intact', () => {
  const purchase = {
    ...rent,
    name: 'ACME 10',
    bank: { credit: false, nickname: 'Shop 10' },
    amount: 2400,
    dueDate: '2024-12-31',
  }
  const refund = {
    ...purchase,
    id: '2',
    name: 'shop 2',
    date: '2025-01-03',
    dueDate: undefined,
    kind: 'refund',
    bank: { credit: true },
  }
  const older = {
    ...purchase,
    bank: undefined,
    id: '3',
    name: 'SHOP 2',
    date: '2025-01-01',
    dueDate: undefined,
    amount: 550,
  }
  const { transactions } = summarize(
    { month: '2025-01', categories, entries: [older, purchase, refund] },
    today,
  )
  assert.deepEqual(sortTransactions(transactions, 'oldest'), [older, purchase, refund])
  assert.deepEqual(sortTransactions(transactions, 'smallest'), [older, refund, purchase])
  assert.deepEqual(sortTransactions(transactions, 'largest'), [refund, purchase, older])
  assert.deepEqual(sortTransactions(transactions, 'nameAsc'), [refund, older, purchase])
  assert.deepEqual(sortTransactions(transactions, 'nameDesc'), [purchase, refund, older])
  assert.deepEqual(sortTransactions(transactions, 'newest'), [refund, purchase, older])
  assert.deepEqual(transactions, [refund, purchase, older])
})

test('paired transfers stay reviewable but neither side changes income or spending', () => {
  const outgoing = {
    ...rent,
    kind: 'transfer',
    dueDate: undefined,
    category: '',
    bank: { credit: false },
  }
  const incoming = { ...outgoing, id: '2', bank: { credit: true } }
  const january = summarize({ month: '2025-01', categories, entries: [outgoing, incoming] }, today)
  assert.deepEqual(
    [january.cashSpent, january.income, january.left, january.unresolved],
    [0, 0, 110000, 0],
  )
  assert.deepEqual(
    january.transactions.filter((item) => !item.reviewed),
    [outgoing, incoming],
  )
})

test('a confirmed schedule only reserves money and a posted match replaces it in the due month', () => {
  const bill = {
    ...rent,
    kind: 'bill',
    date: '2024-12-31',
    dueDate: undefined,
    frequency: 'monthly',
  }
  const open = summarize({ month: '2024-12', categories, entries: [bill] }, today)
  assert.deepEqual([open.reserved, open.spent, open.cashSpent, open.left], [99000, 0, 0, 11000])
  assert.deepEqual(open.transactions, [])
  const charge = {
    ...rent,
    bank: { credit: false, matched: { id: bill.id, name: bill.name, date: bill.date } },
  }
  const due = summarize({ month: '2024-12', categories, entries: [charge] }, today)
  const posted = summarize({ month: '2025-01', categories, entries: [charge] }, today)
  assert.deepEqual([due.reserved, due.spent, due.cashSpent, due.left], [0, 99000, 0, 11000])
  assert.deepEqual(
    [posted.reserved, posted.spent, posted.cashSpent, posted.left],
    [0, 0, 99000, 110000],
  )
  assert.deepEqual(due.payments, [charge])
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  category,
  categoryTransactions,
  isEmoji,
  monthOffset,
  monthlySpend,
  pace,
  spendingRows,
  yearlyMetrics,
} from '../src/utils/categories.ts'
import { summarize } from '../src/utils/ledger.ts'

test('overrides use the exact ledger key, not the inferred label or an inherited property', () => {
  const emojis = { Groceries: '🥑', Market: '🍎' }
  assert.equal(category('Groceries', emojis).label, '🥑 Groceries')
  assert.equal(category('groceries', emojis).label, '🛒 groceries')
  assert.equal(category('Market', emojis).label, '🍎 Market')
  assert.equal(category('constructor', emojis).label, '🏷️ constructor')
  assert.equal(category('Carpet', emojis).label, '🏷️ Carpet')
})

test('the emoji field accepts a single emoji, including flags and compound sequences', () => {
  for (const emoji of ['👩🏽‍🚀', '🇯🇵', '🏳️‍🌈', '1️⃣', '☕']) {
    assert.equal(isEmoji(emoji), true)
    assert.equal(category('Travel', { Travel: emoji }).label, `${emoji} Travel`)
    assert.equal(isEmoji(`${emoji}☕`), false)
    assert.equal(isEmoji(`${emoji} Travel`), false)
  }
  assert.equal(isEmoji(''), false)
  assert.equal(isEmoji('401k'), false)
})

test('group rollups separate expected bills, count shared funds once and include unused categories', () => {
  const month = {
    month: '2026-01',
    catalog: { Groceries: null, Coffee: null, Travel: null, Health: null },
    groups: [{ id: 'food', name: 'Food', categories: ['Groceries', 'Coffee'], unassigned: 600 }],
    categories: [{ name: 'Coffee', limit: 1200 }],
    entries: [
      { date: '2026-01-08', category: 'Coffee', amount: 300, kind: 'expense' },
      { date: '2026-01-14', category: 'Groceries', amount: 500, kind: 'bill' },
      { date: '2026-01-02', category: 'Travel', amount: 750, kind: 'expense' },
      { date: '2026-01-06', category: '', amount: 100, kind: 'expense' },
    ],
  }
  const totals = summarize(month, '2026-01-10')
  const previous = { Coffee: 200, Groceries: 450, Travel: 40 }
  const rows = spendingRows(month, totals, previous)
  assert.deepEqual(
    rows.map((r) => r.name),
    ['Food', 'Travel', 'Uncategorized', 'Health'],
  )
  const food = rows[0]
  assert.deepEqual(
    food.members.map((r) => r.name),
    ['Groceries', 'Coffee'],
  )
  assert.deepEqual([food.spent, food.expected, food.budget, food.previous], [300, 500, 1800, 650])
  assert.deepEqual([totals.budget, totals.left], [1800, 150])
  const period = monthOffset(month.month, -1)
  assert.equal(period, '2025-12')
  assert.equal(monthlySpend({ [period]: previous }, food).get(period), 650)
  assert.equal(monthlySpend({ [period]: previous }, rows[3]).get(period), 0)
})

test('a trailing year scales shared and category funds once without changing monthly edits', () => {
  const month = {
    month: '2026-05',
    range: { key: 'year', start: '2025-05-11', end: '2026-05-10' },
    catalog: { Coffee: null, Lunch: null },
    groups: [{ id: 'food', name: 'Food', categories: ['Coffee', 'Lunch'], unassigned: 250 }],
    categories: [{ name: 'Coffee', limit: 1050 }],
    entries: [
      { date: '2025-06-12', category: 'Coffee', amount: 300, kind: 'expense' },
      { date: '2026-05-10', category: 'Lunch', amount: 500, kind: 'bill' },
    ],
  }
  const totals = summarize(month, month.range.end)
  const [food] = spendingRows(month, totals)
  assert.deepEqual([food.spent, food.expected, food.unassigned, food.budget], [300, 500, 3000, 15600])
  assert.equal(food.budget, totals.budget)
  assert.equal(food.members.find((row) => row.name === 'Coffee').budget, 12600)
  assert.equal(food.group.unassigned, 250)
  assert.equal(month.categories[0].limit, 1050)
})

test('category order keeps groups intact and ranks projected spending and shared budgets once', () => {
  const month = {
    month: '2026-01',
    catalog: { Fuel: null, Car: null, Pets: null, Books: null },
    groups: [{ id: 'auto', name: 'Auto', categories: ['Fuel', 'Car'], unassigned: 500 }],
    categories: [
      { name: 'Car', limit: 300 },
      { name: 'Pets', limit: 700 },
    ],
    entries: [
      { date: '2026-01-02', category: 'Car', amount: 150, kind: 'expense' },
      { date: '2026-01-15', category: 'Fuel', amount: 550, kind: 'bill' },
      { date: '2026-01-03', category: 'Pets', amount: 650, kind: 'expense' },
      { date: '2026-01-01', category: 'Books', amount: 80, kind: 'refund' },
    ],
  }
  const totals = summarize(month, '2026-01-10')
  const sorted = (order) => spendingRows(month, totals, undefined, order)
  const names = (order) => sorted(order).map((row) => row.name)
  assert.deepEqual(names('spentDesc'), ['Auto', 'Pets', 'Books'])
  assert.deepEqual(names('spentAsc'), ['Books', 'Pets', 'Auto'])
  assert.deepEqual(names('budgetDesc'), ['Auto', 'Pets', 'Books'])
  assert.deepEqual(names('budgetAsc'), ['Books', 'Pets', 'Auto'])
  assert.deepEqual(names('leftDesc'), ['Auto', 'Books', 'Pets'])
  assert.deepEqual(names('leftAsc'), ['Pets', 'Books', 'Auto'])
  assert.deepEqual(names('nameAsc'), ['Auto', 'Books', 'Pets'])
  assert.deepEqual(names('nameDesc'), ['Pets', 'Books', 'Auto'])
  assert.deepEqual(
    sorted('budgetDesc')[0].members.map((row) => row.name),
    ['Car', 'Fuel'],
  )
  assert.deepEqual(
    sorted('spentDesc')[0].members.map((row) => row.name),
    ['Fuel', 'Car'],
  )
})

test('monthly bars include refunds and paid bills in the due month, not unpaid bills or transfers', () => {
  const purchases = [
    { name: 'Cafe', category: 'Coffee', kind: 'expense', date: '2026-01-03' },
    { name: 'Return', category: 'Food', kind: 'refund', date: '2026-01-12' },
    { name: 'Outside', category: 'Travel', kind: 'expense', date: '2026-01-09' },
    { name: 'Pending', category: 'Food', kind: 'bill', date: '2026-01-16' },
    { name: 'Transfer', category: '', kind: 'transfer', date: '2026-01-08' },
    { name: 'Late', category: 'Food', kind: 'expense', date: '2026-02-02', dueDate: '2026-01-31' },
    { name: 'Early', category: 'Food', kind: 'expense', date: '2026-01-29', dueDate: '2026-02-01' },
  ]
  const names = (categories, through) =>
    categoryTransactions(purchases, '2026-01', categories, through).map((e) => e.name)
  assert.deepEqual(names(), ['Late', 'Return', 'Outside', 'Cafe'])
  assert.deepEqual(names(new Set(['Coffee', 'Food'])), ['Late', 'Return', 'Cafe'])
  assert.deepEqual(names(new Set(['Food']), '2026-02-01'), ['Return'])
})

test('range transactions use inclusive allocations and only payments posted by the end', () => {
  const range = { key: 'year', start: '2025-05-11', end: '2026-05-10' }
  const entries = [
    { name: 'Prepaid', category: 'Food', kind: 'expense', date: '2025-05-09', dueDate: range.start },
    { name: 'Old bill', category: 'Food', kind: 'expense', date: range.start, dueDate: '2025-05-10' },
    { name: 'Return', category: 'Food', kind: 'refund', date: range.end },
    { name: 'Later', category: 'Food', kind: 'expense', date: '2026-05-11', dueDate: range.end },
    { name: 'Next bill', category: 'Food', kind: 'expense', date: range.end, dueDate: '2026-05-11' },
    { name: 'Pending', category: 'Food', kind: 'bill', date: range.end },
    { name: 'Other', category: 'Fuel', kind: 'expense', date: range.end },
  ]
  assert.deepEqual(
    categoryTransactions(entries, range, new Set(['Food'])).map((entry) => entry.name),
    ['Return', 'Prepaid'],
  )
})

test('YTD includes this month, averages include zero months but not the partial month', () => {
  const values = monthlySpend({
    '2025-12': { Food: 1200 },
    '2026-01': { '': 430, Travel: -30 },
    '2026-03': { Coffee: 100 },
  })
  assert.deepEqual(yearlyMetrics(values, '2026-03', '2026-03-20').slice(0, 2), [
    { year: 2026, spent: 500, average: 200 },
    { year: 2025, spent: 1200, average: 100 },
  ])
  assert.deepEqual(yearlyMetrics(values, '2026-01', '2026-01-11')[0], {
    year: 2026,
    spent: 400,
    average: undefined,
  })
})

test('pace forecasts only the current month and does not project a recurring payment twice', () => {
  const elapsed = 10 / 29
  assert.equal(pace(200, 400, 1000, elapsed), 'on')
  assert.equal(pace(350, 0, 1000, elapsed), 'watch')
  assert.equal(pace(500, 0, 1000, elapsed), 'high')
  assert.equal(pace(500, 501, 1000, elapsed), 'over')
  assert.equal(pace(1000, 0, 1000, 1), 'on')
  assert.equal(pace(1001, 0, 1000, 1), 'over')
})

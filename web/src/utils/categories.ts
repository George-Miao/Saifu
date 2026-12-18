import emojiRegex from 'emoji-regex'
import type { Catalog, CategoryGroup, Entry, Month, summarize } from '@/utils/ledger'

// The first six are shortcuts. More specific matches precede general ones.
export const palette: [string, string, RegExp][] = [
  ['🛒', 'Groceries', /\b(grocer(y|ies)|supermarkets?|markets?)\b/i],
  ['🍽️', 'Dining', /\b(dining|restaurants?|takeout|lunch|dinner|eating out)\b/i],
  ['🏠', 'Housing', /\b(housing|rent|mortgage)\b/i],
  ['🚗', 'Car', /\b(cars?|auto|transportation|rideshare|taxi|uber|lyft)\b/i],
  ['🛍️', 'Shopping', /\b(shopping|retail|purchases?)\b/i],
  ['☕', 'Coffee', /\b(coffee|cafes?|tea)\b/i],
  ['🍕', 'Food', /\b(food|pizza|delivery|snacks?)\b/i],
  ['🍻', 'Drinks', /\b(drinks?|bars?|beer|wine|alcohol|nightlife)\b/i],
  ['🚇', 'Transit', /\b(transit|metro|subway|trains?|bus|transport|commute)\b/i],
  ['⛽', 'Fuel', /\b(gas|fuel|gasoline|petrol)\b/i],
  ['✈️', 'Travel', /\b(travel|flights?|vacations?|trips?|hotels?)\b/i],
  ['🚲', 'Cycling', /\b(bike|cycling|bicycle)\b/i],
  ['💡', 'Utilities', /\b(utilities|utility|electricity|electric|power|energy)\b/i],
  ['💧', 'Water', /\b(water|sewer)\b/i],
  ['📱', 'Phone', /\b(phones?|cell|mobile)\b/i],
  ['🌐', 'Internet', /\b(internet|wi-?fi|broadband)\b/i],
  ['🛠️', 'Repairs', /\b(repairs?|maintenance|improvement|tools?)\b/i],
  ['🛋️', 'Household', /\b(household|furniture|decor)\b/i],
  ['🎬', 'Entertainment', /\b(entertainment|movies?|cinema|theater)\b/i],
  ['📺', 'Subscriptions', /\b(subscriptions?|streaming|netflix|tv|cable)\b/i],
  ['🎵', 'Music', /\b(music|concerts?|spotify)\b/i],
  ['🎮', 'Games', /\b(games?|gaming|hobbies|fun)\b/i],
  ['🏋️', 'Fitness', /\b(fitness|gym|sports?|exercise)\b/i],
  ['💊', 'Health', /\b(health|healthcare|medical|pharmacy|dental|medicine)\b/i],
  ['🐾', 'Pets', /\b(pets?|dogs?|cats?|vet)\b/i],
  ['🧸', 'Family', /\b(kids?|baby|childcare|children|family|daycare)\b/i],
  ['🎓', 'Education', /\b(education|tuition|school|college|learning)\b/i],
  ['📚', 'Books', /\b(books?|reading)\b/i],
  ['👕', 'Clothes', /\b(clothes|clothing|apparel|fashion|shoes)\b/i],
  ['💇', 'Personal care', /\b(personal|beauty|hair|salon|spa)\b/i],
  ['🎁', 'Gifts', /\b(gifts?|presents?|birthdays?)\b/i],
  ['💝', 'Donations', /\b(donations?|charity|giving)\b/i],
  ['💼', 'Work', /\b(work|business|office|professional)\b/i],
  ['🛡️', 'Insurance', /\binsurance\b/i],
  ['💳', 'Payments', /\b(debt|cards?|loans?|payments?|fees)\b/i],
  ['💰', 'Savings', /\b(savings?|investments?|retirement|emergency)\b/i],
  ['🧾', 'Bills', /\b(bills?|tax(es)?)\b/i],
  ['🏡', 'Home', /\b(home|house)\b/i],
  ['🏷️', 'Other', /\b(other|misc|miscellaneous)\b/i],
]

const matcher = emojiRegex()
const singleEmoji = new RegExp(`^(?:${matcher.source})$`, matcher.flags.replace('g', ''))

export function isEmoji(value: string) {
  return singleEmoji.test(value)
}

export function containsEmoji(value: string) {
  return value.search(matcher) !== -1
}

export function categoryNameError(name: string, catalog: Catalog, previous: string) {
  if (!/^[^\p{Cc}]{1,100}$/u.test(name)) return 'Enter a name between 1 and 100 characters.'
  if (name !== previous && Object.hasOwn(catalog, name)) return 'This category already exists.'
}

export function category(name: string, catalog?: Catalog) {
  if (!name) return { key: name, emoji: '🏷️', name: 'Uncategorized', label: '🏷️ Uncategorized' }
  const saved = catalog && Object.hasOwn(catalog, name) ? catalog[name] : undefined
  const emoji = saved ?? palette.find(([, , pattern]) => pattern.test(name))?.[0] ?? '🏷️'
  return { key: name, emoji, name, label: `${emoji} ${name}` }
}

const colors = ['#8765fb', '#24be96', '#ff895f', '#5799fe', '#eca62d', '#e96da1']

export function categoryColor(index: number) {
  return colors[index % colors.length]
}

export type History = Record<string, Record<string, number>>
export type Totals = ReturnType<typeof summarize>

export type SpendingRow = {
  id: string
  key: string
  name: string
  label: string
  emoji: string
  spent: number
  expected: number
  budget: number
  previous: number
  color?: string
  group?: CategoryGroup
  unassigned?: number
  members?: SpendingRow[]
}

const names = new Intl.Collator('en-US', { numeric: true, sensitivity: 'base' })
const spend = (row: SpendingRow) => row.spent + row.expected
const left = (row: SpendingRow) => row.budget - spend(row)
const orders = {
  spentDesc: (a, b) => spend(b) - spend(a),
  spentAsc: (a, b) => spend(a) - spend(b),
  budgetDesc: (a, b) => b.budget - a.budget,
  budgetAsc: (a, b) => a.budget - b.budget,
  leftDesc: (a, b) => left(b) - left(a),
  leftAsc: (a, b) => left(a) - left(b),
  nameAsc: (a, b) => names.compare(a.name, b.name),
  nameDesc: (a, b) => names.compare(b.name, a.name),
} satisfies Record<string, (a: SpendingRow, b: SpendingRow) => number>

export type CategoryOrder = keyof typeof orders

export function spendingRows(
  month: Month,
  totals: Totals,
  previous: History[string] = {},
  order: CategoryOrder = 'spentDesc',
  showUncategorized = false,
) {
  const sort = orders[order]
  const compare = (a: SpendingRow, b: SpendingRow) => sort(a, b) || names.compare(a.name, b.name)
  const rows = new Map<string, SpendingRow>()
  function add(key: string, spent = 0, expected = 0, budget = 0) {
    rows.set(key, {
      id: `category:${key}`,
      ...category(key, month.catalog),
      spent,
      expected,
      budget,
      previous: Object.hasOwn(previous, key) ? previous[key] : 0,
    })
  }
  for (const item of totals.categories) add(item.name, item.spent, item.reserved, item.limit)
  for (const key of Object.keys(month.catalog)) if (!rows.has(key)) add(key)
  if ((showUncategorized || (!totals.budget && previous[''])) && !rows.has('')) add('')

  const top: SpendingRow[] = []
  for (const group of month.groups ?? []) {
    const members: SpendingRow[] = []
    const unassigned = group.unassigned * totals.months
    let spent = 0,
      expected = 0,
      budget = unassigned,
      last = 0
    for (const key of group.categories) {
      const member = rows.get(key)!
      members.push(member)
      rows.delete(key)
      spent += member.spent
      expected += member.expected
      budget += member.budget
      last += member.previous
    }
    top.push({
      id: `group:${group.id}`,
      key: group.id,
      name: group.name,
      label: group.name,
      emoji: '',
      group,
      unassigned,
      members: members.sort(compare),
      spent,
      expected,
      budget,
      previous: last,
    })
  }
  for (const item of rows.values()) top.push(item)
  top.forEach((row, i) => {
    row.color = categoryColor(i)
  })
  return top.sort(compare)
}

export function monthOffset(period: string, offset: number) {
  const index = Number(period.slice(0, 4)) * 12 + Number(period.slice(5)) - 1 + offset
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`
}

export function categoryTransactions(
  entries: Entry[],
  period: string | NonNullable<Month['range']>,
  included?: ReadonlySet<string>,
  through?: string,
) {
  const paidBy = typeof period === 'string' ? through : period.end
  return entries
    .filter((item) => {
      if (item.kind !== 'expense' && item.kind !== 'refund') return false
      if (included && !included.has(item.category)) return false
      if (paidBy && item.date > paidBy) return false
      const allocation = item.dueDate ?? item.date
      return typeof period === 'string'
        ? allocation.startsWith(period)
        : allocation >= period.start && allocation <= period.end
    })
    .sort((a, b) => b.date.localeCompare(a.date))
}

export function monthlySpend(history: History, selected?: SpendingRow) {
  const values = new Map<string, number>()
  for (const [month, amounts] of Object.entries(history)) {
    let total = 0
    if (!selected) {
      for (const key of Object.keys(amounts)) total += amounts[key]
    } else if (selected.group) {
      for (const key of selected.group.categories) {
        if (Object.hasOwn(amounts, key)) total += amounts[key]
      }
    } else if (Object.hasOwn(amounts, selected.key)) {
      total = amounts[selected.key]
    }
    values.set(month, total)
  }
  return values
}

export function yearlyMetrics(values: Map<string, number>, period: string, today: string) {
  const year = Number(period.slice(0, 4))
  const current = Number(today.slice(0, 4))
  const metrics = []
  for (let y = Math.min(year, current); y >= Math.max(1, year - 4); y--) {
    const complete = y === current ? Number(today.slice(5, 7)) - 1 : 12
    let spent = 0
    for (let i = 1; i <= complete; i++) {
      spent += values.get(`${String(y).padStart(4, '0')}-${String(i).padStart(2, '0')}`) ?? 0
    }
    const average = complete ? Math.round(spent / complete) : undefined
    if (y === current) spent += values.get(today.slice(0, 7)) ?? 0
    metrics.push({ year: y, spent, average })
  }
  return metrics
}

export function pace(spent: number, expected: number, target: number, elapsed: number) {
  if (spent + expected > target) return 'over'
  if (elapsed === 1) return 'on'
  const forecast = spent / elapsed + expected
  if (forecast <= target) return 'on'
  return forecast > target * 1.25 ? 'high' : 'watch'
}

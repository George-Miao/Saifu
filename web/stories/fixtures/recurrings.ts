import type { Matching, ScheduleDraft } from '@/components/recurring/Matching'
import type { Schedule, ScheduleEdit } from '@/hooks/useSchedules'
import type { Entry, Month } from '@/utils/ledger'
import { entries, today } from './ledger'

export type ScheduleScenario = 'full' | 'empty' | 'confirmed' | 'suggestions' | 'busy'
export type RuleScenario = 'full' | 'empty' | 'recent' | 'many'

type Rule = {
  id: string
  merchant: string
  exact: boolean
  kind: Exclude<Entry['kind'], 'bill' | 'credit' | 'hold'>
  category?: string
  nickname?: string
}

const saved = () => new Response(null, { status: 204 })
const missing = () => new Response(null, { status: 404 })

export const suggestions = {
  club: {
    name: 'Boulder Club',
    amount: 6900,
    category: 'Fitness',
    start: '2026-05-21',
    frequency: 'monthly',
  },
  shuttle: {
    name: 'Coastal Shuttle Pass',
    amount: 3950,
    category: 'Travel',
    start: '2026-05-19',
    frequency: 'biweekly',
  },
  unknown: {
    name: 'Hearth & Field',
    amount: 2600,
    category: '',
    start: '2026-05-23',
    frequency: 'weekly',
  },
} satisfies Record<string, ScheduleDraft>

function monthly(id: string, entry: Entry, matching?: Matching): Schedule {
  return {
    id,
    status: 'active',
    frequency: 'monthly',
    name: entry.bank?.matched?.name ?? entry.name,
    amount: entry.amount,
    category: entry.category,
    start: entry.dueDate ?? entry.date,
    matching,
  }
}

function confirmed(): Schedule[] {
  return [
    monthly('rent', entries.rent),
    {
      ...monthly('power', entries.overdue, {
        days: 4,
        amount: 'range',
        min: 6000,
        max: 14500,
        name: 'partial',
        pattern: 'City Power',
      }),
      start: '2025-08-12',
    },
    monthly('wireless', entries.bill),
    monthly('stream', entries.paid),
    {
      id: 'journal',
      name: 'Field Notes Journal',
      status: 'archived',
      amount: 1800,
      category: 'Books',
      start: '2024-02-01',
      frequency: 'quarterly',
    },
    {
      id: 'produce',
      name: 'Orchard Box',
      status: 'paused',
      amount: 3200,
      category: 'Groceries',
      start: '2026-03-06',
      frequency: 'weekly',
      matching: { amount: 'any', pattern: 'ORCHARD COOPERATIVE' },
    },
    {
      id: 'permit',
      name: 'Station Parking Permit',
      status: 'active',
      amount: 12500,
      category: 'Transit',
      start: '2025-09-01',
      frequency: 'yearly',
      matching: { days: 0, name: 'any' },
    },
  ]
}

const busyMonth: Schedule[] = [
  {
    id: 'farm',
    name: 'Green Valley Farm Share',
    status: 'active',
    amount: 3680,
    category: 'Groceries',
    start: '2026-04-20',
    frequency: 'weekly',
  },
  {
    id: 'train',
    name: 'Harbor Regional Rail',
    status: 'active',
    amount: 7425,
    category: 'Transit',
    start: '2026-04-18',
    frequency: 'biweekly',
  },
  {
    id: 'water',
    name: 'Municipal Water and Wastewater Service',
    status: 'active',
    amount: 23452,
    category: 'Utilities',
    start: '2025-11-20',
    frequency: 'quarterly',
  },
  {
    id: 'insurance',
    name: 'North Coast Renters Insurance',
    status: 'active',
    amount: 18900,
    category: 'Housing',
    start: '2025-05-31',
    frequency: 'yearly',
  },
]

// Project only the open ledger month, anchoring monthly bills to the original day.
function occurrences(month: string, schedule: Schedule, since: string): Entry[] {
  const { id, start, name, amount, category, frequency } = schedule
  const [year, number] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate()
  const interval = frequency === 'weekly' ? 7 : frequency === 'biweekly' ? 14 : 0
  let day: number
  if (interval) {
    const offset = (Date.parse(start) - Date.parse(`${month}-01`)) / 86400000
    day = 1 + (((offset % interval) + interval) % interval)
  } else {
    const [y, m, d] = start.split('-').map(Number)
    const months = frequency === 'yearly' ? 12 : frequency === 'quarterly' ? 3 : 1
    if (((year - y) * 12 + number - m) % months) return []
    day = Math.min(last, d)
  }
  const bills: Entry[] = []
  for (; day <= last; day += interval || 31) {
    const date = `${month}-${String(day).padStart(2, '0')}`
    if (date >= start && date >= since) {
      bills.push({
        id: `${id}:${date}`,
        kind: 'bill',
        name,
        amount,
        category,
        frequency,
        date,
        reviewed: false,
      })
    }
  }
  return bills
}

type Preview = Omit<ScheduleDraft, 'category'> & { editing?: string }

function preview(month: Month, draft: Preview, status: Schedule['status']) {
  const { editing, matching = {} } = draft
  const bill: Schedule = { ...draft, id: editing ?? 'draft', category: '', status }
  const merchant = (value: string) =>
    value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const pattern = merchant(matching.pattern ?? draft.name)
  const days = matching.days ?? 3
  const older = Array.from({ length: 9 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 3 - i, 12 + (i % 3))).toISOString().slice(0, 10)
    return imported('City Power Autopay', date, -[8850, 9240, 10460][i % 3], i > 1)
  })
  const included = [...month.entries, ...older].filter((item) => {
    const bank = item.bank
    if (item.dueDate) return (bank?.matched?.id ?? item.id).startsWith(`${editing}:`)
    if (!bank || bank.credit || bank.ignored || bank.choice || item.kind !== 'expense') return false
    if (matching.amount === 'range') {
      if (item.amount < matching.min! || item.amount > matching.max!) return false
    } else if (matching.amount !== 'any' && item.amount !== draft.amount) return false
    const name = merchant(item.name)
    if (matching.name === 'partial' ? !name.includes(pattern) : matching.name !== 'any' && name !== pattern)
      return false
    const posted = Date.parse(item.date)
    const months = new Set([-days, 0, days].map((offset) =>
      new Date(posted + offset * 86400000).toISOString().slice(0, 7),
    ))
    return [...months].some((period) =>
      occurrences(period, bill, bill.start).some(({ date }) =>
        (status === 'active' || date < today) && Math.abs(Date.parse(date) - posted) <= days * 86400000,
      ),
    )
  })
  return Response.json(
    included.sort((a, b) => b.date.localeCompare(a.date)).map(({ name, date, amount, reviewed, bank }) => ({
      name, date, amount: -amount, reviewed, account: bank?.account,
    })),
  )
}

function scheduleApi(month: Month, scenario: ScheduleScenario) {
  const schedules = scenario === 'empty' || scenario === 'suggestions' ? [] : confirmed()
  const candidates =
    scenario === 'empty' || scenario === 'confirmed' ? [] : structuredClone(Object.values(suggestions))
  const paused = new Map<string, Entry[]>()
  let nextId = 1
  if (scenario === 'busy') {
    for (const bill of busyMonth) {
      schedules.push({ ...bill })
      month.entries.push(...occurrences(month.month, bill, bill.start))
    }
  }

  function reassign(previous: string, next: string) {
    for (const item of schedules) if (item.category === previous) item.category = next
    for (const item of candidates) if (item.category === previous) item.category = next
    for (const items of paused.values()) {
      for (const item of items) if (item.category === previous) item.category = next
    }
  }

  async function handle(request: Request, id: string) {
    if (id === 'dismiss' && request.method === 'PUT') {
      const { name, amount } = await request.json()
      const index = candidates.findIndex((bill) => bill.name === name && bill.amount === amount)
      if (index >= 0) candidates.splice(index, 1)
      return saved()
    }
    if (id === 'matches' && request.method === 'POST') {
      const draft: Preview = await request.json()
      const status = schedules.find((item) => item.id === draft.editing)?.status ?? 'active'
      return preview(month, draft, status)
    }
    if (!id && request.method === 'GET') {
      return Response.json({
        schedules: schedules.sort((a, b) => a.name.localeCompare(b.name)),
        suggestions: candidates.filter(
          (candidate) =>
            !schedules.some(
              (bill) => bill.name === candidate.name && bill.amount === candidate.amount,
            ),
        ),
        matchDays: 3,
      })
    }
    if (!id && request.method === 'POST') {
      const { emoji, ...draft }: ScheduleDraft & { emoji?: string } = await request.json()
      const bill: Schedule = { ...draft, id: `recurring-${nextId++}`, status: 'active' }
      month.catalog[bill.category] = emoji ?? month.catalog[bill.category] ?? null
      month.entries.push(...occurrences(month.month, bill, bill.start))
      schedules.push(bill)
      return saved()
    }
    const index = schedules.findIndex((item) => item.id === id)
    if (index < 0) return missing()
    if (request.method === 'DELETE') {
      schedules.splice(index, 1)
      paused.delete(id)
      month.entries = month.entries.filter((item) => {
        const occurrence = item.bank?.matched?.id ?? item.id
        if (!occurrence.startsWith(`${id}:`)) return true
        if (item.kind === 'bill') return false
        delete item.frequency
        return true
      })
      return saved()
    }
    const bill = schedules[index]
    if (request.method !== 'PUT' || bill.status === 'archived') return missing()
    const change: { action: 'pause' | 'resume' | 'archive' } | ({ action: 'edit' } & ScheduleEdit) =
      await request.json()
    if (change.action === 'edit') {
      const { action: _action, emoji, ...next } = change
      Object.assign(bill, next)
      if (bill.category) month.catalog[bill.category] = emoji ?? month.catalog[bill.category] ?? null
      month.entries = month.entries.filter((item) => item.kind !== 'bill' || !item.id.startsWith(`${id}:`))
      const settled = new Set(month.entries.map((item) => item.bank?.matched?.id ?? item.id))
      const due = occurrences(month.month, bill, bill.start).filter((item) => !settled.has(item.id))
      if (bill.status === 'paused') {
        paused.set(id, due.filter((item) => item.date >= today))
        month.entries.push(...due.filter((item) => item.date < today))
      } else month.entries.push(...due)
      return saved()
    }
    if (change.action === 'resume') {
      if (bill.status !== 'paused') return missing()
      bill.status = 'active'
      month.entries.push(...(paused.get(id) ?? occurrences(month.month, bill, today)))
      paused.delete(id)
    } else {
      // Payments and overdue occurrences survive a pause or archive.
      const upcoming = month.entries.filter(
        (item) => item.kind === 'bill' && item.id.startsWith(`${id}:`) && item.date >= today,
      )
      month.entries = month.entries.filter((item) => !upcoming.includes(item))
      bill.status = change.action === 'pause' ? 'paused' : 'archived'
      if (bill.status === 'paused') paused.set(id, upcoming)
      else paused.delete(id)
    }
    return saved()
  }
  return { handle, reassign }
}

export const ruleExamples = {
  purchase: {
    id: 'market',
    merchant: 'WILLOW MARKET #18',
    exact: true,
    kind: 'expense',
    category: 'Groceries',
    nickname: 'Willow Market',
  },
  refund: {
    id: 'return',
    merchant: 'WILLOW MARKET #18',
    exact: true,
    kind: 'refund',
    category: 'Groceries',
  },
  salary: { id: 'salary', merchant: entries.income.name, exact: true, kind: 'income' },
  coffee: {
    id: 'coffee',
    merchant: 'Northstar Coffee Roasters',
    exact: false,
    kind: 'expense',
    category: entries.nickname.category,
    nickname: entries.nickname.bank?.nickname,
  },
  savings: { id: 'savings', merchant: 'Roundup Savings', exact: false, kind: 'transfer' },
  duplicate: { id: 'wallet', merchant: 'Wallet Pending', exact: false, kind: 'duplicate' },
  transit: {
    id: 'rail',
    merchant: 'Metroline',
    exact: false,
    kind: 'expense',
    category: 'Transit',
    nickname: 'Metro rides',
  },
  market: { id: 'shops', merchant: 'Market', exact: false, kind: 'expense' },
} satisfies Record<string, Rule>

function imported(name: string, date: string, amount: number, reviewed = false): Entry {
  const credit = amount > 0
  return {
    id: `import-${date}-${amount}`,
    name,
    date,
    amount: Math.abs(amount),
    category: '',
    reviewed,
    kind: credit ? 'credit' : 'expense',
    bank: { account: 'Harbor Checking (3702)', credit, byRule: false, ignored: false },
  }
}

function history(many: boolean) {
  const rows = [
    imported('WILLOW MARKET #18', '2026-04-17', 1299, true),
    imported('WILLOW MARKET #18', '2026-04-15', -5764),
    imported('Roundup Savings to reserve', '2026-04-14', -4200),
    imported('Roundup Savings from checking', '2026-04-14', 4200, true),
    imported(entries.income.name, '2026-04-01', 318746, true),
  ]
  for (let i = 0; i < (many ? 54 : 3); i++) {
    const date = new Date(Date.UTC(2026, 3, 29 - i * 3)).toISOString().slice(0, 10)
    rows.push(
      imported(
        `METROLINE ${['Central', 'Harbor', 'Union'][i % 3]} Station`,
        date,
        i % 2 ? -325 : -475,
        i % 3 === 1,
      ),
    )
  }
  return rows
}

function priority(a: Rule, b: Rule) {
  return (
    Number(b.exact) - Number(a.exact) ||
    b.merchant.length - a.merchant.length ||
    a.merchant.localeCompare(b.merchant) ||
    a.kind.localeCompare(b.kind)
  )
}

function accepts(rule: Rule, credit: boolean) {
  return (
    rule.kind === 'transfer' ||
    rule.kind === 'duplicate' ||
    (rule.kind === 'expense' ? !credit : credit)
  )
}

function matches(rule: Rule, entry: Entry) {
  const name = entry.name.trim().toLowerCase()
  const merchant = rule.merchant.toLowerCase()
  return rule.exact ? name === merchant : name.includes(merchant)
}

function ruleApi(month: Month, scenario: RuleScenario) {
  const rules: Rule[] =
    scenario === 'empty' ? [] : structuredClone(Object.values(ruleExamples)).sort(priority)
  let serial = 0
  let older: Entry[] | undefined
  if (scenario === 'recent') {
    const fare = imported('Metroline Harper Station', today, -325)
    fare.bank!.nickname = ruleExamples.transit.nickname
    month.entries.push(imported('Harbor Print Works', today, -2875), fare)
  }

  function winner(item: Entry, ordered: Rule[]) {
    return ordered.find((rule) => accepts(rule, item.bank!.credit) && matches(rule, item))
  }

  function affected(target: Rule, ordered: Rule[]) {
    older ??= history(scenario === 'many')
    return [...month.entries, ...older].filter(
      (item) =>
        item.bank &&
        !item.bank.choice &&
        item.kind !== 'hold' &&
        winner(item, ordered) === target,
    )
  }

  function update(previous?: Rule, next?: Rule) {
    if (previous) rules.splice(rules.indexOf(previous), 1)
    if (next) {
      rules.push(next)
      rules.sort(priority)
      if (next.category) month.catalog[next.category] ??= null
      for (const item of affected(next, rules)) {
        item.kind = next.kind
        item.category = next.category ?? ''
        item.bank!.byRule = true
      }
    }
    for (const item of month.entries) {
      if (!item.bank || !((previous && matches(previous, item)) || (next && matches(next, item))))
        continue
      item.bank.nickname = (winner(item, rules) ?? rules.find((rule) => matches(rule, item)))?.nickname
    }
    return saved()
  }

  function reassign(previous: string, next: string) {
    for (const rule of rules) if (rule.category === previous) rule.category = next || undefined
    if (older) for (const item of older) if (item.category === previous) item.category = next
  }

  async function handle(request: Request, id: string, action: string) {
    if (id === 'matches' && request.method === 'POST') {
      const { editing, ...draft } = await request.json()
      const ordered = [...rules.filter((item) => item.id !== editing), draft].sort(priority)
      return Response.json(
        affected(draft, ordered)
          .sort((a, b) => b.date.localeCompare(a.date))
          .map(({ name, date, amount, bank, reviewed }) => ({
            name,
            date,
            reviewed,
            amount: bank!.credit ? amount : -amount,
          })),
      )
    }
    const rule = rules.find((item) => item.id === id)
    if (id && !rule) return missing()
    if (request.method === 'GET' && !id) {
      return Response.json({ rules, categories: Object.keys(month.catalog).filter(Boolean).sort() })
    }
    if (rule && request.method === 'DELETE') return update(rule)
    if ((!id && request.method === 'POST') || (rule && request.method === 'PUT')) {
      const input = await request.json()
      const next: Rule =
        action === 'nickname' && rule
          ? { ...rule, nickname: input.nickname.trim() || undefined }
          : { ...input, id: rule?.id ?? `rule-${++serial}` }
      const conflict = rules.some(
        (item) =>
          item !== rule &&
          item.exact === next.exact &&
          item.merchant.toLowerCase() === next.merchant.toLowerCase() &&
          [true, false].some((credit) => accepts(item, credit) && accepts(next, credit)),
      )
      if (conflict)
        return new Response('A rule already matches this name and transaction direction.', {
          status: 422,
        })
      return update(rule, next)
    }
    return missing()
  }
  return { handle, reassign }
}

export function createRecurrings(
  month: Month,
  schedules: ScheduleScenario = 'full',
  rules: RuleScenario = 'full',
) {
  const schedule = scheduleApi(month, schedules)
  const rule = ruleApi(month, rules)
  return {
    handle(request: Request) {
      const [, , area, key, id, action] = new URL(request.url).pathname.split('/')
      if (area === 'schedules') return schedule.handle(request, key)
      if (area === 'banks' && key === 'rules') return rule.handle(request, id, action)
      return missing()
    },
    reassign(previous: string, next: string) {
      schedule.reassign(previous, next)
      rule.reassign(previous, next)
    },
  }
}

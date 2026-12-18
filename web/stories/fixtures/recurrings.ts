import type { Matching, ScheduleDraft } from '@/components/recurring/Matching'
import type { Schedule, ScheduleEdit } from '@/hooks/useSchedules'
import type { Entry, Month } from '@/utils/ledger'
import { entries, today } from './ledger'

export type ScheduleScenario = 'full' | 'empty' | 'confirmed' | 'suggestions' | 'busy'
export type RuleScenario = 'full' | 'empty' | 'recent' | 'paged' | 'changed'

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
    monthly('power', entries.overdue, {
      days: 4,
      amount: 'range',
      min: 6000,
      max: 14500,
      name: 'partial',
      pattern: 'City Power',
    }),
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

function scheduleApi(month: Month, scenario: ScheduleScenario) {
  const schedules = scenario === 'empty' || scenario === 'suggestions' ? [] : confirmed()
  const candidates =
    scenario === 'empty' || scenario === 'confirmed' ? [] : Object.values(suggestions)
  const paused = new Map<string, Entry[]>()
  if (scenario === 'busy') {
    for (const bill of busyMonth) {
      schedules.push({ ...bill })
      month.entries.push(...occurrences(month.month, bill, bill.start))
    }
  }

  return async (request: Request, id: string) => {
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
      const bill: Schedule = { ...draft, id: `recurring-${schedules.length + 1}`, status: 'active' }
      month.catalog[bill.category] = emoji ?? month.catalog[bill.category] ?? null
      month.entries.push(...occurrences(month.month, bill, bill.start))
      schedules.push(bill)
      return saved()
    }
    const bill = schedules.find((item) => item.id === id)
    if (request.method !== 'PUT' || !bill || bill.status === 'archived') return missing()
    const change: { action: 'pause' | 'resume' | 'archive' } | ({ action: 'edit' } & ScheduleEdit) =
      await request.json()
    if (change.action === 'edit') {
      bill.amount = change.amount
      bill.matching = change.matching
      for (const item of month.entries) {
        if (item.kind === 'bill' && item.id.startsWith(`${id}:`)) item.amount = bill.amount
      }
      for (const item of paused.get(id) ?? []) item.amount = bill.amount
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

function history(paged: boolean) {
  const rows = [
    imported('WILLOW MARKET #18', '2026-04-17', 1299, true),
    imported('WILLOW MARKET #18', '2026-04-15', -5764),
    imported('Roundup Savings to reserve', '2026-04-14', -4200),
    imported('Roundup Savings from checking', '2026-04-14', 4200, true),
    imported(entries.income.name, '2026-04-01', 318746, true),
  ]
  for (let i = 0; i < (paged ? 54 : 3); i++) {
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
  const rules: Rule[] = scenario === 'empty' ? [] : Object.values(ruleExamples).sort(priority)
  let serial = 0
  let older: Entry[] | undefined
  let preview: { token: string; rule: Rule; rows: Entry[] } | undefined
  let changed = scenario === 'changed'
  if (scenario === 'recent') {
    const fare = imported('Metroline Harper Station', today, -325)
    fare.bank!.nickname = ruleExamples.transit.nickname
    month.entries.push(imported('Harbor Print Works', today, -2875), fare)
  }

  function winner(item: Entry) {
    return rules.find((rule) => accepts(rule, item.bank!.credit) && matches(rule, item))
  }

  function update(previous?: Rule, next?: Rule) {
    if (previous) rules.splice(rules.indexOf(previous), 1)
    if (next) {
      rules.push(next)
      rules.sort(priority)
      if (next.category) month.catalog[next.category] ??= null
    }
    // Nicknames change immediately; classification waits for history approval.
    for (const item of month.entries) {
      if (!item.bank || !((previous && matches(previous, item)) || (next && matches(next, item))))
        continue
      item.bank.nickname = (winner(item) ?? rules.find((rule) => matches(rule, item)))?.nickname
    }
    return saved()
  }

  return async (request: Request, id: string, action: string) => {
    const rule = rules.find((item) => item.id === id)
    if (id && !rule) return missing()
    if (request.method === 'GET' && !id) {
      return Response.json({ rules, categories: Object.keys(month.catalog).filter(Boolean).sort() })
    }
    if (rule && request.method === 'DELETE') return update(rule)
    if (rule && action === 'preview' && request.method === 'GET') {
      older ??= history(scenario === 'paged')
      const matches = [...month.entries, ...older]
        .filter(
          (item) =>
            item.bank &&
            !item.bank.byRule &&
            !item.bank.matched &&
            !item.bank.choice &&
            !item.category &&
            (item.kind === 'expense' || item.kind === 'credit') &&
            winner(item) === rule,
        )
        .sort((a, b) => b.date.localeCompare(a.date))
      const rows = matches.slice(0, 50)
      const token = `preview-${++serial}`
      preview = { token, rule, rows }
      return Response.json({
        token,
        more: matches.length > rows.length,
        transactions: rows.map(({ name, date, amount, bank, reviewed }) => ({
          name,
          date,
          reviewed,
          amount: bank?.credit ? amount : -amount,
        })),
      })
    }
    if (rule && action === 'apply' && request.method === 'POST') {
      const { token } = await request.json()
      if (!preview || preview.token !== token || preview.rule !== rule)
        return new Response(null, { status: 422 })
      let applied = 0
      for (const item of preview.rows) {
        if (changed) {
          changed = false
          item.reviewed = !item.reviewed
          continue
        }
        if (winner(item) !== rule) continue
        item.kind = rule.kind
        item.category = rule.category ?? ''
        item.bank!.byRule = true
        item.bank!.nickname = rule.nickname
        applied++
      }
      preview = undefined
      return Response.json({ applied })
    }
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
}

export function createRecurrings(
  month: Month,
  schedules: ScheduleScenario = 'full',
  rules: RuleScenario = 'full',
) {
  const schedule = scheduleApi(month, schedules)
  const rule = ruleApi(month, rules)
  return (request: Request) => {
    const [, , area, key, id, action] = new URL(request.url).pathname.split('/')
    if (area === 'schedules') return schedule(request, key)
    if (area === 'banks' && key === 'rules') return rule(request, id, action)
    return missing()
  }
}

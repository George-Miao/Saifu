import type { History } from '@/utils/categories'
import { isRange, type CategoryGroup, type Entry, type Month, type RangeKey } from '@/utils/ledger'
import type { Session } from '@/pages/Session'
import type { Scenario } from '../scenario'
import { createAccounts } from './accounts'
import { getMonth, history, period, spendingFor, today } from './ledger'
import { createRecurrings } from './recurrings'

const ok = () => new Response(null, { status: 204 })
const error = (status: number) => new Response(null, { status })

function saveCategory(
  month: Month,
  edit: { previous?: string; name: string; emoji?: string | null; limit?: number },
) {
  const { previous, name, emoji, limit } = edit
  const old = previous ?? name
  const current = month.categories.find((c) => c.name === old)
  month.catalog[name] = emoji === undefined ? (month.catalog[old] ?? null) : emoji
  if (old !== name) {
    delete month.catalog[old]
    for (const group of month.groups ?? []) {
      group.categories = group.categories.map((key) => (key === old ? name : key))
    }
  }
  if (current) {
    current.name = name
    if (limit !== undefined) current.limit = limit
  } else if (limit !== undefined) month.categories.push({ name, limit })
}

async function updateEntry(month: Month, request: Request, item: Entry, action?: string) {
  const update = request.body ? await request.json() : {}
  if (action === 'review') item.reviewed = update.reviewed
  else if (action === 'skip') month.entries = month.entries.filter((entry) => entry !== item)
  else if (action === 'pay') {
    item.dueDate = item.date
    item.date = update.paidOn
    item.kind = 'expense'
    item.reviewed = true
  } else if (action === 'match' && item.bank) {
    const bank = item.bank
    const match = bank.candidates?.find((other) => other.id === update.other)
    if (match) {
      bank.matched = match
      const bill = month.entries.find((other) => other.id === match.id)
      if (bill?.kind === 'bill') {
        item.category = bill.category
        item.dueDate = bill.date
        month.entries = month.entries.filter((other) => other !== bill)
      }
      item.kind = match.account ? 'transfer' : 'expense'
    } else {
      if (bank.matched && item.dueDate) {
        month.entries.push({
          ...bank.matched,
          kind: 'bill',
          amount: item.amount,
          category: item.category,
          reviewed: false,
        })
        delete item.dueDate
      }
      if (item.kind === 'hold') item.kind = 'expense'
      delete bank.matched
      delete bank.choice
      bank.ignored = update.action !== 'automatic'
    }
    delete bank.candidates
  } else if (!action || action === 'category') {
    item.category = update.category
    if (update.kind) item.kind = update.kind
    item.reviewed = true
  } else return error(404)
  return ok()
}

// One mutable scenario per story. Month navigation keeps the same budget and catalog.
export function createApi(scenario: Scenario) {
  const current = getMonth(scenario.month)
  const months = new Map([[period, current]])
  const renames: [string, string][] = []
  const accounts = createAccounts(scenario.accounts, scenario.mcp)
  const recurrings = createRecurrings(current, scenario.schedules, scenario.rules)
  let nextId = 1

  function renameEntries(month: Month, previous: string, name: string) {
    for (const item of month.entries) if (item.category === previous) item.category = name
  }

  function snapshot(date: string) {
    let month = months.get(date)
    if (!month) {
      month = getMonth(scenario.month, date)
      for (const [previous, name] of renames) renameEntries(month, previous, name)
      months.set(date, month)
    }
    month.categories = current.categories
    month.groups = current.groups
    month.catalog = current.catalog
    return month
  }

  function span(key: RangeKey): Month {
    const dates = new Set(scenario.month === 'empty' ? [] : Object.keys(history))
    for (const date of months.keys()) dates.add(date)
    const start =
      key === 'all' ? `${[...dates].sort()[0]}-01` : key === 'ytd' ? '2026-01-01' : '2025-05-19'
    const entries: Entry[] = []
    for (const date of dates) {
      if (date < start.slice(0, 7) || date > period) continue
      for (const entry of snapshot(date).entries) {
        if (entry.date > today) continue
        if (entry.date >= start || (entry.dueDate && entry.dueDate >= start && entry.dueDate <= today))
          entries.push(entry)
      }
    }
    return { ...current, entries, range: { key, start, end: today } }
  }

  return async function handle(request: Request): Promise<Response> {
    const { pathname, search, searchParams } = new URL(request.url)
    const { method, signal } = request
    const faults = scenario.faults
    const failure =
      faults?.[`${method} ${pathname}${search}`] ??
      faults?.[`${method} ${pathname}`] ??
      faults?.[`${method} *`] ??
      (method !== 'GET' && faults?.['WRITE *'])
    if (failure === 'loading') {
      signal.throwIfAborted()
      const { promise, reject } = Promise.withResolvers<never>()
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      return promise
    }
    if (failure === 'offline') throw new TypeError('Failed to fetch')
    if (failure) return error(failure)

    if (pathname === '/api/session') {
      return Response.json({
        version: '0.1.0',
        today,
        oidc: !!scenario.oidc,
        theme: 'system',
        hideNumbers: false,
      } satisfies Session)
    }
    if (pathname === '/api/auth/logout') return error(401)
    if (pathname === '/api/month') {
      const range = searchParams.get('range')
      if (range) return isRange(range) ? Response.json(span(range)) : error(422)
      return Response.json(snapshot(searchParams.get('month') ?? period))
    }
    if (pathname === '/api/categories/history') {
      const data: History = scenario.month === 'empty' ? {} : { ...history }
      for (const [previous, name] of renames) {
        for (const [date, amounts] of Object.entries(data)) {
          if (!Object.hasOwn(amounts, previous)) continue
          const existing = Object.hasOwn(amounts, name) ? amounts[name] : 0
          data[date] = { ...amounts, [name]: existing + amounts[previous] }
          delete data[date][previous]
        }
      }
      for (const [date, item] of months) data[date] = spendingFor(item)
      return Response.json(data)
    }
    if (pathname === '/api/categories') {
      const edit = await request.json()
      const removing = method === 'DELETE'
      const previous = removing ? edit.name : edit.previous
      const next = removing ? edit.replacement : edit.name
      if (removing) {
        if (
          !Object.hasOwn(current.catalog, previous) ||
          (next && !Object.hasOwn(current.catalog, next))
        ) return error(404)
        if (previous === next) return error(422)
        delete current.catalog[previous]
        current.categories = current.categories.filter((c) => c.name !== previous)
        current.groups = current.groups?.filter((group) => {
          group.categories = group.categories.filter((key) => key !== previous)
          return group.categories.length > 0
        })
      } else saveCategory(current, edit)
      if (previous && previous !== next) {
        renames.push([previous, next])
        for (const month of months.values()) renameEntries(month, previous, next)
        recurrings.reassign(previous, next)
      }
      return ok()
    }
    if (pathname.startsWith('/api/category-groups')) {
      const id = pathname.split('/')[3]
      const groups = (current.groups ??= [])
      if (method === 'DELETE') current.groups = groups.filter((g) => g.id !== id)
      else {
        const group: CategoryGroup = await request.json()
        if (id) Object.assign(groups.find((g) => g.id === id)!, group)
        else groups.push({ ...group, id: `group-${nextId++}` })
      }
      return ok()
    }
    if (pathname === '/api/entries') {
      const { emoji, ...entry }: Entry & { emoji?: string } = await request.json()
      if (
        entry.category &&
        (emoji !== undefined || !Object.hasOwn(current.catalog, entry.category))
      )
        saveCategory(current, { name: entry.category, emoji })
      snapshot(entry.date.slice(0, 7)).entries.unshift({
        ...entry,
        id: `manual-${nextId++}`,
        reviewed: false,
      })
      return ok()
    }
    const item = pathname.match(
      /^\/api\/(?:entries|banks\/items|schedules)\/([^/]+)(?:\/(review|category|pay|skip|match))?$/,
    )
    if (item && !(pathname.startsWith('/api/schedules/') && !item[2])) {
      const id = decodeURIComponent(item[1])
      for (const month of months.values()) {
        const entry = month.entries.find(
          (entry) => entry.id === id || entry.bank?.matched?.id === id,
        )
        if (entry) return updateEntry(month, request, entry, item[2])
      }
      return error(404)
    }
    if (pathname.startsWith('/api/banks/rules') || pathname.startsWith('/api/schedules'))
      return recurrings.handle(request)
    if (pathname.startsWith('/api/banks') || pathname === '/api/settings/mcp')
      return accounts(request)
    return error(404)
  }
}

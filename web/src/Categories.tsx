import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Drawer } from '@base-ui/react/drawer'
import { useMediaQuery } from '@base-ui/react/unstable-use-media-query'
import { useLocation } from 'wouter'
import { useSearch } from 'wouter/use-browser-location'
import {
  ArrowDown01,
  ArrowDown10,
  ArrowDownAZ,
  ArrowDownNarrowWide,
  ArrowDownWideNarrow,
  ArrowDownZA,
  FolderPlus,
  Plus,
  Search,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { api, saveCategory } from './api'
import { categoryHref, groupHref, paths } from './routes'
import {
  categoryNameError,
  monthOffset,
  spendingRows,
  type CategoryOrder,
  type History,
  type SpendingRow,
  type Totals,
} from './categories'
import { BudgetRows } from './BudgetRows'
import { CategoryDetails } from './CategoryDetails'
import { CategoryDialog, type CategoryDraft } from './CategoryDialog'
import { ChoiceMenu } from './ChoiceMenu'
import { Spending } from './Spending'
import { GroupDialog } from './GroupDialog'
import { IconButton } from './IconButton'
import type { CategoryGroup, Entry, Month, TransactionOrder } from './ledger'
import { useNumbers } from './Numbers'
import type { BudgetSaved } from './useBudget'
import s from './Categories.module.css'
import app from './App.module.css'

const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short' })

function Ring({ rows, target }: { rows: SpendingRow[]; target?: number }) {
  let positive = 0,
    total = 0
  for (const row of rows) {
    const amount = row.spent + row.expected
    positive += Math.max(amount, 0)
    total += amount
  }
  const portion = target && target > 0 ? Math.min(total / target, 1) : 1
  let offset = 0
  return (
    <svg className={s.ring} viewBox="0 0 80 80" aria-hidden="true" fill="none" strokeWidth="9">
      <circle cx="40" cy="40" r="34" stroke="var(--line)" />
      {total > 0 &&
        rows.map((row) => {
          const amount = row.spent + row.expected
          if (amount <= 0) return null
          const start = offset
          const length = (100 * portion * amount) / positive
          offset += length
          return (
            <circle
              key={row.id}
              cx="40"
              cy="40"
              r="34"
              pathLength={100}
              stroke={row.color}
              strokeDasharray={`${length} 100`}
              strokeDashoffset={-start}
            />
          )
        })}
    </svg>
  )
}

const sortChoices = {
  spentDesc: { label: 'Most spent', Icon: ArrowDownWideNarrow },
  spentAsc: { label: 'Least spent', Icon: ArrowDownNarrowWide },
  budgetDesc: { label: 'Highest budget', Icon: ArrowDown10 },
  budgetAsc: { label: 'Lowest budget', Icon: ArrowDown01 },
  leftDesc: { label: 'Most left', Icon: TrendingUp },
  leftAsc: { label: 'Least left', Icon: TrendingDown },
  nameAsc: { label: 'Name A to Z', Icon: ArrowDownAZ },
  nameDesc: { label: 'Name Z to A', Icon: ArrowDownZA },
}

type Props = {
  month: Month
  today: string
  totals: Totals
  order: CategoryOrder
  onOrderChange: (order: CategoryOrder) => void
  refresh: () => void
  budgetSaved: BudgetSaved
  renderEntry: (entry: Entry) => ReactNode
}

export function Categories({
  month,
  today,
  totals,
  order,
  onOrderChange,
  refresh,
  budgetSaved,
  renderEntry,
}: Props) {
  const { money } = useNumbers()
  const { catalog, month: period } = month
  const [draft, setDraft] = useState<CategoryDraft>()
  const [group, setGroup] = useState<CategoryGroup | 'new'>()
  const [query, setQuery] = useState('')
  const [transactionOrder, setTransactionOrder] = useState<TransactionOrder>('newest')
  const [picked, setPicked] = useState<{ id?: string; month: string }>()
  const [, navigate] = useLocation()
  const params = new URLSearchParams(useSearch())
  const [rename, setRename] = useState<{ previous: string; name: string; returnFocus: boolean }>()
  const category = params.get('category')
  // Keep the drawer open on the old row until the refreshed month contains its replacement.
  const replacement = rename && category === rename.previous && Object.hasOwn(catalog, rename.name)
  // Tapping the pencil blurs the inline editor before opening the dialog.
  const editAfterRename =
    draft && draft !== 'budget' && draft.existing && draft.name === rename?.previous
  const selectedId =
    category !== null
      ? `category:${replacement ? rename.name : category}`
      : params.has('group')
        ? `group:${params.get('group')}`
        : undefined
  const [history, setHistory] = useState<History | null>()
  const compact = useMediaQuery('(max-width: 900px)', { noSsr: true })
  const page = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLElement>(null)
  const listTitle = useRef<HTMLHeadingElement>(null)
  const budgeted = totals.budget > 0
  const elapsed = today.startsWith(period) ? Number(today.slice(-2)) / totals.daily.length : 1

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    api(`/api/categories/history?month=${period}`, { signal })
      .then((response) => {
        if (!response.ok) throw Error(String(response.status))
        return response.json()
      })
      .then((data) => {
        if (!signal.aborted) setHistory(data)
      })
      .catch(() => {
        if (!signal.aborted) setHistory(null)
      })
    return () => controller.abort()
  }, [month.entries, period])

  useEffect(() => {
    if (!rename) return
    if (replacement) {
      navigate(categoryHref(rename.name), { replace: true })
      if (editAfterRename) setDraft({ name: rename.name, existing: true })
    } else if (category === rename.previous) return
    setRename(undefined)
  }, [rename, replacement, category, navigate, editAfterRename])

  const previous = monthOffset(period, -1)
  const last = history?.[previous]
  const showUncategorized = selectedId === 'category:'
  const rows = useMemo(
    () => spendingRows(month, totals, last, order, showUncategorized),
    [month, totals, last, order, showUncategorized],
  )
  const hasCategories = useMemo(() => Object.keys(catalog).length > 0, [catalog])
  let selected: SpendingRow | undefined
  if (selectedId) {
    for (const row of rows) {
      selected = row.id === selectedId ? row : row.members?.find((r) => r.id === selectedId)
      if (selected) break
    }
  }
  const label = monthFormat.format(new Date(`${period}-01T12:00:00`))
  const benchmark = budgeted ? 'Budget' : monthFormat.format(new Date(`${previous}-01T12:00:00`))
  const comparison = budgeted
    ? totals.budget
    : history
      ? rows.reduce((sum, r) => sum + r.previous, 0)
      : undefined

  function reveal() {
    const el = detail.current!
    if (el.getBoundingClientRect().top < 0) {
      el.scrollIntoView({ block: 'start' })
      el.focus({ preventScroll: true })
    }
  }
  useEffect(() => {
    if (!compact && selected) reveal()
  }, [compact, selected?.id])

  function show(row: SpendingRow) {
    if (!compact && row.id === selected?.id) reveal()
    navigate(row.group ? groupHref(row.key) : categoryHref(row.key), { replace: true })
  }
  function edit(item: SpendingRow) {
    if (item.group) setGroup(item.group)
    else setDraft({ name: item.key, existing: true })
  }
  function setBudget() {
    if (selected?.key && !selected.group) edit(selected)
    else setDraft('budget')
  }

  async function renameCategory(item: SpendingRow, name: string, returnFocus: boolean) {
    const previous = item.name
    const invalid = categoryNameError(name, catalog, previous)
    if (invalid) return invalid

    setRename({ name, previous, returnFocus })
    const message = await saveCategory({ previous, name, emoji: item.emoji })
    if (message) {
      setRename(undefined)
      return message
    }
    setQuery('')
    refresh()
  }

  function saved(name?: string, previous?: string) {
    if (name && previous && name !== previous) setRename({ name, previous, returnFocus: false })
    setDraft(undefined)
    setGroup(undefined)
    setQuery('')
    refresh()
  }

  // A month belongs to the selected category, not to its desktop or mobile presentation.
  if (picked && picked.id !== selected?.id) {
    setPicked(replacement ? { id: selected?.id, month: picked.month } : undefined)
  }

  function details() {
    return (
      <CategoryDetails
        month={month}
        today={today}
        totals={totals}
        rows={rows}
        selected={selected}
        history={history}
        benchmark={benchmark}
        comparison={comparison}
        elapsed={elapsed}
        refresh={refresh}
        budgetSaved={budgetSaved}
        show={show}
        back={() => {
          navigate(paths.Categories, { replace: true })
          listTitle.current?.focus()
        }}
        edit={edit}
        rename={renameCategory}
        savingName={!!rename && rename.previous === category}
        focusName={replacement && rename.returnFocus && !editAfterRename}
        transactionSort={{ value: transactionOrder, onChange: setTransactionOrder }}
        renderEntry={renderEntry}
        inDrawer={compact}
        picked={picked?.month}
        pick={(month) =>
          setPicked(picked?.month === month ? undefined : { id: selected?.id, month })
        }
      />
    )
  }

  return (
    <>
      <div className={app.actions}>
        <IconButton icon={Wallet} label="Set budget" onClick={setBudget} />
        {hasCategories && (
          <IconButton icon={FolderPlus} label="New group" onClick={() => setGroup('new')} />
        )}
        <IconButton
          icon={Plus}
          label="New category"
          onClick={() => setDraft({ name: query.trim() })}
        />
      </div>
      <div ref={page} className={s.page}>
        <div className={s.primary}>
          <div className={`${app.card} ${s.summary}`}>
            <span>
              <b>{money(totals.spent + totals.reserved)}</b>
              Spent in {label}
            </span>
            <Ring rows={rows} target={comparison} />
            <span>
              <b>{comparison === undefined ? '-' : money(comparison)}</b>
              {budgeted ? 'Total budget' : `Spent in ${benchmark}`}
            </span>
            {!!totals.reserved && <small>Includes {money(totals.reserved)} expected</small>}
          </div>
          <section className={`${app.card} ${s.list}`}>
            <div className={s.top}>
              <h2 ref={listTitle} tabIndex={-1}>
                Budget
              </h2>
              <label className={app.search}>
                <Search size={16} />
                <input
                  type="search"
                  placeholder="Name or emoji"
                  aria-label="Search categories"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <ChoiceMenu
                label="Sort categories"
                choices={sortChoices}
                value={order}
                onChange={onOrderChange}
              />
            </div>
            <BudgetRows
              rows={rows}
              search={query.trim().toLowerCase()}
              selected={selected?.id}
              opensDrawer={compact}
              show={show}
              editGroup={setGroup}
              previousMonth={!budgeted && history ? benchmark : undefined}
              elapsed={elapsed}
              saved={budgetSaved}
            />
          </section>
        </div>
        {!compact ? (
          <aside ref={detail} className={s.details} tabIndex={-1} aria-label="Category details">
            {!selected && (
              <Spending totals={totals} today={today} period={period} start={setBudget} />
            )}
            <div className={app.card} key={selected?.id ?? 'all'}>
              {details()}
            </div>
          </aside>
        ) : (
          selected && (
            <Drawer.Root
              defaultOpen
              onOpenChangeComplete={(open) => {
                if (!open) navigate(paths.Categories, { replace: true })
              }}
            >
              <Drawer.Portal container={page} className={s.layer}>
                <Drawer.Backdrop className={s.backdrop} />
                <Drawer.Viewport className={s.viewport}>
                  <Drawer.Popup className={`${app.card} ${s.sheet}`}>
                    <Drawer.Content className={s.sheetBody} key={selected.id}>
                      {details()}
                    </Drawer.Content>
                  </Drawer.Popup>
                </Drawer.Viewport>
              </Drawer.Portal>
            </Drawer.Root>
          )
        )}
      </div>
      {draft && !editAfterRename && (
        <CategoryDialog
          month={month}
          draft={draft}
          close={() => setDraft(undefined)}
          saved={saved}
        />
      )}
      {group && (
        <GroupDialog
          month={month}
          group={group === 'new' ? undefined : group}
          close={() => setGroup(undefined)}
          saved={saved}
        />
      )}
    </>
  )
}

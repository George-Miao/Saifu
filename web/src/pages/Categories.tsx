import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMediaQuery } from '@base-ui/react/unstable-use-media-query'
import { useLocation, useSearch } from 'wouter'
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
import { api, saveCategory } from '@/utils/api'
import { categoryHref, groupHref, paths } from '@/utils/routes'
import {
  categoryNameError,
  monthOffset,
  spendingRows,
  type CategoryOrder,
  type History,
  type SpendingRow,
} from '@/utils/categories'
import { BudgetRows } from '@/components/category/BudgetRows'
import { CategoryDetails, PendingDetails } from '@/components/category/Details'
import { CategoryDialog, type CategoryDraft } from '@/components/category/Dialog'
import { ChoiceMenu } from '@/components/ChoiceMenu'
import { Spending } from '@/components/Spending'
import { GroupDialog } from '@/components/category/GroupDialog'
import { IconButton } from '@/components/IconButton'
import { Modal, useModal } from '@/components/Modal'
import {
  rangeLabels,
  type CategoryGroup,
  type Entry,
  type Ledger,
  type TransactionOrder,
} from '@/utils/ledger'
import { Skeleton, SkeletonRows } from '@/components/Skeleton'
import { useNumbers } from '@/components/Numbers'
import type { BudgetSaved } from '@/hooks/useBudget'
import s from '@/styles/categories.module.css'
import app from '@/styles/app.module.css'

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
  ledger?: Ledger
  period?: string
  order: CategoryOrder
  onOrderChange: (order: CategoryOrder) => void
  refresh: () => void
  budgetSaved: BudgetSaved
  renderEntry: (entry: Entry) => ReactNode
}

export function Categories({
  ledger,
  period,
  order,
  onOrderChange,
  refresh,
  budgetSaved,
  renderEntry,
}: Props) {
  const { money } = useNumbers()
  const { month, totals } = ledger ?? {}
  const range = month?.range
  const calendarMonth = month?.month ?? period
  const selection = range?.key ?? calendarMonth
  const catalog = month?.catalog
  const [draft, setDraft] = useState<CategoryDraft>()
  const [group, setGroup] = useState<CategoryGroup | 'new'>()
  const [query, setQuery] = useState('')
  const [transactionOrder, setTransactionOrder] = useState<TransactionOrder>('newest')
  const [picked, setPicked] = useState<{ id?: string; period?: string; month: string }>()
  const [, navigate] = useLocation()
  const params = new URLSearchParams(useSearch())
  const [rename, setRename] = useState<{ previous: string; name: string; returnFocus: boolean }>()
  const category = params.get('category')
  // Keep the drawer open on the old row until the refreshed month contains its replacement.
  const replacement =
    rename && catalog && category === rename.previous && Object.hasOwn(catalog, rename.name)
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
  const drawer = useModal(() => navigate(paths.Categories, { replace: true }))
  const detail = useRef<HTMLElement>(null)
  const listTitle = useRef<HTMLHeadingElement>(null)
  const compareBudget = !!range || !!totals?.budget
  const elapsed =
    ledger && !range && ledger.today.startsWith(ledger.month.month)
      ? Number(ledger.today.slice(-2)) / ledger.totals.daily.length
      : 1

  const historyMonth = month?.month
  useEffect(() => {
    if (!historyMonth) {
      setHistory(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    api(`/api/categories/history?month=${historyMonth}`, { signal })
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
  }, [month?.entries, historyMonth])

  useEffect(() => {
    if (!rename) return
    if (replacement) {
      navigate(categoryHref(rename.name), { replace: true, transition: false })
      if (editAfterRename) setDraft({ name: rename.name, existing: true })
    } else if (category === rename.previous) return
    setRename(undefined)
  }, [rename, replacement, category, navigate, editAfterRename])

  const previous = !range && historyMonth ? monthOffset(historyMonth, -1) : undefined
  const last = previous ? history?.[previous] : undefined
  const showUncategorized = selectedId === 'category:'
  const rows = useMemo(
    () => (ledger ? spendingRows(ledger.month, ledger.totals, last, order, showUncategorized) : []),
    [ledger, last, order, showUncategorized],
  )
  let selected: SpendingRow | undefined
  if (selectedId) {
    for (const row of rows) {
      selected = row.id === selectedId ? row : row.members?.find((r) => r.id === selectedId)
      if (selected) break
    }
  }
  const label = range
    ? `Spent · ${rangeLabels[range.key]}`
    : calendarMonth && `Spent in ${monthFormat.format(new Date(`${calendarMonth}-01T12:00:00`))}`
  const benchmark =
    compareBudget || !previous ? 'Budget' : monthFormat.format(new Date(`${previous}-01T12:00:00`))
  const comparison = compareBudget
    ? totals?.budget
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
  const visibleId = selected?.id
  useEffect(() => {
    if (!compact && visibleId) reveal()
  }, [compact, visibleId])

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
    if (!catalog) return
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

  function deleted(name: string) {
    const members = selected?.group?.categories
    if (category !== name && !(members?.length === 1 && members[0] === name)) return saved()

    function finish() {
      navigate(paths.Categories, { replace: true, transition: false })
      listTitle.current?.focus({ preventScroll: true })
      saved()
    }
    if (compact && selected) {
      setDraft(undefined)
      drawer.dismiss(finish)
    } else finish()
  }

  // Preserve a drilldown across drawer changes and renames, not across periods.
  if (picked && (picked.period !== selection || picked.id !== selected?.id)) {
    setPicked(
      replacement && picked.period === selection ? { ...picked, id: selected?.id } : undefined,
    )
  }

  function details() {
    if (!ledger) return <PendingDetails inDrawer={compact} selected={!!selectedId} />
    return (
      <CategoryDetails
        month={ledger.month}
        today={ledger.today}
        totals={ledger.totals}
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
          setPicked(
            picked?.month === month ? undefined : { id: selected?.id, period: selection, month },
          )
        }
      />
    )
  }

  return (
    <>
      <div className={app.actions}>
        <IconButton icon={Wallet} label="Set budget" disabled={!ledger} onClick={setBudget} />
        <IconButton
          icon={FolderPlus}
          label="New group"
          disabled={!ledger}
          onClick={() => setGroup('new')}
        />
        <IconButton
          icon={Plus}
          label="New category"
          disabled={!ledger}
          onClick={() => setDraft({ name: query.trim() })}
        />
      </div>
      <div ref={page} className={s.page}>
        <div className={s.primary}>
          <div className={`${app.card} ${s.summary}`}>
            <span>
              <b>{totals ? money(totals.spent + totals.reserved) : <Skeleton />}</b>
              {label ?? <Skeleton width="10ch" />}
            </span>
            <Ring rows={rows} target={comparison} />
            <span>
              <b>
                {!ledger || (comparison === undefined && history === undefined) ? (
                  <Skeleton />
                ) : comparison === undefined ? (
                  '-'
                ) : (
                  money(comparison)
                )}
              </b>
              {!ledger || compareBudget ? 'Total budget' : `Spent in ${benchmark}`}
            </span>
            {!!totals?.reserved && <small>Includes {money(totals.reserved)} expected</small>}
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
            {!ledger ? (
              <SkeletonRows count={8} icon />
            ) : (
              <BudgetRows
                key={selection}
                rows={rows}
                aggregate={!!range}
                search={query.trim().toLowerCase()}
                selected={selected?.id}
                opensDrawer={compact}
                show={show}
                editGroup={setGroup}
                previousMonth={!compareBudget && history ? benchmark : undefined}
                elapsed={elapsed}
                saved={budgetSaved}
              />
            )}
          </section>
        </div>
        {!compact ? (
          <aside ref={detail} className={s.details} tabIndex={-1} aria-label="Category details">
            {!selected && (ledger || !selectedId) && <Spending ledger={ledger} start={setBudget} />}
            <div className={app.card} key={selectedId ?? 'all'}>
              {details()}
            </div>
          </aside>
        ) : (
          (selected || (!ledger && selectedId)) && (
            <Modal
              state={drawer}
              drawer={{ container: page, key: selectedId }}
              className={`${app.card} ${s.sheetBody}`}
            >
              {details()}
            </Modal>
          )
        )}
      </div>
      {month && draft && !editAfterRename && (
        <CategoryDialog
          month={month}
          draft={draft}
          close={() => setDraft(undefined)}
          saved={saved}
          deleted={deleted}
        />
      )}
      {month && group && (
        <GroupDialog
          month={month}
          group={group === 'new' ? undefined : group}
          refresh={refresh}
          close={() => setGroup(undefined)}
          saved={saved}
        />
      )}
    </>
  )
}

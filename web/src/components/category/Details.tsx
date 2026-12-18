import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { Slider } from '@base-ui/react/slider'
import { ArrowLeft, ChevronsUpDown, Pencil, RefreshCw } from 'lucide-react'
import { api } from '@/utils/api'
import {
  categoryTransactions,
  monthOffset,
  monthlySpend,
  pace,
  yearlyMetrics,
  type History,
  type SpendingRow,
  type Totals,
} from '@/utils/categories'
import { CategoryLink } from '@/components/category/Link'
import { DatedEntries } from '@/components/transaction/List'
import { IconButton } from '@/components/IconButton'
import { InlineEditor } from '@/components/InlineEditor'
import { Modal } from '@/components/Modal'
import { Skeleton, SkeletonRows } from '@/components/Skeleton'
import { rangeLabels, sortTransactions, type Entry, type Month } from '@/utils/ledger'
import { useNumbers } from '@/components/Numbers'
import { TransactionSort, type TransactionSortProps } from '@/components/transaction/Sort'
import { useBudget, useBudgetCeiling, type BudgetSaved } from '@/hooks/useBudget'
import app from '@/styles/app.module.css'
import s from '@/styles/categories.module.css'

const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short' })
const transactionMonth = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })

function Trend({
  values,
  month,
  picked,
  pick,
  elapsed,
  spent,
  expected,
  savedBudget,
  editor,
  edit,
}: Pick<Props, 'month' | 'picked' | 'pick' | 'elapsed'> & {
  values: Map<string, number>
  spent: number
  expected: number
  savedBudget: number
  editor: ReturnType<typeof useBudget>
  edit?: () => void
}) {
  const { hidden, money } = useNumbers()
  const { month: period, range } = month
  const [active, setActive] = useState<number>()
  const tap = useRef<{ x: number; y: number; month?: string } | null>(null)
  const { category, draft, setDraft, commit } = editor
  const budget = draft ?? savedBudget
  const count = Math.min(24, (Number(period.slice(0, 4)) - 1) * 12 + Number(period.slice(5)))
  const bars = useMemo(
    () =>
      Array.from({ length: count }, (_, index) => {
        const month = monthOffset(period, index + 1 - count)
        const name = monthLabel.format(new Date(`${month}-01T12:00:00`))
        const amount = month === period ? spent : (values.get(month) ?? 0)
        const year = month.slice(0, 4)
        return { month, name, year, amount, label: `${name} ${year}: ${money(amount)}` }
      }),
    [period, spent, values, count, money],
  )
  let low = 0
  let peak = Math.max(savedBudget, spent + expected)
  for (const { amount } of bars) {
    low = Math.min(low, amount)
    peak = Math.max(peak, amount)
  }
  const ceiling = useBudgetCeiling(Math.max(peak, -low))
  const high = category ? ceiling : Math.max(peak, 1)
  const scale = (value: number) => `${(100 * value) / (high - low)}%`
  const draggable = category && !hidden
  const guide = !draggable && (category || budget > 0) ? { bottom: scale(budget - low) } : undefined
  const guideLabel = guide && (range ? `${money(budget)}/mo` : money(budget))
  return (
    <div className={s.trend}>
      <div className={s.chart} onMouseLeave={() => setActive(undefined)}>
        <div className={s.plot}>
          {guide && <span className={s.guide} style={guide} />}
          {bars.map(({ month, name, year, amount, label }, index) => {
            const current = month === period
            const upcoming = current ? expected : 0
            const tone = budget ? pace(amount, upcoming, budget, current ? elapsed : 1) : undefined
            return (
              <Fragment key={month}>
                <button
                  className={s.bar}
                  data-pace={tone}
                  data-active={index === active}
                  aria-label={label}
                  aria-pressed={picked === month}
                  title={`View transactions for ${name} ${year}`}
                  onMouseEnter={() => setActive(index)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(undefined)}
                  onClick={() => pick(month)}
                >
                  <i
                    style={{
                      height: scale(Math.abs(amount)),
                      bottom: scale(Math.min(amount, 0) - low),
                    }}
                  />
                  {!!upcoming && (
                    <i
                      className={s.outlined}
                      style={{ height: scale(upcoming), bottom: scale(amount - low) }}
                    />
                  )}
                </button>
                {index % 4 === 0 && (
                  <small aria-hidden="true" style={{ left: `${(100 * index) / count}%` }}>
                    {name}
                    {index % 12 === 0 && (
                      <>
                        <br />
                        {year}
                      </>
                    )}
                  </small>
                )}
              </Fragment>
            )
          })}
        </div>
        {draggable ? (
          <Slider.Root
            className={s.budgetSlider}
            style={{ height: scale(high) }}
            orientation="vertical"
            max={ceiling}
            step={100}
            largeStep={1000}
            value={budget}
            onValueChange={(value) => {
              tap.current = null
              setDraft(value)
            }}
            onValueCommitted={commit}
            onMouseEnter={() => setActive(undefined)}
            data-base-ui-swipe-ignore=""
          >
            <Slider.Control
              className={s.control}
              onClick={(event) => {
                // The slider captures the pointer, so clicks land here, not on the pressed child.
                const start = tap.current
                tap.current = null
                if (event.detail === 0) {
                  if (event.target instanceof HTMLButtonElement) edit?.()
                } else if (
                  start &&
                  Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5
                ) {
                  if (start.month) pick(start.month)
                  else edit?.()
                }
              }}
            >
              <Slider.Thumb
                className={s.handle}
                style={{ position: 'relative', left: 0, translate: '0 50%' }}
                aria-label={`Monthly chart budget for ${category}`}
                aria-valuetext={money(budget)}
                title="Drag to set budget"
                onFocus={() => setActive(undefined)}
              >
                <span
                  className={s.grip}
                  onPointerDown={({ currentTarget, target, clientX: x, clientY: y }) => {
                    // A tap through the line still selects the bar, but a grip press doesn't.
                    const { left, width } = currentTarget.getBoundingClientRect()
                    const month = bars[Math.floor(((x - left) * count) / width)]?.month
                    tap.current = target === currentTarget && month ? { x, y, month } : null
                  }}
                >
                  <ChevronsUpDown size={16} aria-hidden />
                </span>
                <button
                  title="Edit budget"
                  onPointerDown={({ clientX: x, clientY: y }) => {
                    tap.current = { x, y }
                  }}
                >
                  {money(budget)}
                </button>
              </Slider.Thumb>
            </Slider.Control>
          </Slider.Root>
        ) : (
          guide && (
            <div className={s.budgetLine} style={guide}>
              {edit && !hidden ? (
                <button
                  title={range ? 'Edit monthly budget' : 'Edit budget'}
                  aria-label={range ? `${guideLabel}, edit monthly budget` : undefined}
                  onClick={edit}
                >
                  {guideLabel}
                </button>
              ) : (
                <span>{guideLabel}</span>
              )}
            </div>
          )
        )}
        {active !== undefined && <output>{bars[active].label}</output>}
      </div>
    </div>
  )
}

type Props = {
  month: Month
  today: string
  totals: Totals
  rows: SpendingRow[]
  selected?: SpendingRow
  inDrawer: boolean
  picked?: string
  pick: (month: string) => void
  history?: History | null
  benchmark: string
  comparison?: number
  elapsed: number
  budgetSaved: BudgetSaved
  refresh: () => void
  show: (row: SpendingRow) => void
  back: () => void
  edit: (row: SpendingRow) => void
  rename: (item: SpendingRow, name: string, returnFocus: boolean) => Promise<string | undefined>
  savingName: boolean
  focusName?: boolean
  transactionSort: TransactionSortProps
  renderEntry: (entry: Entry) => ReactNode
}

function PendingChart() {
  return (
    <div className={s.trend} aria-hidden>
      <div className={s.chart}>
        <Skeleton width="100%" height="100%" />
      </div>
    </div>
  )
}

export function PendingDetails({ inDrawer, selected }: { inDrawer: boolean; selected: boolean }) {
  const Title = inDrawer ? Modal.Title : 'h2'
  return (
    <>
      <div className={s.detailHead}>
        <Title aria-label="Category details">
          {selected ? <Skeleton width="12ch" /> : 'All regular categories'}
        </Title>
        {inDrawer && <Modal.Close className={app.iconButton} />}
      </div>
      <div className={s.figures} aria-hidden>
        <span>
          <Skeleton width="10ch" />
          <b>
            <Skeleton />
          </b>
        </span>
        <span>
          <Skeleton width="8ch" />
          <b>
            <Skeleton />
          </b>
        </span>
      </div>
      <PendingChart />
      <SkeletonRows count={3} />
    </>
  )
}

function MonthlyBudget({
  month,
  values,
  selected,
  totals,
  benchmark,
  comparison,
  budgetSaved,
  ...trend
}: Pick<
  Props,
  | 'month'
  | 'selected'
  | 'totals'
  | 'benchmark'
  | 'comparison'
  | 'budgetSaved'
  | 'elapsed'
  | 'pick'
  | 'picked'
> & {
  values?: Map<string, number> | null
  edit?: () => void
}) {
  const { money } = useNumbers()
  const { month: period, range } = month
  const editor = useBudget(range ? undefined : selected, budgetSaved)
  const savedBudget = selected?.budget ?? totals.budget
  const budget = editor.draft ?? savedBudget
  const spent = selected?.spent ?? totals.spent
  const expected = selected?.expected ?? totals.reserved
  const left = budget - spent - expected
  const previous = selected?.previous ?? comparison
  return (
    <>
      <div className={s.figures}>
        <span>
          {range
            ? `Spent · ${rangeLabels[range.key]}`
            : `Spent in ${monthLabel.format(new Date(`${period}-01T12:00:00`))}`}
          <b>{money(spent + expected)}</b>
        </span>
        {range && !budget ? (
          <span>
            Total budget
            <b>{money(budget)}</b>
          </span>
        ) : totals.budget > 0 || budget > 0 ? (
          <span data-over={left < 0}>
            {left < 0 ? 'Over budget' : 'Left'}
            <b>{money(Math.abs(left))}</b>
          </span>
        ) : (
          <span>
            Spent in {benchmark}
            <b>
              {values === undefined ? (
                <Skeleton />
              ) : values && previous !== undefined ? (
                money(previous)
              ) : (
                '-'
              )}
            </b>
          </span>
        )}
      </div>
      {!!expected && <small>Includes {money(expected)} expected</small>}
      {values === undefined && <PendingChart />}
      {values && (
        <Trend
          {...trend}
          values={values}
          month={month}
          spent={range ? (values.get(period) ?? 0) : spent}
          expected={range ? 0 : expected}
          savedBudget={savedBudget / totals.months}
          editor={editor}
        />
      )}
      {editor.error && <p role="alert">{editor.error}</p>}
    </>
  )
}

function Transactions({
  month,
  today,
  picked,
  included,
  transactionSort,
  renderEntry,
}: Pick<Props, 'month' | 'today' | 'picked' | 'transactionSort' | 'renderEntry'> & {
  included?: Set<string>
}) {
  const [history, setHistory] = useState<Entry[] | null>()
  const [revision, setRevision] = useState(0)
  const period = picked ?? month.month
  const range = picked ? undefined : month.range
  const current = !picked || (!month.range && picked === month.month)

  useEffect(() => {
    if (current) return
    const controller = new AbortController()
    const { signal } = controller
    setHistory(undefined)
    api(`/api/month?month=${period}`, { signal })
      .then((response) => {
        if (!response.ok) throw Error(String(response.status))
        return response.json()
      })
      .then((snapshot: Month) => {
        if (!signal.aborted) setHistory(snapshot.entries)
      })
      .catch(() => {
        if (!signal.aborted) setHistory(null)
      })
    return () => controller.abort()
  }, [current, period, month, revision])

  const source = current ? month.entries : history
  const newest = useMemo(
    () =>
      source && categoryTransactions(source, range ?? period, included, current ? undefined : today),
    [source, range, period, included, current, today],
  )
  const entries = useMemo(
    () => newest && sortTransactions(newest, transactionSort.value),
    [newest, transactionSort.value],
  )
  const firstYear = range?.start.slice(0, 4)
  const lastYear = range?.end.slice(0, 4)
  const years = firstYear === lastYear ? firstYear : `${firstYear}-${lastYear}`
  return (
    <section className={s.activity} aria-live="polite" aria-busy={entries === undefined}>
      <div className={app.heading}>
        <h3>
          {range
            ? `${rangeLabels[range.key]} · ${years}`
            : transactionMonth.format(new Date(`${period}-01T12:00:00`))}
        </h3>
        <TransactionSort {...transactionSort} />
      </div>
      {entries === null ? (
        <div className={s.retry} role="alert">
          Could not load transactions.
          <IconButton
            label="Retry transactions"
            icon={RefreshCw}
            onClick={() => setRevision((n) => n + 1)}
          />
        </div>
      ) : entries?.length === 0 ? (
        <p>{range ? 'No transactions in this period.' : 'No transactions this month.'}</p>
      ) : (
        <DatedEntries
          entries={entries}
          renderEntry={renderEntry}
          heading="h4"
          showYear={!!month.range}
        />
      )}
    </section>
  )
}

function CategoryName({
  item,
  rename,
  savingName,
  focusName,
}: Pick<Props, 'rename' | 'savingName' | 'focusName'> & { item: SpendingRow }) {
  const { name } = item
  const [mode, setMode] = useState<'editing' | 'returnFocus'>()
  const [error, setError] = useState<string>()
  const errorId = useId()

  async function submit(next: string, returnFocus: boolean) {
    if (next === name) {
      setMode(returnFocus ? 'returnFocus' : undefined)
      return
    }
    setError(await rename(item, next, returnFocus))
  }

  if (mode !== 'editing') {
    return (
      <button
        className={s.rename}
        autoFocus={focusName || mode === 'returnFocus'}
        title="Rename category"
        aria-label={`Rename category: ${name}`}
        onClick={() => {
          setError(undefined)
          setMode('editing')
        }}
      >
        {name}
      </button>
    )
  }

  return (
    <span className={s.rename}>
      <InlineEditor
        value={name}
        aria-label="Category name"
        aria-invalid={!!error}
        aria-describedby={error ? errorId : undefined}
        saving={savingName}
        onInput={() => setError(undefined)}
        onCommit={submit}
        onCancel={() => setMode('returnFocus')}
      />
      {error && (
        <span role="alert" id={errorId}>
          {error}
        </span>
      )}
    </span>
  )
}

export function CategoryDetails({
  month,
  today,
  totals,
  rows,
  selected,
  inDrawer,
  picked,
  pick,
  history,
  benchmark,
  comparison,
  elapsed,
  budgetSaved,
  refresh,
  show,
  back,
  edit,
  rename,
  savingName,
  focusName,
  transactionSort,
  renderEntry,
}: Props) {
  const { money } = useNumbers()
  const { month: period, range } = month
  const budgeted = totals.budget > 0
  const compare = !range || budgeted
  const values = useMemo(() => history && monthlySpend(history, selected), [history, selected])
  const included = useMemo(() => {
    if (!selected) return
    return new Set(selected.group?.categories ?? [selected.key])
  }, [selected])
  const bills = included ? totals.bills.filter((item) => included.has(item.category)) : totals.bills
  const transactions = (picked || selected) && (
    <Transactions
      key={`transactions:${picked ?? range?.key ?? period}`}
      month={month}
      today={today}
      picked={picked}
      included={included}
      transactionSort={transactionSort}
      renderEntry={renderEntry}
    />
  )
  const transactionsFirst = inDrawer || picked
  const Title = inDrawer ? Modal.Title : 'h2'
  const breakdown = selected ? selected.members : rows
  const title = selected?.label ?? 'All regular categories'
  const editSelected = selected?.key ? () => edit(selected) : undefined
  return (
    <>
      {!selected && !inDrawer && rows.length > 0 && (
        <div className={s.shortcuts}>
          {rows.slice(0, 3).map((item) => (
            <CategoryLink key={item.id} tag={item} replace />
          ))}
          {rows.length > 3 && <small>+{rows.length - 3}</small>}
        </div>
      )}
      <div className={s.detailHead}>
        {selected && !inDrawer && (
          <IconButton label="All regular categories" icon={ArrowLeft} onClick={back} />
        )}
        <Title aria-label={title}>
          {selected?.key && !selected.group ? (
            <>
              <span aria-hidden>{selected.emoji}</span>
              <CategoryName
                item={selected}
                rename={rename}
                savingName={savingName}
                focusName={focusName}
              />
            </>
          ) : (
            title
          )}
        </Title>
        {selected?.key && (
          <IconButton
            label={`${selected.group ? 'Edit group' : 'Edit category'}: ${title}`}
            icon={Pencil}
            onClick={editSelected}
          />
        )}
        {inDrawer && <Modal.Close className={app.iconButton} />}
      </div>
      <MonthlyBudget
        key={range?.key ?? period}
        month={month}
        values={values}
        selected={selected}
        totals={totals}
        benchmark={benchmark}
        comparison={comparison}
        budgetSaved={budgetSaved}
        picked={picked}
        pick={pick}
        elapsed={elapsed}
        edit={editSelected}
      />
      {transactionsFirst && transactions}
      {values ? (
        <table className={s.metrics}>
          <thead>
            <tr>
              <th
                scope="col"
                title="Year totals include current spending. Averages use completed months only."
              >
                Key metrics
              </th>
              <th scope="col">Spent per year</th>
              <th scope="col">Avg monthly</th>
            </tr>
          </thead>
          <tbody>
            {yearlyMetrics(values, period, today).map(({ year, spent, average }) => (
              <tr key={year}>
                <th scope="row">
                  {year}
                  {Number(today.slice(0, 4)) === year && ' YTD'}
                </th>
                <td>{money(spent)}</td>
                <td>{average === undefined ? '-' : money(average)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : history === null ? (
        <div className={s.retry} role="alert">
          Could not load spending history.
          <IconButton label="Retry history" icon={RefreshCw} onClick={refresh} />
        </div>
      ) : (
        <div aria-busy="true">
          <SkeletonRows count={3} />
        </div>
      )}
      {breakdown && breakdown.length > 0 && (
        <table className={`${s.metrics} ${s.breakdown}`}>
          <thead>
            <tr>
              <th scope="col">{selected ? 'Categories' : 'All categories'}</th>
              <th scope="col">Spent</th>
              {compare && (
                <>
                  <th scope="col">{benchmark}</th>
                  <th scope="col">{budgeted ? 'Left' : 'Change'}</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {breakdown.map((row) => {
              const amount = row.spent + row.expected
              const difference = budgeted ? row.budget - amount : amount - row.previous
              return (
                <tr key={row.id}>
                  <th scope="row">
                    <button title={row.label} onClick={() => show(row)}>
                      {row.members && (
                        <span
                          className={s.members}
                          style={{ '--color': row.color } as CSSProperties}
                        >
                          {row.members.length}
                        </span>
                      )}
                      {row.label}
                    </button>
                  </th>
                  <td>{money(amount)}</td>
                  {compare && (
                    <>
                      <td>{budgeted ? money(row.budget) : history ? money(row.previous) : '-'}</td>
                      <td data-over={budgeted && difference < 0}>
                        {budgeted || history ? money(difference) : '-'}
                      </td>
                    </>
                  )}
                </tr>
              )
            })}
            {!!selected?.unassigned && (
              <tr>
                <th scope="row">Unassigned</th>
                <td>-</td>
                <td>{money(selected.unassigned)}</td>
                <td>{money(selected.unassigned)}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {bills.length > 0 && (
        <section className={s.activity}>
          <h3>{range ? `Expected · ${rangeLabels[range.key]}` : 'Expected this month'}</h3>
          <DatedEntries entries={bills} renderEntry={renderEntry} heading="h4" showYear={!!range} />
        </section>
      )}
      {!transactionsFirst && transactions}
    </>
  )
}

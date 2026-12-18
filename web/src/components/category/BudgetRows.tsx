import { useId, useMemo, useState, type CSSProperties } from 'react'
import { Slider } from '@base-ui/react/slider'
import { ChevronRight } from 'lucide-react'
import { pace, type SpendingRow } from '@/utils/categories'
import { cents } from '@/utils/money'
import { IconButton } from '@/components/IconButton'
import { InlineEditor } from '@/components/InlineEditor'
import type { CategoryGroup } from '@/utils/ledger'
import { useNumbers } from '@/components/Numbers'
import { useBudget, useBudgetCeiling, type BudgetSaved } from '@/hooks/useBudget'
import s from '@/components/category/BudgetRows.module.css'

type Props = {
  rows: SpendingRow[]
  aggregate: boolean
  search: string
  selected?: string
  opensDrawer: boolean
  previousMonth?: string
  elapsed: number
  show: (item: SpendingRow) => void
  editGroup: (group: CategoryGroup) => void
  saved: BudgetSaved
}

function BudgetControls({
  item,
  ceiling,
  aggregate,
  previousMonth,
  elapsed,
  editGroup,
  saved,
}: Pick<Props, 'aggregate' | 'previousMonth' | 'elapsed' | 'editGroup' | 'saved'> & {
  item: SpendingRow
  ceiling: number
}) {
  const { hidden, money } = useNumbers()
  const readOnly = aggregate || hidden
  const { draft, setDraft, commit, error } = useBudget(aggregate ? undefined : item, saved)
  const [mode, setMode] = useState<'initial' | 'editing' | 'invalid' | 'returnFocus'>()
  const errorId = useId()
  const { name, spent, expected: reserved, group } = item
  const limit = draft ?? item.budget
  const unbudgeted = aggregate && !limit
  const left = limit - spent - reserved
  const paid = Math.max(0, spent)
  const expected = Math.max(0, spent + reserved) - paid
  const formatted = money(limit)
  const detail = `${money(spent)} spent · ${money(reserved)} expected · ${formatted} budgeted`

  function submit(value: string, returnFocus: boolean) {
    // An untouched budget can still include cents set in the category dialog.
    const amount = mode === 'initial' ? limit : /^\d+$/.test(value) ? cents(value) : null
    if (amount === null) {
      setMode('invalid')
      return
    }
    setMode(returnFocus ? 'returnFocus' : undefined)
    if (amount !== limit) {
      setDraft(amount)
      void commit(amount)
    }
  }

  const spending = (
    <div className={s.spending}>
      <i style={{ width: `${(100 * paid) / ceiling}%` }} />
      {expected > 0 && <i style={{ width: `${(100 * expected) / ceiling}%` }} />}
    </div>
  )
  return (
    <>
      <span className={s.amounts} title={detail}>
        {money(spent + reserved)} /{' '}
        {readOnly ? (
          <span className={s.amount}>{formatted}</span>
        ) : group ? (
          <button
            aria-label={`${formatted}, edit group budget for ${name}`}
            title="Edit group budget"
            onClick={() => editGroup(group)}
          >
            {formatted}
          </button>
        ) : mode && mode !== 'returnFocus' ? (
          <span className={s.amount}>
            $
            <InlineEditor
              digitsOnly
              value={String(Math.floor(limit / 100))}
              aria-label={`Monthly budget for ${name} ($)`}
              aria-invalid={mode === 'invalid'}
              aria-describedby={mode === 'invalid' ? errorId : undefined}
              onInput={() => setMode('editing')}
              onCommit={submit}
              onCancel={() => setMode('returnFocus')}
            />
            {mode === 'initial' && limit % 100 !== 0 && formatted.slice(-3)}
          </span>
        ) : (
          <button
            autoFocus={mode === 'returnFocus'}
            aria-label={`${formatted}, edit budget for ${name}`}
            title="Edit budget"
            onClick={() => setMode('initial')}
          >
            {formatted}
          </button>
        )}
      </span>
      <div className={s.adjust}>
        {group || readOnly ? (
          <div className={s.slider}>
            <div className={s.track}>
              <div className={s.budget} style={{ width: `${(100 * limit) / ceiling}%` }} />
              {spending}
            </div>
          </div>
        ) : (
          <Slider.Root
            className={s.slider}
            max={ceiling}
            step={100}
            largeStep={1000}
            value={limit}
            onValueChange={(value) => {
              if (mode) setMode(undefined)
              setDraft(value)
            }}
            onValueCommitted={commit}
          >
            <Slider.Control className={s.control}>
              <Slider.Track className={s.track}>
                <Slider.Indicator className={s.budget} />
                {spending}
              </Slider.Track>
              <Slider.Thumb
                className={s.thumb}
                aria-label={`${name} budget`}
                aria-valuetext={money(limit)}
              />
            </Slider.Control>
          </Slider.Root>
        )}
        <span
          className={s.balance}
          data-pace={previousMonth || unbudgeted ? undefined : pace(spent, reserved, limit, elapsed)}
        >
          {previousMonth
            ? `${money(item.previous)} in ${previousMonth}`
            : unbudgeted
              ? 'No budget'
              : `${money(Math.abs(left))} ${left < 0 ? 'over' : 'left'}`}
        </span>
      </div>
      {mode === 'invalid' ? (
        <span id={errorId} role="alert">
          Enter a whole dollar amount using digits only.
        </span>
      ) : (
        error && <span role="alert">{error}</span>
      )}
    </>
  )
}

export function BudgetRows({ rows, search, selected, opensDrawer, show, ...controls }: Props) {
  const { money } = useNumbers()
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const { largest, expected } = useMemo(() => {
    let largest = 0
    let expected = false
    function include(item: SpendingRow) {
      largest = Math.max(largest, item.budget, item.spent + item.expected)
      if (item.expected) expected = true
    }
    for (const row of rows) {
      if (row.key) include(row)
      row.members?.forEach(include)
    }
    return { largest, expected }
  }, [rows])

  // Share one scale across the period, regardless of filtering or collapsed groups.
  const ceiling = useBudgetCeiling(largest)

  function line(item: SpendingRow, closed = false) {
    const name = item.name
    return (
      <div key={item.id} className={s.row} data-selected={selected === item.id}>
        {item.group && !search && (
          <IconButton
            icon={ChevronRight}
            label={`${closed ? 'Expand' : 'Collapse'} ${name}`}
            aria-expanded={!closed}
            onClick={() => {
              const next = new Set(collapsed)
              if (closed) next.delete(item.id)
              else next.add(item.id)
              setCollapsed(next)
            }}
          />
        )}
        <button
          className={s.select}
          aria-pressed={selected === item.id}
          aria-haspopup={opensDrawer ? 'dialog' : undefined}
          onClick={() => show(item)}
        >
          {(!item.group || search) && (
            <span className={s.badge} aria-hidden>
              {item.members?.length ?? item.emoji}
            </span>
          )}
          <span className={s.identity}>
            <span className={s.name} title={name}>
              {name}
            </span>
            {item.members && !search && <span className={s.count}>{item.members.length}</span>}
          </span>
          {!!item.unassigned && (
            <span className={s.unassigned}>{money(item.unassigned)} unassigned</span>
          )}
        </button>
        {item.key ? (
          <BudgetControls item={item} ceiling={ceiling} {...controls} />
        ) : (
          <span className={s.amounts}>{money(item.spent)} spent</span>
        )}
      </div>
    )
  }

  const matches = (item: SpendingRow) => item.label.toLowerCase().includes(search)
  const visible = search ? rows.filter((r) => matches(r) || r.members?.some(matches)) : rows
  if (!visible.length) {
    return <p>{search ? 'No matching categories.' : 'No categories yet.'}</p>
  }
  return (
    <>
      <div className={s.legend} data-aggregate={controls.aggregate || undefined}>
        <span>Spent</span>
        {expected && <span className={s.expected}>Expected</span>}
        <span className={s.limit}>Budget</span>
      </div>
      <div className={s.list}>
        {visible.map((item) => {
          const closed = !search && collapsed.has(item.id)
          const showAll = !search || matches(item)
          return (
            <div
              className={s.branch}
              data-group={!!item.group || undefined}
              key={item.id}
              style={{ '--color': item.color } as CSSProperties}
            >
              {line(item, closed)}
              {item.members && (
                <div className={s.members} inert={closed}>
                  {item.members.map((member) =>
                    showAll || matches(member) ? line(member) : null,
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

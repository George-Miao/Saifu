import { useMemo, useState, type ReactNode } from 'react'
import {
  BanknoteArrowDown,
  BanknoteArrowUp,
  CalendarCheck,
  CalendarPlus,
  Repeat2,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react'
import { CategoryDialog } from '@/components/category/Dialog'
import { CategoryLink, type Tag } from '@/components/category/Link'
import { CategoryPicker } from '@/components/category/Picker'
import { IconButton } from '@/components/IconButton'
import { useNumbers } from '@/components/Numbers'
import { Payment } from '@/components/recurring/Payment'
import { Classification } from '@/components/transaction/Classification'
import { Editor, editorLabels } from '@/components/transaction/Editor'
import { transactionTag, TransactionRow } from '@/components/transaction/List'
import { Rules, type RuleDraft } from '@/components/transaction/Rules'
import type { BudgetSaved } from '@/hooks/useBudget'
import { Categories } from '@/pages/Categories'
import { Dashboard } from '@/pages/Dashboard'
import { Recurrings } from '@/pages/Recurrings'
import { Transactions } from '@/pages/Transactions'
import { category, categoryColor, type CategoryOrder } from '@/utils/categories'
import {
  frequencies,
  type Entry,
  type Ledger,
  type ManualKind,
  type TransactionOrder,
} from '@/utils/ledger'
import type { Tab } from '@/utils/routes'
import s from '@/styles/app.module.css'

export type MonthlyEntries = {
  ledger?: Ledger
  renderEntry: (entry: Entry) => ReactNode
  tag: (name: string) => Tag
}

type Mode = ManualKind | 'budget'
const actionIcons = {
  budget: Wallet,
  income: BanknoteArrowDown,
  expense: BanknoteArrowUp,
  bill: CalendarPlus,
}
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

export function Monthly({
  ledger,
  period,
  tab,
  order,
  onOrderChange,
  categoryOrder,
  onCategoryOrderChange,
  budgetSaved,
  refresh,
}: {
  ledger?: Ledger
  period?: string
  tab: Exclude<Tab, 'Accounts'>
  order: TransactionOrder
  onOrderChange: (order: TransactionOrder) => void
  categoryOrder: CategoryOrder
  onCategoryOrderChange: (order: CategoryOrder) => void
  budgetSaved: BudgetSaved
  refresh: () => void
}) {
  const { money } = useNumbers()
  const [error, setError] = useState(false)
  const [editor, setEditor] = useState<Mode>()
  const [payment, setPayment] = useState<Entry>()
  const [classification, setClassification] = useState<Entry>()
  const [assigning, setAssigning] = useState<Entry>()
  const [rules, setRules] = useState<RuleDraft | 'list'>()
  const [schedules, setSchedules] = useState(false)
  const { month, today, totals } = ledger ?? {}
  const tags = useMemo(
    () =>
      new Map(
        totals?.categories.map(({ name }, i) => [
          name,
          {
            ...category(name, month?.catalog),
            color: categoryColor(i),
          },
        ]),
      ),
    [totals, month],
  )
  function tag(name: string) {
    return tags.get(name) ?? category(name, month?.catalog)
  }
  function closeEditor() {
    setEditor(undefined)
  }
  function savedEditor() {
    closeEditor()
    refresh()
  }
  function row(item: Entry) {
    if (item.kind !== 'bill') {
      return (
        <TransactionRow
          item={item}
          tag={transactionTag(item, tag)}
          open={setClassification}
          categorize={setAssigning}
          refresh={refresh}
          setError={setError}
        />
      )
    }
    const group = tag(item.category)
    return (
      <div key={item.id} className={s.row}>
        <CategoryLink tag={group} iconClass={s.badge} />
        <div className={s.name}>
          <b>{item.name}</b>
          <small>
            {group.name}
            {tab !== 'Categories' &&
              ` · Due ${shortDate.format(new Date(`${item.date}T12:00:00`))}`}
            {item.frequency && ` · ${frequencies[item.frequency]}`}
          </small>
          {today && item.date < today && <span className={s.attention}>Overdue</span>}
          {item.possiblePayment && (
            <span className={s.attention}>Possible payment in Transactions</span>
          )}
        </div>
        <b className={s.value}>{money(item.amount)}</b>
        <IconButton
          icon={CalendarCheck}
          label={`Manage payment: ${item.name}`}
          title="Manage payment"
          tone="accent"
          onClick={() => setPayment(item)}
        />
      </div>
    )
  }
  const dialogs = month && today && (
    <>
      {editor === 'budget' ? (
        <CategoryDialog month={month} close={closeEditor} saved={savedEditor} />
      ) : (
        editor && (
          <Editor
            mode={editor}
            month={month}
            today={today}
            close={closeEditor}
            saved={savedEditor}
          />
        )
      )}
      {payment && (
        <Payment
          bill={payment}
          today={today}
          close={() => setPayment(undefined)}
          saved={() => {
            setPayment(undefined)
            refresh()
          }}
        />
      )}
      {assigning && (
        <CategoryPicker
          entry={assigning}
          month={month}
          close={() => setAssigning(undefined)}
          refresh={refresh}
        />
      )}
      {classification && (
        <Classification
          entry={classification}
          month={month}
          createRule={(draft) => {
            setRules(draft)
            setClassification(undefined)
          }}
          close={() => setClassification(undefined)}
          saved={() => {
            setClassification(undefined)
            refresh()
          }}
        />
      )}
      {rules && (
        <Rules
          month={month}
          draft={rules === 'list' ? undefined : rules}
          saved={refresh}
          close={() => setRules(undefined)}
        />
      )}
      {error && <p role="alert">Could not save this change. Refresh and try again.</p>}
    </>
  )
  if (tab === 'Categories') {
    return (
      <>
        {dialogs}
        <Categories
          ledger={ledger}
          period={period}
          order={categoryOrder}
          onOrderChange={onCategoryOrderChange}
          refresh={refresh}
          budgetSaved={budgetSaved}
          renderEntry={row}
        />
      </>
    )
  }
  const entries = { ledger, renderEntry: row, tag }
  const modes: Mode[] = []
  if (tab === 'Recurrings') {
    if (month && !month.categories.length) modes.push('budget')
    modes.push('bill')
  } else {
    modes.push('income')
    if (!month || Object.keys(month.catalog).length) modes.push('expense')
    else if (tab === 'Transactions') modes.push('budget')
  }
  return (
    <>
      {dialogs}
      <div className={s.actions}>
        {tab === 'Recurrings' && (
          <IconButton
            label="Manage Recurrings"
            icon={Repeat2}
            disabled={!ledger}
            onClick={() => setSchedules(true)}
          />
        )}
        {tab === 'Transactions' && (
          <IconButton
            label="Transaction Name Rules"
            icon={SlidersHorizontal}
            disabled={!ledger}
            onClick={() => setRules('list')}
          />
        )}
        {modes.map((mode) => (
          <IconButton
            key={mode}
            label={mode === 'budget' ? 'Set budget' : editorLabels[mode]}
            icon={actionIcons[mode]}
            disabled={!ledger}
            onClick={() => setEditor(mode)}
          />
        ))}
      </div>
      {tab === 'Dashboard' ? (
        <Dashboard {...entries} edit={setEditor} />
      ) : tab === 'Transactions' ? (
        <Transactions {...entries} sort={{ value: order, onChange: onOrderChange }} />
      ) : (
        <Recurrings
          {...entries}
          managing={schedules}
          close={() => setSchedules(false)}
          saved={refresh}
          open={setClassification}
        />
      )}
    </>
  )
}

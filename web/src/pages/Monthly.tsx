import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Toast } from '@base-ui/react/toast'
import {
  BanknoteArrowDown,
  BanknoteArrowUp,
  CalendarPlus,
  Repeat2,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react'
import { CategoryDialog } from '@/components/category/Dialog'
import type { Tag } from '@/components/category/Link'
import { CategoryPicker } from '@/components/category/Picker'
import { IconButton } from '@/components/IconButton'
import { Payment } from '@/components/recurring/Payment'
import { BillEditor, Schedules } from '@/components/recurring/Schedules'
import { Classification } from '@/components/transaction/Classification'
import { Editor, editorLabels } from '@/components/transaction/Editor'
import { transactionTag, TransactionRow } from '@/components/transaction/List'
import { RuleOffer } from '@/components/transaction/RuleOffer'
import { Rules, type RuleDraft } from '@/components/transaction/Rules'
import type { BudgetSaved } from '@/hooks/useBudget'
import { useSchedules } from '@/hooks/useSchedules'
import { Categories } from '@/pages/Categories'
import { Dashboard } from '@/pages/Dashboard'
import { BillRow, Recurrings } from '@/pages/Recurrings'
import { Transactions } from '@/pages/Transactions'
import { category, categoryColor, type CategoryOrder } from '@/utils/categories'
import type { Entry, Ledger, ManualKind, TransactionOrder } from '@/utils/ledger'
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
  const [error, setError] = useState(false)
  const [editor, setEditor] = useState<Mode>()
  const [payment, setPayment] = useState<Entry>()
  const [classification, setClassification] = useState<Entry>()
  const [assigning, setAssigning] = useState<Entry>()
  const [rules, setRules] = useState<RuleDraft | 'list'>()
  const [offers] = useState(() => Toast.createToastManager<{ category: string }>())
  const [schedule, setSchedule] = useState<'list' | { id: string }>()
  const { month, today, totals } = ledger ?? {}
  const editing = !!(editor || payment || classification || assigning || rules || schedule)
  useEffect(() => {
    if (editing) offers.close()
  }, [editing, offers])
  const schedules = useSchedules(tab === 'Recurrings' || schedule || editor === 'bill' ? month : undefined, refresh)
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
  function savedTransaction(entry: Entry, key?: string, kind: string = entry.kind) {
    setAssigning(undefined)
    setClassification(undefined)
    refresh()
    // Matched payments change the bill's allocation, not the bank transaction.
    if (
      key === undefined ||
      key === entry.category ||
      (kind !== 'expense' && kind !== 'refund') ||
      entry.dueDate ||
      entry.bank?.matched ||
      entry.bank?.choice
    )
      return

    const merchant = entry.name
    offers.add({
      id: 'rule',
      title: merchant,
      data: { category: key },
      actionProps: {
        title: `Open the rule editor for transactions named ${merchant}`,
        onClick: () => {
          offers.close()
          setRules({ merchant, exact: true, category: key, kind, credit: entry.bank?.credit })
        },
      },
    })
  }
  function row(item: Entry) {
    if (item.kind !== 'bill' && !(tab === 'Recurrings' && item.dueDate)) {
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
    return (
      <BillRow
        key={item.id}
        item={item}
        group={tag(item.category)}
        today={today}
        dated={tab === 'Categories'}
        showYear={!!month?.range}
        openRule={setSchedule}
        pay={setPayment}
        viewMatch={setClassification}
      />
    )
  }
  const dialogs = ledger && month && today && (
    <>
      <Toast.Provider toastManager={offers} timeout={12000}>
        <RuleOffer catalog={month.catalog} />
      </Toast.Provider>
      {editor === 'budget' ? (
        <CategoryDialog month={month} close={closeEditor} saved={savedEditor} deleted={savedEditor} />
      ) : editor === 'bill' ? (
        <BillEditor ledger={ledger} state={schedules} close={closeEditor} />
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
      {schedule === 'list' ? (
        <Schedules state={schedules} ledger={ledger} close={() => setSchedule(undefined)} />
      ) : (
        schedule && (
          <BillEditor id={schedule.id} ledger={ledger} state={schedules} close={() => setSchedule(undefined)} />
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
          saved={(key) => savedTransaction(assigning, key)}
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
          saved={(key, kind) => savedTransaction(classification, key, kind)}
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
  const rulesButton = (tab === 'Categories' || tab === 'Transactions') && (
    <IconButton
      label="Rules"
      icon={SlidersHorizontal}
      aria-haspopup="dialog"
      disabled={!ledger}
      onClick={() => setRules('list')}
    />
  )
  if (tab === 'Categories') {
    return (
      <>
        {dialogs}
        <Categories
          rulesButton={rulesButton}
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
            onClick={() => setSchedule('list')}
          />
        )}
        {rulesButton}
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
        <Recurrings {...entries} schedules={schedules} />
      )}
    </>
  )
}

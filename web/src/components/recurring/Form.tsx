import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { CategoryFields, readEmoji } from '@/components/category/Fields'
import { Dropdown } from '@/components/Dropdown'
import { AmountInput } from '@/components/Numbers'
import { useMatching, type ScheduleDraft } from '@/components/recurring/Matching'
import { Matches, useMatches } from '@/components/transaction/Matches'
import type { Schedule, ScheduleEdit } from '@/hooks/useSchedules'
import { entryDates } from '@/utils/entryDates'
import { frequencies, type Ledger } from '@/utils/ledger'
import { cents, dollars } from '@/utils/money'
import dialog from '@/styles/forms.module.css'
import s from '@/components/recurring/Schedules.module.css'

const repeating = Object.entries(frequencies).map(([value, label]) => ({ value, label }))
const timing = [{ value: '', label: 'One time' }, ...repeating]
const validName = /^[^\p{Cc}]{1,100}$/u

function isFrequency(value: string): value is ScheduleDraft['frequency'] {
  return Object.hasOwn(frequencies, value)
}

type OneTime = {
  kind: 'bill'
  name: string
  category: string
  amount: number
  date: string
  emoji?: string
  createCategory?: boolean
}
export type Bill = OneTime | ScheduleEdit

type Props = {
  ledger: Ledger
  initial?: ScheduleDraft | Schedule
  matchDays?: number
  saving: boolean
  feedback: ReactNode
  save: (bill: Bill) => void
  cancel: () => void
}

export function BillForm({ ledger, initial, matchDays, saving, feedback, save, cancel }: Props) {
  const { month, today } = ledger
  const editing = initial && 'id' in initial ? initial : undefined
  const archived = editing?.status === 'archived'
  const [name, setName] = useState(initial?.name ?? '')
  const [amount, setAmount] = useState(() => (initial ? dollars(initial.amount) : ''))
  const [frequency, setFrequency] = useState<ScheduleDraft['frequency'] | ''>(
    initial?.frequency ?? '',
  )
  const bounds = entryDates(month, today)
  const [date, setDate] = useState(initial?.start ?? bounds.date)
  const [category, setCategory] = useState(initial?.category ?? '')
  const [error, setError] = useState<{ field: string; message: string }>()
  const errorId = useId()
  const matching = useMatching(initial?.matching, matchDays)
  const price = cents(amount.trim())
  const label = name.trim()
  const validDate = date.length === 10 && date >= '0001-01-01'
  const draft =
    frequency && validName.test(label) && price && validDate && matching.value
      ? {
          name: label,
          amount: price,
          frequency,
          start: date,
          matching: matching.value,
          editing: editing?.id,
        }
      : undefined
  const matches = useMatches('/api/schedules/matches', draft)
  const names = Object.keys(month.catalog)
  if (initial?.category && !names.includes(initial.category)) names.push(initial.category)
  const budget = month.categories.find((c) => c.name === category)

  function field(name: string) {
    const invalid = error?.field === name
    return {
      name,
      required: true,
      'aria-invalid': invalid,
      'aria-describedby': invalid ? errorId : undefined,
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || archived) return
    const form = event.currentTarget
    function invalid(field: string, message: string) {
      setError({ field, message })
      const input = form.elements.namedItem(field)
      if (input instanceof HTMLElement) input.focus()
    }
    if (!validName.test(label)) return invalid('name', 'Enter a name between 1 and 100 characters.')
    if (!price) return invalid('amount', 'Enter a positive amount with at most two decimal places.')
    if (!validDate) return invalid('date', 'Choose a valid due date.')
    if (!frequency && (date < bounds.start || date > bounds.end))
      return invalid('date', `Choose a date from ${bounds.start} through ${bounds.end}.`)
    const selected = category || String(new FormData(form).get('newCategory') ?? '').trim()
    if (!validName.test(selected) && !(editing?.category === '' && !selected))
      return invalid('newCategory', 'Enter a category between 1 and 100 characters.')
    if (!category && selected && Object.hasOwn(month.catalog, selected))
      return invalid('newCategory', 'Select this category from the list.')
    const emoji = readEmoji(form)
    if (emoji === false) return
    const entry = { name: label, amount: price, category: selected, emoji }
    if (!frequency) {
      save({ ...entry, kind: 'bill', date, createCategory: !category || undefined })
      return
    }
    const rule = matching.value ?? matching.read(form)
    if (rule) save({ ...entry, start: date, frequency, matching: rule })
  }

  return (
    <form className={s.matching} noValidate onSubmit={submit} onChange={() => setError(undefined)}>
      <fieldset disabled={saving || archived}>
        <div className={s.summary}>
          <label>
            Name
            <input
              {...field('name')}
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            {frequency ? 'Expected amount ($)' : 'Amount ($)'}
            <AmountInput
              {...field('amount')}
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
        </div>
        <div className={s.pair}>
          <Dropdown
            label="Frequency"
            name="frequency"
            value={frequency}
            items={initial ? repeating : timing}
            onChange={(value) => {
              setFrequency(isFrequency(value) ? value : '')
              setError(undefined)
            }}
          />
          <label>
            {frequency ? 'First due date' : 'Due date'}
            <input
              {...field('date')}
              type="date"
              min={frequency ? '0001-01-01' : bounds.start}
              max={frequency ? '9999-12-31' : bounds.end}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
        </div>
        <CategoryFields
          names={names}
          catalog={month.catalog}
          selected={category}
          onSelect={(value) => {
            setCategory(value)
            setError(undefined)
          }}
          errorId={error?.field === 'newCategory' ? errorId : undefined}
        />
        {!budget?.limit && <div className={dialog.note}>No category budget</div>}
        {frequency && (
          <details className={s.disclosure}>
            <summary>
              <SlidersHorizontal size={18} aria-hidden />
              Matching rules
              <ChevronDown size={18} aria-hidden />
            </summary>
            {matching.fields()}
          </details>
        )}
        {frequency && <Matches {...matches} title="Included transactions" />}
        {error && (
          <p id={errorId} role="alert" className={dialog.error}>
            {error.message}
          </p>
        )}
        {feedback}
        {archived ? (
          <span className={s.status}>Archived</span>
        ) : (
          <div className={s.formActions}>
            <button className={dialog.secondary} type="button" onClick={cancel}>
              Cancel
            </button>
            <button className={dialog.save} type="submit">
              {saving
                ? 'Saving...'
                : editing
                  ? 'Save changes'
                  : frequency
                    ? 'Confirm recurring payment'
                    : 'Add bill'}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  )
}

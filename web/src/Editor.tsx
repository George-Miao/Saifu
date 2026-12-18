import { useId, useState, type FormEvent } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { ChevronDown, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { api } from './api'
import { CategoryFields, categoryItems, readEmoji } from './CategoryFields'
import { Dropdown } from './Dropdown'
import { IconButton } from './IconButton'
import { frequencies, type ManualKind, type Month } from './ledger'
import { AmountInput } from './Numbers'
import s from './Editor.module.css'
import rules from './Schedules.module.css'

export type Matching = {
  days?: number
  amount?: 'exact' | 'range' | 'any'
  min?: number
  max?: number
  name?: 'exact' | 'partial' | 'any'
  pattern?: string
}

export type ScheduleDraft = {
  name: string
  amount: number
  category: string
  start: string
  frequency: keyof typeof frequencies
  matching?: Matching
}

type Props = {
  month: Month
  today: string
  mode: ManualKind
  suggestion?: ScheduleDraft
  matchDays?: number
  close: () => void
  saved: () => void
}

export const editorLabels = {
  expense: 'Add regular transaction',
  income: 'Add income transaction',
  bill: 'Add bill or recurring payment',
}

const repeating = Object.entries(frequencies).map(([value, label]) => ({ value, label }))
const timing = [{ value: '', label: 'One time' }, ...repeating]

const validName = /^[^\p{Cc}]{1,100}$/u

// Keep the decimal point out of the conversion so even large amounts retain every cent.
export function cents(value: string) {
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  const amount = Number(whole + fraction.padEnd(2, '0'))
  return Number.isSafeInteger(amount) ? amount : null
}

export function dollars(amount: number) {
  const digits = String(amount).padStart(3, '0')
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`
}

const amountModes = [
  { value: 'exact', label: 'Exact' },
  { value: 'range', label: 'Range' },
  { value: 'any', label: 'Any' },
]
const nameModes = [
  { value: 'exact', label: 'Exact' },
  { value: 'partial', label: 'Partial' },
  { value: 'any', label: 'Any' },
]

export function useMatching(initial?: Matching, matchDays?: number) {
  const [days, setDays] = useState(initial?.days?.toString() ?? '')
  const [amount, setAmount] = useState<string>(initial?.amount ?? 'exact')
  const [min, setMin] = useState(() => (initial?.min ? dollars(initial.min) : ''))
  const [max, setMax] = useState(() => (initial?.max ? dollars(initial.max) : ''))
  const [name, setName] = useState<string>(initial?.name ?? 'exact')
  const [pattern, setPattern] = useState(initial?.pattern ?? '')
  const [error, setError] = useState<{ field: string; message: string }>()
  const errorId = useId()

  function reset() {
    setDays('')
    setAmount('exact')
    setMin('')
    setMax('')
    setName('exact')
    setPattern('')
    setError(undefined)
  }

  function read(form: HTMLFormElement): Matching | undefined {
    function invalid(field: string, message: string) {
      setError({ field, message })
      const input = form.elements.namedItem(field)
      if (input instanceof HTMLElement) {
        const details = input.closest('details')
        if (details) details.open = true
        input.focus()
      }
      return undefined
    }

    const matching: Matching = {}
    const tolerance = days.trim()
    if (tolerance) {
      const value = Number(tolerance)
      if (!/^\d+$/.test(tolerance) || value > 31)
        return invalid('matchDays', 'Enter a whole number of days from 0 to 31.')
      matching.days = value
    }
    if (amount === 'range') {
      const low = cents(min.trim())
      const high = cents(max.trim())
      if (!low)
        return invalid(
          'matchMin',
          'Enter a minimum of $0.01 or more with up to two decimal places.',
        )
      if (!high)
        return invalid(
          'matchMax',
          'Enter a maximum of $0.01 or more with up to two decimal places.',
        )
      if (low > high) return invalid('matchMax', 'The maximum must be at least the minimum.')
      matching.amount = 'range'
      matching.min = low
      matching.max = high
    } else if (amount === 'any') matching.amount = 'any'
    if (name === 'partial' || name === 'any') matching.name = name
    const text = name === 'any' ? '' : pattern.trim()
    if (text) {
      if (!/^[^\p{Cc}]{1,256}$/u.test(text))
        return invalid('matchPattern', 'Use up to 256 printable characters for the name match.')
      matching.pattern = text
    }
    return matching
  }

  function input(name: string, value: string, change: (value: string) => void) {
    const invalid = error?.field === name
    return {
      name,
      value,
      autoComplete: 'off',
      'aria-invalid': invalid,
      'aria-describedby': invalid ? errorId : undefined,
      onChange: (event: FormEvent<HTMLInputElement>) => {
        change(event.currentTarget.value)
        setError(undefined)
      },
    }
  }

  const fields = () => (
    <div className={rules.fields}>
      <div className={rules.tolerance}>
        <label>
          Days before or after due date
          <input
            {...input('matchDays', days, setDays)}
            inputMode="numeric"
            placeholder={matchDays === undefined ? 'Use default' : `Default (${matchDays})`}
          />
        </label>
        <IconButton icon={RotateCcw} label="Reset matching rules" onClick={reset} />
      </div>
      <div className={rules.pair}>
        <Dropdown
          label="Amount match"
          value={amount}
          items={amountModes}
          onChange={(value) => {
            setAmount(value)
            setError(undefined)
          }}
        />
        <Dropdown
          label="Name match"
          value={name}
          items={nameModes}
          onChange={(value) => {
            setName(value)
            setError(undefined)
          }}
        />
      </div>
      {amount === 'range' && (
        <div className={rules.pair}>
          <label>
            Minimum ($)
            <AmountInput {...input('matchMin', min, setMin)} required />
          </label>
          <label>
            Maximum ($)
            <AmountInput {...input('matchMax', max, setMax)} required />
          </label>
        </div>
      )}
      {name !== 'any' && (
        <label>
          Name to match (optional)
          <input {...input('matchPattern', pattern, setPattern)} placeholder="Use bill name" />
        </label>
      )}
      {error && (
        <p id={errorId} role="alert" className={s.error}>
          {error.message}
        </p>
      )}
    </div>
  )
  return { fields, read }
}

export function Editor({ month, today, mode, suggestion, matchDays, close, saved }: Props) {
  const initial = suggestion?.category ?? ''
  const [category, setCategory] = useState(initial)
  const [frequency, setFrequency] = useState<string>(suggestion?.frequency ?? '')
  const matching = useMatching(suggestion?.matching, matchDays)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const errorId = useId()
  const bill = mode === 'bill'
  const billCategory = bill ? month.categories.find((c) => c.name === category.trim()) : undefined
  const start = `${month.month}-01`
  const last = new Date(`${start}T12:00:00`)
  last.setMonth(last.getMonth() + 1, 0)
  const end = `${month.month}-${last.getDate()}`
  const period = last.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  const day = Math.min(Number(today.slice(-2)), last.getDate())
  const title = suggestion ? 'Review recurring payment' : editorLabels[mode]

  function field(name: string) {
    const invalid = error?.field === name
    return {
      name,
      required: true,
      'aria-invalid': invalid,
      'aria-describedby': invalid ? errorId : undefined,
    }
  }

  function chooseCategory(value: string) {
    setCategory(value)
    setError(null)
  }

  function categoryFields() {
    const names = Object.keys(month.catalog)
    if (initial && !names.includes(initial)) names.push(initial)
    return (
      <CategoryFields
        names={names}
        catalog={month.catalog}
        selected={category}
        onSelect={chooseCategory}
        errorId={error?.field === 'newCategory' ? errorId : undefined}
      />
    )
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = event.currentTarget
    const data = new FormData(form)
    const categoryName = category || String(data.get('newCategory') ?? '').trim()
    const name = String(data.get('name')).trim()
    const emoji = readEmoji(form)
    if (emoji === false) return
    const amount = cents(String(data.get('amount')).trim())
    const date = String(data.get('date'))

    function invalid(field: string, message: string) {
      setError({ field, message })
      const input = form.elements.namedItem(field)
      if (input instanceof HTMLElement) input.focus()
    }

    if (!validName.test(name)) return invalid('name', 'Enter a name between 1 and 100 characters.')
    if (bill && !validName.test(categoryName))
      return invalid('newCategory', 'Enter a category between 1 and 100 characters.')
    if (bill && !category && Object.hasOwn(month.catalog, categoryName)) {
      return invalid('newCategory', 'Select this category from the list.')
    }
    if (amount === null)
      return invalid('amount', 'Enter a dollar amount with at most two decimal places, like 24.50.')
    if (!amount) return invalid('amount', 'Enter an amount of at least $0.01.')
    if (frequency) {
      if (date.length !== 10 || date < '0001-01-01')
        return invalid('date', 'Choose a valid first due date.')
    } else if (date.length !== 10 || date < start || date > end) {
      return invalid('date', `Choose a date in ${period}.`)
    }
    if (mode === 'expense' && !category) return invalid('category', 'Choose a category.')

    const rule = frequency ? matching.read(form) : undefined
    if (frequency && !rule) return
    const entry = { name, amount, category: categoryName, emoji }
    const body = frequency
      ? {
          ...entry,
          start: date,
          frequency,
          matching: rule && Object.keys(rule).length ? rule : undefined,
        }
      : { ...entry, date, kind: mode, createCategory: bill && !category ? true : undefined }
    const url = frequency ? '/api/schedules' : '/api/entries'
    setError(null)
    setSaving(true)
    try {
      const response = await api(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) {
        setError({ message: 'Could not save. Check the details and try again.' })
        return
      }
    } catch {
      setError({
        message: `Could not confirm the save. Check ${bill ? 'Recurrings' : 'Transactions'} before trying again.`,
      })
      return
    } finally {
      setSaving(false)
    }
    saved()
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !saving) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={s.backdrop} />
        <Dialog.Popup className={s.popup}>
          <Dialog.Title className={s.title}>{title}</Dialog.Title>
          <form noValidate onSubmit={submit} onChange={() => setError(null)}>
            <fieldset disabled={saving}>
              <label>
                {bill ? 'Name' : 'Transaction name'}
                <input {...field('name')} autoComplete="off" defaultValue={suggestion?.name} />
              </label>
              <label>
                {mode === 'expense' ? 'Expense ($)' : 'Amount ($)'}
                <AmountInput
                  {...field('amount')}
                  autoComplete="off"
                  defaultValue={suggestion ? dollars(suggestion.amount) : ''}
                />
              </label>
              {bill && (
                <Dropdown
                  label="Frequency"
                  name="frequency"
                  value={frequency}
                  items={suggestion ? repeating : timing}
                  onChange={(value) => {
                    setFrequency(value)
                    setError(null)
                  }}
                />
              )}
              <label>
                {frequency ? 'First due date' : bill ? 'Due date' : 'Date'}
                <input
                  {...field('date')}
                  type="date"
                  min={frequency ? '0001-01-01' : start}
                  max={frequency ? '9999-12-31' : end}
                  defaultValue={
                    suggestion?.start ?? `${month.month}-${String(day).padStart(2, '0')}`
                  }
                />
              </label>
              {mode === 'expense' && (
                <Dropdown
                  {...field('category')}
                  label="Category"
                  placeholder="Choose a category"
                  value={category}
                  items={categoryItems(month.catalog)}
                  onChange={chooseCategory}
                />
              )}
              {bill && (
                <>
                  {categoryFields()}
                  {!billCategory?.limit && <div className={s.note}>No category budget</div>}
                </>
              )}
              {frequency && (
                <details className={rules.disclosure}>
                  <summary>
                    <SlidersHorizontal size={18} aria-hidden />
                    Matching rules
                    <ChevronDown size={18} aria-hidden />
                  </summary>
                  {matching.fields()}
                </details>
              )}
              {error && (
                <p id={errorId} role="alert" className={s.error}>
                  {error.message}
                </p>
              )}
              <button className={s.save} type="submit">
                {saving
                  ? 'Saving…'
                  : frequency
                    ? 'Confirm recurring payment'
                    : bill
                      ? 'Add bill'
                      : 'Save transaction'}
              </button>
            </fieldset>
          </form>
          <Dialog.Close className={s.close} disabled={saving} aria-label="Close" title="Close">
            <X size={18} />
          </Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

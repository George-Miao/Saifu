import { useId, useState, type FormEvent } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { CategoryFields, categoryItems, readEmoji } from '@/components/category/Fields'
import { Dropdown } from '@/components/Dropdown'
import { Modal, useModal } from '@/components/Modal'
import { AmountInput } from '@/components/Numbers'
import { useMatching, type ScheduleDraft } from '@/components/recurring/Matching'
import { api } from '@/utils/api'
import { frequencies, type ManualKind, type Month } from '@/utils/ledger'
import { cents, dollars } from '@/utils/money'
import s from '@/styles/forms.module.css'
import rules from '@/components/recurring/Schedules.module.css'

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

export function Editor({ month, today, mode, suggestion, matchDays, close, saved }: Props) {
  const modal = useModal(close)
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
    modal.dismiss(saved)
  }

  return (
    <Modal state={modal} busy={saving}>
      <Modal.Title className={s.title}>{title}</Modal.Title>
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
              defaultValue={suggestion?.start ?? `${month.month}-${String(day).padStart(2, '0')}`}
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
    </Modal>
  )
}

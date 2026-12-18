import { useId, useState, type FormEvent } from 'react'
import { categoryItems } from '@/components/category/Fields'
import { Dropdown } from '@/components/Dropdown'
import { Modal, useModal } from '@/components/Modal'
import { AmountInput } from '@/components/Numbers'
import { createEntry } from '@/utils/api'
import { entryDates } from '@/utils/entryDates'
import type { Month } from '@/utils/ledger'
import { cents } from '@/utils/money'
import s from '@/styles/forms.module.css'

type Props = {
  month: Month
  today: string
  mode: 'income' | 'expense'
  close: () => void
  saved: () => void
}

export const editorLabels = {
  expense: 'Add regular transaction',
  income: 'Add income transaction',
  bill: 'Add bill or recurring payment',
}

export function Editor({ month, today, mode, close, saved }: Props) {
  const modal = useModal(close)
  const [category, setCategory] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<{ field?: string; message: string }>()
  const errorId = useId()
  const bounds = entryDates(month, today)

  function field(name: string) {
    const invalid = error?.field === name
    return {
      name,
      required: true,
      'aria-invalid': invalid,
      'aria-describedby': invalid ? errorId : undefined,
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = event.currentTarget
    const data = new FormData(form)
    const name = String(data.get('name')).trim()
    const amount = cents(String(data.get('amount')).trim())
    const date = String(data.get('date'))

    function invalid(field: string, message: string) {
      setError({ field, message })
      const input = form.elements.namedItem(field)
      if (input instanceof HTMLElement) input.focus()
    }

    if (!/^[^\p{Cc}]{1,100}$/u.test(name))
      return invalid('name', 'Enter a name between 1 and 100 characters.')
    if (amount === null)
      return invalid('amount', 'Enter a dollar amount with at most two decimal places, like 24.50.')
    if (!amount) return invalid('amount', 'Enter an amount of at least $0.01.')
    if (date.length !== 10 || date < bounds.start || date > bounds.end) {
      if (month.range?.key === 'all') return invalid('date', 'Choose today or an earlier date.')
      if (month.range)
        return invalid('date', `Choose a date from ${bounds.start} through ${bounds.end}.`)
      const period = new Date(`${bounds.start}T12:00:00`).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      })
      return invalid('date', `Choose a date in ${period}.`)
    }
    if (mode === 'expense' && !category) return invalid('category', 'Choose a category.')
    setError(undefined)
    setSaving(true)
    const message = await createEntry({ name, amount, category, date, kind: mode })
    setSaving(false)
    if (message) setError({ message })
    else modal.dismiss(saved)
  }

  return (
    <Modal state={modal} busy={saving}>
      <Modal.Title className={s.title}>{editorLabels[mode]}</Modal.Title>
      <form noValidate onSubmit={submit} onChange={() => setError(undefined)}>
        <fieldset disabled={saving}>
          <label>
            Transaction name
            <input {...field('name')} autoComplete="off" />
          </label>
          <label>
            {mode === 'expense' ? 'Expense ($)' : 'Amount ($)'}
            <AmountInput {...field('amount')} autoComplete="off" />
          </label>
          <label>
            Date
            <input
              {...field('date')}
              type="date"
              min={bounds.start}
              max={bounds.end}
              defaultValue={bounds.date}
            />
          </label>
          {mode === 'expense' && (
            <Dropdown
              {...field('category')}
              label="Category"
              placeholder="Choose a category"
              value={category}
              items={categoryItems(month.catalog)}
              onChange={(value) => {
                setCategory(value)
                setError(undefined)
              }}
            />
          )}
          {error && (
            <p id={errorId} role="alert" className={s.error}>
              {error.message}
            </p>
          )}
          <button className={s.save} type="submit">
            {saving ? 'Saving…' : 'Save transaction'}
          </button>
        </fieldset>
      </form>
    </Modal>
  )
}

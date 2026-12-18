import { useId, useMemo, useState, type FormEvent } from 'react'
import { saveCategory } from '@/utils/api'
import { category, categoryNameError } from '@/utils/categories'
import { CategoryName, categoryItems, EmojiPicker, readEmoji } from '@/components/category/Fields'
import { Dropdown } from '@/components/Dropdown'
import { cents, dollars } from '@/utils/money'
import type { Month } from '@/utils/ledger'
import { Modal, useModal } from '@/components/Modal'
import { AmountInput } from '@/components/Numbers'
import s from '@/styles/forms.module.css'

export type CategoryDraft = 'budget' | { name: string; existing?: boolean }

type Props = {
  month: Month
  draft?: CategoryDraft
  pick?: (name: string) => void
  unavailable?: ReadonlyMap<string, string>
  close: () => void
  saved: (name: string, previous?: string) => void
}

export function CategoryDialog({ month, draft = 'budget', pick, unavailable, close, saved }: Props) {
  const modal = useModal(close)
  const choose = draft === 'budget'
  const [previous, setPrevious] = useState(!choose && draft.existing ? draft.name : '')
  const [name, setName] = useState(choose ? '' : draft.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const errorId = useId()
  const next = name.trim()
  const savedEmoji = previous ? month.catalog[previous] : undefined
  const choices = useMemo(
    () => (choose ? [{ value: '', label: 'New category' }, ...categoryItems(month.catalog)] : []),
    [choose, month.catalog],
  )
  const limit = useMemo(
    () => (previous ? month.categories.find((item) => item.name === previous)?.limit : undefined),
    [month.categories, previous],
  )

  function select(value: string) {
    if (pick) return modal.dismiss(() => pick(value))
    setPrevious(value)
    setName(value)
    setError(null)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    function invalid(field: string, message: string) {
      setError({ field, message })
      const input = form.elements.namedItem(field)
      if (input instanceof HTMLElement) input.focus()
    }
    const nameError = categoryNameError(next, month.catalog, previous)
    if (nameError) return invalid('name', nameError)
    const emoji = readEmoji(form)
    if (emoji === false) return
    const amount = String(new FormData(form).get('amount')).trim()
    const value = cents(amount || '0')
    if (value === null) return invalid('amount', 'Enter $0 or more with up to two decimal places.')
    const changed = value !== limit && (amount !== '' || limit !== undefined)

    setBusy(true)
    setError(null)
    const message = await saveCategory({
      name: next,
      previous: previous || undefined,
      emoji: emoji ?? savedEmoji,
      limit: changed ? value : undefined,
    })
    setBusy(false)
    if (message) setError({ message })
    else modal.dismiss(() => saved(next, previous || undefined))
  }

  return (
    <Modal state={modal} busy={busy}>
      <Modal.Title className={s.title}>
        {previous ? 'Edit category' : choose ? 'Set budget' : 'New category'}
      </Modal.Title>
      <form noValidate onSubmit={submit} onChange={() => setError(null)}>
        <fieldset disabled={busy}>
          {choices.length > 1 && (
            <Dropdown
              label="Category"
              items={choices}
              value={previous}
              onChange={select}
            />
          )}
          <CategoryName
            name="name"
            value={name}
            catalog={month.catalog}
            previous={previous}
            errorId={error?.field === 'name' ? errorId : undefined}
            action={pick ? 'Choose' : 'Edit'}
            unavailable={unavailable}
            onChange={setName}
            onSelect={select}
          />
          <EmojiPicker key={previous} current={savedEmoji ?? category(next).emoji} />
          <label>
            Budget ($)
            <AmountInput
              key={previous}
              name="amount"
              aria-invalid={error?.field === 'amount'}
              aria-describedby={error?.field === 'amount' ? errorId : undefined}
              autoComplete="off"
              placeholder="No budget"
              defaultValue={limit === undefined ? '' : dollars(limit)}
            />
          </label>
          {error && (
            <p id={errorId} role="alert" className={s.error}>
              {error.message}
            </p>
          )}
          <button type="submit" className={s.save}>
            {busy ? 'Saving...' : previous ? 'Save changes' : 'Add category'}
          </button>
        </fieldset>
      </form>
    </Modal>
  )
}

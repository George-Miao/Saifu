import { useId, useMemo, useState, type FormEvent } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import { saveCategory } from './api'
import { category, categoryNameError } from './categories'
import { categoryItems, EmojiPicker, readEmoji } from './CategoryFields'
import { Dropdown } from './Dropdown'
import { cents, dollars } from './Editor'
import type { Month } from './ledger'
import { AmountInput } from './Numbers'
import s from './Editor.module.css'

export type CategoryDraft = 'budget' | { name: string; existing?: boolean }

type Props = {
  month: Month
  draft?: CategoryDraft
  close: () => void
  saved: (name: string, previous?: string) => void
}

export function CategoryDialog({ month, draft = 'budget', close, saved }: Props) {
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

  function field(name: string) {
    const invalid = error?.field === name
    return { name, 'aria-invalid': invalid, 'aria-describedby': invalid ? errorId : undefined }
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
    else saved(next, previous || undefined)
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={s.backdrop} />
        <Dialog.Popup className={s.popup}>
          <Dialog.Title className={s.title}>
            {previous ? 'Edit category' : choose ? 'Set budget' : 'New category'}
          </Dialog.Title>
          <form noValidate onSubmit={submit} onChange={() => setError(null)}>
            <fieldset disabled={busy}>
              {choices.length > 1 && (
                <Dropdown
                  label="Category"
                  items={choices}
                  value={previous}
                  onChange={(value) => {
                    setPrevious(value)
                    setName(value)
                    setError(null)
                  }}
                />
              )}
              <label>
                Category name
                <input
                  {...field('name')}
                  autoComplete="off"
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <EmojiPicker key={previous} current={savedEmoji ?? category(next).emoji} />
              <label>
                Budget for all months ($)
                <AmountInput
                  key={previous}
                  {...field('amount')}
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
          <Dialog.Close className={s.close} aria-label="Close" title="Close" disabled={busy}>
            <X size={18} />
          </Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

import { useId, useMemo, useState, type FormEvent } from 'react'
import { ChevronRight } from 'lucide-react'
import { CategoryPicker } from '@/components/category/Picker'
import { api } from '@/utils/api'
import { category } from '@/utils/categories'
import { cents, dollars } from '@/utils/money'
import type { CategoryGroup, Month } from '@/utils/ledger'
import { Modal, useModal } from '@/components/Modal'
import { AmountInput, useNumbers } from '@/components/Numbers'
import editor from '@/styles/forms.module.css'
import s from '@/components/category/GroupDialog.module.css'

type Props = {
  month: Month
  group?: CategoryGroup
  refresh: () => void
  close: () => void
  saved: () => void
}

export function GroupDialog({ month, group, refresh, close, saved }: Props) {
  const modal = useModal(close)
  const { money } = useNumbers()
  const [name, setName] = useState(group?.name ?? '')
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(group?.categories))
  const [picking, setPicking] = useState(false)
  const [extra, setExtra] = useState(group?.unassigned ? dollars(group.unassigned) : '')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const errorId = useId()
  const pickerId = useId()
  const selectionId = useId()
  const { unavailable, limits } = useMemo(() => {
    const unavailable = new Map<string, string>()
    for (const other of month.groups ?? []) {
      if (other.id === group?.id) continue
      for (const key of other.categories) unavailable.set(key, `In ${other.name}`)
    }
    const limits = new Map(month.categories.map(({ name, limit }) => [name, limit]))
    return { unavailable, limits }
  }, [month, group?.id])
  const unassigned = cents(extra.trim() || '0')
  let subtotal = 0
  for (const key of selected) subtotal += limits.get(key) ?? 0

  function field(name: string, description?: string) {
    const invalid = error?.field === name
    return { name, 'aria-invalid': invalid, 'aria-describedby': invalid ? errorId : description }
  }

  async function send(init: RequestInit) {
    if (busy) return
    setBusy(true)
    setError(null)
    const url = '/api/category-groups' + (group ? `/${encodeURIComponent(group.id)}` : '')
    try {
      const response = await api(url, init)
      if (!response.ok) {
        const message =
          response.status === 404
            ? 'This group no longer exists. Refresh your categories.'
            : response.status === 422
              ? 'Check the group name and budgets. A category may already be grouped. Refresh and try again.'
              : 'Could not update your groups. Try again.'
        setError({ message })
        return
      }
    } catch {
      setError({ message: 'Could not confirm the change. Check your groups before trying again.' })
      return
    } finally {
      setBusy(false)
    }
    modal.dismiss(saved)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    function invalid(field: string, message: string) {
      setError({ field, message })
      const input = form.elements.namedItem(field)
      if (input instanceof HTMLElement) input.focus()
    }
    const next = name.trim()
    if (!/^[^\p{Cc}]{1,100}$/u.test(next))
      return invalid('name', 'Enter a group name between 1 and 100 characters.')
    if (month.groups?.some((other) => other.id !== group?.id && other.name === next))
      return invalid('name', 'A group with this name already exists.')
    if (!selected.size) return invalid('categories', 'Select at least one category.')
    if (unassigned === null)
      return invalid(
        'unassigned',
        'Enter a dollar amount with at most two decimal places, like 24.50.',
      )
    send({
      method: group ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: next,
        categories: [...selected],
        unassigned,
      }),
    })
  }

  const feedback = error && (
    <p id={errorId} role="alert" className={editor.error}>
      {error.message}
    </p>
  )
  return (
    <Modal state={modal} busy={busy}>
      <Modal.Title className={editor.title}>
        {group && confirming
          ? `Dissolve ${group.name}?`
          : group
            ? 'Edit group'
            : 'New group'}
      </Modal.Title>
      {group && confirming ? (
        <fieldset disabled={busy}>
          {feedback}
          <button
            autoFocus
            type="button"
            className={editor.secondary}
            onClick={() => {
              setError(null)
              setConfirming(false)
            }}
          >
            Cancel
          </button>
          <button type="button" className={s.confirm} onClick={() => send({ method: 'DELETE' })}>
            {busy ? 'Dissolving...' : 'Remove group and unassigned budget'}
          </button>
        </fieldset>
      ) : (
        <form noValidate onSubmit={submit} onChange={() => setError(null)}>
          <fieldset disabled={busy}>
            <label>
              Group name
              <input
                {...field('name')}
                required
                autoComplete="off"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label htmlFor={pickerId}>
              <span className={s.line}>
                Categories <small>{selected.size} selected</small>
              </span>
              <button
                {...field('categories', selected.size ? selectionId : undefined)}
                id={pickerId}
                type="button"
                className={s.members}
                aria-label="Choose categories"
                aria-haspopup="dialog"
                onClick={() => setPicking(true)}
              >
                <span className={s.selection} id={selectionId}>
                  {selected.size
                    ? Array.from(selected, (key) => (
                        <span key={key}>{category(key, month.catalog).label}</span>
                      ))
                    : 'Choose categories'}
                </span>
                <ChevronRight size={18} aria-hidden />
              </button>
            </label>
            <label className={s.extra}>
              Unassigned budget ($)
              <AmountInput
                {...field('unassigned')}
                autoComplete="off"
                value={extra}
                onChange={(event) => setExtra(event.target.value)}
              />
            </label>
            <div className={editor.match} aria-live="polite">
              <span className={s.line}>
                Category budgets <b>{money(subtotal)}</b>
              </span>
              <strong className={s.line}>
                Monthly group budget{' '}
                <b>{unassigned === null ? 'Invalid amount' : money(subtotal + unassigned)}</b>
              </strong>
            </div>
            {feedback}
            <button type="submit" className={editor.save}>
              {busy ? 'Saving...' : group ? 'Save changes' : 'Create group'}
            </button>
            {group && (
              <button
                type="button"
                className={s.dissolve}
                onClick={() => {
                  setError(null)
                  setConfirming(true)
                }}
              >
                Dissolve group
              </button>
            )}
          </fieldset>
        </form>
      )}
      {picking && (
        <CategoryPicker
          multiple
          month={month}
          refresh={refresh}
          selected={selected}
          unavailable={unavailable}
          detail={(key) => money(limits.get(key) ?? 0)}
          close={() => setPicking(false)}
          onSelect={(keys) => {
            setSelected(keys)
            setPicking(false)
            setError(null)
          }}
        />
      )}
    </Modal>
  )
}

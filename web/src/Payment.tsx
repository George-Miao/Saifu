import { useState, type FormEvent } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import { api, entryPath } from './api'
import type { Entry } from './ledger'
import { useNumbers } from './Numbers'
import s from './Editor.module.css'

export function Payment({
  bill,
  today,
  close,
  saved,
}: {
  bill: Entry
  today: string
  close: () => void
  saved: () => void
}) {
  const { money } = useNumbers()
  const [skipping, setSkipping] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const paidOn = new FormData(event.currentTarget).get('paidOn')
    setSaving(true)
    try {
      const response = await api(`${entryPath(bill)}/${skipping ? 'skip' : 'pay'}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(skipping ? {} : { paidOn }),
      })
      if (response.ok) saved()
      else
        setError(
          response.status === 404
            ? 'This bill is no longer unpaid. Refresh Recurrings.'
            : 'Check the bill and payment date and try again.',
        )
    } catch {
      setError('Unable to confirm this change. Check Recurrings before trying again.')
    } finally {
      setSaving(false)
    }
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
          <Dialog.Title className={s.title}>
            {skipping ? 'Skip this bill?' : 'Record payment'}
          </Dialog.Title>
          <form onSubmit={record}>
            <fieldset disabled={saving}>
              <div className={s.facts}>
                <b>{bill.name}</b>
                <strong>{money(bill.amount)}</strong>
                <time dateTime={bill.date}>Due {bill.date}</time>
                {bill.frequency && <span>Recurring</span>}
              </div>
              {bill.possiblePayment && !skipping && (
                <div className={s.match}>
                  A bank transaction might already cover this bill. Check Transactions before
                  recording a separate payment.
                </div>
              )}
              {!skipping && (
                <label>
                  Payment date
                  <input
                    type="date"
                    name="paidOn"
                    min="0001-01-01"
                    max={today}
                    required
                    defaultValue={today}
                  />
                </label>
              )}
              {error && (
                <p role="alert" className={s.error}>
                  {error}
                </p>
              )}
              <button type="submit" className={s.save}>
                {saving ? 'Saving...' : skipping ? 'Skip this payment only' : 'Record payment'}
              </button>
              <button
                type="button"
                className={s.secondary}
                onClick={() => {
                  setError('')
                  setSkipping(!skipping)
                }}
              >
                {skipping ? 'Go back' : 'Skip this bill'}
              </button>
            </fieldset>
          </form>
          <Dialog.Close className={s.close} aria-label="Close" title="Close" disabled={saving}>
            <X size={18} />
          </Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

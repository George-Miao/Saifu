import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Archive, Eye, Pause, Play, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { CategoryLink } from '@/components/category/Link'
import { Editor } from '@/components/transaction/Editor'
import { useMatching, type ScheduleDraft } from '@/components/recurring/Matching'
import { Modal, useModal } from '@/components/Modal'
import { Skeleton, SkeletonRows } from '@/components/Skeleton'
import { AmountInput, useNumbers } from '@/components/Numbers'
import type { Schedule, ScheduleEdit, ScheduleState } from '@/hooks/useSchedules'
import { category } from '@/utils/categories'
import { cents, dollars } from '@/utils/money'
import { frequencies, type Catalog, type Ledger } from '@/utils/ledger'
import app from '@/styles/app.module.css'
import dialog from '@/styles/forms.module.css'
import s from '@/components/recurring/Schedules.module.css'

const firstDue = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

function Details({ bill, catalog }: { bill: ScheduleDraft; catalog: Catalog }) {
  const { money } = useNumbers()
  return (
    <div className={s.row}>
      <strong>{bill.name}</strong>
      <b>{money(bill.amount)}</b>
      <div className={s.note}>
        {bill.category && <CategoryLink tag={category(bill.category, catalog)} />}
        <span>{frequencies[bill.frequency]}</span>
        <time dateTime={bill.start} title="First due date">
          From {firstDue.format(new Date(`${bill.start}T12:00:00`))}
        </time>
      </div>
    </div>
  )
}

function Retry({ error, reload }: { error: string; reload: () => void }) {
  return (
    <div className={s.feedback}>
      <p role="alert" className={dialog.error}>
        {error}
      </p>
      <IconButton icon={RefreshCw} label="Reload Recurrings" onClick={reload} />
    </div>
  )
}

function Feedback({ state }: { state: ScheduleState }) {
  if (state.failed) return <Retry error="Could not load recurrings." reload={state.refresh} />
  return state.list ? null : <SkeletonRows count={3} />
}

export function Suggestions({ ledger, state }: { ledger?: Ledger; state: ScheduleState }) {
  const [suggestion, setSuggestion] = useState<ScheduleDraft>()
  const { list, failed } = state
  return (
    <section className={`${app.card} ${s.suggestions}`} aria-busy={!failed && !list}>
      <div className={app.heading}>
        <h2>
          Suggested
          <span className={app.count}>{list ? list.suggestions.length : <Skeleton width="1ch" />}</span>
        </h2>
      </div>
      <Feedback state={state} />
      {ledger && list && (
        <ul>
          {list.suggestions.map((bill) => (
            <li key={`${bill.name}:${bill.amount}`}>
              <Details bill={bill} catalog={ledger.month.catalog} />
              <IconButton
                icon={Eye}
                label={`Review suggestion for ${bill.name}`}
                tone="accent"
                onClick={() => setSuggestion(bill)}
              />
            </li>
          ))}
        </ul>
      )}
      {ledger && suggestion && (
        <Editor
          mode="bill"
          month={ledger.month}
          today={ledger.today}
          suggestion={suggestion}
          matchDays={list?.matchDays}
          close={() => setSuggestion(undefined)}
          saved={() => {
            setSuggestion(undefined)
            state.refresh()
          }}
        />
      )}
    </section>
  )
}

function MatchingForm({
  bill,
  matchDays,
  saving,
  feedback,
  save,
  cancel,
}: {
  bill: Schedule
  matchDays: number
  saving: boolean
  feedback: ReactNode
  save: (rule: ScheduleEdit) => void
  cancel: () => void
}) {
  const [amount, setAmount] = useState(() => dollars(bill.amount))
  const [invalid, setInvalid] = useState(false)
  const amountError = useId()
  const matching = useMatching(bill.matching, matchDays)
  const archived = bill.status === 'archived'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || archived) return
    const expected = cents(amount.trim())
    if (!expected) {
      setInvalid(true)
      const field = event.currentTarget.elements.namedItem('amount')
      if (field instanceof HTMLInputElement) field.focus()
      return
    }
    const rule = matching.read(event.currentTarget)
    if (rule) save({ amount: expected, matching: rule })
  }

  return (
    <form className={s.matching} noValidate onSubmit={submit}>
      <fieldset disabled={saving || archived}>
        <div className={s.summary}>
          <div>
            <strong>{bill.name}</strong>
            <div className={s.note}>{frequencies[bill.frequency]}</div>
            <div className={s.note}>{archived ? 'Archived' : `First due ${bill.start}`}</div>
          </div>
          <label>
            Expected amount ($)
            <AmountInput
              name="amount"
              required
              autoComplete="off"
              value={amount}
              aria-invalid={invalid}
              aria-describedby={invalid ? amountError : undefined}
              onChange={(event) => {
                setAmount(event.currentTarget.value)
                setInvalid(false)
              }}
            />
          </label>
        </div>
        {invalid && (
          <p id={amountError} className={dialog.error} role="alert">
            Enter a positive amount with at most two decimal places.
          </p>
        )}
        {matching.fields()}
        {feedback}
        {!archived && (
          <div className={s.formActions}>
            <button className={dialog.secondary} type="button" onClick={cancel}>
              Cancel
            </button>
            <button className={dialog.save} type="submit">
              {saving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  )
}

type DialogProps = { state: ScheduleState; close: () => void }

export function MatchingDialog({ id, state, close }: DialogProps & { id: string }) {
  const modal = useModal(close)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const bill = state.list?.schedules.find((item) => item.id === id)

  function reload() {
    modal.dismiss(() => {
      close()
      state.refresh()
    })
  }

  async function save(rule: ScheduleEdit) {
    setSaving(true)
    setError(undefined)
    const message = await state.change(id, rule)
    setSaving(false)
    if (message) setError(message)
    else modal.dismiss()
  }

  return (
    <Modal state={modal} busy={saving} loading={!state.list && !state.failed}>
      <Modal.Title className={dialog.title}>Recurring rule</Modal.Title>
      {bill && state.list ? (
        <MatchingForm
          bill={bill}
          matchDays={state.list.matchDays}
          saving={saving}
          feedback={error && <Retry error={error} reload={reload} />}
          save={save}
          cancel={() => modal.dismiss()}
        />
      ) : state.list ? (
        <Retry error="This recurring payment is no longer available." reload={state.refresh} />
      ) : (
        <Feedback state={state} />
      )}
    </Modal>
  )
}

export function Schedules({ state, catalog, close }: DialogProps & { catalog: Catalog }) {
  const modal = useModal(close)
  const [editing, setEditing] = useState<string>()
  const [archiving, setArchiving] = useState<string>()
  const [pending, setPending] = useState<string>()
  const [failure, setFailure] = useState<{ id: string; message: string }>()
  const { list } = state
  const busy = !!pending

  async function change(id: string, action: 'pause' | 'resume' | 'archive') {
    if (busy) return
    setPending(id)
    setFailure(undefined)
    const message = await state.change(id, action)
    setPending(undefined)
    setArchiving(undefined)
    if (message) setFailure({ id, message })
  }

  return (
    <Modal
      state={modal}
      busy={busy}
      loading={!list && !state.failed}
      className={s.manager}
      width={500}
    >
      <Modal.Title className={dialog.title}>
        Manage Recurrings
        {list && (
          <span aria-hidden className={app.count}>
            {list.schedules.length}
          </span>
        )}
      </Modal.Title>
      <Feedback state={state} />
      {list && (
        <ul aria-label="Confirmed recurring payments">
          {!list.schedules.length && <li className={s.note}>No recurring payments yet.</li>}
          {list.schedules.map((bill) => {
            const active = bill.status === 'active'
            const saving = pending === bill.id
            return (
              <li key={bill.id}>
                <Details bill={bill} catalog={catalog} />
                {archiving === bill.id ? (
                  <div className={s.confirm}>
                    <span className={s.note}>Archived recurrings cannot be resumed.</span>
                    <button disabled={busy} onClick={() => setArchiving(undefined)}>
                      Cancel
                    </button>
                    <button
                      className={s.archive}
                      disabled={busy}
                      onClick={() => change(bill.id, 'archive')}
                    >
                      {saving ? 'Archiving...' : 'Confirm archive'}
                    </button>
                  </div>
                ) : (
                  <div className={s.actions}>
                    <span className={s.status} data-status={bill.status} aria-live="polite">
                      {bill.status}
                    </span>
                    {bill.status !== 'archived' && (
                      <>
                        <IconButton
                          icon={SlidersHorizontal}
                          label={`Edit recurring rule for ${bill.name}`}
                          aria-haspopup="dialog"
                          aria-disabled={busy}
                          onClick={() => {
                            if (busy) return
                            setArchiving(undefined)
                            setEditing(bill.id)
                          }}
                        />
                        <IconButton
                          icon={active ? Pause : Play}
                          label={`${active ? 'Pause' : 'Resume'} ${bill.name}`}
                          tone="accent"
                          aria-busy={saving}
                          aria-disabled={busy}
                          onClick={() => change(bill.id, active ? 'pause' : 'resume')}
                        />
                        <IconButton
                          icon={Archive}
                          label={`Archive ${bill.name}`}
                          tone="danger"
                          aria-disabled={busy}
                          onClick={() => !busy && setArchiving(bill.id)}
                        />
                      </>
                    )}
                  </div>
                )}
                {failure?.id === bill.id && (
                  <Retry
                    error={failure.message}
                    reload={() => {
                      setFailure(undefined)
                      state.refresh()
                    }}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {editing && <MatchingDialog id={editing} state={state} close={() => setEditing(undefined)} />}
    </Modal>
  )
}

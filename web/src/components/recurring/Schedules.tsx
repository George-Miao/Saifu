import { useId, useRef, useState } from 'react'
import { Archive, Eye, Pause, Play, RefreshCw, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { CategoryBadge, CategoryLink } from '@/components/category/Link'
import { editorLabels } from '@/components/transaction/Editor'
import { BillForm, type Bill } from '@/components/recurring/Form'
import type { ScheduleDraft } from '@/components/recurring/Matching'
import { Modal, useModal } from '@/components/Modal'
import { Skeleton, SkeletonRows } from '@/components/Skeleton'
import { useNumbers } from '@/components/Numbers'
import type { Schedule, ScheduleState } from '@/hooks/useSchedules'
import { api, createEntry } from '@/utils/api'
import { category } from '@/utils/categories'
import { frequencies, type Catalog, type Ledger } from '@/utils/ledger'
import app from '@/styles/app.module.css'
import dialog from '@/styles/forms.module.css'
import s from '@/components/recurring/Schedules.module.css'

const firstDue = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

type DetailsProps = { bill: ScheduleDraft; catalog: Catalog }

function Details({ bill, catalog, suggested }: DetailsProps & { suggested?: boolean }) {
  const { money } = useNumbers()
  const Tag = suggested ? CategoryBadge : CategoryLink
  return (
    <span className={s.row}>
      <strong>{bill.name}</strong>
      <b>{money(bill.amount)}</b>
      <span className={s.note}>
        {bill.category && <Tag tag={category(bill.category, catalog)} />}
        <span>{frequencies[bill.frequency]}</span>
        <time dateTime={bill.start} title="First due date">
          From {firstDue.format(new Date(`${bill.start}T12:00:00`))}
        </time>
      </span>
    </span>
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

function Suggestion({
  bill,
  catalog,
  open,
  dismissed,
}: DetailsProps & { open: () => void; dismissed: ScheduleState['dismissed'] }) {
  const detailsId = useId()
  const row = useRef<HTMLLIElement>(null)
  const [status, setStatus] = useState<'saving' | 'failed'>()
  const saving = status === 'saving'

  async function dismiss() {
    if (saving) return
    setStatus('saving')
    const saved = await api('/api/schedules/dismiss', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: bill.name, amount: bill.amount }),
    }).then(
      (response) => response.ok,
      () => false,
    )
    if (!saved) {
      setStatus('failed')
      return
    }
    const item = row.current
    if (!item) return
    if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      await item.animate(
        [{ height: `${item.offsetHeight}px` }, { height: '0px', opacity: 0 }],
        { duration: 200, easing: 'ease-out', fill: 'forwards' },
      ).finished
    }
    if (item.contains(document.activeElement)) {
      const neighbor = item.nextElementSibling ?? item.previousElementSibling
      const target = neighbor?.querySelector('button') ?? item.closest('section')?.querySelector('h2')
      target?.focus({ preventScroll: true })
    }
    dismissed(bill)
  }

  return (
    <li ref={row} aria-busy={saving}>
      <button
        className={s.suggestion}
        type="button"
        id={detailsId}
        title="Create recurring rule"
        aria-haspopup="dialog"
        disabled={saving}
        onClick={open}
      >
        <Details bill={bill} catalog={catalog} suggested />
      </button>
      <IconButton
        icon={X}
        label={`Dismiss suggestion for ${bill.name}`}
        aria-describedby={detailsId}
        title="Dismiss suggestion"
        aria-busy={saving}
        aria-disabled={saving}
        onClick={dismiss}
      />
      {status === 'failed' && (
        <p role="alert" className={`${s.feedback} ${dialog.error}`}>
          Could not dismiss {bill.name}. Try again.
        </p>
      )}
    </li>
  )
}

export function Suggestions({ ledger, state }: { ledger?: Ledger; state: ScheduleState }) {
  const [suggestion, setSuggestion] = useState<ScheduleDraft>()
  const { list, failed } = state
  return (
    <section className={`${app.card} ${s.suggestions}`} aria-busy={!failed && !list}>
      <div className={app.heading}>
        <h2 tabIndex={-1} aria-live="polite">
          Suggested
          <span className={app.count} key={list?.suggestions.length}>
            {list ? list.suggestions.length : <Skeleton width="1ch" />}
          </span>
        </h2>
      </div>
      <Feedback state={state} />
      {ledger && list && (
        <ul>
          {list.suggestions.map((bill) => (
            <Suggestion
              key={`${bill.name}:${bill.amount}`}
              bill={bill}
              catalog={ledger.month.catalog}
              open={() => setSuggestion(bill)}
              dismissed={state.dismissed}
            />
          ))}
        </ul>
      )}
      {ledger && suggestion && (
        <BillEditor
          ledger={ledger}
          state={state}
          suggestion={suggestion}
          close={() => setSuggestion(undefined)}
        />
      )}
    </section>
  )
}

function ConfirmDelete({
  bill,
  close,
  deleted,
}: {
  bill: Schedule
  close: () => void
  deleted: () => void
}) {
  const modal = useModal(close)
  const cancel = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setBusy(true)
    setError('')
    try {
      const response = await api(`/api/schedules/${encodeURIComponent(bill.id)}`, {
        method: 'DELETE',
      })
      if (!response.ok) {
        setError(
          response.status === 404
            ? 'This rule no longer exists. Refresh Recurrings.'
            : 'Could not delete this rule. Try again.',
        )
        return
      }
    } catch {
      setError('Could not confirm deletion. Check Recurrings before trying again.')
      return
    } finally {
      setBusy(false)
    }
    modal.dismiss()
    deleted()
  }

  return (
    <Modal state={modal} busy={busy} initialFocus={cancel}>
      <Modal.Title className={dialog.title}>Delete {bill.name}?</Modal.Title>
      <fieldset disabled={busy}>
        <Modal.Description className={`${dialog.note} ${dialog.consequence}`}>
          This removes all unpaid bills for this rule, including overdue ones. Recorded payments
          and bank transactions stay in your ledger.
        </Modal.Description>
        {error && (
          <p role="alert" className={dialog.error}>
            {error}
          </p>
        )}
        <div className={dialog.confirmActions}>
          <button
            type="button"
            ref={cancel}
            className={dialog.secondary}
            onClick={() => modal.dismiss()}
          >
            Cancel
          </button>
          <button type="button" className={dialog.danger} onClick={remove}>
            {busy ? 'Deleting...' : 'Delete rule'}
          </button>
        </div>
      </fieldset>
    </Modal>
  )
}

type DialogProps = { ledger: Ledger; state: ScheduleState; close: () => void }

export function BillEditor({
  id,
  ledger,
  suggestion,
  state,
  close,
}: DialogProps & { id?: string; suggestion?: ScheduleDraft }) {
  const modal = useModal(close)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const bill = id ? state.list?.schedules.find((item) => item.id === id) : undefined
  const title = id ? 'Recurring rule' : suggestion ? 'Review recurring payment' : editorLabels.bill

  function reload() {
    modal.dismiss(() => {
      close()
      state.refresh()
    })
  }

  async function save(rule: Bill) {
    setSaving(true)
    setError(undefined)
    const message =
      id && 'frequency' in rule ? await state.change(id, rule) : await createEntry(rule)
    setSaving(false)
    if (message) setError(message)
    else if (id) modal.dismiss()
    else reload()
  }

  return (
    <Modal state={modal} width={500} busy={saving} loading={!!id && !state.list && !state.failed}>
      <div className={dialog.actionTitle}>
        <Modal.Title className={dialog.title}>{title}</Modal.Title>
        {bill && (
          <IconButton
            icon={Trash2}
            label="Delete recurring rule"
            tone="danger"
            aria-haspopup="dialog"
            disabled={saving}
            onClick={() => setConfirming(true)}
          />
        )}
      </div>
      {!id || bill ? (
        <BillForm
          initial={bill ?? suggestion}
          ledger={ledger}
          matchDays={state.list?.matchDays}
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
      {confirming && bill && (
        <ConfirmDelete
          bill={bill}
          close={() => setConfirming(false)}
          deleted={() =>
            modal.dismiss(() => {
              close()
              state.deleted(bill.id)
            })
          }
        />
      )}
    </Modal>
  )
}

export function Schedules({ state, ledger, close }: DialogProps) {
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
                <Details bill={bill} catalog={ledger.month.catalog} />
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
                    <IconButton
                      icon={bill.status === 'archived' ? Eye : SlidersHorizontal}
                      label={`${bill.status === 'archived' ? 'View' : 'Edit'} recurring rule for ${bill.name}`}
                      aria-haspopup="dialog"
                      aria-disabled={busy}
                      onClick={() => {
                        if (busy) return
                        setArchiving(undefined)
                        setEditing(bill.id)
                      }}
                    />
                    {bill.status !== 'archived' && (
                      <>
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
      {editing && (
        <BillEditor id={editing} ledger={ledger} state={state} close={() => setEditing(undefined)} />
      )}
    </Modal>
  )
}

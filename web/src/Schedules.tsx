import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Archive, Eye, Pause, Play, RefreshCw, SlidersHorizontal, X } from 'lucide-react'
import { IconButton } from './IconButton'
import { api } from './api'
import { category } from './categories'
import { CategoryLink } from './CategoryLink'
import app from './App.module.css'
import { Editor, useMatching, type Matching, type ScheduleDraft } from './Editor'
import { frequencies, type Catalog, type Month } from './ledger'
import { useNumbers } from './Numbers'
import dialog from './Editor.module.css'
import s from './Schedules.module.css'

type Schedule = ScheduleDraft & { id: string; status: 'active' | 'paused' | 'archived' }
type ScheduleList = { schedules: Schedule[]; suggestions: ScheduleDraft[]; matchDays: number }

function Details({ bill, catalog }: { bill: ScheduleDraft; catalog: Catalog }) {
  const { money } = useNumbers()
  return (
    <>
      <div className={s.row}>
        <strong>{bill.name}</strong>
        <b>{money(bill.amount)}</b>
      </div>
      <div className={s.note}>
        {bill.category && <CategoryLink tag={category(bill.category, catalog)} />}
        <span>
          {frequencies[bill.frequency]} · First due {bill.start}
        </span>
      </div>
    </>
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
  save: (rule: Matching) => Promise<void>
  cancel: () => void
}) {
  const { money } = useNumbers()
  const matching = useMatching(bill.matching, matchDays)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const rule = matching.read(event.currentTarget)
    if (rule) save(rule)
  }

  return (
    <form noValidate onSubmit={submit}>
      <fieldset disabled={saving}>
        <div className={dialog.facts}>
          <b>{bill.name}</b>
          <strong>{money(bill.amount)}</strong>
          <span>{frequencies[bill.frequency]}</span>
          <span>First due {bill.start}</span>
        </div>
        {matching.fields()}
        {feedback}
        <button className={dialog.save} type="submit">
          {saving ? 'Saving...' : 'Save matching rules'}
        </button>
        <button className={dialog.secondary} type="button" onClick={cancel}>
          Cancel
        </button>
      </fieldset>
    </form>
  )
}

export function Schedules({
  month,
  today,
  managing,
  close,
  saved,
}: {
  month: Month
  today: string
  managing: boolean
  close: () => void
  saved: () => void
}) {
  const [list, setList] = useState<ScheduleList>()
  const [suggestion, setSuggestion] = useState<ScheduleDraft>()
  const [archiving, setArchiving] = useState<string>()
  const [editing, setEditing] = useState<Schedule>()
  const title = useRef<HTMLHeadingElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api('/api/schedules', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw Error(String(response.status))
        return response.json()
      })
      .then((data) => {
        if (!controller.signal.aborted) setList(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load recurrings.')
      })
    return () => controller.abort()
  }, [month])

  useEffect(() => {
    title.current?.focus()
  }, [editing])

  function cancelEditing() {
    setEditing(undefined)
    setError('')
  }

  function refresh() {
    setList(undefined)
    setError('')
    setArchiving(undefined)
    setEditing(undefined)
    setSuggestion(undefined)
    saved()
  }

  async function change(id: string, update: { action: 'pause' | 'resume' | 'archive' } | Matching) {
    if (saving) return
    setSaving(true)
    setError('')
    const suffix = 'action' in update ? '' : '/matching'
    try {
      const response = await api(`/api/schedules/${encodeURIComponent(id)}${suffix}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      })
      if (!response.ok) {
        setError('Could not update this recurring payment. Reload to check its status.')
        return
      }
    } catch {
      setError('Could not confirm the change. Reload before trying again.')
      return
    } finally {
      setSaving(false)
    }
    refresh()
  }

  const feedback = error ? (
    <div className={s.actions}>
      <p role="alert" className={dialog.error}>
        {error}
      </p>
      <IconButton icon={RefreshCw} label="Reload Recurrings" onClick={refresh} />
    </div>
  ) : !list ? (
    <div role="status" className={s.note}>
      Loading recurrings...
    </div>
  ) : null

  return (
    <>
      <section className={`${app.card} ${s.suggestions}`}>
        <div className={app.heading}>
          <h2>
            Suggested
            {list && <span className={app.count}>{list.suggestions.length}</span>}
          </h2>
        </div>
        {!managing && feedback}
        {list && (
          <ul>
            {list.suggestions.map((bill) => (
              <li key={`${bill.name}:${bill.amount}`}>
                <div>
                  <Details bill={bill} catalog={month.catalog} />
                </div>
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
      </section>
      {suggestion && (
        <Editor
          mode="bill"
          month={month}
          today={today}
          suggestion={suggestion}
          matchDays={list?.matchDays}
          close={() => setSuggestion(undefined)}
          saved={refresh}
        />
      )}
      {managing && (
        <Dialog.Root
          open
          onOpenChange={(open) => {
            if (!open && !saving) {
              if (editing) cancelEditing()
              else close()
            }
          }}
        >
          <Dialog.Portal>
            <Dialog.Backdrop className={dialog.backdrop} />
            <Dialog.Popup className={`${dialog.popup} ${s.manager}`}>
              <Dialog.Title className={dialog.title} ref={title} tabIndex={-1}>
                {editing ? 'Matching rules' : 'Manage Recurrings'}
              </Dialog.Title>
              {!editing && feedback}
              {list && editing && (
                <MatchingForm
                  bill={editing}
                  matchDays={list.matchDays}
                  saving={saving}
                  feedback={feedback}
                  save={(rule) => change(editing.id, rule)}
                  cancel={cancelEditing}
                />
              )}
              {list && !editing && !error && (
                <fieldset disabled={saving}>
                  <section>
                    <h3>
                      Confirmed <span className={app.count}>{list.schedules.length}</span>
                    </h3>
                    <ul>
                      {list.schedules.map((bill) => (
                        <li key={bill.id}>
                          <Details bill={bill} catalog={month.catalog} />
                          {archiving === bill.id ? (
                            <div className={`${s.actions} ${s.confirm}`}>
                              <span className={s.note}>Archived recurrings cannot be resumed.</span>
                              <button onClick={() => setArchiving(undefined)}>Cancel</button>
                              <button
                                className={s.archive}
                                onClick={() => change(bill.id, { action: 'archive' })}
                              >
                                Confirm archive
                              </button>
                            </div>
                          ) : (
                            <div className={s.actions}>
                              <span className={s.status} data-status={bill.status}>
                                {bill.status}
                              </span>
                              {bill.status !== 'archived' && (
                                <>
                                  <IconButton
                                    icon={SlidersHorizontal}
                                    label={`Edit matching rules for ${bill.name}`}
                                    onClick={() => {
                                      setArchiving(undefined)
                                      setEditing(bill)
                                    }}
                                  />
                                  <IconButton
                                    icon={bill.status === 'active' ? Pause : Play}
                                    label={`${bill.status === 'active' ? 'Pause' : 'Resume'} ${bill.name}`}
                                    tone="accent"
                                    onClick={() =>
                                      change(bill.id, {
                                        action: bill.status === 'active' ? 'pause' : 'resume',
                                      })
                                    }
                                  />
                                  <IconButton
                                    icon={Archive}
                                    label={`Archive ${bill.name}`}
                                    tone="danger"
                                    onClick={() => setArchiving(bill.id)}
                                  />
                                </>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                </fieldset>
              )}
              <Dialog.Close
                className={dialog.close}
                aria-label="Close"
                title="Close"
                disabled={saving}
              >
                <X size={18} />
              </Dialog.Close>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  )
}

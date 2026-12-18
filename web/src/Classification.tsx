import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Popover } from '@base-ui/react/popover'
import { ListFilterPlus, X } from 'lucide-react'
import { api, entryPath } from './api'
import { category } from './categories'
import { categoryItems } from './CategoryFields'
import { Dropdown } from './Dropdown'
import { IconButton } from './IconButton'
import type { RuleDraft } from './Rules'
import { bankTypes, transactionTypes, type Entry, type Month } from './ledger'
import { useNumbers } from './Numbers'
import s from './Editor.module.css'

function RuleSource({ name, onSelect }: { name: string; onSelect: (merchant: string) => void }) {
  const source = useRef<HTMLSpanElement>(null)
  const [selection, setSelection] = useState<{
    text: string
    anchor: Popover.Positioner.Props['anchor']
  }>()

  useEffect(() => {
    const element = source.current!
    function update() {
      const selected = window.getSelection()
      const range = selected?.rangeCount ? selected.getRangeAt(0) : undefined
      if (!range || range.collapsed || !element.contains(range.commonAncestorContainer)) {
        setSelection(undefined)
        return
      }
      const text = range.toString().trim()
      setSelection(
        text
          ? {
              text,
              anchor: {
                contextElement: element,
                getBoundingClientRect: () => range.getBoundingClientRect(),
              },
            }
          : undefined,
      )
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const selected = window.getSelection()
      if (selected && !selected.isCollapsed && element.contains(selected.anchorNode)) {
        event.stopPropagation()
        selected.removeAllRanges()
      }
    }
    document.addEventListener('selectionchange', update)
    document.addEventListener('keydown', dismiss, true)
    return () => {
      document.removeEventListener('selectionchange', update)
      document.removeEventListener('keydown', dismiss, true)
    }
  }, [])

  return (
    <>
      <span ref={source}>{name}</span>
      {selection && (
        <Popover.Root
          open
          onOpenChange={(open) => {
            if (!open) setSelection(undefined)
          }}
        >
          <Popover.Portal>
            <Popover.Positioner
              anchor={selection.anchor}
              side="bottom"
              sideOffset={8}
              className={s.selection}
            >
              <Popover.Popup initialFocus={false} finalFocus={false} aria-label="Selected name">
                <button
                  type="button"
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => onSelect(selection.text)}
                >
                  <ListFilterPlus size={16} aria-hidden />
                  Create partial rule
                </button>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
    </>
  )
}

export function Classification({
  entry,
  month,
  createRule,
  close,
  saved,
}: {
  entry: Entry
  month: Month
  createRule: (draft: RuleDraft) => void
  close: () => void
  saved: () => void
}) {
  const { hidden, money } = useNumbers()
  const [kind, setKind] = useState<string>(
    entry.kind === 'hold' || entry.kind === 'credit' ? '' : entry.kind,
  )
  const [selectedCategory, setSelectedCategory] = useState(entry.category)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const bank = entry.bank
  const match = bank?.matched
  const categorized = kind === 'expense' || kind === 'refund'
  const item = entryPath(entry)
  const canCreateRule = bank && !match && !bank.choice && !saving
  function rule(merchant: string, exact: boolean) {
    createRule({ merchant, exact, category: selectedCategory, kind, credit: bank?.credit })
  }
  const source = canCreateRule ? (
    <RuleSource name={entry.name} onSelect={(merchant) => rule(merchant, false)} />
  ) : (
    entry.name
  )
  async function save(url: string, body?: object) {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const result = await api(
        url,
        body
          ? {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            }
          : { method: 'DELETE' },
      )
      if (result.ok) saved()
      else setError('This change could not be saved. Refresh and check the transaction.')
    } catch {
      setError('Could not confirm the change. Refresh before trying again.')
    } finally {
      setSaving(false)
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (match) return
    const category = new FormData(event.currentTarget).get('category') ?? ''
    void save(item, { kind, category })
  }
  const facts = (
    <div className={s.facts}>
      <b>{bank?.account ?? (entry.dueDate ? 'Bill payment' : 'Manual entry')}</b>
      <strong>
        {!hidden && (bank?.credit || entry.kind === 'income' ? '+' : '-')}
        {money(entry.amount)}
      </strong>
      <time dateTime={entry.date}>{entry.date}</time>
      {bank?.byRule && <span>Name rule</span>}
      {bank?.nickname && <span className={s.original}>Bank name: {source}</span>}
      {!bank && (
        <span>
          {entry.category
            ? category(entry.category, month.catalog).label
            : transactionTypes[entry.kind]}
        </span>
      )}
      {!bank && entry.dueDate && <time dateTime={entry.dueDate}>Due {entry.dueDate}</time>}
    </div>
  )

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
          <div className={s.transactionTitle}>
            <Dialog.Title className={s.title}>{bank?.nickname ?? source}</Dialog.Title>
            {canCreateRule && (
              <IconButton
                icon={ListFilterPlus}
                label="Create exact name rule"
                onClick={() => rule(entry.name, true)}
              />
            )}
          </div>
          {!bank ? (
            facts
          ) : (
            <form onSubmit={submit}>
              <fieldset disabled={saving}>
                {facts}
                {entry.kind === 'hold' && (
                  <div className={s.match}>Possible duplicate · Excluded from totals</div>
                )}
                {bank.choice && !match ? (
                  <>
                    <div className={s.match}>
                      <b>Previous match unavailable · Both transactions excluded</b>
                    </div>
                    <button
                      type="button"
                      className={s.secondary}
                      onClick={() => save(`${item}/match`)}
                    >
                      Undo match
                    </button>
                  </>
                ) : match ? (
                  <>
                    <div className={s.match}>
                      <b>{match.account ? transactionTypes.transfer : 'Matched bill'}</b>
                      <span>
                        {match.name} ·{' '}
                        {match.account ? `${match.account} · ${match.date}` : `Due ${match.date}`}
                      </span>
                      {!match.account && (
                        <span>{category(entry.category, month.catalog).label}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className={s.secondary}
                      onClick={() => save(`${item}/match`)}
                    >
                      Undo match
                    </button>
                  </>
                ) : (
                  <>
                    {bank.candidates && (
                      <div className={s.match}>
                        <b>Possible matches</b>
                        {bank.candidates.map((other) => (
                          <button
                            key={other.id}
                            className={s.choice}
                            type="button"
                            onClick={() =>
                              save(`${item}/match`, { action: 'link', other: other.id })
                            }
                          >
                            {other.account
                              ? `${transactionTypes.transfer} · ${other.account}`
                              : `Bill · ${other.name}`}
                            <small>
                              {other.account
                                ? `${other.name} · ${other.date}`
                                : `Due ${other.date}`}
                            </small>
                          </button>
                        ))}
                        <button
                          type="button"
                          className={s.secondary}
                          onClick={() => save(`${item}/match`)}
                        >
                          Ignore matches
                        </button>
                      </div>
                    )}
                    {bank.ignored && (
                      <button
                        type="button"
                        className={s.secondary}
                        onClick={() => save(`${item}/match`, { action: 'automatic' })}
                      >
                        Allow automatic matching again
                      </button>
                    )}
                    <Dropdown
                      label="Transaction type"
                      name="kind"
                      required
                      placeholder="Choose transaction type"
                      items={bankTypes(bank.credit)}
                      value={kind}
                      onChange={setKind}
                    />
                    {categorized && (
                      <Dropdown
                        label="Category"
                        name="category"
                        value={selectedCategory}
                        onChange={setSelectedCategory}
                        items={categoryItems(month.catalog, ['', ...Object.keys(month.catalog)])}
                      />
                    )}
                    <button className={s.save} type="submit">
                      Save transaction
                    </button>
                  </>
                )}
                {error && (
                  <p role="alert" className={s.error}>
                    {error}
                  </p>
                )}
              </fieldset>
            </form>
          )}
          <Dialog.Close className={s.close} aria-label="Close" title="Close" disabled={saving}>
            <X size={18} />
          </Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { ArrowRight, Eye, Pencil, Plus, Trash2, X } from 'lucide-react'
import { IconButton } from './IconButton'
import { api } from './api'
import { category as describe } from './categories'
import { categoryItems } from './CategoryFields'
import { Dropdown } from './Dropdown'
import { bankTypes, transactionTypes, type Catalog, type Entry, type Month } from './ledger'
import { useNumbers } from './Numbers'
import editor from './Editor.module.css'
import s from './Rules.module.css'

export type RuleDraft = {
  merchant: string
  exact: boolean
  kind: string
  credit?: boolean
  category?: string
}
type Rule = {
  id: string
  merchant: string
  exact: boolean
  kind: Entry['kind']
  category?: string
  nickname?: string
}
type Listing = { rules: Rule[]; categories: string[] }
type Preview = {
  token: string
  transactions: { name: string; date: string; amount: number; reviewed: boolean }[]
  more: boolean
}
type Page =
  | { kind: 'list' }
  | { kind: 'create'; draft?: RuleDraft }
  | { kind: 'edit'; rule: Rule }
  | { kind: 'delete'; rule: Rule }
  | { kind: 'history'; rule: Rule; preview: Preview }

const root = '/api/banks/rules'
const titles = {
  list: 'Transaction Name Rules',
  create: 'New name rule',
  edit: 'Edit name rule',
  delete: 'Delete this rule?',
  history: 'Preview history',
}

function target(rule: Rule, catalog: Catalog) {
  const type = transactionTypes[rule.kind]
  return rule.category ? `${type} · ${describe(rule.category, catalog).label}` : type
}

function Summary({ rule, catalog }: { rule: Rule; catalog: Catalog }) {
  return (
    <div className={s.summary}>
      <span>{rule.exact ? 'Exact Match' : 'Partial Match'}</span>
      <strong>{rule.merchant}</strong>
      <div>
        <ArrowRight aria-hidden size={15} />
        {rule.nickname && `${rule.nickname} · `}
        {target(rule, catalog)}
      </div>
    </div>
  )
}

const matchTypes = [
  { value: 'exact', label: 'Exact Match' },
  { value: 'contains', label: 'Partial Match' },
]

function RuleFields({
  draft,
  categories,
  catalog,
  clearError,
}: {
  draft?: RuleDraft
  categories: string[]
  catalog: Catalog
  clearError: () => void
}) {
  const [kind, setKind] = useState(draft?.kind ?? 'expense')
  const [category, setCategory] = useState(draft?.category ?? '')
  const [creating, setCreating] = useState(false)
  return (
    <>
      <div className={s.match}>
        <label>
          Transaction name
          <input
            name="merchant"
            autoComplete="off"
            required
            pattern=".*\S.*"
            defaultValue={draft?.merchant.trim()}
          />
        </label>
        <Dropdown
          label="Match type"
          name="match"
          defaultValue={draft?.exact === false ? 'contains' : 'exact'}
          items={matchTypes}
          onChange={clearError}
        />
      </div>
      <Dropdown
        label="Transaction type"
        name="kind"
        items={bankTypes(draft?.credit)}
        placeholder="Choose transaction type"
        required
        value={kind}
        onChange={(value) => {
          setKind(value)
          clearError()
        }}
      />
      {(kind === 'expense' || kind === 'refund') && (
        <div className={s.category}>
          {creating ? (
            <label>
              Category name
              <input name="newCategory" required autoComplete="off" autoFocus />
            </label>
          ) : (
            <Dropdown
              label="Category"
              name="category"
              items={categoryItems(catalog, ['', ...categories])}
              value={category}
              onChange={(value) => {
                setCategory(value)
                clearError()
              }}
            />
          )}
          <IconButton
            label={creating ? 'Choose existing category' : 'New category'}
            icon={creating ? X : Plus}
            onClick={() => {
              setCreating(!creating)
              clearError()
            }}
          />
        </div>
      )}
    </>
  )
}

function Matches({ transactions, more }: Preview) {
  const { hidden, money } = useNumbers()
  if (!transactions.length)
    return <p className={s.note}>No eligible transactions match this rule.</p>
  return (
    <>
      {more && (
        <p className={s.note}>
          Showing the newest {transactions.length} matches. Apply these, then preview again for
          more.
        </p>
      )}
      <ul className={s.transactions} aria-label="Matching transactions" tabIndex={0}>
        {transactions.map((item, i) => (
          <li key={i}>
            <div>
              {item.name}
              <small>
                {item.date}
                {item.reviewed && ' · Reviewed'}
              </small>
            </div>
            <strong data-incoming={item.amount > 0}>
              {!hidden && item.amount > 0 && '+'}
              {money(item.amount)}
            </strong>
          </li>
        ))}
      </ul>
    </>
  )
}

export function Rules({
  month,
  draft,
  close,
  saved,
}: {
  month: Month
  draft?: RuleDraft
  close: () => void
  saved: () => void
}) {
  const [page, setPage] = useState<Page>(draft ? { kind: 'create', draft } : { kind: 'list' })
  const [listing, setListing] = useState<Listing>()
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const title = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const failed = () => {
      if (!signal.aborted) setError('Could not load transaction name rules.')
    }
    api(root, { signal })
      .then(async (response) => {
        if (!response.ok) return failed()
        const data: Listing = await response.json()
        if (!signal.aborted) setListing(data)
      })
      .catch(failed)
    return () => controller.abort()
  }, [revision])

  useEffect(() => {
    title.current?.focus()
  }, [page])

  function show(next: Page) {
    setPage(next)
    setError('')
    setNotice('')
  }

  function reload() {
    setListing(undefined)
    setError('')
    setRevision((n) => n + 1)
  }

  function changed(message: string) {
    show({ kind: 'list' })
    setNotice(message)
    reload()
    saved()
  }

  async function run(action: () => Promise<void>, failure: string) {
    if (busy) return
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await action()
    } catch {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const nickname = String(data.get('nickname')).trim()
    if (!/^[^\p{Cc}]{0,100}$/u.test(nickname))
      return setError('Use up to 100 printable characters for the nickname.')
    const id = page.kind === 'edit' ? page.rule.id : undefined
    const merchant = String(data.get('merchant')).trim()
    const kind = String(data.get('kind') ?? '')
    const category = String(data.get('category') ?? data.get('newCategory') ?? '').trim()
    if (!/^[^\p{Cc}]{1,256}$/u.test(merchant))
      return setError('Enter a transaction name between 1 and 256 characters.')
    if (!kind) return setError('Choose a transaction type.')
    if (data.has('newCategory') && !/^[^\p{Cc}]{1,100}$/u.test(category))
      return setError('Enter a category between 1 and 100 characters.')
    run(async () => {
      const response = await api(id ? `${root}/${id}` : root, {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchant,
          kind,
          category: category || undefined,
          nickname: nickname || undefined,
          exact: data.get('match') === 'exact',
        }),
      })
      if (response.ok) changed('Rule saved. Preview history to apply it to past transactions.')
      else if (response.status === 422) setError(await response.text())
      else setError('Could not save this rule. Try again.')
    }, 'Could not confirm the save. Check your rules before trying again.')
  }

  function remove(rule: Rule) {
    run(async () => {
      const response = await api(`${root}/${rule.id}`, { method: 'DELETE' })
      if (response.ok) changed('Rule deleted. Existing types and categories are unchanged.')
      else setError('Could not delete this rule. Reload your rules and try again.')
    }, 'Could not confirm the deletion. Check your rules before trying again.')
  }

  function preview(rule: Rule) {
    run(async () => {
      const response = await api(`${root}/${rule.id}/preview`)
      if (!response.ok)
        return setError('Could not preview this rule. Reload your rules and try again.')
      show({ kind: 'history', rule, preview: await response.json() })
    }, 'Could not load this preview. Try again.')
  }

  function apply(rule: Rule, preview: Preview) {
    run(async () => {
      const response = await api(`${root}/${rule.id}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: preview.token }),
      })
      if (!response.ok)
        return setError('Could not apply this rule. Preview history again before retrying.')
      const { applied }: { applied: number } = await response.json()
      const skipped = preview.transactions.length - applied
      changed(
        [
          `Classified ${applied} ${applied === 1 ? 'transaction' : 'transactions'} as ${target(rule, month.catalog)}.`,
          skipped ? `Skipped ${skipped} because details or rules changed.` : '',
          preview.more ? 'Preview again for more matches.' : '',
        ]
          .filter(Boolean)
          .join(' '),
      )
    }, 'Could not confirm the update. Preview history again before retrying.')
  }

  const back = (
    <button
      type="button"
      disabled={busy}
      className={s.secondary}
      onClick={() => show({ kind: 'list' })}
    >
      {page.kind === 'history' ? 'Back to rules' : 'Cancel'}
    </button>
  )
  const alert = error && (
    <p className={editor.error} role="alert">
      {error}
    </p>
  )

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={editor.backdrop} />
        <Dialog.Popup className={`${editor.popup} ${s.dialog}`} aria-busy={busy}>
          <Dialog.Title className={editor.title} ref={title} tabIndex={-1}>
            {titles[page.kind]}
          </Dialog.Title>
          {notice && (
            <p className={s.notice} role="status">
              {notice}
            </p>
          )}
          {!listing ? (
            error ? (
              <div className={s.stack}>
                {alert}
                <button className={s.secondary} onClick={reload}>
                  Try again
                </button>
              </div>
            ) : (
              <p role="status" className={s.note}>
                Loading rules...
              </p>
            )
          ) : page.kind === 'list' ? (
            <div className={s.stack}>
              <button
                className={`${editor.save} ${s.add}`}
                disabled={busy}
                onClick={() => show({ kind: 'create' })}
              >
                <Plus size={18} aria-hidden />
                New name rule
              </button>
              {error && (
                <div className={s.stack}>
                  {alert}
                  <button className={s.secondary} onClick={reload}>
                    Reload rules
                  </button>
                </div>
              )}
              {listing.rules.length ? (
                <>
                  <h3
                    className={s.heading}
                    title="First match for the transaction direction wins, ignoring case. Exact matches come first, then longer phrases."
                  >
                    Rules in priority order
                  </h3>
                  <ol className={s.rules}>
                    {listing.rules.map((rule, index) => {
                      const label = `${rule.merchant}, ${rule.exact ? 'exact match' : 'partial match'}, ${transactionTypes[rule.kind]}`
                      return (
                        <li key={rule.id}>
                          <span aria-hidden className={s.position}>
                            {index + 1}
                          </span>
                          <Summary rule={rule} catalog={month.catalog} />
                          <IconButton
                            icon={Pencil}
                            disabled={busy}
                            onClick={() => show({ kind: 'edit', rule })}
                            label={`Edit rule for ${label}`}
                            title="Edit name rule"
                          />
                          <IconButton
                            icon={Eye}
                            tone="accent"
                            disabled={busy}
                            onClick={() => preview(rule)}
                            label={`Preview history for ${label}`}
                          />
                          <IconButton
                            icon={Trash2}
                            tone="danger"
                            disabled={busy}
                            onClick={() => show({ kind: 'delete', rule })}
                            label={`Delete rule for ${label}`}
                          />
                        </li>
                      )
                    })}
                  </ol>
                </>
              ) : (
                <p className={s.note}>No transaction name rules yet.</p>
              )}
            </div>
          ) : page.kind === 'create' || page.kind === 'edit' ? (
            <form onSubmit={save} onChange={() => setError('')}>
              <fieldset disabled={busy}>
                <RuleFields
                  draft={page.kind === 'edit' ? page.rule : page.draft}
                  catalog={month.catalog}
                  categories={listing.categories}
                  clearError={() => setError('')}
                />
                <label>
                  Nickname (optional)
                  <input
                    type="text"
                    name="nickname"
                    autoComplete="off"
                    defaultValue={page.kind === 'edit' ? page.rule.nickname : undefined}
                  />
                </label>
                {alert}
                <div className={s.actions}>
                  {back}
                  <button className={editor.save} type="submit">
                    {page.kind === 'create' ? 'Create rule' : 'Save changes'}
                  </button>
                </div>
              </fieldset>
            </form>
          ) : (
            <div className={s.stack}>
              <div className={s.selected}>
                <Summary rule={page.rule} catalog={month.catalog} />
              </div>
              {page.kind === 'history' && <Matches {...page.preview} />}
              {alert}
              <div className={s.actions}>
                {back}
                {page.kind === 'delete' ? (
                  <button className={s.danger} disabled={busy} onClick={() => remove(page.rule)}>
                    Delete rule
                  </button>
                ) : error ? (
                  <button
                    className={editor.save}
                    disabled={busy}
                    onClick={() => preview(page.rule)}
                  >
                    Preview again
                  </button>
                ) : (
                  page.preview.transactions.length > 0 && (
                    <button
                      className={editor.save}
                      disabled={busy}
                      onClick={() => apply(page.rule, page.preview)}
                    >
                      Apply to {page.preview.transactions.length}{' '}
                      {page.preview.transactions.length === 1 ? 'transaction' : 'transactions'}
                    </button>
                  )
                )}
              </div>
            </div>
          )}
          <Dialog.Close className={editor.close} aria-label="Close" title="Close" disabled={busy}>
            <X size={18} />
          </Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Pencil, Plus, Trash2, X } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { api } from '@/utils/api'
import { category as describe } from '@/utils/categories'
import { categoryItems } from '@/components/category/Fields'
import { Dropdown } from '@/components/Dropdown'
import { bankTypes, transactionTypes, type Catalog, type Entry, type Month } from '@/utils/ledger'
import { Modal, useModal } from '@/components/Modal'
import { Matches, useMatches } from '@/components/transaction/Matches'
import { SkeletonRows } from '@/components/Skeleton'
import editor from '@/styles/forms.module.css'
import s from '@/components/transaction/Rules.module.css'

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
type Editing = { kind: 'create'; draft?: RuleDraft } | { kind: 'edit'; rule: Rule }
type Page = Editing | { kind: 'list' } | { kind: 'delete'; rule: Rule }

const root = '/api/banks/rules'
const validMerchant = /^[^\p{Cc}]{1,256}$/u
const titles = {
  list: 'Rules',
  create: 'New rule',
  edit: 'Edit rule',
  delete: 'Delete this rule?',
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

function RuleForm({
  page,
  categories,
  catalog,
  busy,
  clearError,
  save,
  alert,
  back,
}: {
  page: Editing
  categories: string[]
  catalog: Catalog
  busy: boolean
  clearError: () => void
  save: (event: FormEvent<HTMLFormElement>) => void
  alert: ReactNode
  back: ReactNode
}) {
  const draft: RuleDraft | undefined = page.kind === 'edit' ? page.rule : page.draft
  const [merchant, setMerchant] = useState(draft?.merchant.trim() ?? '')
  const [exact, setExact] = useState(draft?.exact ?? true)
  const [kind, setKind] = useState(draft?.kind ?? 'expense')
  const [category, setCategory] = useState(draft?.category ?? '')
  const [creating, setCreating] = useState(false)
  const name = merchant.trim()
  const matches = useMatches(
    '/api/banks/rules/matches',
    validMerchant.test(name) && kind
      ? { merchant: name, exact, kind, editing: page.kind === 'edit' ? page.rule.id : undefined }
      : undefined,
  )
  const waiting = matches.visible && !matches.transactions

  return (
    <form
      onChange={clearError}
      onSubmit={(event) => {
        if (waiting) event.preventDefault()
        else save(event)
      }}
    >
      <fieldset disabled={busy}>
        <div className={s.match}>
          <label>
            Transaction name
            <input
              name="merchant"
              autoComplete="off"
              required
              pattern=".*\S.*"
              value={merchant}
              onChange={(event) => setMerchant(event.target.value)}
            />
          </label>
          <Dropdown
            label="Match type"
            name="match"
            value={exact ? 'exact' : 'contains'}
            items={matchTypes}
            onChange={(value) => {
              setExact(value === 'exact')
              clearError()
            }}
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
        <label>
          Nickname (optional)
          <input
            name="nickname"
            autoComplete="off"
            defaultValue={page.kind === 'edit' ? page.rule.nickname : undefined}
          />
        </label>
        <Matches {...matches} />
        {alert}
        <div className={s.actions}>
          {back}
          <button className={editor.save} type="submit" disabled={waiting}>
            {page.kind === 'create' ? 'Create rule' : 'Save changes'}
          </button>
        </div>
      </fieldset>
    </form>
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
  const modal = useModal(close)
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
      if (!signal.aborted) setError('Could not load rules.')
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
    if (!validMerchant.test(merchant))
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
      if (response.ok) changed('Rule saved and applied to matching transactions.')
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

  const back = (
    <button
      type="button"
      disabled={busy}
      className={s.secondary}
      onClick={() => show({ kind: 'list' })}
    >
      Cancel
    </button>
  )
  const alert = error && (
    <p className={editor.error} role="alert">
      {error}
    </p>
  )

  return (
    <Modal state={modal} busy={busy} loading={!listing && !error} className={s.dialog} width={520}>
      <Modal.Title className={editor.title} ref={title} tabIndex={-1}>
        {titles[page.kind]}
      </Modal.Title>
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
          <SkeletonRows count={3} />
        )
      ) : page.kind === 'list' ? (
        <div className={s.stack}>
          <button
            className={`${editor.save} ${s.add}`}
            disabled={busy}
            onClick={() => show({ kind: 'create' })}
          >
            <Plus size={18} aria-hidden />
            New rule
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
                        title="Edit rule"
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
            <p className={s.note}>No rules yet.</p>
          )}
        </div>
      ) : page.kind === 'create' || page.kind === 'edit' ? (
        <RuleForm
          page={page}
          catalog={month.catalog}
          categories={listing.categories}
          busy={busy}
          clearError={() => setError('')}
          save={save}
          alert={alert}
          back={back}
        />
      ) : (
        <div className={s.stack}>
          <div className={s.selected}>
            <Summary rule={page.rule} catalog={month.catalog} />
          </div>
          {alert}
          <div className={s.actions}>
            {back}
            <button className={s.danger} disabled={busy} onClick={() => remove(page.rule)}>
              Delete rule
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

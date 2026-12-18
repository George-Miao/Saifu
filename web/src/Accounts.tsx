import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Collapsible } from '@base-ui/react/collapsible'
import { Dialog } from '@base-ui/react/dialog'
import {
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesCombined,
  Check,
  Copy,
  CreditCard,
  History,
  Landmark,
  Link2,
  Pencil,
  PiggyBank,
  Plus,
  RefreshCw,
  Square,
  SquareCheck,
  SquareMinus,
  TriangleAlert,
  Undo2,
  Unplug,
  Wallet,
  X,
} from 'lucide-react'
import { api } from './api'
import { Dropdown } from './Dropdown'
import { IconButton } from './IconButton'
import { useNumbers } from './Numbers'
import type { Session } from './Session'
import app from './App.module.css'
import editor from './Editor.module.css'
import s from './Accounts.module.css'

type Connection = {
  id: string
  provider: string
  active: boolean
  lastSync: number | null
  warning: string | null
  lastIssue: {
    at: number
    request: string
    status: number | null
    response: string
  } | null
  oldest: string | null
  backfilling: boolean
}

type Account = {
  id: string
  connection: string
  name: string
  institution: string
  balance: number
  balanceAt: number
  selected: boolean
  type: keyof typeof types | null
  typeSource: 'manual' | 'provider' | 'name' | null
  missing: boolean
  history: { at: number; balance: number }[]
  pending: { name: string; nickname?: string; amount: number }[]
}

type Banks = {
  enabled: boolean
  staleHours: number
  connections: Connection[]
  accounts: Account[]
}
const providers = [
  {
    id: 'simplefin',
    name: 'SimpleFIN',
    portal: 'SimpleFIN Bridge',
    url: 'https://bridge.simplefin.org/',
  },
]
type Provider = (typeof providers)[number]
type Edit =
  | { action: 'Connect'; provider: Provider }
  | { action: 'Reconnect'; connection: Connection; label: string; provider: Provider }
  | { action: 'Disconnect'; connection: Connection; label: string }
  | { action: 'Import history'; connection: Connection }
  | { action: 'Manage account'; connection: Connection; accounts: [Account] }
  | {
      action: 'Review accounts'
      connection: Connection
      accounts: Account[]
      missing: Account[]
      accepted: () => void
    }

type Change = (path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object) => void
const types = {
  checking: 'Checking',
  savings: 'Savings',
  credit: 'Credit card',
  loan: 'Loan',
  investment: 'Investment',
  other: 'Other',
}
const typeItems = Object.entries(types).map(([value, label]) => ({ value, label }))
const accountIcons = {
  checking: Landmark,
  savings: PiggyBank,
  credit: CreditCard,
  loan: Landmark,
  investment: ChartNoAxesCombined,
  other: Wallet,
}
const timestamp = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' })

async function bankError(response: Response, fallback: string) {
  if (!response.headers.get('content-type')?.startsWith('text/plain')) return fallback
  return (await response.text()).trim() || fallback
}

function ProviderLink({ provider }: { provider: Provider }) {
  return (
    <a
      className={s.bridge}
      href={provider.url}
      target="_blank"
      rel="noopener noreferrer"
      title={`Open ${provider.portal} in a new tab`}
    >
      {provider.portal}
      <ArrowUpRight size="1em" aria-hidden />
    </a>
  )
}

function AccountType({ account, previous }: { account: Account; previous?: Account }) {
  const [chosen, setChosen] = useState<string>()
  const hint = previous
    ? 'Using the saved type from the previous account.'
    : account.typeSource === 'provider'
      ? 'Suggested by your bank.'
      : account.typeSource === 'name'
        ? 'Suggested from the account name.'
        : null
  return (
    <div className={s.type}>
      <Dropdown
        label="Account type"
        name={`type:${account.id}`}
        aria-label={`Account type for ${account.name}`}
        aria-describedby={!chosen && hint ? `hint:${account.id}` : undefined}
        required
        placeholder="Choose a type"
        items={typeItems}
        value={chosen ?? previous?.type ?? account.type ?? ''}
        onChange={setChosen}
      />
      {!chosen && hint && (
        <span className={s.note} id={`hint:${account.id}`}>
          {hint}
        </span>
      )}
    </div>
  )
}

function BankDialog({
  edit,
  change,
  saving,
  error,
  close,
}: {
  edit: Edit
  change: Change
  saving: boolean
  error: string
  close: () => void
}) {
  const { money } = useNumbers()
  const { action } = edit
  const token = useRef<HTMLInputElement>(null)
  const [replacements, setReplacements] = useState<Record<string, string>>({})
  const path = 'connection' in edit ? `/${encodeURIComponent(edit.connection.id)}` : ''
  let fields
  const title =
    edit.action === 'Connect'
      ? `Connect ${edit.provider.name}`
      : 'label' in edit
        ? `${action} ${edit.label}`
        : action
  let submit: string = edit.action === 'Connect' ? title : action
  if (edit.action === 'Manage account') {
    const [account] = edit.accounts
    fields = (
      <>
        <div className={editor.match}>
          <b>{account.name}</b>
          <span>
            {account.institution} · Account ID: {account.id}
          </span>
        </div>
        <AccountType account={account} />
      </>
    )
    submit = 'Save changes'
  } else if (edit.action === 'Review accounts') {
    const added = edit.accounts.filter((account) => !account.selected)
    const removed = edit.accounts.filter((account) => account.selected)
    const used = new Set(Object.values(replacements))
    fields = (
      <>
        {added.map((account) => {
          const replacement = replacements[account.id] ?? ''
          return (
            <div key={account.id} className={s.review}>
              <div>
                <b>{account.name}</b>
                <div className={s.note}>
                  {account.institution} · {money(account.balance)}
                </div>
                {account.missing && <span className={s.stale}>Missing from latest sync</span>}
              </div>
              <AccountType
                account={account}
                previous={
                  replacement ? edit.missing.find((old) => old.id === replacement) : undefined
                }
              />
              {!account.missing && edit.missing.length > 0 && (
                <div className={s.replace}>
                  <Dropdown
                    label="Continue existing history (optional)"
                    aria-label={`Continue existing history for ${account.name}`}
                    value={replacement}
                    onChange={(value) => setReplacements({ ...replacements, [account.id]: value })}
                    items={[
                      { value: '', label: 'Start a separate account' },
                      ...edit.missing.map((old) => ({
                        value: old.id,
                        label: `${old.institution} · ${old.name} · ${money(old.balance)}`,
                        disabled: old.id !== replacement && used.has(old.id),
                      })),
                    ]}
                  />
                </div>
              )}
            </div>
          )
        })}
        {edit.missing.length > 0 && added.length > 0 && (
          <div className={s.note}>
            Only continue history if the bank gave the same account a new ID.
          </div>
        )}
        {removed.length > 0 && (
          <div className={s.excluded}>
            <b>Exclude from imports and net worth</b>
            {removed.map((account) => (
              <div key={account.id}>
                {account.name} · {account.institution} · {money(account.balance)}
              </div>
            ))}
          </div>
        )}
      </>
    )
    submit = removed.length
      ? 'Save selection'
      : `Import ${added.length} ${added.length === 1 ? 'account' : 'accounts'}`
  } else if (edit.action === 'Disconnect') {
    fields = (
      <div className={editor.facts}>
        <span>Sync</span>
        <b>Stopped</b>
        <span>Imported history</span>
        <b>Kept</b>
        <span>Net worth</span>
        <b>Last known balances</b>
      </div>
    )
  } else if (edit.action === 'Import history') {
    const { oldest } = edit.connection
    const end = oldest ? Date.parse(oldest) : Date.now()
    fields = (
      <label>
        Import from {oldest && `(before ${oldest})`}
        <input
          name="since"
          type="date"
          required
          max={new Date(end - 86400000).toISOString().slice(0, 10)}
        />
      </label>
    )
  } else if ('provider' in edit) {
    const { provider } = edit
    fields = (
      <>
        <label>
          {provider.name} setup token
          <input
            ref={token}
            name="token"
            type="password"
            autoComplete="one-time-code"
            required
            pattern=".*\S.*"
          />
        </label>
        <div className={s.note}>
          Get a one-time token from {action === 'Reconnect' && 'the same '}
          <ProviderLink provider={provider} /> account. Never enter your bank password here.
        </div>
      </>
    )
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = event.currentTarget
    const data = new FormData(form)
    if ('accounts' in edit) {
      const choices = Object.fromEntries(
        edit.accounts.map((account) => [
          account.id,
          {
            selected: edit.action === 'Review accounts' ? !account.selected : account.selected,
            type: data.get(`type:${account.id}`) ?? account.type,
            replace: replacements[account.id] || undefined,
          },
        ]),
      )
      change(`${path}/accounts`, 'PUT', choices)
    } else if (action === 'Disconnect') {
      change(path, 'DELETE')
    } else if (action === 'Import history') {
      change(`${path}/backfill`, 'POST', { since: data.get('since') })
    } else {
      form.reset()
      change(action === 'Reconnect' ? `${path}/reconnect` : '', 'POST', {
        token: String(data.get('token')).trim(),
      })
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
        <Dialog.Backdrop className={editor.backdrop} />
        <Dialog.Popup
          className={`${editor.popup} ${s.dialog}`}
          initialFocus={(type) => (type === 'touch' ? true : token.current)}
          data-review={action === 'Review accounts'}
        >
          <Dialog.Title className={editor.title}>{title}</Dialog.Title>
          <form onSubmit={save} autoComplete="off">
            <fieldset disabled={saving}>
              {fields}
              {error && (
                <p className={editor.error} role="alert">
                  {error}
                </p>
              )}
              <button className={editor.save} type="submit">
                {saving ? 'Saving…' : submit}
              </button>
            </fieldset>
          </form>
          <Dialog.Close className={editor.close} disabled={saving} aria-label="Close" title="Close">
            <X size={18} />
          </Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function BalanceHistory({ history }: { history: Account['history'] }) {
  const { money } = useNumbers()
  return history.map((point) => (
    <div className={app.heading} key={point.at}>
      <span>{timestamp.format(point.at * 1000)}</span>
      <b>{money(point.balance)}</b>
    </div>
  ))
}

const noChanges = new Set<string>()

function ConnectionCard({
  connection,
  label,
  changed,
  setChanged,
  accounts,
  staleBefore,
  staleHours,
  enabled,
  saving,
  change,
  open,
}: {
  connection: Connection
  label: string
  changed: Set<string>
  setChanged: (next: Set<string>) => void
  accounts: Account[]
  staleBefore: number
  staleHours: number
  enabled: boolean
  saving: boolean
  change: Change
  open: (edit: Edit) => void
}) {
  const { money } = useNumbers()
  const { id, active, lastSync, oldest, warning, lastIssue, backfilling } = connection
  const editable = enabled && active
  const selected = accounts.some((account) => account.selected)
  const locked = saving || changed.size > 0
  const picked = (account: Account) => account.selected !== changed.has(account.id)
  const count = accounts.reduce((n, account) => n + Number(picked(account)), 0)
  const all = count === accounts.length
  const mixed = count > 0 && !all

  function reset() {
    setChanged(noChanges)
  }

  function toggle(account: Account) {
    const next = new Set(changed)
    if (!next.delete(account.id)) next.add(account.id)
    setChanged(next)
  }

  function toggleAll() {
    const next = new Set<string>()
    for (const account of accounts) {
      if (account.selected === all) next.add(account.id)
    }
    setChanged(next)
  }

  function review() {
    open({
      action: 'Review accounts',
      connection,
      accounts: accounts.filter((a) => changed.has(a.id)),
      missing: accounts.filter((a) => a.missing && a.selected && picked(a)),
      accepted: reset,
    })
  }

  return (
    <section className={app.card}>
      <div className={s.top}>
        <div>
          <h2>{label} accounts</h2>
          <small>
            {lastSync === null
              ? 'Not synced yet'
              : `Last sync ${timestamp.format(lastSync * 1000)}`}
            {oldest && ` · History from ${oldest}`}
          </small>
        </div>
        {editable && (
          <div className={s.controls}>
            <IconButton
              icon={RefreshCw}
              label="Sync now"
              tone="accent"
              disabled={locked}
              onClick={() => change(`/${encodeURIComponent(id)}/sync`, 'POST', {})}
            />
            {selected && !backfilling && (
              <IconButton
                icon={History}
                label="Import history"
                disabled={locked}
                onClick={() => open({ action: 'Import history', connection })}
              />
            )}
          </div>
        )}
      </div>
      {!active && (
        <div className={s.warning}>
          <TriangleAlert size={17} /> Disconnected.{' '}
          {selected && 'Net worth includes last known balances.'}
        </div>
      )}
      {active && lastSync !== null && lastSync < staleBefore && (
        <div className={s.warning}>
          <TriangleAlert size={17} /> Last sync is over {staleHours}{' '}
          {staleHours === 1 ? 'hour' : 'hours'} old.
        </div>
      )}
      {warning && (
        <div className={s.warning} role="alert">
          <TriangleAlert size={17} />
          {warning}
        </div>
      )}
      {lastIssue && (
        <details className={s.issue}>
          <summary>Last sync issue · {timestamp.format(lastIssue.at * 1000)}</summary>
          <dl>
            <dt>Request</dt>
            <dd>
              <code>{lastIssue.request}</code>
            </dd>
            <dt>Response</dt>
            <dd>
              {lastIssue.status === null ? 'No HTTP response' : `HTTP ${lastIssue.status}`}
              {lastIssue.response !== warning && <div>{lastIssue.response}</div>}
            </dd>
          </dl>
        </details>
      )}
      {backfilling && (
        <p role="status">Importing earlier history. Transactions may be incomplete.</p>
      )}
      {!accounts.length && <p>No USD accounts found.</p>}
      {editable && accounts.length > 0 && (
        <div className={s.selection}>
          <IconButton
            icon={mixed ? SquareMinus : all ? SquareCheck : Square}
            label="Select all"
            title={all ? 'Deselect all' : 'Select all'}
            aria-pressed={mixed ? 'mixed' : all}
            tone={count > 0 ? 'accent' : undefined}
            onClick={toggleAll}
            disabled={saving}
          />
          <span aria-live="polite">
            {count} of {accounts.length} selected
          </span>
        </div>
      )}
      {accounts.map((account) => {
        const Icon = accountIcons[account.type ?? 'other']
        const { name, institution } = account
        const hasHistory = account.history.length > 0
        const isPicked = picked(account)
        return (
          <Collapsible.Root className={s.account} key={account.id} data-selected={isPicked}>
            <div className={s.row}>
              <span className={s.mark} aria-hidden>
                <Check strokeWidth={3.5} />
              </span>
              <label className={s.pick}>
                {editable && (
                  <input
                    type="checkbox"
                    aria-label={`Select ${name} at ${institution}`}
                    checked={isPicked}
                    disabled={saving}
                    onChange={() => toggle(account)}
                  />
                )}
                <span className={`${app.badge} ${s.icon}`}>
                  <Icon size={20} />
                </span>
                <span className={app.name}>
                  <b>{name}</b>
                  <small>
                    {institution && `${institution} · `}
                    {account.type
                      ? `${types[account.type]}${account.typeSource === 'manual' ? '' : ' (suggested)'}`
                      : 'Type needed'}
                    {!editable && !account.selected && ' · Not selected'}
                  </small>
                  {account.missing && <span className={s.stale}>Missing from latest sync</span>}
                </span>
                <span className={s.balance}>
                  <b>{money(account.balance)}</b>
                  <small>As of {timestamp.format(account.balanceAt * 1000)}</small>
                  {account.balanceAt < staleBefore && (
                    <span className={s.stale}>
                      Over {staleHours} {staleHours === 1 ? 'hour' : 'hours'} old
                    </span>
                  )}
                </span>
              </label>
              {hasHistory && (
                <Collapsible.Trigger
                  render={
                    <IconButton
                      icon={History}
                      label={`Balance history for ${name} at ${institution}`}
                      title="Balance history"
                    />
                  }
                />
              )}
              {editable && (
                <IconButton
                  icon={Pencil}
                  label={`Manage ${name} at ${institution}`}
                  title="Manage account"
                  disabled={saving}
                  onClick={() =>
                    open({ action: 'Manage account', connection, accounts: [account] })
                  }
                />
              )}
            </div>
            {hasHistory && (
              <Collapsible.Panel className={s.breakdown}>
                <BalanceHistory history={account.history} />
              </Collapsible.Panel>
            )}
            {account.pending.length > 0 && (
              <details className={s.breakdown}>
                <summary>{account.pending.length} pending · Not included in totals</summary>
                {account.pending.map((item, index) => (
                  <div className={app.heading} key={index}>
                    <span title={item.name}>{item.nickname ?? item.name}</span>
                    <b>{money(item.amount)}</b>
                  </div>
                ))}
              </details>
            )}
          </Collapsible.Root>
        )
      })}
      {editable && changed.size > 0 && (
        <div className={s.reviewActions}>
          <IconButton icon={Undo2} label="Discard changes" disabled={saving} onClick={reset} />
          <button className={s.reviewButton} disabled={saving} onClick={review}>
            Review ({changed.size}) <ArrowRight size={16} aria-hidden />
          </button>
        </div>
      )}
    </section>
  )
}

function Mcp({ path, access }: Session['mcp']) {
  const url = new URL(path, window.location.origin).href
  const field = useRef<HTMLTextAreaElement>(null)
  const [feedback, setFeedback] = useState<'copied' | 'manual'>()

  useEffect(() => {
    if (feedback !== 'copied') return
    const timer = window.setTimeout(() => setFeedback(undefined), 2000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setFeedback('copied')
    } catch {
      field.current?.focus()
      field.current?.select()
      setFeedback('manual')
    }
  }

  return (
    <section className={`${app.card} ${s.mcp}`} aria-labelledby="mcp-title">
      <div className={s.endpoint}>
        <h2 id="mcp-title">
          MCP
          <span className={app.count}>{access === 'disabled' ? 'Off' : 'Read & write'}</span>
          <span role="status" className={s.feedback}>
            {feedback === 'copied' && 'URL copied'}
            {feedback === 'manual' && 'URL selected. Copy it manually.'}
          </span>
        </h2>
        <div className={s.url}>
          <textarea
            ref={field}
            aria-label="MCP URL"
            rows={1}
            readOnly
            value={url}
            onFocus={(event) => event.currentTarget.select()}
          />
          <IconButton
            icon={feedback === 'copied' ? Check : Copy}
            label="Copy MCP URL"
            title={feedback === 'copied' ? 'Copied' : 'Copy MCP URL'}
            tone="accent"
            onClick={copy}
          />
        </div>
      </div>
      <ol>
        {access === 'disabled' && (
          <li>
            Set <code>SAIFU_MCP_PASSWORD</code> to a dedicated password of at least 15 characters
            and restart Saifu.
          </li>
        )}
        <li>
          Add the URL to a trusted MCP client using <strong>Streamable HTTP</strong>.
        </li>
        {access === 'oauth' ? (
          <li>
            Choose <strong>OAuth</strong> and sign in as the Saifu owner.
          </li>
        ) : (
          <li>
            Choose <strong>Basic Auth</strong> with username <code>saifu</code> and your MCP
            password.
          </li>
        )}
      </ol>
    </section>
  )
}

export function Accounts({ refresh, mcp }: { refresh: () => void; mcp: Session['mcp'] }) {
  const { money } = useNumbers()
  const [banks, setBanks] = useState<Banks>()
  const [revision, setRevision] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<Edit>()
  const [selections, setSelections] = useState(() => new Map<string, Set<string>>())

  useEffect(() => {
    const controller = new AbortController()
    const fallback = 'Could not load accounts.'
    setLoadError('')
    api('/api/banks', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          const message = await bankError(response, fallback)
          if (!controller.signal.aborted) setLoadError(message)
          return
        }
        const data: Banks = await response.json()
        if (!controller.signal.aborted) setBanks(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(fallback)
      })
      .finally(() => {
        if (!controller.signal.aborted) setSaving(false)
      })
    return () => controller.abort()
  }, [revision])

  function open(next?: Edit) {
    setEdit(next)
    setError('')
  }

  const change: Change = async (path, method, body) => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const response = await api(`/api/banks${path}`, {
        method,
        headers: body && { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (response.status === 204) {
        if (edit?.action === 'Review accounts') edit.accepted()
        setEdit(undefined)
        setRevision((n) => n + 1)
        refresh()
        return
      }
      setError(
        await bankError(response, 'Could not update accounts. Check the details and try again.'),
      )
      // A failed provider request can still update the connection's saved diagnostic.
      if (response.status === 502) setRevision((n) => n + 1)
    } catch {
      setError('Could not confirm the update. Reload accounts before trying again.')
    }
    setSaving(false)
  }

  if (loadError) {
    return (
      <div className={app.card} role="alert">
        {loadError}
        <button onClick={() => setRevision((n) => n + 1)}>Try again</button>
      </div>
    )
  }
  if (!banks) return <p role="status">Loading accounts…</p>

  const staleBefore = Date.now() / 1000 - banks.staleHours * 3600
  let assets = 0,
    debt = 0,
    count = 0,
    stale = false
  const groups = new Map<string, Account[]>()
  for (const account of banks.accounts) {
    const group = groups.get(account.connection)
    if (group) group.push(account)
    else groups.set(account.connection, [account])
    if (!account.selected) continue
    count++
    if (account.missing || account.balanceAt < staleBefore) stale = true
    if (account.balance > 0) assets += account.balance
    else debt += account.balance
  }

  const disconnected = banks.connections.some(
    (c) => !c.active && groups.get(c.id)?.some((a) => a.selected),
  )
  const connections = banks.connections.map((connection, i) => {
    const provider = providers.find((p) => p.id === connection.provider.toLowerCase())
    const name = provider?.name ?? connection.provider
    return {
      connection,
      provider,
      label: banks.connections.length > 1 ? `${name} #${i + 1}` : name,
      accounts: groups.get(connection.id) ?? [],
    }
  })
  return (
    <div className={s.page}>
      <div className={app.grid}>
        <section className={app.hero}>
          <div className={app.kicker}>
            <Wallet size={19} /> Net Worth · USD
          </div>
          {count ? (
            <>
              <strong>{money(assets + debt)}</strong>
              <div className={app.legend}>
                {count} selected {count === 1 ? 'account' : 'accounts'} · Pending excluded
              </div>
            </>
          ) : (
            <div className={s.setup}>
              <h2>{banks.accounts.length ? 'Choose your accounts' : 'No accounts selected'}</h2>
            </div>
          )}
          {(stale || disconnected) && (
            <div className={s.notice}>Includes last known balances that may be stale.</div>
          )}
          <div className={app.stats}>
            <div>
              Assets<b>{money(assets)}</b>
            </div>
            <div>
              Liabilities<b>{money(debt)}</b>
            </div>
          </div>
        </section>
        <section className={`${app.card} ${s.connections}`}>
          <h2>Connect a bank</h2>
          <ul aria-label="Bank providers">
            {providers.map((provider) => (
              <li key={provider.id}>
                <span className={app.badge}>
                  <Landmark size={19} />
                </span>
                <div className={app.name}>
                  <ProviderLink provider={provider} />
                </div>
                <IconButton
                  icon={Plus}
                  tone="accent"
                  label={`Connect ${provider.name}`}
                  disabled={!banks.enabled || saving}
                  onClick={() => open({ action: 'Connect', provider })}
                />
              </li>
            ))}
          </ul>
          {!banks.enabled && (
            <p>Bank sync is off. Set SAIFU_BANK_KEY on the server to enable it.</p>
          )}
          <h3>Bank connections</h3>
          {connections.length === 0 && <small>No connected banks yet.</small>}
          <ul aria-label="Bank connections">
            {connections.map(({ connection, provider, label, accounts }) => {
              const locked = saving || selections.has(connection.id)
              return (
                <li key={connection.id}>
                  <div className={app.name}>
                    <b>{label}</b>
                    <small data-active={connection.active}>
                      {connection.active ? 'Connected' : 'Disconnected'} · {accounts.length}{' '}
                      {accounts.length === 1 ? 'account' : 'accounts'}
                    </small>
                  </div>
                  {banks.enabled && (
                    <div className={s.controls}>
                      {provider && (
                        <IconButton
                          icon={Link2}
                          tone="accent"
                          label={`Reconnect ${label}`}
                          disabled={locked}
                          onClick={() => open({ action: 'Reconnect', connection, label, provider })}
                        />
                      )}
                      {connection.active && (
                        <IconButton
                          icon={Unplug}
                          label={`Disconnect ${label}`}
                          tone="danger"
                          disabled={locked}
                          onClick={() => open({ action: 'Disconnect', connection, label })}
                        />
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      </div>
      <Mcp {...mcp} />
      {!edit && saving && <div role="status">Updating accounts…</div>}
      {!edit && error && !banks.connections.some((connection) => connection.warning === error) && (
        <div className={s.warning} role="alert">
          {error}
        </div>
      )}
      {connections.map(({ connection, label, accounts }) => (
        <ConnectionCard
          key={connection.id}
          connection={connection}
          label={label}
          changed={selections.get(connection.id) ?? noChanges}
          setChanged={(next) =>
            setSelections((prev) => {
              const updated = new Map(prev)
              if (next.size) updated.set(connection.id, next)
              else updated.delete(connection.id)
              return updated
            })
          }
          accounts={accounts}
          staleBefore={staleBefore}
          staleHours={banks.staleHours}
          enabled={banks.enabled}
          saving={saving}
          change={change}
          open={open}
        />
      ))}
      {edit && (
        <BankDialog
          edit={edit}
          change={change}
          saving={saving}
          error={error}
          close={() => open()}
        />
      )}
    </div>
  )
}

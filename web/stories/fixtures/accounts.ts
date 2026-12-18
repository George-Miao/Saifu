import { uninstrumentedUserEvent } from 'storybook/test'

export type AccountScenario =
  | 'linked'
  | 'disabled'
  | 'readOnly'
  | 'empty'
  | 'loadError'
  | 'unsynced'
  | 'noUsd'
  | 'unselected'
  | 'all'
  | 'debt'
  | 'zero'
  | 'multiple'
  | 'disconnected'
  | 'stale'
  | 'oldBalance'
  | 'missing'
  | 'noHistory'
  | 'importing'
  | 'providerIssue'
  | 'timeout'
  | 'failedSync'
  | 'rejectedToken'
  | 'long'

export type McpScenario = 'enabled' | 'off' | 'conflict'

type Connection = {
  id: string
  provider: string
  active: boolean
  lastSync: number | null
  oldest: string | null
  backfilling: boolean
  warning: string | null
  lastIssue: { at: number; request: string; status: number | null; response: string } | null
}

type Account = {
  id: string
  connection: string
  name: string
  institution: string
  balance: number
  balanceAt: number
  selected: boolean
  type: 'checking' | 'savings' | 'credit' | 'loan' | 'investment' | 'other' | null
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

type Choice = Pick<Account, 'selected' | 'type'> & { replace?: string }

// Storybook restores the browser clipboard after preparing its play context. Keep
// Testing Library's in-memory clipboard for manual interactions as well as play.
export function isolateClipboard() {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  uninstrumentedUserEvent.setup()
  return () => {
    if (original) Object.defineProperty(navigator, 'clipboard', original)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
}

function settingsHandler(scenario: McpScenario) {
  const enabled = scenario !== 'off'
  const settings = { path: '/api/mcp', enabled, revision: enabled ? 1 : 0 }
  return async (request: Request) => {
    if (request.method === 'GET') return Response.json(settings)
    const { action, revision }: { action: 'issue' | 'revoke'; revision: number } =
      await request.json()
    if (scenario === 'conflict' && settings.revision === 1) {
      settings.enabled = false
      settings.revision++
    }
    if (revision !== settings.revision) return new Response(null, { status: 409 })
    settings.enabled = action === 'issue'
    settings.revision++
    return Response.json({
      revision: settings.revision,
      token: settings.enabled
        ? `storybook-preview-only-not-a-credential-${settings.revision}`
        : null,
    })
  }
}

const hour = 3600
const day = 24 * hour

function connection(id: string, at: number): Connection {
  return {
    id,
    provider: 'simplefin',
    active: true,
    lastSync: at,
    oldest: '2025-10-01',
    backfilling: false,
    warning: null,
    lastIssue: null,
  }
}

function accountsFor(connection: string, at: number) {
  function account(
    id: string,
    name: string,
    balance: number,
    type: Account['type'],
    typeSource: Account['typeSource'],
    institution = 'North Bank',
    previous: number[] = [],
  ): Account {
    const selected = typeSource === 'manual'
    return {
      id: `${connection}-${id}`,
      connection,
      name,
      institution,
      balance,
      balanceAt: at,
      selected,
      type,
      typeSource,
      missing: false,
      pending: [],
      history: selected
        ? [balance, ...previous].map((balance, i) => ({ at: at - i * day, balance }))
        : [],
    }
  }
  const checking = account(
    'checking',
    'North Bank Checking (2468)',
    381452,
    'checking',
    'manual',
    'North Bank',
    [389201, 410700, 413900, 162104],
  )
  checking.pending = [
    { name: 'GROVE MKT #0042 POS', nickname: 'Grove Market', amount: -8425 },
    { name: 'Harbor Books', amount: -2620 },
    { name: 'Rent deposit refund', amount: 25000 },
  ]
  const card = account(
    'card',
    'Riverstone Rewards Signature Credit Card (1084)',
    -128412,
    'credit',
    'manual',
    'Riverstone',
    [-113587, -75112],
  )
  card.pending = [{ name: 'BAY FERRY TICKETING', nickname: 'Bay Ferry', amount: -1200 }]
  return {
    checking,
    savings: account('savings', 'Savings (8842)', 1262000, 'savings', 'manual', 'North Bank', [
      1212000,
    ]),
    card,
    loan: account('auto', 'Roadster Auto Loan', -965053, 'loan', 'name', 'Harbor Credit Union'),
    investment: account(
      'fund',
      'Horizon Brokerage',
      2598610,
      'investment',
      'provider',
      'Horizon Funds',
    ),
    wallet: account('wallet', 'Transit Wallet', 0, 'other', 'provider', ''),
    unknown: account('funds', 'Rainy Day Fund', 76350, null, null),
  }
}

function discover(account: Account) {
  account.selected = false
  account.typeSource = 'provider'
  account.history = []
  account.pending = []
  return account
}

function syncIssue(bank: Connection, at: number, timeout = false) {
  bank.warning = timeout
    ? 'The bank did not respond in time.'
    : 'The bank is temporarily unavailable. Try syncing again later.'
  bank.lastIssue = {
    at,
    request: 'GET /accounts?pending=1&start-date=1777593600',
    status: timeout ? null : 503,
    response: timeout ? bank.warning : 'The institution is undergoing scheduled maintenance.',
  }
}

function overview(scenario: AccountScenario, now: number) {
  const at = now - (scenario === 'stale' ? 3 * day : 12 * 60)
  const first = connection('bridge', at)
  const banks: Banks = {
    enabled: scenario !== 'disabled' && scenario !== 'readOnly',
    staleHours: scenario === 'oldBalance' ? 1 : 24,
    connections: [first],
    accounts: [],
  }
  if (scenario === 'disabled' || scenario === 'empty' || scenario === 'rejectedToken') {
    banks.connections = []
    return banks
  }
  if (scenario === 'unsynced' || scenario === 'noUsd') {
    if (scenario === 'unsynced') first.lastSync = null
    first.oldest = null
    return banks
  }

  const samples = accountsFor(first.id, at)
  const { checking, savings, card, loan } = samples
  banks.accounts = Object.values(samples)
  switch (scenario) {
    case 'readOnly':
      for (const account of banks.accounts) account.pending = []
      break
    case 'unselected':
      for (const account of banks.accounts) if (account.selected) discover(account)
      first.oldest = null
      break
    case 'all':
      for (const account of banks.accounts) {
        account.selected = true
        account.type ??= 'savings'
        account.typeSource = 'manual'
      }
      break
    case 'debt':
      banks.accounts = [card]
      break
    case 'zero':
      banks.accounts = [{ ...samples.wallet, selected: true, typeSource: 'manual' }]
      break
    case 'multiple': {
      const joint = connection('joint', at - hour)
      const archive = connection('archive', at - 5 * day)
      archive.provider = 'Coastline Connect'
      archive.active = false
      banks.connections.push(joint, archive)
      banks.accounts.push(
        {
          ...savings,
          id: 'joint-reserve',
          connection: joint.id,
          institution: 'Cedar Mutual',
          name: 'Family Reserve',
          balance: 460000,
          balanceAt: at - hour,
          history: [],
        },
        {
          ...loan,
          id: 'joint-loan',
          connection: joint.id,
          institution: 'Cedar Mutual',
          name: 'Home Improvement Loan',
          balance: -2305000,
          balanceAt: at - hour,
        },
        {
          ...loan,
          id: 'archive-loan',
          connection: archive.id,
          name: 'Paid Auto Loan',
          balance: 0,
          balanceAt: at - 5 * day,
        },
      )
      break
    }
    case 'disconnected':
      first.active = false
      break
    case 'oldBalance':
      savings.balanceAt -= 2 * hour
      for (const observation of savings.history) observation.at -= 2 * hour
      break
    case 'missing':
      for (const account of [checking, savings, loan]) {
        account.missing = true
        account.pending = []
      }
      banks.accounts.unshift(
        discover({
          ...checking,
          id: 'new-checking',
          name: 'Everyday (2468)',
          balance: 379877,
          missing: false,
        }),
        discover({ ...savings, id: 'new-savings', name: 'Reserve (8842)', missing: false }),
      )
      break
    case 'noHistory':
      first.oldest = null
      break
    case 'importing':
      first.backfilling = true
      break
    case 'providerIssue':
    case 'timeout':
      syncIssue(first, now - 60, scenario === 'timeout')
      break
    case 'long':
      checking.name =
        'Joint household checking and everyday expenses with overdraft protection (2468)'
      checking.institution = 'Northern Peninsula Community Federal Credit Union'
      checking.balance = checking.history[0].balance = 125920758
      break
  }
  return banks
}

export function createAccounts(accounts: AccountScenario = 'linked', mcp: McpScenario = 'enabled') {
  const settings = settingsHandler(mcp)
  let state: Banks | undefined
  let unavailable = accounts === 'loadError'
  const backfills = new Map<string, string>()
  if (accounts === 'importing') backfills.set('bridge', '2025-01-01')
  let failSync = accounts === 'failedSync'
  let rejectToken = accounts === 'rejectedToken'

  return async (request: Request) => {
    const path = new URL(request.url).pathname
    if (path === '/api/settings/mcp') return settings(request)
    // The view compares timestamps with the browser clock, not the ledger month.
    const now = Math.floor(Date.now() / 1000)
    const banks = (state ??= overview(accounts, now))
    const [, , , id, action] = path.split('/')
    if (request.method === 'GET' && !id) {
      if (unavailable) {
        unavailable = false
        return new Response('Bank data is temporarily unavailable. Please try again.', {
          status: 503,
        })
      }
      return Response.json(banks)
    }
    if (rejectToken && !id) {
      rejectToken = false
      return new Response(
        'This setup token has expired. Request a new one from SimpleFIN Bridge.',
        { status: 422 },
      )
    }
    if (!id && request.method === 'POST') {
      const next = connection(`bridge-${banks.connections.length + 1}`, now)
      next.oldest = null
      banks.connections.push(next)
      const { checking, savings } = accountsFor(next.id, now)
      banks.accounts.push(discover(checking), discover(savings))
    } else {
      const bank = banks.connections.find((item) => item.id === id)
      if (!bank) return new Response(null, { status: 404 })
      const members = banks.accounts.filter((item) => item.connection === id)
      if (request.method === 'DELETE') {
        bank.active = false
        bank.warning = null
        bank.backfilling = false
        backfills.delete(id)
      } else if (action === 'backfill') {
        const { since } = await request.json()
        backfills.set(id, since)
        bank.backfilling = true
      } else if (action === 'sync' || action === 'reconnect') {
        if (failSync) {
          failSync = false
          syncIssue(bank, now)
          return new Response(bank.warning, { status: 502 })
        }
        bank.active = true
        bank.lastSync = now
        bank.warning = bank.lastIssue = null
        bank.oldest = backfills.get(id) ?? bank.oldest
        bank.backfilling = false
        backfills.delete(id)
        if (!members.length) banks.accounts.push(discover(accountsFor(id, now).checking))
        for (const account of members) {
          if (account.missing) continue
          account.balanceAt = now
          if (account.selected && account.history[0]?.at !== now) {
            account.history.unshift({ at: now, balance: account.balance })
          }
        }
      } else if (action === 'accounts') {
        const choices: Record<string, Choice> = await request.json()
        for (const account of members) {
          const choice = choices[account.id]
          if (!choice) continue
          if (choice.replace) {
            const previous = members.find((item) => item.id === choice.replace)!
            account.id = previous.id
            account.history = previous.history
            banks.accounts.splice(banks.accounts.indexOf(previous), 1)
          }
          account.selected = choice.selected
          account.type = choice.type
          if (choice.type) account.typeSource = 'manual'
          if (!choice.selected) account.pending = []
        }
        if (!members.some((account) => account.selected)) {
          bank.backfilling = false
          backfills.delete(id)
        }
      } else return new Response(null, { status: 404 })
    }
    return new Response(null, { status: 204 })
  }
}

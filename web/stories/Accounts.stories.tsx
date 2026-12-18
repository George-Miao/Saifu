import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor } from 'storybook/test'
import type { AccountScenario } from './fixtures/accounts'
import { view } from './scenario'

export default { title: 'Views/Accounts' } satisfies Meta

function accounts(accounts: AccountScenario) {
  return view('/accounts', { accounts })
}

export const Linked: StoryObj = { ...accounts('linked') }
export const NotConfigured: StoryObj = {
  ...view('/accounts', { accounts: 'disabled', mcp: 'off' }),
}
export const ReadOnly: StoryObj = { ...accounts('readOnly') }
export const NoConnections: StoryObj = { ...view('/accounts', { accounts: 'empty', mcp: 'off' }) }
export const Loading: StoryObj = {
  ...view('/accounts', {
    faults: { 'GET /api/banks': 'loading', 'GET /api/settings/mcp': 'loading' },
  }),
}
export const AccountsUnavailable: StoryObj = { ...accounts('loadError') }
export const Offline: StoryObj = {
  ...view('/accounts', { faults: { 'GET /api/banks': 'offline' } }),
}
export const FirstSyncPending: StoryObj = { ...accounts('unsynced') }
export const NoUsdAccounts: StoryObj = { ...accounts('noUsd') }
export const ChooseAccounts: StoryObj = { ...accounts('unselected') }
export const AllSelected: StoryObj = { ...accounts('all') }
export const SingleAccountInDebt: StoryObj = { ...accounts('debt') }
export const ZeroBalanceWithoutInstitution: StoryObj = { ...accounts('zero') }
export const MultipleConnections: StoryObj = { ...accounts('multiple') }
export const Disconnected: StoryObj = { ...accounts('disconnected') }
export const StaleConnection: StoryObj = { ...accounts('stale') }
export const OneBalanceOverAnHourOld: StoryObj = { ...accounts('oldBalance') }
export const MissingFromLatestSync: StoryObj = { ...accounts('missing') }
export const ImportInProgress: StoryObj = { ...accounts('importing') }

const diagnostics: NonNullable<StoryObj['play']> = async ({ canvas, userEvent }) => {
  const issue = await canvas.findByText(/^Last sync issue/)
  await userEvent.click(issue)
  issue.scrollIntoView({ block: 'center' })
}

export const ProviderResponse: StoryObj = { ...accounts('providerIssue'), play: diagnostics }
export const NoHttpResponse: StoryObj = { ...accounts('timeout'), play: diagnostics }

const history: StoryObj['play'] = async ({ canvas, userEvent }) => {
  const trigger = await canvas.findByRole('button', {
    name: /^Balance history for North Bank Checking/,
  })
  await userEvent.click(trigger)
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'))
  trigger.scrollIntoView({ block: 'center' })
}

const pending: StoryObj['play'] = async ({ canvas, userEvent }) => {
  const summary = await canvas.findByText(/^3 pending/)
  await userEvent.click(summary)
  await waitFor(() => expect(canvas.getByText('Grove Market')).toBeVisible())
  summary.scrollIntoView({ block: 'center' })
}

export const BalanceHistory: StoryObj = { ...accounts('linked'), play: history }
export const PendingChargesAndCredits: StoryObj = { ...accounts('linked'), play: pending }
export const PrivateBalances: StoryObj = {
  ...accounts('linked'),
  globals: { privacy: 'hidden' },
  play: async (context) => {
    await history(context)
    await pending(context)
  },
}

function selection(...choices: RegExp[]): StoryObj['play'] {
  return async ({ canvas, userEvent }) => {
    if (!choices.length)
      await userEvent.click(await canvas.findByRole('button', { name: 'Select all' }))
    for (const name of choices) await userEvent.click(await canvas.findByRole('checkbox', { name }))
    const review = await canvas.findByRole('button', { name: /^Review \(/ })
    review.scrollIntoView({ block: 'center' })
  }
}

export const SelectRemainingAccounts: StoryObj = { ...accounts('linked'), play: selection() }
export const DeselectAll: StoryObj = { ...accounts('all'), play: selection() }
export const UnsavedAdditionsAndExclusions: StoryObj = {
  ...accounts('linked'),
  play: selection(/^Select Savings/, /^Select Horizon Brokerage/),
}
export const IndependentSelections: StoryObj = {
  ...accounts('multiple'),
  play: async ({ canvas, userEvent }) => {
    for (const name of [/^Select Roadster Auto Loan/, /^Select Family Reserve/]) {
      await userEvent.click(await canvas.findByRole('checkbox', { name }))
    }
    const reviews = canvas.getAllByRole('button', { name: /^Review \(/ })
    reviews[0].scrollIntoView({ block: 'center' })
  },
}

function sync(result: 'loading' | 'offline' | 'diagnostic' | number): StoryObj {
  const diagnostic = result === 'diagnostic'
  return {
    ...view(
      '/accounts',
      diagnostic
        ? { accounts: 'failedSync' }
        : { faults: { 'POST /api/banks/bridge/sync': result } },
    ),
    play: async (context) => {
      const { canvas, userEvent } = context
      await userEvent.click(await canvas.findByRole('button', { name: 'Sync now' }))
      if (diagnostic) return diagnostics(context)
      const feedback =
        result === 'loading'
          ? await canvas.findByText(/^Updating accounts/)
          : await canvas.findByRole('alert')
      feedback.scrollIntoView({ block: 'center' })
    },
  }
}

export const Syncing: StoryObj = { ...sync('loading') }
export const ProviderFailureOnSync: StoryObj = { ...sync('diagnostic') }
export const SyncRejected: StoryObj = { ...sync(429) }
export const SyncNotConfirmed: StoryObj = { ...sync('offline') }
export const LongNamesOnPhone: StoryObj = {
  ...accounts('long'),
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: async ({ canvas }) => {
    const name = await canvas.findByText(/^Joint household checking/)
    name.scrollIntoView({ block: 'center' })
  },
}

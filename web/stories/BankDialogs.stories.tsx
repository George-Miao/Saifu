import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import type { AccountScenario } from './fixtures/accounts'
import { view } from './scenario'

export default { title: 'Dialogs/Bank connections' } satisfies Meta

type Context = Parameters<NonNullable<StoryObj['play']>>[0]
type Dialog = Context['canvas']
type Interaction = (context: Context, dialog: Dialog) => Promise<void>

function page({ canvasElement }: Context) {
  return within(canvasElement.ownerDocument.body)
}

async function open(context: Context, button: string | RegExp, title: string) {
  const trigger = await context.canvas.findByRole('button', { name: button })
  await waitFor(() => expect(trigger).toBeEnabled())
  await context.userEvent.click(trigger)
  return within(await page(context).findByRole('dialog', { name: title }))
}

function dialog(
  button: string | RegExp,
  title: string,
  accounts: AccountScenario = 'linked',
  interact?: Interaction,
): StoryObj {
  return {
    ...view('/accounts', { accounts }),
    play: async (context) => {
      const modal = await open(context, button, title)
      await interact?.(context, modal)
    },
  }
}

function connect(result: 'loading' | 'rejected' | 'offline' | 'connected'): StoryObj {
  const rejected = result === 'rejected'
  return {
    ...view('/accounts', {
      accounts: rejected ? 'rejectedToken' : 'empty',
      faults: rejected || result === 'connected' ? undefined : { 'POST /api/banks': result },
    }),
    play: async (context) => {
      const { userEvent, canvas } = context
      const modal = await open(context, 'Connect SimpleFIN', 'Connect SimpleFIN')
      await userEvent.type(modal.getByLabelText('SimpleFIN setup token'), 'preview-only')
      await userEvent.click(modal.getByRole('button', { name: 'Connect SimpleFIN' }))
      if (result === 'loading') await modal.findByRole('button', { name: /^Saving/ })
      else if (result === 'connected')
        await canvas.findByRole('heading', { name: 'Choose your accounts' })
      else await modal.findByRole('alert')
    },
  }
}

export const Connect: StoryObj = { ...dialog('Connect SimpleFIN', 'Connect SimpleFIN', 'empty') }
export const Connecting: StoryObj = { ...connect('loading') }
export const SetupTokenExpired: StoryObj = { ...connect('rejected') }
export const ConnectionNotConfirmed: StoryObj = { ...connect('offline') }
export const NewlyConnected: StoryObj = { ...connect('connected') }
export const Reconnect: StoryObj = {
  ...dialog('Reconnect SimpleFIN', 'Reconnect SimpleFIN', 'disconnected'),
}
export const ReplaceActiveConnection: StoryObj = {
  ...dialog('Reconnect SimpleFIN #2', 'Reconnect SimpleFIN #2', 'multiple'),
}
export const Disconnect: StoryObj = { ...dialog('Disconnect SimpleFIN', 'Disconnect SimpleFIN') }
export const DisconnectRejected: StoryObj = {
  ...view('/accounts', { faults: { 'DELETE /api/banks/bridge': 409 } }),
  play: async (context) => {
    const modal = await open(context, 'Disconnect SimpleFIN', 'Disconnect SimpleFIN')
    await context.userEvent.click(modal.getByRole('button', { name: 'Disconnect' }))
    await modal.findByRole('alert')
  },
}

export const ImportEarlierHistory: StoryObj = { ...dialog('Import history', 'Import history') }
export const FirstHistoryImport: StoryObj = {
  ...dialog('Import history', 'Import history', 'noHistory'),
}
export const HistoryRequested: StoryObj = {
  ...dialog('Import history', 'Import history', 'linked', async ({ userEvent, canvas }, modal) => {
    await userEvent.type(modal.getByLabelText(/^Import from/), '2025-02-01')
    await userEvent.click(modal.getByRole('button', { name: 'Import history' }))
    await canvas.findByText(/^Importing earlier history/)
  }),
}

function manage(account: RegExp, interact?: Interaction) {
  return dialog(account, 'Manage account', 'linked', interact)
}

export const SavedType: StoryObj = { ...manage(/^Manage North Bank Checking/) }
export const SuggestedByBank: StoryObj = { ...manage(/^Manage Horizon Brokerage/) }
export const InferredFromName: StoryObj = { ...manage(/^Manage Roadster Auto Loan/) }
export const TypeRequired: StoryObj = { ...manage(/^Manage Rainy Day Fund/) }
export const TypeChoices: StoryObj = {
  ...manage(/^Manage Horizon Brokerage/, async (context, modal) => {
    await context.userEvent.click(modal.getByRole('combobox'))
    await page(context).findByRole('option', { name: 'Investment' })
  }),
}
export const OverriddenSuggestion: StoryObj = {
  ...manage(/^Manage Horizon Brokerage/, async (context, modal) => {
    const type = modal.getByRole('combobox')
    await context.userEvent.click(type)
    await context.userEvent.click(await page(context).findByRole('option', { name: 'Other' }))
    await waitFor(() => expect(type).toHaveTextContent('Other'))
  }),
}

function review(
  accounts: AccountScenario,
  changes: RegExp[] | 'all',
  interact?: Interaction,
  failure?: 'loading' | number,
): StoryObj {
  return {
    ...view('/accounts', {
      accounts,
      faults: failure ? { 'PUT /api/banks/bridge/accounts': failure } : undefined,
    }),
    play: async (context) => {
      const { canvas, userEvent } = context
      if (changes === 'all')
        await userEvent.click(await canvas.findByRole('button', { name: 'Select all' }))
      else
        for (const name of changes)
          await userEvent.click(await canvas.findByRole('checkbox', { name }))
      const modal = await open(context, /^Review \(/, 'Review accounts')
      await interact?.(context, modal)
    },
  }
}

export const ReviewOneAccount: StoryObj = { ...review('linked', [/^Select Horizon Brokerage/]) }
export const ReviewAllNewAccounts: StoryObj = { ...review('unselected', 'all') }
export const ReviewExclusions: StoryObj = { ...review('all', 'all') }
export const ReviewBothChanges: StoryObj = {
  ...review('linked', [
    /^Select Savings/,
    /^Select Horizon Brokerage/,
    /^Select Roadster Auto Loan/,
  ]),
}
function saveSelection(result: 'loading' | number) {
  return review(
    'linked',
    [/^Select Horizon Brokerage/],
    async ({ userEvent }, modal) => {
      await userEvent.click(modal.getByRole('button', { name: 'Import 1 account' }))
      if (result === 'loading') await modal.findByRole('button', { name: /^Saving/ })
      else await modal.findByRole('alert')
    },
    result,
  )
}

export const SavingSelection: StoryObj = { ...saveSelection('loading') }
export const SelectionRejected: StoryObj = { ...saveSelection(409) }
export const ReviewMissingAccount: StoryObj = {
  ...review('missing', [/^Select Roadster Auto Loan/]),
}
export const SeparateHistory: StoryObj = { ...review('missing', [/^Select Everyday/]) }

async function continueHistory(context: Context, modal: Dialog) {
  const picker = modal.getByRole('combobox', { name: /^Continue existing history for Everyday/ })
  await context.userEvent.click(picker)
  const previous = await page(context).findByRole('option', { name: /North Bank Checking/ })
  await context.userEvent.click(previous)
  await modal.findByText(/^Using the saved type/)
  await waitFor(() => expect(picker).toHaveAttribute('aria-expanded', 'false'))
  await expect(picker).toHaveTextContent('North Bank Checking')
}

export const ContinueHistory: StoryObj = {
  ...review('missing', [/^Select Everyday/], continueHistory),
}
export const AlreadyAssignedHistory: StoryObj = {
  ...review('missing', [/^Select Everyday/, /^Select Reserve/], async (context, modal) => {
    await continueHistory(context, modal)
    const second = modal.getByRole('combobox', { name: /^Continue existing history for Reserve/ })
    await context.userEvent.click(second)
    const options = await page(context).findByRole('listbox', {
      name: /^Continue existing history for Reserve/,
    })
    const assigned = within(options).getByRole('option', { name: /North Bank Checking/ })
    await expect(assigned).toHaveAttribute('aria-disabled', 'true')
  }),
}
export const HistoryRelinked: StoryObj = {
  ...review('missing', [/^Select Everyday/], async (context, modal) => {
    await continueHistory(context, modal)
    await context.userEvent.click(modal.getByRole('button', { name: 'Import 1 account' }))
    const history = await context.canvas.findByRole('button', {
      name: /^Balance history for Everyday/,
    })
    await context.userEvent.click(history)
    history.scrollIntoView({ block: 'center' })
  }),
}
export const ReviewOnPhone: StoryObj = {
  ...ReviewBothChanges,
  globals: { viewport: { value: 'phone', isRotated: false }, privacy: 'hidden' },
}

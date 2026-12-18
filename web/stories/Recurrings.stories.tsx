import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import type { ScheduleDraft } from '@/components/recurring/Matching'
import { transactionName } from '@/utils/ledger'
import { paths } from '@/utils/routes'
import { entries } from './fixtures/ledger'
import { suggestions } from './fixtures/recurrings'
import { view, type Scenario } from './scenario'

export default { title: 'Views/Recurrings' } satisfies Meta

const page = paths.Recurrings
const phone = { viewport: { value: 'phone', isRotated: false } }
const loading = { 'GET /api/schedules': 'loading' } as const
const unavailable = { 'GET /api/schedules': 503 }

type Fault = NonNullable<Scenario['faults']>[string]
type Play = Parameters<NonNullable<StoryObj['play']>>[0]
type Controls = Play['canvas']
type Step = (dialog: Controls, user: Play['userEvent'], body: Controls) => Promise<void>

export const OverdueUpcomingAndPaid: StoryObj = { ...view(page) }
export const MonthLoading: StoryObj = { ...view(page, { faults: { 'GET /api/month': 'loading' } }) }
export const MonthUnavailable: StoryObj = {
  ...view(page, { faults: { 'GET /api/month': 'offline' } }),
}
export const Empty: StoryObj = { ...view(page, { month: 'empty', schedules: 'empty' }) }
export const NoUpcomingPayments: StoryObj = {
  ...view(page, { month: 'refunds', schedules: 'empty' }),
}
export const AllPaid: StoryObj = { ...view(page, { month: 'paid' }) }
export const WithoutBudgets: StoryObj = { ...view(page, { month: 'unbudgeted' }) }
export const AllFrequenciesAndDueToday: StoryObj = { ...view(page, { schedules: 'busy' }) }
export const SuggestionsOnly: StoryObj = {
  ...view(page, { month: 'empty', schedules: 'suggestions' }),
}
export const NoSuggestions: StoryObj = { ...view(page, { schedules: 'confirmed' }) }
export const SuggestionsLoading: StoryObj = { ...view(page, { faults: loading }) }
export const SuggestionsUnavailable: StoryObj = { ...view(page, { faults: unavailable }) }
export const Phone: StoryObj = { ...view(page, { schedules: 'busy' }), globals: phone }
export const Private: StoryObj = { ...view(page), globals: { privacy: 'hidden', theme: 'dark' } }
export const LinkedBankPayment: StoryObj = {
  ...view(page),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const name = `View match: ${transactionName(entries.paid)}`
    await userEvent.click(await canvas.findByRole('button', { name }))
    await within(canvasElement.ownerDocument.body).findByText('Matched bill')
  },
}

function manage(step?: Step, options?: Scenario): StoryObj {
  return {
    ...view(page, options),
    play: async ({ canvas, canvasElement, userEvent }) => {
      await canvas.findByText(/\d+ unpaid · \d+ paid/)
      const name = 'Manage Recurrings'
      await userEvent.click(canvas.getByRole('button', { name }))
      const body = within(canvasElement.ownerDocument.body)
      const dialog = within(await body.findByRole('dialog', { name }))
      if (step) await step(dialog, userEvent, body)
    },
  }
}

export const ManageActivePausedAndArchived: StoryObj = { ...manage() }
export const ManageEmpty: StoryObj = {
  ...manage(undefined, { month: 'empty', schedules: 'empty' }),
}
export const ManageLoading: StoryObj = { ...manage(undefined, { faults: loading }) }
export const ManageUnavailable: StoryObj = { ...manage(undefined, { faults: unavailable }) }
export const ManageOnPhone: StoryObj = { ...manage(), globals: phone }

function change(
  action: 'Pause' | 'Resume' | 'Archive',
  outcome: 'confirm' | 'saved' | Fault,
): StoryObj {
  const name = action === 'Resume' ? 'Orchard Box' : entries.bill.name
  const faults = outcome === 'confirm' || outcome === 'saved' ? undefined : { 'PUT *': outcome }
  return manage(
    async (dialog, user) => {
      await user.click(await dialog.findByRole('button', { name: `${action} ${name}` }))
      if (action === 'Archive') {
        const confirm = await dialog.findByRole('button', { name: 'Confirm archive' })
        if (outcome === 'confirm') return
        await user.click(confirm)
      }
      if (outcome === 'loading') {
        await waitFor(() => expect(dialog.getByRole('button', { name: 'Close' })).toBeDisabled())
      } else if (outcome !== 'saved') {
        await dialog.findByRole('alert')
      } else if (action === 'Archive') {
        await waitFor(() => expect(dialog.queryByText('Confirm archive')).not.toBeInTheDocument())
        await dialog.findByText(name)
      } else {
        await dialog.findByRole('button', {
          name: `${action === 'Pause' ? 'Resume' : 'Pause'} ${name}`,
        })
      }
    },
    { faults },
  )
}

export const Paused: StoryObj = { ...change('Pause', 'saved') }
export const Resumed: StoryObj = { ...change('Resume', 'saved') }
export const ConfirmArchive: StoryObj = { ...change('Archive', 'confirm') }
export const Archiving: StoryObj = { ...change('Archive', 'loading') }
export const Archived: StoryObj = { ...change('Archive', 'saved') }
export const ChangingStatus: StoryObj = { ...change('Pause', 'loading') }
export const StatusRejected: StoryObj = { ...change('Resume', 409) }
export const StatusNotConfirmed: StoryObj = { ...change('Archive', 'offline') }

const saveMatching = 'Save changes'
const power = entries.overdue.name
function matching(bill: string, step?: Step, fault?: Fault, method = 'PUT'): StoryObj {
  return manage(
    async (dialog, user, body) => {
      await user.click(await dialog.findByRole('button', { name: `Edit recurring rule for ${bill}` }))
      const editor = within(await body.findByRole('dialog', { name: 'Recurring rule' }))
      await editor.findByRole('button', { name: saveMatching })
      if (step) await step(editor, user, body)
    },
    { faults: fault ? { [`${method} *`]: fault } : undefined },
  )
}

function criteria(bill: string, step?: Step, fault?: Fault): StoryObj {
  return matching(
    bill,
    async (dialog, user, body) => {
      await user.click(dialog.getByText('Matching rules'))
      if (step) await step(dialog, user, body)
    },
    fault,
  )
}

export const MatchingExact: StoryObj = { ...criteria(entries.bill.name) }
export const MatchingRangeAndPartialName: StoryObj = { ...criteria(power) }
export const MatchingAnyAmount: StoryObj = { ...criteria('Orchard Box') }
export const MatchingAnyNameOnDueDate: StoryObj = { ...criteria('Station Parking Permit') }
export const MatchingMasked: StoryObj = { ...criteria(power), globals: { privacy: 'hidden' } }
export const IncludedTransactions: StoryObj = {
  ...matching(power, async (dialog) => {
    await dialog.findByRole('list', { name: 'Matching transactions' })
  }),
}
export const IncludedOnPhone: StoryObj = { ...IncludedTransactions, globals: phone }
export const IncludedLoading: StoryObj = { ...matching(power, undefined, 'loading', 'POST') }
export const IncludedUnavailable: StoryObj = {
  ...matching(power, async (dialog) => { await dialog.findByRole('alert') }, 503, 'POST'),
}
export const MatchingReset: StoryObj = {
  ...criteria(power, async (dialog, user) => {
    await user.click(dialog.getByRole('button', { name: 'Reset matching rules' }))
  }),
}

function remove(outcome?: 'saved' | Fault): StoryObj {
  return matching(
    power,
    async (editor, user, body) => {
      await user.click(editor.getByRole('button', { name: 'Delete recurring rule' }))
      const confirm = within(await body.findByRole('dialog', { name: `Delete ${power}?` }))
      if (!outcome) return
      await user.click(confirm.getByRole('button', { name: 'Delete rule' }))
      if (outcome === 'saved') {
        const manager = within(await body.findByRole('dialog', { name: 'Manage Recurrings' }))
        await waitFor(() => expect(manager.queryByText(power)).not.toBeInTheDocument())
      } else if (outcome === 'loading') await confirm.findByText('Deleting...')
      else await confirm.findByRole('alert')
    },
    outcome === 'saved' ? undefined : outcome,
    'DELETE',
  )
}

export const ConfirmDelete: StoryObj = { ...remove() }
export const DeleteOnPhone: StoryObj = { ...remove(), globals: phone }
export const Deleting: StoryObj = { ...remove('loading') }
export const Deleted: StoryObj = { ...remove('saved') }
export const DeleteRejected: StoryObj = { ...remove(500) }
export const DeleteNotConfirmed: StoryObj = { ...remove('offline') }

function invalidMatch(name: string, value: string): StoryObj {
  return criteria(power, async (dialog, user) => {
    const field = dialog.getByLabelText(name)
    if (field.tagName === 'BUTTON') await user.click(field)
    const input = await dialog.findByRole('textbox', { name })
    await user.clear(input)
    if (value) await user.paste(value)
    await user.click(dialog.getByRole('button', { name: saveMatching }))
    await dialog.findByRole('alert')
  })
}

export const InvalidAmount: StoryObj = { ...invalidMatch('Expected amount ($)', '0') }
export const InvalidMatchDays: StoryObj = { ...invalidMatch('Days before or after due date', '32') }
export const MissingMinimum: StoryObj = { ...invalidMatch('Minimum ($)', '') }
export const InvalidMaximum: StoryObj = { ...invalidMatch('Maximum ($)', '0') }
export const ReversedRange: StoryObj = { ...invalidMatch('Maximum ($)', '45.00') }
export const NamePatternTooLong: StoryObj = {
  ...invalidMatch('Name to match (optional)', 'CITY POWER AUTOPAY '.repeat(14)),
}

function submitMatching(fault?: Fault): StoryObj {
  return criteria(
    power,
    async (dialog, user, body) => {
      const amount = dialog.getByLabelText('Expected amount ($)')
      if (amount.tagName === 'BUTTON') await user.click(amount)
      const input = dialog.getByRole('textbox', { name: 'Expected amount ($)' })
      await user.clear(input)
      await user.type(input, '98.15')
      const days = dialog.getByLabelText('Days before or after due date')
      await user.clear(days)
      await user.type(days, '5')
      await user.click(dialog.getByRole('button', { name: saveMatching }))
      if (!fault) await body.findByRole('button', { name: `Edit recurring rule for ${power}` })
      else if (fault === 'loading') await dialog.findByText('Saving...')
      else await dialog.findByRole('alert')
    },
    fault,
  )
}

export const MatchingSaving: StoryObj = { ...submitMatching('loading') }
export const MatchingSaved: StoryObj = { ...submitMatching() }
export const MatchingRejected: StoryObj = { ...submitMatching(422) }
export const MatchingNotConfirmed: StoryObj = { ...submitMatching('offline') }

function dismissSuggestion(fault?: Fault): StoryObj {
  return {
    ...view(page, { faults: fault ? { 'PUT /api/schedules/dismiss': fault } : undefined }),
    play: async ({ canvas, userEvent }) => {
      const name = `Dismiss suggestion for ${suggestions.club.name}`
      const button = await canvas.findByRole('button', { name })
      await userEvent.click(button)
      if (fault === 'loading') {
        await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'true'))
      } else if (fault) await canvas.findByRole('alert')
      else await waitFor(() => expect(button).not.toBeInTheDocument())
    },
  }
}

export const DismissingSuggestion: StoryObj = { ...dismissSuggestion('loading') }
export const SuggestionDismissed: StoryObj = { ...dismissSuggestion() }
export const DismissSuggestionFailed: StoryObj = { ...dismissSuggestion(503) }

function review(bill: ScheduleDraft, step?: Step, fault?: Fault): StoryObj {
  return {
    ...view(page, { faults: fault ? { 'POST /api/schedules': fault } : undefined }),
    play: async ({ canvas, canvasElement, userEvent }) => {
      await userEvent.click(await canvas.findByText(bill.name))
      const body = within(canvasElement.ownerDocument.body)
      const dialog = within(await body.findByRole('dialog', { name: 'Review recurring payment' }))
      if (step) await step(dialog, userEvent, body)
    },
  }
}

export const SuggestedPayment: StoryObj = { ...review(suggestions.club) }
export const SuggestedNoBudget: StoryObj = { ...review(suggestions.shuttle) }
export const SuggestedNoCategory: StoryObj = { ...review(suggestions.unknown) }
export const SuggestedFrequencies: StoryObj = {
  ...review(suggestions.club, async (dialog, user, body) => {
    await user.click(dialog.getByLabelText('Frequency'))
    await body.findByRole('listbox', { name: 'Frequency' })
  }),
}
export const SuggestedMatching: StoryObj = {
  ...review(suggestions.shuttle, async (dialog, user) => {
    await user.click(dialog.getByText('Matching rules'))
    await dialog.findByLabelText('Days before or after due date')
  }),
}
export const SuggestedOnPhone: StoryObj = { ...review(suggestions.club), globals: phone }

function confirm(bill: ScheduleDraft, fault?: Fault): StoryObj {
  return review(
    bill,
    async (dialog, user, body) => {
      await user.click(dialog.getByRole('button', { name: 'Confirm recurring payment' }))
      if (fault === 'loading') await dialog.findByRole('button', { name: /^Saving/ })
      else if (fault || !bill.category) await dialog.findByRole('alert')
      else await body.findByRole('button', { name: `Manage payment: ${bill.name}` })
    },
    fault,
  )
}

export const SuggestedCategoryRequired: StoryObj = { ...confirm(suggestions.unknown) }
export const SuggestedSaving: StoryObj = { ...confirm(suggestions.club, 'loading') }
export const SuggestionConfirmed: StoryObj = { ...confirm(suggestions.club) }
export const SuggestionRejected: StoryObj = { ...confirm(suggestions.club, 422) }
export const SuggestionNotConfirmed: StoryObj = { ...confirm(suggestions.club, 'offline') }

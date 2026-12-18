import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { transactionName, transactionTypes, type Entry } from '@/utils/ledger'
import { paths } from '@/utils/routes'
import { entries } from './fixtures/ledger'
import { ruleExamples as examples, type RuleScenario } from './fixtures/recurrings'
import { view, type Scenario } from './scenario'

export default { title: 'Dialogs/Name rules' } satisfies Meta

const page = paths.Transactions
const root = '/api/banks/rules'
const phone = { viewport: { value: 'phone', isRotated: false } }
const create = 'New name rule'
const nickname = 'Nickname (optional)'
const merchant = 'Transaction name'

type Example = (typeof examples)[keyof typeof examples]
type Play = Parameters<NonNullable<StoryObj['play']>>[0]
type Controls = Play['canvas']
type Step = (dialog: Controls, user: Play['userEvent'], body: Controls) => Promise<void>
type Fault = NonNullable<Scenario['faults']>[string]
type Outcome = Fault | 'saved'

function list(step?: Step, options?: Scenario): StoryObj {
  return {
    ...view(page, options),
    play: async ({ canvas, canvasElement, userEvent }) => {
      await canvas.findByRole('main', { busy: false })
      const name = 'Transaction Name Rules'
      await userEvent.click(canvas.getByRole('button', { name }))
      const body = within(canvasElement.ownerDocument.body)
      const dialog = within(await body.findByRole('dialog', { name }))
      if (step) await step(dialog, userEvent, body)
    },
  }
}

function label(action: 'Edit rule' | 'Delete rule' | 'Preview history', rule: Example) {
  const match = rule.exact ? 'exact match' : 'partial match'
  return `${action} for ${rule.merchant}, ${match}, ${transactionTypes[rule.kind]}`
}

async function feedback(dialog: Controls, outcome: Outcome | 'conflict') {
  if (outcome === 'saved') {
    await dialog.findByRole('status')
    await dialog.findByRole('button', { name: create })
  } else if (outcome === 'loading') {
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Close' })).toBeDisabled())
  } else {
    await dialog.findByRole('alert')
  }
}

export const PriorityOrder: StoryObj = { ...list() }
export const NoRules: StoryObj = { ...list(undefined, { rules: 'empty' }) }
export const Loading: StoryObj = { ...list(undefined, { faults: { [`GET ${root}`]: 'loading' } }) }
export const Unavailable: StoryObj = { ...list(undefined, { faults: { [`GET ${root}`]: 503 } }) }
export const OnPhone: StoryObj = { ...list(), globals: phone }

function editor(rule: Example | 'new', step?: Step, options?: Scenario): StoryObj {
  return list(async (dialog, user, body) => {
    const name = rule === 'new' ? create : label('Edit rule', rule)
    await user.click(await dialog.findByRole('button', { name }))
    await dialog.findByLabelText(merchant)
    if (step) await step(dialog, user, body)
  }, options)
}

export const NewExactRule: StoryObj = { ...editor('new') }
export const FirstRuleNoCategories: StoryObj = {
  ...editor('new', undefined, { month: 'empty', rules: 'empty' }),
}
export const NewPartialRule: StoryObj = {
  ...editor('new', async (dialog, user, body) => {
    await user.type(dialog.getByLabelText(merchant), 'Harbor Print')
    await user.click(dialog.getByLabelText('Match type'))
    await user.click(await body.findByRole('option', { name: 'Partial Match' }))
    await dialog.findByText('Partial Match')
  }),
}
export const NewCategory: StoryObj = {
  ...editor(examples.purchase, async (dialog, user) => {
    await user.click(dialog.getByRole('button', { name: 'New category' }))
    await user.type(await dialog.findByLabelText('Category name'), 'Farm shops')
  }),
}
export const EditExactWithNickname: StoryObj = { ...editor(examples.purchase) }
export const EditPartialWithCategory: StoryObj = { ...editor(examples.transit) }
export const EditWithoutCategory: StoryObj = { ...editor(examples.market) }
export const EditRefund: StoryObj = { ...editor(examples.refund) }
export const EditIncome: StoryObj = { ...editor(examples.salary) }
export const EditTransfer: StoryObj = { ...editor(examples.savings) }
export const EditDuplicate: StoryObj = { ...editor(examples.duplicate) }
export const EditOnPhone: StoryObj = { ...editor(examples.transit), globals: phone }

function choices(name: string): StoryObj {
  return editor(examples.purchase, async (dialog, user, body) => {
    await user.click(dialog.getByLabelText(name))
    await body.findByRole('listbox', { name })
  })
}

export const MatchTypes: StoryObj = { ...choices('Match type') }
export const TransactionTypes: StoryObj = { ...choices('Transaction type') }
export const ExistingCategories: StoryObj = { ...choices('Category') }

function draft(item: Entry, types = false): StoryObj {
  return {
    ...view(page),
    play: async ({ canvas, canvasElement, userEvent }) => {
      const name = `Transaction details: ${transactionName(item)}`
      await userEvent.click(await canvas.findByRole('button', { name }))
      const body = within(canvasElement.ownerDocument.body)
      await userEvent.click(await body.findByRole('button', { name: 'Create exact name rule' }))
      const dialog = within(await body.findByRole('dialog', { name: create }))
      await dialog.findByLabelText(merchant)
      if (types) {
        await userEvent.click(dialog.getByLabelText('Transaction type'))
        await body.findByRole('listbox', { name: 'Transaction type' })
      }
    },
  }
}

export const FromBankDebit: StoryObj = { ...draft(entries.expense) }
export const FromUnclassifiedCredit: StoryObj = { ...draft(entries.credit) }
export const DebitTypes: StoryObj = { ...draft(entries.expense, true) }
export const CreditTypes: StoryObj = { ...draft(entries.credit, true) }

function tooLong(field: string): StoryObj {
  return editor(examples.purchase, async (dialog, user) => {
    if (field === 'Category name')
      await user.click(dialog.getByRole('button', { name: 'New category' }))
    const input = await dialog.findByLabelText(field)
    await user.clear(input)
    await user.paste('Willow Market, downtown branch '.repeat(field === merchant ? 9 : 4))
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))
    await dialog.findByRole('alert')
  })
}

export const TransactionNameTooLong: StoryObj = { ...tooLong(merchant) }
export const NicknameTooLong: StoryObj = { ...tooLong(nickname) }
export const CategoryNameTooLong: StoryObj = { ...tooLong('Category name') }

function save(mode: 'create' | 'edit', outcome: Outcome | 'conflict'): StoryObj {
  const editing = mode === 'edit'
  const request = editing ? `PUT ${root}/${examples.purchase.id}` : `POST ${root}`
  const faults = outcome === 'saved' || outcome === 'conflict' ? undefined : { [request]: outcome }
  return editor(
    editing ? examples.purchase : 'new',
    async (dialog, user) => {
      if (!editing) {
        const name = outcome === 'conflict' ? examples.purchase.merchant : 'Harbor Print Works'
        await user.type(dialog.getByLabelText(merchant), name)
        if (outcome !== 'conflict') {
          await user.click(dialog.getByRole('button', { name: 'New category' }))
          await user.type(await dialog.findByLabelText('Category name'), 'Stationery')
        }
      }
      if (outcome !== 'conflict') {
        const field = dialog.getByLabelText(nickname)
        await user.clear(field)
        await user.type(field, editing ? 'Willow Downtown' : 'Print shop')
      }
      await user.click(
        dialog.getByRole('button', { name: editing ? 'Save changes' : 'Create rule' }),
      )
      await feedback(dialog, outcome)
    },
    { rules: 'recent', faults },
  )
}

export const Creating: StoryObj = { ...save('create', 'loading') }
export const CreatedWithNewCategory: StoryObj = { ...save('create', 'saved') }
export const SavingNickname: StoryObj = { ...save('edit', 'loading') }
export const NicknameSaved: StoryObj = { ...save('edit', 'saved') }
export const ConflictingRule: StoryObj = { ...save('create', 'conflict') }
export const SaveRejected: StoryObj = { ...save('edit', 500) }
export const SaveNotConfirmed: StoryObj = { ...save('create', 'offline') }

function history(
  rule: Example,
  options: { rules?: RuleScenario; load?: Fault; apply?: Outcome } = {},
): StoryObj {
  const { rules, load, apply } = options
  const faults: Scenario['faults'] = {}
  if (load) faults[`GET ${root}/${rule.id}/preview`] = load
  if (apply && apply !== 'saved') faults[`POST ${root}/${rule.id}/apply`] = apply
  return list(
    async (dialog, user) => {
      await user.click(await dialog.findByRole('button', { name: label('Preview history', rule) }))
      if (load) return feedback(dialog, load)
      await dialog.findByText('Preview history')
      if (apply) {
        await user.click(await dialog.findByRole('button', { name: /^Apply to \d+/ }))
        await feedback(dialog, apply)
      }
    },
    { rules, faults },
  )
}

export const HistoryLoading: StoryObj = { ...history(examples.transit, { load: 'loading' }) }
export const HistoryUnavailable: StoryObj = { ...history(examples.transit, { load: 503 }) }
export const HistoryOffline: StoryObj = { ...history(examples.transit, { load: 'offline' }) }
export const NoEligibleTransactions: StoryObj = { ...history(examples.duplicate) }
export const OneMatchingRefund: StoryObj = { ...history(examples.refund) }
export const ReviewedAndUnreviewed: StoryObj = { ...history(examples.transit) }
export const IncomingAndOutgoing: StoryObj = { ...history(examples.savings) }
export const MoreMatches: StoryObj = { ...history(examples.transit, { rules: 'paged' }) }
export const PrivateHistory: StoryObj = {
  ...history(examples.savings),
  globals: { ...phone, privacy: 'hidden' },
}
export const Applying: StoryObj = { ...history(examples.transit, { apply: 'loading' }) }
export const AppliedOnce: StoryObj = { ...history(examples.refund, { apply: 'saved' }) }
export const AppliedSeveral: StoryObj = {
  ...history(examples.transit, { rules: 'recent', apply: 'saved' }),
}
export const AppliedFirstBatch: StoryObj = {
  ...history(examples.transit, { rules: 'paged', apply: 'saved' }),
}
export const SkippedChangedTransaction: StoryObj = {
  ...history(examples.transit, { rules: 'changed', apply: 'saved' }),
}
export const PreviewExpired: StoryObj = { ...history(examples.transit, { apply: 422 }) }
export const ApplyNotConfirmed: StoryObj = { ...history(examples.transit, { apply: 'offline' }) }

function remove(outcome?: Outcome): StoryObj {
  const rule = examples.transit
  const faults =
    outcome && outcome !== 'saved' ? { [`DELETE ${root}/${rule.id}`]: outcome } : undefined
  return list(
    async (dialog, user) => {
      await user.click(await dialog.findByRole('button', { name: label('Delete rule', rule) }))
      const button = await dialog.findByRole('button', { name: 'Delete rule' })
      if (outcome) {
        await user.click(button)
        await feedback(dialog, outcome)
      }
    },
    { faults },
  )
}

export const ConfirmDelete: StoryObj = { ...remove() }
export const Deleting: StoryObj = { ...remove('loading') }
export const Deleted: StoryObj = { ...remove('saved') }
export const DeleteRejected: StoryObj = { ...remove(409) }
export const DeleteNotConfirmed: StoryObj = { ...remove('offline') }

import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { transactionName, type Entry } from '@/utils/ledger'
import { paths } from '@/utils/routes'
import { entries } from './fixtures/ledger'
import { view, type Scenario } from './scenario'

export default { title: 'Dialogs/TransactionDetails' } satisfies Meta

type Action = 'select' | 'partial' | 'exact' | 'type' | 'category'
function details(
  item: Entry,
  action?: Action,
  failure?: NonNullable<Scenario['faults']>[string],
): StoryObj {
  return {
    ...view(paths.Transactions, failure ? { faults: { 'WRITE *': failure } } : {}),
    play: async ({ canvas, canvasElement, userEvent }) => {
      const name = transactionName(item)
      await userEvent.click(
        await canvas.findByRole('button', { name: `Transaction details: ${name}` }),
      )
      const body = within(canvasElement.ownerDocument.body)
      const dialog = within(await body.findByRole('dialog', { name }))
      if (failure) {
        await userEvent.click(
          dialog.getByRole('button', {
            name: item.bank?.matched ? 'Undo match' : 'Save transaction',
          }),
        )
        if (failure !== 'loading') await dialog.findByRole('alert')
      }
      if (action === 'category' || action === 'type') {
        await userEvent.click(
          dialog.getByRole('combobox', {
            name: action === 'category' ? /Category/ : /Transaction type/,
          }),
        )
        await body.findByRole('listbox')
      }
      if (action === 'select' || action === 'partial') {
        const title = dialog.getByText(item.name, { selector: 'span' })
        await userEvent.pointer([
          { keys: '[MouseLeft>]', target: title, offset: 0 },
          { target: title, offset: 5 },
          { keys: '[/MouseLeft]' },
        ])
        const tooltip = await body.findByRole('button', { name: 'Create partial rule' })
        if (action === 'select') return
        await userEvent.click(tooltip)
      }
      if (action === 'exact')
        await userEvent.click(dialog.getByRole('button', { name: 'Create exact rule' }))
      if (action === 'exact' || action === 'partial') {
        const rule = within(await body.findByRole('dialog', { name: 'New rule' }))
        await expect(await rule.findByLabelText('Transaction name')).toHaveValue(
          action === 'exact' ? item.name : item.name.slice(0, 5),
        )
      }
    },
  }
}

export const Expense: StoryObj = details(entries.expense)
export const Refund: StoryObj = details(entries.refund)
export const RefundRule: StoryObj = {
  ...Refund,
  play: async (context) => {
    await Refund.play!(context)
    const body = within(context.canvasElement.ownerDocument.body)
    const { userEvent } = context
    await userEvent.click(body.getByLabelText('Category'))
    await userEvent.click(await body.findByRole('option', { name: /Groceries/ }))
    await userEvent.click(body.getByRole('button', { name: 'Save transaction' }))
    await userEvent.click(await body.findByRole('button', { name: 'Create rule' }))
    const rule = within(await body.findByRole('dialog', { name: 'New rule' }))
    await expect(await rule.findByLabelText('Transaction name')).toHaveValue(entries.refund.name)
    await expect(rule.getByLabelText('Transaction type')).toHaveTextContent('Regular (refund)')
    await expect(rule.getByLabelText('Category')).toHaveTextContent('Groceries')
  },
}
export const Income: StoryObj = details(entries.income)
export const NicknamedByRule: StoryObj = details(entries.nickname)
export const NeedsType: StoryObj = details(entries.credit)
export const Duplicate: StoryObj = details(entries.duplicate)
export const PossibleDuplicate: StoryObj = details(entries.unresolved)
export const ManualTransaction: StoryObj = details(entries.manual)
export const ManualBillPayment: StoryObj = details(entries.early)
export const PossiblePayment: StoryObj = details(entries.hold)
export const MultipleMatches: StoryObj = details(entries.candidate)
export const MatchedPayment: StoryObj = details(entries.paid)
export const OutgoingTransfer: StoryObj = details(entries.transfer)
export const IncomingTransfer: StoryObj = details(entries.incoming)
export const MissingMatch: StoryObj = details(entries.stale)
export const IgnoredMatches: StoryObj = details(entries.ignored)
export const CreditTypes: StoryObj = details(entries.credit, 'type')
export const DebitTypes: StoryObj = details(entries.expense, 'type')
export const CategoryOptions: StoryObj = details(entries.expense, 'category')
export const NameSelection: StoryObj = details(entries.expense, 'select')
export const ExactRule: StoryObj = details(entries.expense, 'exact')
export const PartialRule: StoryObj = details(entries.expense, 'partial')
export const Saving: StoryObj = details(entries.expense, undefined, 'loading')
export const SaveFailed: StoryObj = details(entries.expense, undefined, 422)
export const UndoFailed: StoryObj = details(entries.transfer, undefined, 409)
export const Offline: StoryObj = details(entries.expense, undefined, 'offline')
export const Hidden: StoryObj = { ...NicknamedByRule, globals: { privacy: 'hidden' } }
export const Mobile: StoryObj = {
  ...MultipleMatches,
  globals: { viewport: { value: 'phone', isRotated: false } },
}

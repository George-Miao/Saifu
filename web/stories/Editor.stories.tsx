import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { editorLabels } from '@/components/transaction/Editor'
import { paths } from '@/utils/routes'
import type { ManualKind } from '@/utils/ledger'
import { view, type Scenario } from './scenario'

export default { title: 'Dialogs/EntryEditor' } satisfies Meta

type Options = {
  name?: string
  amount?: string
  date?: string
  category?: string
  repeat?: boolean
  range?: boolean
  days?: string
  submit?: boolean
  failure?: NonNullable<Scenario['faults']>[string]
}

function editor(mode: ManualKind, input: Options = {}): StoryObj {
  const bill = mode === 'bill'
  return {
    ...view(
      bill ? paths.Recurrings : paths.Transactions,
      input.failure ? { faults: { 'POST *': input.failure } } : {},
    ),
    play: async ({ canvas, canvasElement, userEvent }) => {
      const name = editorLabels[mode]
      await canvas.findByRole('main', { busy: false })
      await userEvent.click(canvas.getByRole('button', { name }))
      const body = within(canvasElement.ownerDocument.body)
      const dialog = within(await body.findByRole('dialog', { name }))
      async function choose(label: string, value: string) {
        await userEvent.click(dialog.getByRole('combobox', { name: new RegExp(label) }))
        await userEvent.click(await body.findByRole('option', { name: value }))
      }
      if (input.name)
        await userEvent.type(dialog.getByLabelText(bill ? 'Name' : 'Transaction name'), input.name)
      if (input.amount)
        await userEvent.type(
          dialog.getByLabelText(mode === 'expense' ? 'Expense ($)' : 'Amount ($)'),
          input.amount,
        )
      if (input.date) await userEvent.type(dialog.getByLabelText('Date'), input.date)
      if (input.category) await choose('Category', input.category)
      if (input.repeat) {
        await choose('Frequency', 'Monthly')
        await userEvent.click(await dialog.findByText('Matching rules'))
        if (input.days)
          await userEvent.type(dialog.getByLabelText('Days before or after due date'), input.days)
        if (input.range) {
          await choose('Amount match', 'Range')
          await userEvent.type(dialog.getByLabelText('Minimum ($)'), '20')
          await userEvent.type(dialog.getByLabelText('Maximum ($)'), '35')
          await choose('Name match', 'Partial')
          await userEvent.type(dialog.getByLabelText('Name to match (optional)'), 'WIRELESS')
        }
      }
      if (!input.submit) return
      const save = input.repeat
        ? 'Confirm recurring payment'
        : bill
          ? 'Add bill'
          : 'Save transaction'
      await userEvent.click(dialog.getByRole('button', { name: save }))
      if (input.failure === 'loading') await dialog.findByText(/Saving/)
      else await waitFor(() => expect(dialog.getByRole('alert')).toBeVisible())
    },
  }
}

const expense = { name: 'Produce stand', amount: '16.25' }
const income = { name: 'Freelance design', amount: '570.50' }
const bill = { name: 'Family plan', amount: '25', category: 'Phone' }
export const Expense: StoryObj = editor('expense')
export const Income: StoryObj = editor('income')
export const OneTimeBill: StoryObj = editor('bill')
export const FilledExpense: StoryObj = editor('expense', { ...expense, category: 'Groceries' })
export const FilledIncome: StoryObj = editor('income', income)
export const IncomeSaved: StoryObj = {
  ...FilledIncome,
  play: async (context) => {
    await FilledIncome.play!(context)
    const body = within(context.canvasElement.ownerDocument.body)
    await context.userEvent.click(body.getByRole('button', { name: 'Save transaction' }))
    await context.canvas.findByRole('button', { name: `Transaction details: ${income.name}` })
  },
}
export const BudgetedBill: StoryObj = editor('bill', bill)
export const UnbudgetedBill: StoryObj = editor('bill', { ...bill, category: 'Travel' })
export const Recurring: StoryObj = editor('bill', { ...bill, repeat: true })
export const RecurringWithPayment: StoryObj = editor('bill', {
  name: 'Grove Market', amount: '86.32', category: 'Groceries', repeat: true,
})
export const CustomMatches: StoryObj = editor('bill', {
  ...bill,
  repeat: true,
  days: '3',
  range: true,
})
export const InvalidTolerance: StoryObj = editor('bill', {
  ...bill,
  repeat: true,
  days: '32',
  submit: true,
})
export const MissingName: StoryObj = editor('expense', { submit: true })
export const MissingCategory: StoryObj = editor('expense', { ...expense, submit: true })
export const MissingBillCategory: StoryObj = editor('bill', { ...expense, submit: true })
export const InvalidPrecision: StoryObj = editor('expense', {
  ...expense,
  amount: '21.005',
  submit: true,
})
export const ZeroAmount: StoryObj = editor('income', { ...income, amount: '0', submit: true })
export const OutsideMonth: StoryObj = editor('income', {
  ...income,
  date: '2026-04-30',
  submit: true,
})
export const Saving: StoryObj = editor('income', { ...income, submit: true, failure: 'loading' })
export const Failed: StoryObj = editor('income', { ...income, submit: true, failure: 422 })
export const Offline: StoryObj = editor('income', { ...income, submit: true, failure: 'offline' })
export const Mobile: StoryObj = {
  ...Expense,
  globals: { viewport: { value: 'phone', isRotated: false } },
}

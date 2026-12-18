import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { entryPath } from '@/utils/api'
import type { Entry } from '@/utils/ledger'
import { paths } from '@/utils/routes'
import { entries } from './fixtures/ledger'
import { view, type Scenario } from './scenario'

export default { title: 'Dialogs/Payment' } satisfies Meta

type Result = 'saved' | NonNullable<Scenario['faults']>[string]

function payment(bill: Entry, action: 'pay' | 'skip' = 'pay', result?: Result): StoryObj {
  const faults =
    result && result !== 'saved' ? { [`PUT ${entryPath(bill)}/${action}`]: result } : undefined
  return {
    ...view(paths.Recurrings, { faults }),
    play: async ({ canvas, canvasElement, userEvent }) => {
      const name = `Manage payment: ${bill.name}`
      await userEvent.click(await canvas.findByRole('button', { name }))
      const page = within(canvasElement.ownerDocument.body)
      const dialog = within(await page.findByRole('dialog', { name: 'Record payment' }))
      if (action === 'skip') {
        await userEvent.click(dialog.getByRole('button', { name: 'Skip this bill' }))
        await dialog.findByText('Skip this bill?')
      }
      if (!result) return
      const submit = action === 'pay' ? 'Record payment' : 'Skip this payment only'
      await userEvent.click(dialog.getByRole('button', { name: submit }))
      if (result === 'saved') {
        await waitFor(() => expect(canvas.queryByLabelText(name)).not.toBeInTheDocument())
      } else if (result === 'loading') {
        await dialog.findByRole('button', { name: 'Saving...' })
      } else {
        await dialog.findByRole('alert')
      }
    },
  }
}

export const RecurringBill: StoryObj = { ...payment(entries.bill) }
export const OneTimeBill: StoryObj = { ...payment(entries.oneTime) }
export const PossibleBankPayment: StoryObj = { ...payment(entries.overdue) }
export const SkipRecurringBill: StoryObj = { ...payment(entries.overdue, 'skip') }
export const SkipOneTimeBill: StoryObj = { ...payment(entries.oneTime, 'skip') }
export const RecordingPayment: StoryObj = { ...payment(entries.bill, 'pay', 'loading') }
export const PaymentRecorded: StoryObj = { ...payment(entries.bill, 'pay', 'saved') }
export const PaymentAlreadySettled: StoryObj = { ...payment(entries.overdue, 'pay', 404) }
export const PaymentDateRejected: StoryObj = { ...payment(entries.oneTime, 'pay', 422) }
export const PaymentNotConfirmed: StoryObj = { ...payment(entries.bill, 'pay', 'offline') }
export const SkippingPayment: StoryObj = { ...payment(entries.bill, 'skip', 'loading') }
export const PaymentSkipped: StoryObj = { ...payment(entries.bill, 'skip', 'saved') }
export const SkipAlreadySettled: StoryObj = { ...payment(entries.oneTime, 'skip', 404) }
export const SkipRejected: StoryObj = { ...payment(entries.oneTime, 'skip', 422) }
export const SkipNotConfirmed: StoryObj = { ...payment(entries.bill, 'skip', 'offline') }
export const PrivateOnPhone: StoryObj = {
  ...payment(entries.overdue),
  globals: { privacy: 'hidden', viewport: { value: 'phone', isRotated: false } },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { category } from '@/utils/categories'
import { transactionName, type Entry } from '@/utils/ledger'
import { paths } from '@/utils/routes'
import { entries } from './fixtures/ledger'
import { view, type Scenario } from './scenario'

export default { title: 'Dialogs/CategoryPicker' } satisfies Meta

function picker(
  item: Entry,
  options: {
    search?: string
    create?: boolean
    failure?: NonNullable<Scenario['faults']>[string]
  } = {},
): StoryObj {
  return {
    ...view(paths.Transactions, options.failure ? { faults: { 'PUT *': options.failure } } : {}),
    play: async ({ canvas, canvasElement, userEvent }) => {
      const name = `Change category for ${transactionName(item)}: ${category(item.category).label}`
      await userEvent.click(await canvas.findByRole('button', { name }))
      const body = within(canvasElement.ownerDocument.body)
      const dialog = within(await body.findByRole('dialog', { name: 'Choose category' }))
      if (options.search) await userEvent.type(dialog.getByRole('searchbox'), options.search)
      if (options.create) {
        await userEvent.click(dialog.getByRole('button', { name: 'New category' }))
        const create = within(await body.findByRole('dialog', { name: 'New category' }))
        await expect(create.getByLabelText('Category name')).toHaveValue(options.search ?? '')
      }
      if (options.failure) {
        await userEvent.click(dialog.getByRole('button', { name: 'Dining' }))
        if (options.failure !== 'loading') await dialog.findByRole('alert')
      }
    },
  }
}

export const BankTransaction: StoryObj = picker(entries.expense)
export const Assigned: StoryObj = {
  ...BankTransaction,
  play: async (context) => {
    await BankTransaction.play!(context)
    const body = within(context.canvasElement.ownerDocument.body)
    await context.userEvent.click(body.getByRole('button', { name: 'Dining' }))
    await context.canvas.findByRole('button', {
      name: `Change category for Grove Market: ${category('Dining').label}`,
    })
    await body.findByRole('button', { name: 'Create rule' })
  },
}
export const RuleFromNickname: StoryObj = {
  ...picker(entries.nickname),
  play: async (context) => {
    await picker(entries.nickname).play!(context)
    const body = within(context.canvasElement.ownerDocument.body)
    await context.userEvent.click(body.getByRole('button', { name: 'Dining' }))
    await context.userEvent.click(await body.findByRole('button', { name: 'Create rule' }))
    const rule = within(await body.findByRole('dialog', { name: 'New rule' }))
    await expect(await rule.findByLabelText('Transaction name')).toHaveValue(entries.nickname.name)
    await expect(rule.getByLabelText('Category')).toHaveTextContent('Dining')
  },
}
export const JumpToCategory: StoryObj = {
  ...BankTransaction,
  play: async (context) => {
    await BankTransaction.play!(context)
    const body = within(context.canvasElement.ownerDocument.body)
    await context.userEvent.click(
      body.getByRole('link', { name: `View category: ${category('Dining').label}` }),
    )
    await body.findByRole('button', { name: 'Rename category: Dining' })
  },
}
export const Manual: StoryObj = picker(entries.manual)
export const MatchedBill: StoryObj = picker(entries.paid)
export const Uncategorized: StoryObj = picker(entries.uncategorized)
export const NameSearch: StoryObj = picker(entries.expense, { search: 'gro' })
export const EmojiSearch: StoryObj = picker(entries.expense, { search: category('Coffee').emoji })
export const NoResults: StoryObj = picker(entries.expense, { search: 'Bakery' })
export const CreateFromSearch: StoryObj = picker(entries.expense, {
  search: 'Bakery',
  create: true,
})
export const Saving: StoryObj = picker(entries.expense, { failure: 'loading' })
export const Conflict: StoryObj = picker(entries.expense, { failure: 409 })
export const Offline: StoryObj = picker(entries.expense, { failure: 'offline' })
export const Mobile: StoryObj = {
  ...BankTransaction,
  globals: { viewport: { value: 'phone', isRotated: false } },
}

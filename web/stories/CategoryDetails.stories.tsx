import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { categoryHref, groupHref, paths } from '@/utils/routes'
import { view } from './scenario'

export default {
  title: 'Components/CategoryDetails',
  globals: { viewport: { value: 'desktop', isRotated: false } },
} satisfies Meta

const all = paths.Categories
const dining = categoryHref('Dining')
const home = groupHref('home')
const phone = { viewport: { value: 'phone', isRotated: false } }
const pending = { faults: { 'GET /api/month': 'loading' } } as const
const historyLoading = { faults: { 'GET /api/categories/history': 'loading' } } as const
const historyFailed = { faults: { 'GET /api/categories/history': 503 } }

export const AllCategories: StoryObj = { ...view(all) }
export const PendingAll: StoryObj = { ...view(all, pending) }
export const PendingSelected: StoryObj = { ...view(dining, pending) }
export const LoadingHistory: StoryObj = { ...view(dining, historyLoading) }
export const HistoryUnavailable: StoryObj = { ...view(dining, historyFailed) }
export const NoCategories: StoryObj = { ...view(all, { month: 'empty' }) }
export const PreviousMonthComparison: StoryObj = { ...view(all, { month: 'unbudgeted' }) }
export const CategoryComparison: StoryObj = { ...view(dining, { month: 'unbudgeted' }) }
export const OverBudget: StoryObj = { ...view(dining) }
export const UnderBudget: StoryObj = { ...view(categoryHref('Groceries')) }
export const NoBudgetSet: StoryObj = { ...view(categoryHref('Travel')) }
export const NoTransactions: StoryObj = { ...view(categoryHref('Books')) }
export const ExpectedBills: StoryObj = { ...view(categoryHref('Utilities')) }
export const PaidBill: StoryObj = { ...view(categoryHref('Subscriptions')) }
export const NetRefunds: StoryObj = { ...view(categoryHref('Travel'), { month: 'refunds' }) }
export const Uncategorized: StoryObj = { ...view(categoryHref('')) }
export const GroupWithUnassignedBudget: StoryObj = { ...view(home) }
export const GroupFullyAllocated: StoryObj = { ...view(groupHref('leisure')) }
export const GroupOverBudget: StoryObj = { ...view(home, { month: 'over' }) }
export const LongName: StoryObj = {
  ...view(categoryHref('Continuing education and professional development'), { month: 'long' }),
}
export const HiddenChartBudget: StoryObj = { ...view(dining), globals: { privacy: 'hidden' } }

export const ChartTooltip: StoryObj = {
  ...view(dining),
  play: async ({ canvas, userEvent }) => {
    await userEvent.hover(await canvas.findByRole('button', { name: /^Apr 2026:/ }))
  },
}

function april(
  result: 'transactions' | 'empty' | 'loading' | 'error' = 'transactions',
): StoryObj['play'] {
  return async ({ canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body)
    await userEvent.click(await body.findByRole('button', { name: /^Apr 2026:/ }))
    await body.findByRole('heading', { name: 'April 2026', level: 3 })
    if (result === 'transactions')
      await body.findAllByRole('button', { name: /^Transaction details:/ })
    if (result === 'empty') await body.findByText('No transactions this month.')
    if (result === 'error') await body.findByRole('button', { name: 'Retry transactions' })
  }
}

export const CurrentMonthAllTransactions: StoryObj = {
  ...view(all),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: /^May 2026:/ }))
    await canvas.findByRole('heading', { name: 'May 2026', level: 3 })
  },
}
export const AprilAllTransactions: StoryObj = { ...view(all), play: april() }
export const AprilGroupTransactions: StoryObj = { ...view(home), play: april() }
export const AprilCategoryTransactions: StoryObj = { ...view(dining), play: april() }
export const AprilWithoutTransactions: StoryObj = {
  ...view(categoryHref('Books')),
  play: april('empty'),
}
export const AprilTransactionsLoading: StoryObj = {
  ...view(dining, { faults: { 'GET /api/month?month=2026-04': 'loading' } }),
  play: april('loading'),
}
export const AprilTransactionsUnavailable: StoryObj = {
  ...view(dining, { faults: { 'GET /api/month?month=2026-04': 503 } }),
  play: april('error'),
}

function sortTransactions(label?: string): StoryObj {
  return {
    ...view(dining),
    play: async ({ canvas, canvasElement, userEvent }) => {
      await userEvent.click(await canvas.findByRole('button', { name: /^Sort transactions:/ }))
      const body = within(canvasElement.ownerDocument.body)
      const choice = await body.findByRole('menuitemradio', { name: label ?? 'Newest first' })
      if (label) await userEvent.click(choice)
    },
  }
}

export const TransactionSortMenu: StoryObj = { ...sortTransactions() }
export const LargestTransactionsFirst: StoryObj = { ...sortTransactions('Largest amount') }
export const OldestTransactionsFirst: StoryObj = { ...sortTransactions('Oldest first') }

function adjustBudget(key: string, fault?: 'loading' | 'offline'): StoryObj {
  return {
    ...view(dining, fault ? { faults: { 'POST /api/categories': fault } } : {}),
    globals: { privacy: 'visible' },
    play: async ({ canvas, userEvent }) => {
      const slider = await canvas.findByRole('slider', { name: 'Monthly chart budget for Dining' })
      const original = slider.getAttribute('aria-valuenow')
      slider.focus()
      await userEvent.keyboard(key)
      if (fault === 'offline') await canvas.findByRole('alert')
      else await waitFor(() => expect(slider.getAttribute('aria-valuenow')).not.toBe(original))
    },
  }
}

export const ChartBudgetRaised: StoryObj = { ...adjustBudget('{End}') }
export const ChartBudgetCleared: StoryObj = { ...adjustBudget('{Home}') }
export const ChartBudgetSaving: StoryObj = { ...adjustBudget('{PageUp}', 'loading') }
export const ChartBudgetSaveFailed: StoryObj = { ...adjustBudget('{PageUp}', 'offline') }
export const EditGroupFromChart: StoryObj = {
  globals: { privacy: 'visible' },
  ...view(home),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const details = await canvas.findByRole('complementary', { name: 'Category details' })
    await userEvent.click(await within(details).findByTitle('Edit budget'))
    await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Edit group' })
  },
}

function rename(name?: string, result?: 'loading' | 'saved' | number): StoryObj {
  const faults = result && result !== 'saved' ? { 'PUT /api/categories': result } : undefined
  return {
    ...view(dining, { faults }),
    play: async ({ canvas, userEvent }) => {
      await userEvent.click(await canvas.findByRole('button', { name: 'Rename category: Dining' }))
      const field = await canvas.findByRole('textbox', { name: 'Category name' })
      if (name === undefined) return
      // user-event skips contenteditable="plaintext-only". Use the browser's native edit on the selected name.
      field.ownerDocument.execCommand(name ? 'insertText' : 'delete', false, name)
      await userEvent.keyboard('{Enter}')
      if (result === 'loading')
        await canvas.findByRole('textbox', { name: 'Category name', busy: true })
      else if (result === 'saved')
        await canvas.findByRole('button', { name: `Rename category: ${name}` })
      else await canvas.findByRole('alert')
    },
  }
}

export const EditingName: StoryObj = { ...rename() }
export const NameRequired: StoryObj = { ...rename('') }
export const NameAlreadyUsed: StoryObj = { ...rename('Groceries') }
export const SavingName: StoryObj = { ...rename('Restaurants', 'loading') }
export const RenameFailed: StoryObj = { ...rename('Restaurants', 503) }
export const Renamed: StoryObj = { ...rename('Restaurants', 'saved') }

export const PhonePendingDrawer: StoryObj = { ...view(dining, pending), globals: phone }
export const PhoneCategoryDrawer: StoryObj = { ...view(dining), globals: phone }
export const PhoneGroupDrawer: StoryObj = { ...view(home), globals: phone }
export const PhoneUncategorized: StoryObj = { ...view(categoryHref('')), globals: phone }
export const PhoneHistoryLoading: StoryObj = { ...view(home, historyLoading), globals: phone }
export const PhoneHistoryUnavailable: StoryObj = { ...view(dining, historyFailed), globals: phone }
export const PhonePastMonth: StoryObj = { ...view(dining), globals: phone, play: april() }
export const TabletGroupDrawer: StoryObj = {
  ...view(groupHref('leisure')),
  globals: { viewport: { value: 'tablet', isRotated: false } },
}

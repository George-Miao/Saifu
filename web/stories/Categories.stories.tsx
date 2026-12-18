import type { Meta, StoryObj } from '@storybook/react-vite'
import { within } from 'storybook/test'
import { category } from '@/utils/categories'
import { categoryHref, groupHref, paths } from '@/utils/routes'
import { month } from './fixtures/ledger'
import { view } from './scenario'

export default { title: 'Views/Categories' } satisfies Meta

const page = paths.Categories
const phone = { viewport: { value: 'phone', isRotated: false } }

export const GroupedBudgets: StoryObj = { ...view(page), name: 'Grouped budgets by most spent' }
export const Loading: StoryObj = { ...view(page, { faults: { 'GET /api/month': 'loading' } }) }
export const LedgerUnavailable: StoryObj = {
  ...view(page, { faults: { 'GET /api/month': 'offline' } }),
}
export const Empty: StoryObj = { ...view(page, { month: 'empty' }) }
export const NoBudgets: StoryObj = { ...view(page, { month: 'unbudgeted' }) }
export const PreviousMonthLoading: StoryObj = {
  ...view(page, { month: 'unbudgeted', faults: { 'GET /api/categories/history': 'loading' } }),
}
export const PreviousMonthUnavailable: StoryObj = {
  ...view(page, { month: 'unbudgeted', faults: { 'GET /api/categories/history': 503 } }),
}
export const OverBudget: StoryObj = { ...view(page, { month: 'over' }) }
export const ExactlyOnBudget: StoryObj = { ...view(page, { month: 'balanced' }) }
export const AllBillsPaid: StoryObj = { ...view(page, { month: 'paid' }) }
export const Refunds: StoryObj = { ...view(page, { month: 'refunds' }) }
export const LongNames: StoryObj = { ...view(page, { month: 'long' }) }
export const SelectedGroup: StoryObj = { ...view(groupHref('home')) }
export const SelectedGroupMember: StoryObj = { ...view(categoryHref('Utilities')) }
export const SelectedCategory: StoryObj = { ...view(categoryHref('Dining')) }
export const MissingCategory: StoryObj = { ...view(categoryHref('Former membership')) }
export const AmountsHidden: StoryObj = { ...view(page), globals: { privacy: 'hidden' } }
export const Dark: StoryObj = { ...view(page), globals: { theme: 'dark' } }

function changeMonth(direction: 'Previous' | 'Next', label: string): StoryObj {
  return {
    ...view(page),
    play: async ({ canvas, userEvent }) => {
      await canvas.findByRole('main', { busy: false })
      await userEvent.click(canvas.getByRole('button', { name: `${direction} month` }))
      await canvas.findByText(label)
      await canvas.findByRole('main', { busy: false })
    },
  }
}

export const CompletedMonth: StoryObj = { ...changeMonth('Previous', 'April 2026') }
export const FutureBillsOnly: StoryObj = { ...changeMonth('Next', 'June 2026') }

function search(query: string): StoryObj {
  return {
    ...view(page),
    play: async ({ canvas, userEvent }) => {
      await canvas.findByRole('button', { name: 'Collapse Home' })
      await userEvent.click(canvas.getByRole('searchbox', { name: 'Search categories' }))
      await userEvent.paste(query)
    },
  }
}

export const SearchByName: StoryObj = { ...search('grocer') }
export const SearchByEmoji: StoryObj = { ...search(category('Dining', month.catalog).emoji) }
export const SearchByGroup: StoryObj = { ...search('home') }
export const SearchByMember: StoryObj = { ...search('utilities') }
export const NoSearchResults: StoryObj = { ...search('Piano lessons') }

function sort(label?: string): StoryObj {
  return {
    ...view(page),
    play: async ({ canvas, canvasElement, userEvent }) => {
      await canvas.findByRole('button', { name: 'Collapse Home' })
      await userEvent.click(canvas.getByRole('button', { name: /^Sort categories:/ }))
      const body = within(canvasElement.ownerDocument.body)
      const choice = await body.findByRole('menuitemradio', { name: label ?? 'Most spent' })
      if (label) {
        await userEvent.click(choice)
        await canvas.findByRole('button', { name: `Sort categories: ${label}` })
      }
    },
  }
}

export const SortMenu: StoryObj = { ...sort() }
export const LeastSpent: StoryObj = { ...sort('Least spent') }
export const HighestBudget: StoryObj = { ...sort('Highest budget') }
export const LowestBudget: StoryObj = { ...sort('Lowest budget') }
export const MostLeft: StoryObj = { ...sort('Most left') }
export const LeastLeft: StoryObj = { ...sort('Least left') }
export const NameAToZ: StoryObj = { ...sort('Name A to Z') }
export const NameZToA: StoryObj = { ...sort('Name Z to A') }

export const Phone: StoryObj = { ...view(page), globals: phone }
export const PhoneEmpty: StoryObj = { ...view(page, { month: 'empty' }), globals: phone }
export const PhoneLongNames: StoryObj = { ...view(page, { month: 'long' }), globals: phone }
export const PhoneSelectedCategory: StoryObj = { ...view(categoryHref('Dining')), globals: phone }
export const PhoneSelectedGroup: StoryObj = { ...view(groupHref('home')), globals: phone }

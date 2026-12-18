import type { Meta, StoryObj } from '@storybook/react-vite'
import { within, waitFor, expect } from 'storybook/test'
import { paths, reviewHref } from '@/utils/routes'
import { view } from './scenario'

export default { title: 'Views/Transactions' } satisfies Meta
const path = paths.Transactions

export const AllTransactions: StoryObj = { ...view(path) }
export const ToReview: StoryObj = { ...view(reviewHref) }
export const AllReviewed: StoryObj = { ...view(reviewHref, { month: 'reviewed' }) }
export const Empty: StoryObj = { ...view(path, { month: 'empty' }) }
export const Loading: StoryObj = { ...view(path, { faults: { 'GET /api/month': 'loading' } }) }
export const Unavailable: StoryObj = { ...view(path, { faults: { 'GET /api/month': 503 } }) }
export const Masked: StoryObj = { ...AllTransactions, globals: { privacy: 'hidden' } }
export const Mobile: StoryObj = {
  ...view(path, { month: 'long' }),
  globals: { viewport: { value: 'phone', isRotated: false } },
}
export const LongLedger: StoryObj = { ...view(path, { month: 'long' }) }
export const CompactNavigation: StoryObj = {
  ...LongLedger,
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole('main', { busy: false })
    canvasElement.ownerDocument.defaultView?.scrollTo(0, 360)
    await waitFor(() =>
      expect(canvas.getByRole('navigation')).toHaveAttribute('data-compact', 'true'),
    )
  },
}

function search(text: string): StoryObj['play'] {
  return async ({ canvas, userEvent }) => {
    await canvas.findByRole('main', { busy: false })
    await userEvent.type(canvas.getByRole('searchbox'), text)
  }
}
export const SearchByNickname: StoryObj = { ...AllTransactions, play: search('morning') }
export const SearchByCategory: StoryObj = { ...AllTransactions, play: search('dining') }
export const NoResults: StoryObj = { ...ToReview, play: search('missing merchant') }

function sortBy(name: string): StoryObj['play'] {
  return async ({ canvas, canvasElement, userEvent }) => {
    await canvas.findByRole('main', { busy: false })
    await userEvent.click(canvas.getByRole('button', { name: /^Sort transactions:/ }))
    const menu = within(canvasElement.ownerDocument.body)
    await userEvent.click(await menu.findByRole('menuitemradio', { name }))
    await canvas.findByRole('button', { name: `Sort transactions: ${name}` })
  }
}
export const Oldest: StoryObj = { ...AllTransactions, play: sortBy('Oldest first') }
export const Largest: StoryObj = { ...AllTransactions, play: sortBy('Largest amount') }
export const Smallest: StoryObj = { ...AllTransactions, play: sortBy('Smallest amount') }
export const Alphabetical: StoryObj = { ...AllTransactions, play: sortBy('Name A to Z') }
export const ReverseAlphabetical: StoryObj = { ...AllTransactions, play: sortBy('Name Z to A') }

const review: StoryObj['play'] = async ({ canvas, userEvent }) => {
  await userEvent.click(
    await canvas.findByRole('button', { name: 'Mark as reviewed: Grove Market' }),
  )
}
export const MarkedReviewed: StoryObj = {
  ...AllTransactions,
  play: async (context) => {
    await review(context)
    await context.canvas.findByRole('button', { name: 'Mark as unreviewed: Grove Market' })
  },
}
export const ReviewPending: StoryObj = {
  ...view(path, { faults: { 'PUT *': 'loading' } }),
  play: review,
}
export const ReviewFailed: StoryObj = { ...view(path, { faults: { 'PUT *': 500 } }), play: review }

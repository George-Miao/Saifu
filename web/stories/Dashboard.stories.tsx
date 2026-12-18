import type { Meta, StoryObj } from '@storybook/react-vite'
import { view } from './scenario'

export default { title: 'Views/Dashboard' } satisfies Meta

export const Overview: StoryObj = { ...view('/') }
export const FirstLaunch: StoryObj = { ...view('/', { month: 'empty' }) }
export const Loading: StoryObj = { ...view('/', { faults: { 'GET /api/month': 'loading' } }) }
export const LedgerUnavailable: StoryObj = { ...view('/', { faults: { 'GET /api/month': 503 } }) }
export const NoBudgets: StoryObj = { ...view('/', { month: 'unbudgeted' }) }
export const OverBudget: StoryObj = { ...view('/', { month: 'over' }) }
export const FullyAllocated: StoryObj = { ...view('/', { month: 'balanced' }) }
export const NetRefunds: StoryObj = { ...view('/', { month: 'refunds' }) }
export const AllCaughtUp: StoryObj = { ...view('/', { month: 'reviewed' }) }
export const AllPaid: StoryObj = { ...view('/', { month: 'paid' }) }
export const LargeAmounts: StoryObj = { ...view('/', { month: 'long' }) }
export const AmountsHidden: StoryObj = { ...Overview, globals: { privacy: 'hidden' } }
export const Dark: StoryObj = { ...Overview, globals: { theme: 'dark' } }
export const Phone: StoryObj = {
  ...Overview,
  globals: { viewport: { value: 'phone', isRotated: false } },
}
export const Tablet: StoryObj = {
  ...Overview,
  globals: { viewport: { value: 'tablet', isRotated: false } },
}

function switchMonth(button: string, label: string): StoryObj['play'] {
  return async ({ canvas, userEvent }) => {
    await canvas.findByText('May 2026')
    await userEvent.click(canvas.getByRole('button', { name: button }))
    await canvas.findByText(label)
    await canvas.findByRole('main', { busy: false })
  }
}
export const PastMonth: StoryObj = {
  ...Overview,
  play: switchMonth('Previous month', 'April 2026'),
}
export const UpcomingMonth: StoryObj = { ...Overview, play: switchMonth('Next month', 'June 2026') }
export const SwitchingMonths: StoryObj = {
  ...view('/', { faults: { 'GET /api/month?month=2026-06': 'loading' } }),
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole('main', { busy: false })
    await userEvent.click(canvas.getByRole('button', { name: 'Next month' }))
    await canvas.findByText('June 2026')
  },
}

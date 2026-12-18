import type { Meta, StoryObj } from '@storybook/react-vite'
import { reviewHref } from '@/utils/routes'
import { view } from './scenario'

export default { title: 'Views/Session' } satisfies Meta

export const CheckingSession: StoryObj = {
  ...view('/', { faults: { 'GET /api/session': 'loading' } }),
}
export const SignedOut: StoryObj = { ...view('/', { faults: { 'GET /api/session': 401 } }) }
export const SignInToReview: StoryObj = {
  ...view(reviewHref, { faults: { 'GET /api/session': 401 } }),
}
export const Offline: StoryObj = { ...view('/', { faults: { 'GET /api/session': 'offline' } }) }
export const Hosted: StoryObj = { ...view('/', { oidc: true }) }
export const ExpiredSession: StoryObj = {
  ...view('/categories', { oidc: true, faults: { 'GET /api/month': 401 } }),
}
export const SignOutError: StoryObj = {
  ...view('/', { oidc: true, faults: { 'POST /api/auth/logout': 503 } }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Sign out' }))
    await canvas.findByText('Could not sign out. Try again.')
  },
}

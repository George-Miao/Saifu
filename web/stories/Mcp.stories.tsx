import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, spyOn, waitFor, within } from 'storybook/test'
import { Mcp } from '@/components/Mcp'
import app from '@/styles/app.module.css'
import type { McpScenario } from './fixtures/accounts'
import type { Scenario } from './scenario'

const meta = {
  title: 'Components/MCP',
  component: Mcp,
  args: { ready: true },
  decorators: [
    (Story) => (
      <div className={app.app} style={{ paddingTop: 'var(--gap)' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Mcp>
export default meta

type Story = StoryObj<typeof meta>
type Context = Parameters<NonNullable<Story['play']>>[0]
type Action = 'Create' | 'Rotate' | 'Revoke'

function settings(mcp: McpScenario, faults?: Scenario['faults']) {
  return { parameters: { saifu: { mcp, faults } } }
}

async function copy(
  context: Context,
  scope: Context['canvas'],
  field: 'MCP URL' | 'MCP token',
  manual: boolean,
) {
  if (manual)
    spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
      new DOMException('Clipboard blocked', 'NotAllowedError'),
    )
  await context.userEvent.click(await scope.findByRole('button', { name: `Copy ${field}` }))
  const feedback = await scope.findByRole('status')
  await expect(feedback).toHaveTextContent(manual ? 'Copy it manually.' : `${field} copied`)
}

export const ReadAndWrite: Story = { ...settings('enabled') }
export const Off: Story = { ...settings('off') }
export const WaitingForSession: Story = { args: { ready: false } }
export const Loading: Story = { ...settings('enabled', { 'GET /api/settings/mcp': 'loading' }) }
export const LoadError: Story = { ...settings('enabled', { 'GET /api/settings/mcp': 'offline' }) }
export const UrlCopied: Story = {
  ...settings('enabled'),
  play: (context) => copy(context, context.canvas, 'MCP URL', false),
}
export const ManualUrlCopy: Story = {
  ...settings('off'),
  play: (context) => copy(context, context.canvas, 'MCP URL', true),
}

async function prompt({ canvas, canvasElement, userEvent }: Context, action: Action) {
  const name = action === 'Revoke' ? 'Revoke MCP token' : `${action} token`
  await userEvent.click(await canvas.findByRole('button', { name }))
  const page = within(canvasElement.ownerDocument.body)
  return within(await page.findByRole('dialog', { name: `${action} MCP token?` }))
}

async function confirm(context: Context, action: Action) {
  const modal = await prompt(context, action)
  await context.userEvent.click(modal.getByRole('button', { name: `${action} token` }))
  return modal
}

function issue(
  action: 'Create' | 'Rotate',
  result: 'reveal' | 'copied' | 'manual' | 'closed' = 'reveal',
): Story {
  return {
    ...settings(action === 'Create' ? 'off' : 'enabled'),
    play: async (context) => {
      const modal = await confirm(context, action)
      const token = await modal.findByRole('textbox', { name: 'MCP token' })
      if (result === 'closed') {
        await context.userEvent.click(modal.getByRole('button', { name: 'Done' }))
        await waitFor(() => expect(token).not.toBeInTheDocument())
        await context.canvas.findByRole('button', { name: 'Rotate token' })
      } else if (result !== 'reveal') await copy(context, modal, 'MCP token', result === 'manual')
    },
  }
}

export const ConfirmCreation: Story = {
  ...settings('off'),
  play: async (context) => {
    await prompt(context, 'Create')
  },
}
export const ConfirmRotation: Story = {
  ...settings('enabled'),
  play: async (context) => {
    await prompt(context, 'Rotate')
  },
}
export const ConfirmRevocation: Story = {
  ...settings('enabled'),
  play: async (context) => {
    await prompt(context, 'Revoke')
  },
}
export const Saving: Story = {
  ...settings('enabled', { 'POST /api/settings/mcp': 'loading' }),
  play: async (context) => {
    const modal = await confirm(context, 'Rotate')
    await modal.findByRole('button', { name: /^Saving/ })
  },
}
export const OneTimeToken: Story = { ...issue('Create') }
export const RotatedToken: Story = { ...issue('Rotate') }
export const TokenCopied: Story = { ...issue('Create', 'copied') }
export const ManualTokenCopy: Story = { ...issue('Rotate', 'manual') }
export const TokenHiddenAfterClosing: Story = { ...issue('Create', 'closed') }
export const Revoked: Story = {
  ...settings('enabled'),
  play: async (context) => {
    await confirm(context, 'Revoke')
    await context.canvas.findByRole('button', { name: 'Create token' })
  },
}
export const RevisionConflict: Story = {
  ...settings('conflict'),
  play: async (context) => {
    await confirm(context, 'Rotate')
    await context.canvas.findByRole('alert')
  },
}
export const ChangeNotConfirmed: Story = {
  ...settings('enabled', { 'POST /api/settings/mcp': 'offline' }),
  play: async (context) => {
    await confirm(context, 'Revoke')
    await context.canvas.findByRole('alert')
  },
}
export const TokenOnPhone: Story = {
  ...issue('Create'),
  globals: { viewport: { value: 'phone', isRotated: false }, theme: 'dark' },
}

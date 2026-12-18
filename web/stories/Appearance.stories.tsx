import type { Meta, StoryObj } from '@storybook/react-vite'
import { Eye, EyeOff } from 'lucide-react'
import { within } from 'storybook/test'
import { Appearance } from '@/components/Appearance'
import { IconButton } from '@/components/IconButton'
import { useNumbers } from '@/components/Numbers'
import app from '@/styles/app.module.css'
import editor from '@/styles/forms.module.css'

export default {
  title: 'Components/Appearance',
  decorators: [
    (Story) => (
      <section className={app.card} style={{ maxWidth: 380, margin: '32px auto' }}>
        <Story />
      </section>
    ),
  ],
} satisfies Meta

function Theme({ defaultTheme }: React.ComponentProps<typeof Appearance>) {
  return (
    <div className={app.heading}>
      <h2>Appearance</h2>
      <Appearance defaultTheme={defaultTheme} />
    </div>
  )
}

export const System: StoryObj = { render: () => <Theme defaultTheme="system" /> }
export const Light: StoryObj = {
  globals: { theme: 'light' },
  render: () => <Theme defaultTheme="light" />,
}
export const Dark: StoryObj = {
  globals: { theme: 'dark' },
  render: () => <Theme defaultTheme="dark" />,
}
export const ThemeMenuOpen: StoryObj = {
  ...System,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /^Appearance:/ }))
    await within(canvasElement.ownerDocument.body).findByRole('menuitemradio', { name: 'Dark' })
  },
}

function Amounts() {
  const { hidden, money, toggle } = useNumbers()
  return (
    <>
      <div className={app.heading}>
        <h2>Monthly budget</h2>
        <IconButton
          icon={hidden ? EyeOff : Eye}
          label={hidden ? 'Show amounts' : 'Hide amounts'}
          onClick={toggle}
        />
      </div>
      <div className={editor.facts}>
        <span>Budget</span>
        <b>{money(125000)}</b>
        <span>Spent</span>
        <b>{money(128525)}</b>
        <span>Expected</span>
        <b>{money(0)}</b>
        <span>Remaining</span>
        <strong>{money(-3525)}</strong>
      </div>
    </>
  )
}

export const NumberPrivacyVisible: StoryObj = { render: Amounts }
export const NumberPrivacyHidden: StoryObj = { globals: { privacy: 'hidden' }, render: Amounts }

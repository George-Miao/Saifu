import type { Meta, StoryObj } from '@storybook/react-vite'
import { useId, useState } from 'react'
import { cents } from '@/utils/money'
import { AmountInput } from '@/components/Numbers'
import app from '@/styles/app.module.css'
import editor from '@/styles/forms.module.css'

function Amount({
  initial,
  placeholder,
  disabled,
}: {
  initial: string
  placeholder?: string
  disabled: boolean
}) {
  const [value, setValue] = useState(initial)
  const id = useId()
  const invalid = value !== '' && cents(value) === null
  return (
    <div className={`${app.card} ${editor.popup}`} style={{ maxWidth: 400, margin: '32px auto' }}>
      <fieldset disabled={disabled}>
        <label>
          Amount ($)
          <AmountInput
            name="amount"
            value={value}
            placeholder={placeholder}
            aria-invalid={invalid}
            aria-describedby={invalid ? id : undefined}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        {invalid && (
          <p id={id} className={editor.error} role="alert">
            Enter $0 or more with up to two decimal places.
          </p>
        )}
      </fieldset>
    </div>
  )
}

const meta = {
  title: 'Components/AmountInput',
  args: { initial: '', disabled: false },
  render: (args) => <Amount key={args.initial} {...args} />,
} satisfies Meta<typeof Amount>
export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = {}
export const Optional: Story = { args: { placeholder: 'No budget' } }
export const Zero: Story = { args: { initial: '0' } }
export const WithCents: Story = { args: { initial: '1234.56' } }
export const InvalidPrecision: Story = { args: { initial: '34.567' } }
export const Disabled: Story = { args: { initial: '120.00', disabled: true } }
export const HiddenEmpty: Story = { globals: { privacy: 'hidden' } }
export const Masked: Story = { ...HiddenEmpty, args: { initial: '1234.56' } }
export const RevealedForEditing: Story = {
  ...Masked,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByTitle('Reveal and edit'))
    await canvas.findByRole('textbox', { name: 'Amount ($)' })
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { useId, useState } from 'react'
import { categoryNameError } from '@/utils/categories'
import { cents } from '@/utils/money'
import { InlineEditor } from '@/components/InlineEditor'
import app from '@/styles/app.module.css'
import budget from '@/components/category/BudgetRows.module.css'
import categories from '@/styles/categories.module.css'
import editor from '@/styles/forms.module.css'

const states = ['idle', 'editing', 'saving', 'failed', 'empty'] as const
type Props = { digitsOnly: boolean; state: (typeof states)[number] }

function Example({ digitsOnly, state }: Props) {
  const [saved, setSaved] = useState(digitsOnly ? '250' : 'Dining')
  const [mode, setMode] = useState<Props['state'] | 'focus'>(state)
  const editing = mode !== 'idle' && mode !== 'focus'
  const emptyError = digitsOnly ? 'Enter a whole dollar amount.' : 'Enter a category name.'
  const [error, setError] = useState(
    state === 'failed'
      ? 'Could not save changes. Try again.'
      : state === 'empty'
        ? emptyError
        : undefined,
  )
  const id = useId()
  const saving = state === 'saving'
  const label = digitsOnly ? 'Monthly budget ($)' : 'Category name'
  const className = digitsOnly ? budget.amount : categories.rename

  function commit(next: string, returnFocus: boolean) {
    if (digitsOnly) {
      if (cents(next) === null) return setError(emptyError)
    } else {
      const message = categoryNameError(next, { Groceries: null }, saved)
      if (message) return setError(message)
    }
    setSaved(next)
    setMode(returnFocus ? 'focus' : 'idle')
  }

  return (
    <section className={app.card} style={{ maxWidth: 420, margin: '32px auto' }}>
      <div className={categories.detailHead}>
        <h2>
          {editing ? (
            <span className={className}>
              {digitsOnly && '$'}
              <InlineEditor
                value={mode === 'empty' ? '' : saved}
                aria-label={label}
                aria-invalid={!!error}
                aria-describedby={error ? id : undefined}
                saving={saving}
                digitsOnly={digitsOnly}
                onInput={() => setError(undefined)}
                onCommit={commit}
                onCancel={() => setMode('focus')}
              />
            </span>
          ) : (
            <button
              className={className}
              autoFocus={mode === 'focus'}
              aria-label={`Edit ${label}`}
              onClick={() => {
                setError(undefined)
                setMode('editing')
              }}
            >
              {digitsOnly && '$'}
              {saved}
            </button>
          )}
        </h2>
      </div>
      {editing && error && (
        <p role="alert" className={editor.error} id={id}>
          {error}
        </p>
      )}
      <div className={editor.note}>
        {saving
          ? 'Saving...'
          : editing
            ? 'Enter to save, Escape to cancel.'
            : 'Select the value to edit.'}
      </div>
    </section>
  )
}

const meta = {
  title: 'Components/InlineEditor',
  args: { digitsOnly: false, state: 'editing' },
  argTypes: { state: { control: 'select', options: states } },
  render: (args) => <Example {...args} key={`${args.state}:${args.digitsOnly}`} />,
} satisfies Meta<Props>
export default meta
type Story = StoryObj<typeof meta>

export const ClickToEdit: Story = { args: { state: 'idle' } }
export const EditingText: Story = {}
export const DigitsOnly: Story = { args: { digitsOnly: true } }
export const Saving: Story = { args: { state: 'saving' } }
export const SaveFailed: Story = { args: { state: 'failed' } }
export const EmptyAmount: Story = { args: { state: 'empty', digitsOnly: true } }

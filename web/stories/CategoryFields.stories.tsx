import type { Meta, StoryObj } from '@storybook/react-vite'
import { useId, useState } from 'react'
import { within } from 'storybook/test'
import { category, categoryNameError } from '@/utils/categories'
import { CategoryFields, EmojiPicker } from '@/components/category/Fields'
import type { Catalog } from '@/utils/ledger'
import app from '@/styles/app.module.css'
import editor from '@/styles/forms.module.css'

export default {
  title: 'Components/CategoryFields',
  decorators: [
    (Story) => (
      <div className={`${app.card} ${editor.popup}`} style={{ maxWidth: 440, margin: '32px auto' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta

const catalog: Catalog = {
  Dining: null,
  Groceries: null,
  'Weekend trips': category('Cycling').emoji,
  Utilities: null,
}
const names = Object.keys(catalog)

function Fields({ initial = '', first = false }: { initial?: string; first?: boolean }) {
  const [selected, setSelected] = useState(initial)
  const [error, setError] = useState<string>()
  const id = useId()
  return (
    <fieldset
      onChange={({ target }) => {
        if (target instanceof HTMLInputElement && target.name === 'newCategory') {
          setError(categoryNameError(target.value.trim(), first ? {} : catalog, ''))
        }
      }}
    >
      <CategoryFields
        names={first ? [] : names}
        catalog={first ? {} : catalog}
        selected={selected}
        onSelect={(name) => {
          setSelected(name)
          setError(undefined)
        }}
        errorId={error ? id : undefined}
      />
      {error && (
        <p role="alert" id={id} className={editor.error}>
          {error}
        </p>
      )}
    </fieldset>
  )
}

export const FirstCategory: StoryObj = { render: () => <Fields first /> }
export const NewCategory: StoryObj = { render: () => <Fields /> }
export const ExistingCategory: StoryObj = { render: () => <Fields initial="Dining" /> }
export const SavedEmojiOverride: StoryObj = { render: () => <Fields initial="Weekend trips" /> }
export const CategoryChoices: StoryObj = {
  ...ExistingCategory,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('combobox'))
    await within(canvasElement.ownerDocument.body).findByRole('option', { name: 'Groceries' })
  },
}
export const SuggestedEmoji: StoryObj = {
  ...NewCategory,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: 'Category name' }), 'Morning coffee')
  },
}
export const DuplicateName: StoryObj = {
  ...NewCategory,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: 'Category name' }), 'Dining')
    await canvas.findByRole('alert')
  },
}

export const EmojiPickerShortcuts: StoryObj = {
  render: () => <EmojiPicker current={category('Groceries').emoji} />,
}
export const EmojiPickerCurrentOutsideShortcuts: StoryObj = {
  render: () => <EmojiPicker current={category('Transit').emoji} />,
}

function expand(input?: string, collapse = false): StoryObj['play'] {
  return async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'More emojis' }))
    const field = await canvas.findByRole('textbox', { name: 'Search or paste an emoji' })
    if (input) await userEvent.type(field, input)
    if (collapse) await userEvent.click(canvas.getByRole('button', { name: 'Fewer emojis' }))
  }
}

export const EmojiPickerMore: StoryObj = { ...EmojiPickerShortcuts, play: expand() }
export const EmojiPickerCustom: StoryObj = {
  ...EmojiPickerShortcuts,
  play: expand(category('Books').emoji),
}
export const EmojiPickerCustomCollapsed: StoryObj = {
  ...EmojiPickerShortcuts,
  play: expand(category('Books').emoji, true),
}
export const EmojiPickerSearch: StoryObj = { ...EmojiPickerShortcuts, play: expand('coffee') }
export const EmojiPickerNoMatches: StoryObj = { ...EmojiPickerShortcuts, play: expand('xyz') }
export const EmojiPickerMultiple: StoryObj = {
  ...EmojiPickerShortcuts,
  play: expand(category('Books').emoji + category('Coffee').emoji),
}

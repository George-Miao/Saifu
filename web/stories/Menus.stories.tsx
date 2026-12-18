import type { Meta, StoryObj } from '@storybook/react-vite'
import { CalendarDays, CreditCard, Tag } from 'lucide-react'
import { useId, useState } from 'react'
import { within } from 'storybook/test'
import { ChoiceMenu } from '@/components/ChoiceMenu'
import { Dropdown } from '@/components/Dropdown'
import type { TransactionOrder } from '@/utils/ledger'
import { TransactionSort } from '@/components/transaction/Sort'
import app from '@/styles/app.module.css'
import editor from '@/styles/forms.module.css'

export default {
  title: 'Components/Menus',
  decorators: [
    (Story) => (
      <section className={app.card} style={{ maxWidth: 410, margin: '32px auto' }}>
        <Story />
      </section>
    ),
  ],
} satisfies Meta

const groups = {
  date: { label: 'Date', Icon: CalendarDays },
  account: { label: 'Account', Icon: CreditCard },
  category: { label: 'Category', Icon: Tag },
}

function Grouping() {
  const [group, setGroup] = useState<keyof typeof groups>('account')
  return (
    <div className={app.heading}>
      <h2>By {groups[group].label.toLowerCase()}</h2>
      <ChoiceMenu label="Group by" choices={groups} value={group} onChange={setGroup} />
    </div>
  )
}

const openMenu: StoryObj['play'] = async ({ canvas, canvasElement, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: /^(Group by|Sort transactions):/ }))
  await within(canvasElement.ownerDocument.body).findByRole('menuitemradio', { checked: true })
}

export const ChoiceMenuClosed: StoryObj = { render: Grouping }
export const ChoiceMenuOpen: StoryObj = { render: Grouping, play: openMenu }

function Sorting({ order }: { order: TransactionOrder }) {
  const [value, setValue] = useState(order)
  return (
    <div className={app.heading}>
      <h2>Transactions</h2>
      <TransactionSort value={value} onChange={setValue} />
    </div>
  )
}

type SortStory = StoryObj<typeof Sorting>
export const TransactionSortClosed: SortStory = {
  args: { order: 'newest' },
  argTypes: {
    order: {
      control: 'select',
      options: [
        'newest',
        'oldest',
        'largest',
        'smallest',
        'nameAsc',
        'nameDesc',
      ] satisfies TransactionOrder[],
    },
  },
  render: ({ order }) => <Sorting key={order} order={order} />,
}
export const TransactionSortOpen: SortStory = {
  ...TransactionSortClosed,
  args: { order: 'largest' },
  play: openMenu,
}

const accounts = [
  { value: 'checking', label: 'Everyday checking' },
  { value: 'savings', label: 'Rainy day savings' },
  { value: 'archive', label: 'Joint checking (closed)', disabled: true },
  { value: 'card', label: 'North Coast Rewards Platinum Credit Card ending in 0427' },
]

function AccountField({ value, invalid = false }: { value?: string; invalid?: boolean }) {
  const [error, setError] = useState(invalid)
  const id = useId()
  return (
    <div className={editor.popup}>
      <Dropdown
        label="Account"
        name="account"
        items={accounts}
        required
        defaultValue={value}
        placeholder="Select an account"
        aria-invalid={error}
        aria-describedby={error ? id : undefined}
        onChange={() => setError(false)}
      />
      {error && (
        <p className={editor.error} id={id} role="alert">
          Choose an account.
        </p>
      )}
    </div>
  )
}

export const DropdownPlaceholder: StoryObj = { render: () => <AccountField /> }
export const DropdownSelected: StoryObj = { render: () => <AccountField value="checking" /> }
export const DropdownLongLabel: StoryObj = { render: () => <AccountField value="card" /> }
export const DropdownInvalid: StoryObj = { render: () => <AccountField invalid /> }
export const DropdownWithDisabledOption: StoryObj = {
  render: () => <AccountField value="savings" />,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('combobox'))
    await within(canvasElement.ownerDocument.body).findByRole('option', {
      name: 'Joint checking (closed)',
    })
  },
}

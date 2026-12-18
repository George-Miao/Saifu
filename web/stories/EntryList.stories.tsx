import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { category, categoryColor } from '@/utils/categories'
import { DatedEntries, TransactionRow } from '@/components/transaction/List'
import type { Entry } from '@/utils/ledger'
import app from '@/styles/app.module.css'
import { entries, ledger, month } from './fixtures/ledger'

type Props = {
  rows: (keyof typeof entries)[]
  width: number
  loading: boolean
  heading: 'h3' | 'h4'
  open: (entry: Entry) => void
  categorize: (entry: Entry) => void
}

function List({ rows, width, loading, heading, open, categorize }: Props) {
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({})
  const [error, setError] = useState(false)
  return (
    <section className={app.card} style={{ maxWidth: width, margin: '24px auto' }}>
      <DatedEntries
        entries={loading ? undefined : rows.map((key) => entries[key])}
        heading={heading}
        pendingRows={7}
        renderEntry={(entry) => {
          const item = { ...entry, reviewed: reviewed[entry.id] ?? entry.reviewed }
          const index = ledger.totals.categories.findIndex(({ name }) => name === item.category)
          return (
            <TransactionRow
              item={item}
              tag={
                item.kind === 'expense' || item.kind === 'refund'
                  ? {
                      ...category(item.category, month.catalog),
                      color: categoryColor(index),
                    }
                  : undefined
              }
              open={open}
              categorize={categorize}
              refresh={() => setReviewed({ ...reviewed, [item.id]: !item.reviewed })}
              setError={setError}
            />
          )
        }}
      />
      {error && <p role="alert">Could not save this change. Refresh and try again.</p>}
    </section>
  )
}

const meta = {
  title: 'Components/EntryList',
  component: List,
  args: {
    width: 940,
    heading: 'h3',
    loading: false,
    rows: [
      'expense',
      'credit',
      'nickname',
      'manual',
      'uncategorized',
      'refund',
      'reviewed',
      'income',
    ],
    open: fn(),
    categorize: fn(),
  },
  argTypes: {
    rows: {
      control: 'multi-select',
      options: Object.keys(entries).filter(
        (key) => entries[key as keyof typeof entries].kind !== 'bill',
      ),
    },
    width: { control: { type: 'range', min: 300, max: 1200 } },
    heading: { control: 'radio', options: ['h3', 'h4'] },
  },
} satisfies Meta<Props>
export default meta
type Story = StoryObj<typeof meta>

export const DatedTransactions: Story = {}
export const Skeleton: Story = { args: { loading: true } }
export const Compact: Story = { args: { width: 440, heading: 'h4' } }
export const Mobile: Story = { globals: { viewport: { value: 'phone', isRotated: false } } }
export const Masked: Story = { globals: { privacy: 'hidden' } }
export const SameDay: Story = { args: { rows: ['expense', 'credit', 'nickname'] } }
export const ManualAndBillPayments: Story = { args: { rows: ['manual', 'paid', 'early'] } }
export const Matched: Story = { args: { rows: ['transfer', 'incoming', 'duplicate', 'ignored'] } }
export const NeedsReview: Story = {
  args: { rows: ['hold', 'candidate', 'stale', 'credit', 'unresolved'] },
}
export const Reviewed: Story = { args: { rows: ['reviewed', 'groceries'] } }

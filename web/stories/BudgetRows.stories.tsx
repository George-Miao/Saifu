import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { BudgetRows } from '@/components/category/BudgetRows'
import { spendingRows } from '@/utils/categories'
import { categoryHref, groupHref, paths } from '@/utils/routes'
import app from '@/styles/app.module.css'
import categories from '@/styles/categories.module.css'
import { history, ledger, month } from './fixtures/ledger'
import { view } from './scenario'

export default { title: 'Components/BudgetRows' } satisfies Meta

const editGroup = fn()

// Keep the four forecast colors, an untouched limit with cents, and a bill on the same scale.
function IndividualBudgets({ elapsed = 18 / 31 }: { elapsed?: number }) {
  const [selected, setSelected] = useState<string>()
  const [rows, setRows] = useState(() =>
    spendingRows(month, ledger.totals, history['2026-04'])
      .filter((row) => !row.group)
      .map((row) => (row.key === 'Shopping' ? { ...row, budget: 12975 } : row)),
  )
  return (
    <div className={app.app}>
      <div
        className={categories.page}
        style={{
          gridTemplateColumns: 'minmax(0, 640px)',
          justifyContent: 'center',
          marginBlock: 'var(--gap)',
        }}
      >
        <section className={`${app.card} ${categories.list}`}>
          <BudgetRows
            rows={rows}
            aggregate={false}
            search=""
            selected={selected}
            opensDrawer={false}
            elapsed={elapsed}
            show={(row) => setSelected(row.id)}
            editGroup={editGroup}
            saved={(name, budget) =>
              setRows((current) =>
                current.map((row) => (row.key === name ? { ...row, budget } : row)),
              )
            }
          />
        </section>
      </div>
    </div>
  )
}

export const OnTrackWatchHighAndOver: StoryObj = { render: () => <IndividualBudgets /> }
export const CompletedMonth: StoryObj = { render: () => <IndividualBudgets elapsed={1} /> }
export const Empty: StoryObj = { ...view(paths.Categories, { month: 'empty' }) }
export const NoBudgetsCompareApril: StoryObj = {
  ...view(paths.Categories, { month: 'unbudgeted' }),
}
export const NoExpectedBills: StoryObj = { ...view(paths.Categories, { month: 'paid' }) }
export const NetRefund: StoryObj = { ...view(categoryHref('Travel'), { month: 'refunds' }) }
export const UnusedBudget: StoryObj = { ...view(categoryHref('Books')) }
export const UncategorizedSpend: StoryObj = { ...view(categoryHref('')) }
export const GroupAndUnassignedBudget: StoryObj = { ...view(groupHref('home')) }
export const SelectedGroupMember: StoryObj = { ...view(categoryHref('Utilities')) }
export const CollapsedGroups: StoryObj = {
  ...view(paths.Categories),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Collapse Home' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Collapse Leisure' }))

    const title = canvas.getByTitle('Home')
    await title.ownerDocument.fonts.ready
    // Firefox can ellipsize a fractional overflow that scrollWidth rounds away.
    const text = title.ownerDocument.createRange()
    text.selectNodeContents(title)
    const overflow = text.getBoundingClientRect().width - title.getBoundingClientRect().width
    await expect(overflow).toBeLessThan(0.1)
  },
}
export const MatchInCollapsedGroup: StoryObj = {
  ...view(paths.Categories),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Collapse Home' }))
    await userEvent.type(canvas.getByRole('searchbox', { name: 'Search categories' }), 'Utilities')
  },
}
export const NoMatches: StoryObj = {
  ...view(paths.Categories),
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(
      await canvas.findByRole('searchbox', { name: 'Search categories' }),
      'Instrument hire',
    )
    await canvas.findByText('No matching categories.')
  },
}
export const LongNamesAndAmounts: StoryObj = { ...view(paths.Categories, { month: 'long' }) }
export const AmountsHidden: StoryObj = { ...view(paths.Categories), globals: { privacy: 'hidden' } }

function edit(amount?: string, fault?: 'loading' | 'offline'): StoryObj {
  return {
    ...OnTrackWatchHighAndOver,
    globals: { privacy: 'visible' },
    parameters: { saifu: { faults: fault ? { 'POST /api/categories': fault } : {} } },
    play: async ({ canvas, userEvent }) => {
      const button = { name: /edit budget for Shopping$/ }
      await userEvent.click(await canvas.findByRole('button', button))
      const field = await canvas.findByRole('textbox', { name: 'Monthly budget for Shopping ($)' })
      if (amount === undefined) return
      // InlineEditor selects the amount; user-event skips contenteditable="plaintext-only".
      field.ownerDocument.execCommand(amount ? 'insertText' : 'delete', false, amount)
      await userEvent.keyboard('{Enter}')
      if (!amount || fault === 'offline') await canvas.findByRole('alert')
      else
        await waitFor(() =>
          expect(canvas.getByRole('button', button)).toHaveTextContent(`$${amount}`),
        )
    },
  }
}

export const EditingWithCents: StoryObj = { ...edit() }
export const EmptyAmount: StoryObj = { ...edit('') }
export const SavingInline: StoryObj = { ...edit('150', 'loading') }
export const SavedInline: StoryObj = { ...edit('150') }
export const RemovedBudget: StoryObj = { ...edit('0') }
export const InlineSaveFailed: StoryObj = { ...edit('150', 'offline') }

function slider(failed: boolean): StoryObj {
  return {
    ...OnTrackWatchHighAndOver,
    globals: { privacy: 'visible' },
    parameters: { saifu: { faults: failed ? { 'POST /api/categories': 503 } : {} } },
    play: async ({ canvas, userEvent }) => {
      const input = await canvas.findByRole('slider', { name: 'Dining budget' })
      const original = input.getAttribute('aria-valuetext')
      input.focus()
      await userEvent.keyboard('{PageUp}')
      if (failed) await canvas.findByRole('alert')
      else await waitFor(() => expect(input.getAttribute('aria-valuetext')).not.toBe(original))
    },
  }
}

export const SliderAdjustment: StoryObj = { ...slider(false) }
export const SliderSaveFailed: StoryObj = { ...slider(true) }
export const Phone: StoryObj = {
  ...OnTrackWatchHighAndOver,
  globals: { viewport: { value: 'phone', isRotated: false } },
}
export const PhoneInlineEdit: StoryObj = {
  ...EditingWithCents,
  globals: { ...Phone.globals, ...EditingWithCents.globals },
}

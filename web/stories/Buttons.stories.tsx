import type { Meta, StoryObj } from '@storybook/react-vite'
import { Check, Circle, Copy, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { IconButton } from '@/components/IconButton'
import app from '@/styles/app.module.css'

export default {
  title: 'Components/IconButton',
  parameters: { layout: 'centered' },
} satisfies Meta

function DraftActions({ disabled }: { disabled: boolean }) {
  const [drafts, setDrafts] = useState(2)
  return (
    <div className={`${app.card} ${app.tools}`}>
      <output>
        {drafts} {drafts === 1 ? 'draft' : 'drafts'}
      </output>
      <IconButton
        icon={Undo2}
        label="Restore original drafts"
        disabled={disabled}
        onClick={() => setDrafts(2)}
      />
      <IconButton
        icon={Copy}
        tone="accent"
        label="Duplicate draft"
        disabled={disabled || !drafts}
        onClick={() => setDrafts(drafts + 1)}
      />
      <IconButton
        icon={Trash2}
        tone="danger"
        label="Delete draft"
        disabled={disabled || !drafts}
        onClick={() => setDrafts(drafts - 1)}
      />
    </div>
  )
}

export const DefaultAccentAndDanger: StoryObj<typeof DraftActions> = {
  args: { disabled: false },
  render: DraftActions,
}

export const Disabled: StoryObj<typeof DraftActions> = {
  args: { disabled: true },
  render: DraftActions,
}

function Review({ reviewed, busy }: { reviewed: boolean; busy: boolean }) {
  const [done, setDone] = useState(reviewed)
  const title = done ? 'Mark as unreviewed' : 'Mark as reviewed'
  return (
    <div className={`${app.card} ${app.tools}`}>
      Grove Market
      <IconButton
        icon={done ? Check : Circle}
        label={`${title}: Grove Market`}
        title={title}
        data-done={done}
        aria-busy={busy}
        aria-disabled={busy}
        onClick={() => !busy && setDone(!done)}
      />
    </div>
  )
}

type ReviewStory = StoryObj<typeof Review>
const review: ReviewStory['render'] = (args) => <Review key={String(args.reviewed)} {...args} />

export const Unreviewed: ReviewStory = { args: { reviewed: false, busy: false }, render: review }
export const Reviewed: ReviewStory = { args: { reviewed: true, busy: false }, render: review }
export const Busy: ReviewStory = { args: { reviewed: false, busy: true }, render: review }

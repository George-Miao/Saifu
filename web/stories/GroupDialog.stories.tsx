import { useState } from 'react'
import type { Meta, StoryContext, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { GroupDialog } from '@/components/category/GroupDialog'
import { groupHref, paths } from '@/utils/routes'
import { getMonth } from './fixtures/ledger'
import { view, type Scenario } from './scenario'

export default { title: 'Dialogs/Group' } satisfies Meta

type Interaction = (
  dialog: StoryContext['canvas'],
  user: StoryContext['userEvent'],
) => Promise<void>
type Fault = NonNullable<Scenario['faults']>[string]
type Group = 'Home' | 'Leisure'
const phone = { viewport: { value: 'phone', isRotated: false } }
const extra = /^Unassigned budget/

function editor(group?: Group, interact?: Interaction, faults?: Scenario['faults']): StoryObj {
  return {
    ...view(group ? groupHref(group.toLowerCase()) : paths.Categories, { faults }),
    play: async ({ canvasElement, userEvent }) => {
      const body = within(canvasElement.ownerDocument.body)
      const name = group ? `Edit group: ${group}` : 'New group'
      const trigger = await body.findByRole('button', { name })
      await waitFor(() => expect(trigger).toBeEnabled())
      await userEvent.click(trigger)
      const dialog = await body.findByRole('dialog', { name: group ? 'Edit group' : 'New group' })
      await interact?.(within(dialog), userEvent)
    },
  }
}

export const NewGroup: StoryObj = { ...editor() }
const empty = view(paths.Categories, { month: 'empty' })
export const NoCategories: StoryObj = {
  ...empty,
  render: function EmptyGroup() {
    const [open, setOpen] = useState(true)
    const close = () => setOpen(false)
    return (
      <>
        {empty.render()}
        {open && <GroupDialog month={getMonth('empty')} close={close} saved={close} />}
      </>
    )
  },
}
export const EditGroup: StoryObj = { ...editor('Home') }
export const FullyAllocated: StoryObj = { ...editor('Leisure') }
export const NoBudgets: StoryObj = {
  ...editor(),
  ...view(paths.Categories, { month: 'unbudgeted' }),
}

function search(query: string, group?: Group): StoryObj {
  return editor(group, async (dialog, user) => {
    await user.type(dialog.getByRole('searchbox', { name: 'Search categories' }), query)
  })
}

export const SelectedMember: StoryObj = { ...search('Utilities', 'Home') }
export const BelongsToAnotherGroup: StoryObj = { ...search('Housing') }
export const NoMatchingCategories: StoryObj = { ...search('Concerts') }

const fillNewGroup: Interaction = async (dialog, user) => {
  await user.type(dialog.getByRole('textbox', { name: 'Group name' }), 'Food')
  await user.click(dialog.getByRole('checkbox', { name: /Dining/ }))
  await user.click(dialog.getByRole('checkbox', { name: /Groceries/ }))
  await user.type(dialog.getByRole('textbox', { name: extra }), '24.50')
}

export const MembersAndUnassignedBudget: StoryObj = { ...editor(undefined, fillNewGroup) }
export const InvalidUnassignedBudget: StoryObj = {
  globals: { privacy: 'visible' },
  ...editor('Home', async (dialog, user) => {
    const input = dialog.getByRole('textbox', { name: extra })
    await user.clear(input)
    await user.type(input, '10.125')
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))
    await dialog.findByRole('alert')
  }),
}

function invalid(name: string): StoryObj {
  return editor(undefined, async (dialog, user) => {
    if (name) await user.type(dialog.getByRole('textbox', { name: 'Group name' }), name)
    await user.click(dialog.getByRole('button', { name: 'Create group' }))
    await dialog.findByRole('alert')
  })
}

export const NameRequired: StoryObj = { ...invalid('') }
export const NameAlreadyUsed: StoryObj = { ...invalid('Home') }
export const MemberRequired: StoryObj = { ...invalid('Food') }

function create(fault?: Fault): StoryObj {
  return editor(
    undefined,
    async (dialog, user) => {
      await fillNewGroup(dialog, user)
      const button = dialog.getByRole('button', { name: 'Create group' })
      await user.click(button)
      if (!fault)
        await within(button.ownerDocument.body).findByRole('button', { name: 'Collapse Food' })
      else if (fault === 'loading') await dialog.findByRole('button', { name: 'Saving...' })
      else await dialog.findByRole('alert')
    },
    fault ? { 'POST /api/category-groups': fault } : undefined,
  )
}

export const Creating: StoryObj = { ...create('loading') }
export const Created: StoryObj = { ...create() }
export const MembershipConflict: StoryObj = { ...create(422) }

function save(fault: Fault): StoryObj {
  return editor(
    'Home',
    async (dialog, user) => {
      const reveal = dialog.queryByTitle('Reveal and edit')
      if (reveal) await user.click(reveal)
      const unassigned = dialog.getByRole('textbox', { name: extra })
      await user.clear(unassigned)
      await user.type(unassigned, '175')
      await user.click(dialog.getByRole('button', { name: 'Save changes' }))
      if (fault === 'loading') await dialog.findByRole('button', { name: 'Saving...' })
      else await dialog.findByRole('alert')
    },
    { 'PUT /api/category-groups/home': fault },
  )
}

export const Saving: StoryObj = { ...save('loading') }
export const GroupRemoved: StoryObj = { ...save(404) }
export const UpdateFailed: StoryObj = { ...save(503) }
export const SaveUnconfirmed: StoryObj = { ...save('offline') }

function dissolve(result?: Fault | 'removed'): StoryObj {
  return editor(
    'Home',
    async (dialog, user) => {
      await user.click(dialog.getByRole('button', { name: 'Dissolve group' }))
      const remove = await dialog.findByRole('button', {
        name: 'Remove group and unassigned budget',
      })
      if (!result) return
      await user.click(remove)
      if (result === 'removed') {
        const body = within(remove.ownerDocument.body)
        await body.findByRole('button', { name: 'Collapse Leisure' })
        await waitFor(() =>
          expect(body.queryByRole('button', { name: 'Collapse Home' })).not.toBeInTheDocument(),
        )
      } else if (result === 'loading') await dialog.findByRole('button', { name: 'Dissolving...' })
      else await dialog.findByRole('alert')
    },
    result && result !== 'removed' ? { 'DELETE /api/category-groups/home': result } : undefined,
  )
}

export const ConfirmDissolve: StoryObj = { ...dissolve() }
export const Dissolving: StoryObj = { ...dissolve('loading') }
export const Dissolved: StoryObj = { ...dissolve('removed') }
export const AlreadyDissolved: StoryObj = { ...dissolve(404) }
export const DissolveFailed: StoryObj = { ...dissolve(503) }
export const DissolveUnconfirmed: StoryObj = { ...dissolve('offline') }
export const HiddenAmounts: StoryObj = { ...EditGroup, globals: { privacy: 'hidden' } }
export const RevealedUnassigned: StoryObj = {
  ...editor('Home', async (dialog, user) => {
    await user.click(dialog.getByTitle('Reveal and edit'))
    await dialog.findByRole('textbox', { name: extra })
  }),
  globals: { privacy: 'hidden' },
}
export const PhoneNewGroup: StoryObj = { ...MembersAndUnassignedBudget, globals: phone }
export const PhoneEditGroup: StoryObj = { ...EditGroup, globals: phone }
export const PhoneConfirmDissolve: StoryObj = { ...ConfirmDissolve, globals: phone }

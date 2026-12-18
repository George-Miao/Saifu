import type { Meta, StoryContext, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { category } from '@/utils/categories'
import { categoryHref, paths } from '@/utils/routes'
import { view } from './scenario'

export default { title: 'Dialogs/Category' } satisfies Meta

type Play = NonNullable<StoryObj['play']>
type Interaction = (
  dialog: StoryContext['canvas'],
  user: StoryContext['userEvent'],
) => Promise<void>
const page = paths.Categories
const phone = { viewport: { value: 'phone', isRotated: false } }
const budget = 'Budget ($)'

function open(
  title: 'New category' | 'Set budget' | 'Edit category',
  interact?: Interaction,
): Play {
  return async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body)
    await canvas.findByRole('main', { busy: false })
    const trigger =
      title === 'Edit category'
        ? await body.findByRole('button', { name: /^Edit category:/ })
        : title === 'Set budget'
          ? await canvas.findByText(title)
          : await canvas.findByTitle(title)
    await waitFor(() => expect(trigger).toBeEnabled())
    await userEvent.click(trigger)
    const dialog = await body.findByRole('dialog', { name: title })
    await interact?.(within(dialog), userEvent)
  }
}

export const NewCategory: StoryObj = { ...view(page), play: open('New category') }
export const FromSearch: StoryObj = {
  ...view(page),
  play: async (context) => {
    const search = await context.canvas.findByRole('searchbox', { name: 'Search categories' })
    await context.userEvent.type(search, 'Cycling')
    await open('New category')(context)
  },
}
export const FirstBudget: StoryObj = {
  ...view(paths.Dashboard, { month: 'empty' }),
  play: open('Set budget'),
}
export const FirstBudgetSaved: StoryObj = {
  ...FirstBudget,
  globals: { privacy: 'visible' },
  play: open('Set budget', async (dialog, user) => {
    await user.type(dialog.getByRole('textbox', { name: 'Category name' }), 'Groceries')
    await user.type(dialog.getByRole('textbox', { name: budget }), '475.50')
    const button = dialog.getByRole('button', { name: 'Add category' })
    await user.click(button)
    await within(button.ownerDocument.body).findByRole('img', {
      name: /Groceries: .*\$475\.50 budgeted/,
    })
  }),
}
export const SetBudget: StoryObj = { ...view(paths.Dashboard), play: open('Set budget') }

function choose(name?: string): StoryObj {
  return {
    ...SetBudget,
    play: open('Set budget', async (dialog, user) => {
      const picker = dialog.getByRole('combobox')
      await user.click(picker)
      const body = within(picker.ownerDocument.body)
      const choice = await body.findByRole('option', { name: name ?? 'New category' })
      if (name) {
        await user.click(choice)
        await dialog.findByRole('button', { name: 'Save changes' })
      }
    }),
  }
}

export const BudgetChoices: StoryObj = { ...choose() }
export const ExistingBudget: StoryObj = { ...choose('Dining') }
export const FirstLimitForExistingCategory: StoryObj = { ...choose('Travel') }
export const EditCategory: StoryObj = {
  ...view(categoryHref('Dining')),
  play: open('Edit category'),
}

function deletion(destination?: string, fault?: 'loading' | 'offline' | number): StoryObj {
  return {
    ...view(categoryHref('Dining'), fault ? { faults: { 'DELETE /api/categories': fault } } : {}),
    play: open('Edit category', async (dialog, user) => {
      const remove = dialog.getByRole('button', { name: 'Delete category' })
      const body = within(remove.ownerDocument.body)
      await user.click(remove)
      const confirm = within(await body.findByRole('dialog', { name: 'Delete Dining?' }))
      if (destination) {
        await user.click(confirm.getByRole('combobox'))
        await user.click(await body.findByRole('option', { name: destination }))
      }
      if (fault) {
        await user.click(confirm.getByRole('button', { name: 'Delete category' }))
        if (fault === 'loading') await confirm.findByRole('button', { name: 'Deleting...' })
        else await confirm.findByRole('alert')
      }
    }),
  }
}

export const DeleteCategory: StoryObj = { ...deletion() }
export const ReassignTransactions: StoryObj = { ...deletion('Groceries') }
export const Deleting: StoryObj = { ...deletion('Groceries', 'loading') }
export const DestinationRemoved: StoryObj = { ...deletion('Groceries', 404) }
export const DeleteUnconfirmed: StoryObj = { ...deletion(undefined, 'offline') }
export const PhoneDelete: StoryObj = { ...DeleteCategory, globals: phone }

export const MatchingCategories: StoryObj = {
  ...view(page),
  play: open('New category', async (dialog, user) => {
    await user.type(dialog.getByLabelText('Category name'), 'in')
    await dialog.findByRole('button', { name: 'Edit category: Dining' })
  }),
}
export const SwitchCategory: StoryObj = {
  ...view(categoryHref('Dining')),
  globals: { privacy: 'visible' },
  play: open('Edit category', async (dialog, user) => {
    const name = dialog.getByLabelText('Category name')
    await user.clear(name)
    await user.type(name, 'gro')
    await user.tab({ shift: true })
    await expect(dialog.getByRole('button', { name: 'Edit category: Groceries' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await expect(name).toHaveFocus()
    await expect(name).toHaveValue('Groceries')
    await expect(dialog.getByLabelText(budget)).toHaveValue('550.00')
  }),
}
export const SavedEmoji: StoryObj = {
  ...view(categoryHref('Fitness')),
  play: open('Edit category'),
}
export const RemoveBudget: StoryObj = {
  globals: { privacy: 'visible' },
  ...view(categoryHref('Dining')),
  play: open('Edit category', async (dialog, user) => {
    await user.clear(dialog.getByRole('textbox', { name: budget }))
  }),
}
export const RenameAndRebudget: StoryObj = {
  globals: { privacy: 'visible' },
  ...view(categoryHref('Dining')),
  play: open('Edit category', async (dialog, user) => {
    const name = dialog.getByRole('textbox', { name: 'Category name' })
    const amount = dialog.getByRole('textbox', { name: budget })
    await user.clear(name)
    await user.type(name, 'Restaurants')
    await user.clear(amount)
    await user.type(amount, '228.50')
  }),
}

function emoji(interact?: Interaction): StoryObj {
  return {
    ...view(page),
    play: open('New category', async (dialog, user) => {
      await user.type(dialog.getByRole('textbox', { name: 'Category name' }), 'Weekend trips')
      await user.click(dialog.getByRole('button', { name: 'More emojis' }))
      await dialog.findByRole('textbox', { name: 'Search or paste an emoji' })
      await interact?.(dialog, user)
    }),
  }
}

export const ExpandedPalette: StoryObj = { ...emoji() }
export const SelectedEmoji: StoryObj = {
  ...emoji(async (dialog, user) => {
    await user.click(dialog.getByRole('button', { name: / Travel$/ }))
    await user.click(dialog.getByRole('button', { name: 'Fewer emojis' }))
  }),
}
export const CustomEmoji: StoryObj = {
  ...emoji(async (dialog, user) => {
    await user.click(dialog.getByRole('textbox', { name: 'Search or paste an emoji' }))
    await user.paste(category('Cycling').emoji)
  }),
}
export const EmojiSearch: StoryObj = {
  ...emoji(async (dialog, user) => {
    await user.type(dialog.getByLabelText('Search or paste an emoji'), 'trip')
    await dialog.findByRole('button', { name: / Travel$/ })
  }),
}
export const InvalidEmoji: StoryObj = {
  ...emoji(async (dialog, user) => {
    await user.click(dialog.getByLabelText('Search or paste an emoji'))
    await user.paste(category('Travel').emoji + category('Coffee').emoji)
    await user.click(dialog.getByRole('button', { name: 'Add category' }))
    await dialog.findByRole('alert')
  }),
}

function invalid(name: string, amount?: string): StoryObj {
  return {
    ...view(page),
    play: open('New category', async (dialog, user) => {
      if (name) await user.type(dialog.getByRole('textbox', { name: 'Category name' }), name)
      if (amount) await user.type(dialog.getByRole('textbox', { name: budget }), amount)
      await user.click(dialog.getByRole('button', { name: 'Add category' }))
      await dialog.findByRole('alert')
    }),
  }
}

export const NameRequired: StoryObj = { ...invalid('') }
export const NameTaken: StoryObj = { ...invalid('Groceries') }
export const InvalidBudget: StoryObj = { ...invalid('Music lessons', '19.999') }

function save(fault: 'loading' | 'offline' | number): StoryObj {
  return {
    ...view(categoryHref('Dining'), { faults: { 'PUT /api/categories': fault } }),
    globals: { privacy: 'visible' },
    play: open('Edit category', async (dialog, user) => {
      const amount = dialog.getByRole('textbox', { name: budget })
      await user.clear(amount)
      await user.type(amount, '215.50')
      await user.click(dialog.getByRole('button', { name: 'Save changes' }))
      if (fault === 'loading') await dialog.findByRole('button', { name: 'Saving...' })
      else await dialog.findByRole('alert')
    }),
  }
}

export const Saving: StoryObj = { ...save('loading') }
export const CategoryRemoved: StoryObj = { ...save(404) }
export const ChangeRejected: StoryObj = { ...save(422) }
export const ServerError: StoryObj = { ...save(503) }
export const SaveUnconfirmed: StoryObj = { ...save('offline') }
export const HiddenBudget: StoryObj = { ...EditCategory, globals: { privacy: 'hidden' } }
export const RevealedBudget: StoryObj = {
  ...HiddenBudget,
  play: open('Edit category', async (dialog, user) => {
    await user.click(dialog.getByTitle('Reveal and edit'))
    await dialog.findByRole('textbox', { name: budget })
  }),
}
export const Phone: StoryObj = { ...EditCategory, globals: phone }
export const PhonePalette: StoryObj = { ...ExpandedPalette, globals: phone }
export const PhoneSearch: StoryObj = { ...MatchingCategories, globals: phone }

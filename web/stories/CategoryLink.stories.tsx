import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { category, categoryColor } from '@/utils/categories'
import { CategoryLink, CategoryTag } from '@/components/category/Link'
import app from '@/styles/app.module.css'
import { entries, month } from './fixtures/ledger'

export default {
  title: 'Components/CategoryLink',
  decorators: [
    (Story) => (
      <section
        className={app.card}
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 14,
          maxWidth: 860,
          margin: '24px auto',
          containerType: 'inline-size',
        }}
      >
        <Story />
      </section>
    ),
  ],
} satisfies Meta

const names = [...Object.keys(month.catalog), '']
function tags(name: string, index: number) {
  return { ...category(name, month.catalog), color: categoryColor(index) }
}

export const Links: StoryObj = {
  render: () => (
    <>
      {names.map(tags).map((tag) => (
        <CategoryLink key={tag.key} tag={tag} />
      ))}
    </>
  ),
}
export const IconLinks: StoryObj = {
  render: () => (
    <>
      {names.map(tags).map((tag) => (
        <CategoryLink key={tag.key} iconClass={app.badge} tag={tag} />
      ))}
    </>
  ),
}
export const CategoryTags: StoryObj<typeof CategoryTag> = {
  args: { item: entries.expense, onClick: fn() },
  render: (args) => (
    <>
      {names.map(tags).map((tag) => (
        <CategoryTag {...args} key={tag.key} tag={tag} />
      ))}
    </>
  ),
}
export const TransactionTypes: StoryObj<typeof CategoryTag> = {
  args: { item: entries.transfer, onClick: fn() },
  render: ({ onClick }) => (
    <>
      {[entries.income, entries.transfer, entries.duplicate, entries.hold, entries.credit].map(
        (item) => (
          <CategoryTag key={item.id} item={item} onClick={onClick} />
        ),
      )}
    </>
  ),
}
export const LongLabel: StoryObj<typeof CategoryTag> = {
  args: {
    item: entries.manual,
    tag: tags('Professional development and continuing education', 0),
    onClick: fn(),
  },
  render: (args) => (
    <div style={{ width: 180 }}>
      <CategoryTag {...args} />
    </div>
  ),
}
export const MobileIcons: StoryObj<typeof CategoryTag> = {
  ...CategoryTags,
  globals: { viewport: { value: 'phone', isRotated: false } },
}
export const MobileTypes: StoryObj<typeof CategoryTag> = {
  ...TransactionTypes,
  globals: { viewport: { value: 'phone', isRotated: false } },
}

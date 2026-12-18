import type { Meta, StoryObj } from '@storybook/react-vite'
import { Skeleton, SkeletonRows } from '@/components/Skeleton'
import app from '@/styles/app.module.css'

export default {
  title: 'Components/Skeleton',
  decorators: [
    (Story) => (
      <section className={app.card} aria-busy="true" style={{ maxWidth: 460, margin: '32px auto' }}>
        <Story />
      </section>
    ),
  ],
} satisfies Meta

export const Amount: StoryObj<typeof Skeleton> = { render: (args) => <Skeleton {...args} /> }
export const Heading: StoryObj<typeof Skeleton> = {
  ...Amount,
  args: { width: '60%', height: '1.5em' },
}

type Rows = StoryObj<typeof SkeletonRows>
export const SkeletonRowsText: Rows = {
  args: { count: 4, icon: false },
  argTypes: { count: { control: { type: 'range', min: 1, max: 12 } } },
  render: (args) => <SkeletonRows {...args} />,
}
export const SkeletonRowsWithIcons: Rows = {
  ...SkeletonRowsText,
  args: { count: 6, icon: true },
}

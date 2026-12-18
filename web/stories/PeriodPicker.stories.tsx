import type { Meta, StoryObj } from '@storybook/react-vite'
import { within } from 'storybook/test'
import { paths } from '@/utils/routes'
import { view } from './scenario'

export default { title: 'Dialogs/PeriodPicker' } satisfies Meta

type Choice = 'Months' | 'Years' | 'Year to date' | 'Past 1 year' | 'All time'

function period(path: string, choice: Choice): StoryObj {
  return {
    ...view(path),
    play: async ({ canvas, canvasElement, userEvent }) => {
      await canvas.findByRole('main', { busy: false })
      await userEvent.click(canvas.getByTitle('Choose period'))
      const body = within(canvasElement.ownerDocument.body)
      const dialog = within(await body.findByRole('dialog', { name: 'Choose period' }))
      if (choice === 'Months') return
      if (choice === 'Years') {
        await userEvent.click(dialog.getByTitle('Choose year'))
        await dialog.findByTitle('Show months')
        return
      }
      await userEvent.click(dialog.getByRole('button', { name: choice }))
      await canvas.findByRole('button', { name: choice })
      await canvas.findByRole('main', { busy: false })
    },
  }
}

export const Months: StoryObj = { ...period(paths.Dashboard, 'Months') }
export const Years: StoryObj = { ...period(paths.Dashboard, 'Years') }
export const SelectedRange: StoryObj = { ...period(paths.Transactions, 'Months') }
export const YearToDate: StoryObj = { ...period(paths.Dashboard, 'Year to date') }
export const PastYear: StoryObj = { ...period(paths.Transactions, 'Past 1 year') }
export const AllTime: StoryObj = { ...period(paths.Categories, 'All time') }
export const Mobile: StoryObj = {
  ...SelectedRange,
  globals: { theme: 'dark', viewport: { value: 'phone', isRotated: false } },
}

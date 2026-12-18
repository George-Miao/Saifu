import type { Meta, StoryObj } from '@storybook/react-vite'
import { useRef, useState } from 'react'
import { within } from 'storybook/test'
import { Modal, useModal } from '@/components/Modal'
import { SkeletonRows } from '@/components/Skeleton'
import editor from '@/styles/forms.module.css'

type Props = {
  initiallyOpen: boolean
  busy: boolean
  loading: boolean
  drawer: boolean
  width: number
}

function Dialog({ initiallyOpen, busy, loading, drawer, width }: Props) {
  const [open, setOpen] = useState(initiallyOpen)
  const state = useModal(() => setOpen(false))
  const host = useRef<HTMLDivElement>(null)
  return (
    <div ref={host}>
      {!open ? (
        <div className={editor.popup}>
          <button className={editor.save} onClick={() => setOpen(true)}>
            Show details
          </button>
        </div>
      ) : (
        <Modal
          state={state}
          busy={busy}
          loading={loading}
          width={width}
          drawer={drawer ? { container: host } : undefined}
          className={drawer ? editor.popup : undefined}
        >
          <Modal.Title className={editor.title}>Monthly summary</Modal.Title>
          <Modal.Description className={editor.note}>
            {loading
              ? 'Loading changes for May...'
              : 'Include a breakdown of spending by category in your May summary.'}
          </Modal.Description>
          {loading ? (
            <SkeletonRows count={3} />
          ) : (
            <fieldset disabled={busy}>
              <label>
                Summary name
                <input defaultValue="May spending" />
              </label>
              <button className={editor.save} onClick={() => state.dismiss()}>
                {busy ? 'Saving...' : 'Done'}
              </button>
            </fieldset>
          )}
          {drawer && <Modal.Close className={editor.close} disabled={busy} />}
        </Modal>
      )}
    </div>
  )
}

const meta = {
  title: 'Components/Modal',
  args: { initiallyOpen: true, busy: false, loading: false, drawer: false, width: 440 },
  argTypes: { width: { control: { type: 'range', min: 320, max: 800, step: 20 } } },
  render: (args) => <Dialog {...args} key={String(args.initiallyOpen)} />,
} satisfies Meta<Props>
export default meta
type Story = StoryObj<typeof meta>

export const Closed: Story = { args: { initiallyOpen: false } }
export const Open: Story = {}
export const Reopened: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body)
    await userEvent.click(await body.findByRole('button', { name: 'Close' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Show details' }))
    await body.findByRole('dialog', { name: 'Monthly summary' })
  },
}
export const LoadingDismissible: Story = { args: { loading: true } }
export const BusyLocked: Story = { args: { busy: true } }
export const Wide: Story = { args: { width: 660 } }
export const Drawer: Story = {
  args: { drawer: true },
  globals: { viewport: { value: 'tablet', isRotated: false } },
}
export const PhoneSheet: Story = { globals: { viewport: { value: 'phone', isRotated: false } } }
export const BusyPhoneSheet: Story = { ...PhoneSheet, args: { busy: true } }

import { useState, type ReactNode } from 'react'
import { Drawer } from '@base-ui/react/drawer'
import { useMediaQuery } from '@base-ui/react/unstable-use-media-query'
import { X } from 'lucide-react'
import editor from '@/styles/forms.module.css'
import s from '@/components/Modal.module.css'

// Keep the current content mounted until Base UI finishes the exit transition.
export function useModal(onClose: () => void) {
  const [afterExit, setAfterExit] = useState<() => void>()
  return {
    open: !afterExit,
    dismiss(next = onClose) {
      setAfterExit(() => next)
    },
    complete(open: boolean) {
      if (open || !afterExit) return
      setAfterExit(undefined)
      afterExit()
    },
  }
}

type Props = {
  state: ReturnType<typeof useModal>
  children: ReactNode
  busy?: boolean
  loading?: boolean
  className?: string
  width?: number
  initialFocus?: Drawer.Popup.Props['initialFocus']
  drawer?: { container: Drawer.Portal.Props['container']; key?: string }
}

export function Modal({
  state,
  children,
  busy = false,
  loading = false,
  className = '',
  width,
  initialFocus,
  drawer,
}: Props) {
  const mobile = useMediaQuery('(max-width: 580px)', { noSsr: true })
  const sheet = mobile || !!drawer
  return (
    <Drawer.Root
      open={state.open}
      onOpenChange={(open, event) => {
        if (open) return
        if (busy) event.cancel()
        else state.dismiss()
      }}
      onOpenChangeComplete={state.complete}
    >
      <Drawer.Portal className={s.layer} container={drawer?.container}>
        <Drawer.Backdrop className={s.backdrop} forceRender />
        <Drawer.Viewport className={s.viewport}>
          <Drawer.Popup
            className={s.surface}
            data-sheet={sheet || undefined}
            data-base-ui-swipe-ignore={!sheet || busy ? '' : undefined}
            style={sheet ? undefined : { maxWidth: width }}
            initialFocus={initialFocus ?? (sheet ? undefined : true)}
            aria-busy={busy || loading}
          >
            <Drawer.Content
              key={drawer?.key}
              className={`${s.body} ${drawer ? '' : editor.popup} ${className}`}
              data-base-ui-swipe-ignore={drawer ? undefined : ''}
            >
              {children}
              {!drawer && <Modal.Close className={editor.close} disabled={busy} />}
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
}

Modal.Title = Drawer.Title
Modal.Description = Drawer.Description
Modal.Close = function Close({ className, disabled }: { className: string; disabled?: boolean }) {
  return (
    <Drawer.Close className={className} disabled={disabled} aria-label="Close" title="Close">
      <X size={18} aria-hidden />
    </Drawer.Close>
  )
}

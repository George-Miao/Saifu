import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react'
import { Router, useRouter, type AroundNavHandler } from 'wouter'
import { Drawer } from '@base-ui/react/drawer'
import { useMediaQuery } from '@base-ui/react/unstable-use-media-query'
import { X } from 'lucide-react'
import editor from '@/styles/forms.module.css'
import s from '@/components/Modal.module.css'

type Layer = { busy: boolean; close?: () => void }
type Exit = (id: string) => void
const Layers = createContext<{ active: Map<string, Layer>; onExit?: Exit } | null>(null)

// Portals can be siblings (e.g. a picker over a category drawer). Let every
// open layer finish exiting before the router replaces their common page.
export function ModalNavigation({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [active] = useState(() => new Map<string, Layer>())
  const [onExit, setOnExit] = useState<Exit>()
  const aroundNav = useCallback<AroundNavHandler>(
    (navigate, to, options) => {
      if (onExit) return
      const go = () => router.aroundNav(navigate, to, options)
      if (!active.size || options?.transition === false) return go()
      for (const layer of active.values()) if (layer.busy) return

      const source = location.href
      const pending = new Set(active.keys())
      setOnExit(() => (id: string) => {
        if (!pending.delete(id) || pending.size) return
        setOnExit(undefined)
        // Back or Forward already picked a different destination.
        if (location.href !== source) return
        for (const layer of active.values()) layer.close?.()
        go()
      })
    },
    [active, onExit, router],
  )

  return (
    <Layers.Provider value={{ active, onExit }}>
      <Router aroundNav={aroundNav}>{children}</Router>
    </Layers.Provider>
  )
}

// Keep the current content mounted until Base UI finishes the exit transition.
export function useModal(onClose: () => void) {
  const [afterExit, setAfterExit] = useState<() => void>()
  return {
    open: !afterExit,
    close: onClose,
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
  const id = useId()
  const { active, onExit } = useContext(Layers) ?? {}
  useLayoutEffect(() => {
    if (!active || !state.open) return
    // The destination replaces a route-backed drawer's URL, so don't also
    // run its normal close action, which navigates to the parent page.
    active.set(id, { busy, close: drawer ? undefined : state.close })
    return () => {
      active.delete(id)
    }
  }, [active, id, state.open, state.close, busy, drawer])

  // Crossing a breakpoint can unmount the drawer before its animation finishes.
  useLayoutEffect(() => () => onExit?.(id), [id, onExit])

  return (
    <Drawer.Root
      open={state.open && !onExit}
      onOpenChange={(open, event) => {
        if (open || onExit) return
        if (busy) event.cancel()
        else state.dismiss()
      }}
      onOpenChangeComplete={(open) => {
        if (!open && onExit && state.open) onExit(id)
        else state.complete(open)
      }}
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

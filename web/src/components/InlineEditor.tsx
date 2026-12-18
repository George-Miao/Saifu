import { useCallback, useRef, type ComponentProps } from 'react'

type Props = Pick<
  ComponentProps<'span'>,
  'aria-label' | 'aria-invalid' | 'aria-describedby' | 'onInput'
> & {
  value: string
  digitsOnly?: boolean
  saving?: boolean
  onCommit: (value: string, returnFocus: boolean) => void
  onCancel: () => void
}

function rejectNonDigits(event: InputEvent) {
  const inserted = event.data ?? event.dataTransfer?.getData('text/plain')
  if (inserted && /\D/.test(inserted)) event.preventDefault()
}

export function InlineEditor({
  value,
  digitsOnly,
  saving,
  onCommit,
  onCancel,
  onInput,
  ...props
}: Props) {
  const accepted = useRef(value)
  const start = useCallback(
    (text: HTMLSpanElement | null) => {
      if (!text) return
      text.textContent = value
      text.focus()
      window.getSelection()?.selectAllChildren(text)
      if (!digitsOnly) return

      // Native beforeinput covers typing, paste and drop without moving the caret.
      accepted.current = value
      text.addEventListener('beforeinput', rejectNonDigits)
      return () => text.removeEventListener('beforeinput', rejectNonDigits)
    },
    [value, digitsOnly],
  )

  return (
    <span
      {...props}
      ref={start}
      role="textbox"
      tabIndex={saving ? -1 : 0}
      inputMode={digitsOnly ? 'numeric' : undefined}
      contentEditable={saving ? false : 'plaintext-only'}
      aria-busy={saving}
      data-base-ui-swipe-ignore=""
      enterKeyHint="done"
      onInput={(event) => {
        if (digitsOnly) {
          // Some browser edits, including IME composition, cannot be canceled.
          const text = event.currentTarget
          if (/\D/.test(text.textContent)) {
            text.textContent = accepted.current
            window.getSelection()?.selectAllChildren(text)
            return
          }
          accepted.current = text.textContent
        }
        onInput?.(event)
      }}
      onBlur={saving ? undefined : (event) => onCommit(event.currentTarget.innerText.trim(), false)}
      onKeyDown={(event) => {
        if (saving || event.nativeEvent.isComposing) return
        if (event.key === 'Enter') {
          event.preventDefault()
          onCommit(event.currentTarget.innerText.trim(), true)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        }
      }}
    />
  )
}

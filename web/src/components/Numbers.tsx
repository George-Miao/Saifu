import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import { money } from '@/utils/money'
import { usePreference } from '@/hooks/usePreference'
import s from '@/styles/forms.module.css'

// A fixed mask reveals neither magnitude nor precision.
const masked = () => '****'
const Numbers = createContext<{
  money: typeof money
  hidden: boolean
  toggle: () => void
} | null>(null)

export function NumberPrivacy({
  children,
  defaultHidden,
}: {
  children: ReactNode
  defaultHidden: boolean
}) {
  const [saved, save] = usePreference('saifu.hideNumbers')
  const hidden = saved === 'true' || (saved !== 'false' && defaultHidden)
  const toggle = () => save(String(!hidden))
  return <Numbers value={{ money: hidden ? masked : money, hidden, toggle }}>{children}</Numbers>
}

export function useNumbers() {
  return useContext(Numbers)!
}

// Preserve the original amount on submit without exposing it when a dialog opens.
export function AmountInput(props: ComponentProps<'input'>) {
  const { hidden } = useNumbers()
  const [editing, setEditing] = useState(false)
  const value = props.value ?? props.defaultValue
  if (hidden && !editing && value) {
    return (
      <>
        <button
          type="button"
          className={s.masked}
          title="Reveal and edit"
          onClick={() => setEditing(true)}
        >
          {masked()}
        </button>
        <input type="hidden" name={props.name} value={value} />
      </>
    )
  }
  return (
    <input
      {...props}
      inputMode="decimal"
      placeholder={props.placeholder ?? (hidden ? undefined : '0.00')}
      autoFocus={editing || props.autoFocus}
      onChange={(event) => {
        setEditing(true)
        props.onChange?.(event)
      }}
    />
  )
}

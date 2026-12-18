import { useId, type ReactNode } from 'react'
import { Select } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'
import s from '@/components/ChoiceMenu.module.css'

type Item = {
  value: string
  label: ReactNode
  search?: string
  disabled?: boolean
}

type Props = {
  label: string
  items: readonly Item[]
  name?: string
  value?: string
  defaultValue?: string
  placeholder?: string
  required?: boolean
  onChange?: (value: string) => void
  'aria-label'?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}

export function Dropdown({
  label,
  items,
  name,
  value,
  defaultValue,
  placeholder,
  required,
  onChange,
  ...aria
}: Props) {
  const id = useId()
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      <Select.Root<string>
        id={id}
        name={name}
        items={items}
        value={value}
        defaultValue={defaultValue}
        required={required}
        onValueChange={(next) => onChange?.(next ?? '')}
      >
        <Select.Trigger {...aria}>
          <Select.Value className={s.value} placeholder={placeholder} />
          <Select.Icon className={s.chevron}>
            <ChevronDown size={18} aria-hidden />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner className={s.positioner} alignItemWithTrigger={false} sideOffset={6}>
            <Select.Popup
              className={`${s.menu} ${s.listbox}`}
              aria-label={aria['aria-label'] ?? label}
            >
              {items.map((item) => (
                <Select.Item
                  key={item.value}
                  value={item.value}
                  label={item.search}
                  disabled={item.disabled}
                  className={s.option}
                >
                  <Select.ItemText>{item.label}</Select.ItemText>
                  <Select.ItemIndicator className={s.selected}>
                    <Check size={16} aria-hidden />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  )
}

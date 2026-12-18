import { Menu } from '@base-ui/react/menu'
import { Check, type LucideIcon } from 'lucide-react'
import s from '@/components/ChoiceMenu.module.css'

type Choice = { label: string; Icon: LucideIcon }

export function ChoiceMenu<T extends string>({
  label,
  choices,
  value,
  onChange,
}: {
  label: string
  choices: Record<T, Choice>
  value: T
  onChange: (value: T) => void
}) {
  const { Icon, label: current } = choices[value]
  const title = `${label}: ${current}`
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className={s.trigger} aria-label={title} title={title}>
        <Icon key={value} size={18} aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} className={s.positioner}>
          <Menu.Popup className={s.menu} aria-label={label}>
            <Menu.Group>
              <Menu.GroupLabel className={s.label}>{label}</Menu.GroupLabel>
              <Menu.RadioGroup value={value} onValueChange={onChange}>
                {Object.entries<Choice>(choices).map(([key, { label, Icon }]) => (
                  <Menu.RadioItem key={key} value={key} closeOnClick className={s.option}>
                    <Icon size={17} aria-hidden />
                    {label}
                    <Menu.RadioItemIndicator className={s.selected}>
                      <Check size={16} aria-hidden />
                    </Menu.RadioItemIndicator>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

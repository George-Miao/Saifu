import type { ComponentPropsWithoutRef } from 'react'
import type { LucideIcon } from 'lucide-react'
import s from '@/styles/app.module.css'

type Props = Omit<
  ComponentPropsWithoutRef<'button'>,
  'aria-label' | 'children' | 'className' | 'type'
> & {
  icon: LucideIcon
  label: string
  tone?: 'accent' | 'danger'
}

export function IconButton({ icon: Icon, label, title = label, tone, ...props }: Props) {
  return (
    <button
      type="button"
      className={s.iconButton}
      data-tone={tone}
      title={title}
      aria-label={label}
      {...props}
    >
      <Icon size={18} aria-hidden />
    </button>
  )
}

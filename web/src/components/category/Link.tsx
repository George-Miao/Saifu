import type { CSSProperties } from 'react'
import { ArrowLeftRight, BanknoteArrowDown, CircleHelp, Copy, type LucideIcon } from 'lucide-react'
import { Link } from 'wouter'
import type { category } from '@/utils/categories'
import { transactionName, transactionTypes, type Entry } from '@/utils/ledger'
import { categoryHref } from '@/utils/routes'
import s from '@/components/category/Link.module.css'

export type Tag = ReturnType<typeof category> & { color?: string }

const icons: Partial<Record<Entry['kind'], LucideIcon>> = {
  transfer: ArrowLeftRight,
  duplicate: Copy,
  hold: Copy,
  income: BanknoteArrowDown,
}

function tagColor({ color }: Tag) {
  return color ? ({ '--color': color } as CSSProperties) : undefined
}

function Label({ tag }: { tag: Tag }) {
  return (
    <>
      <span className={s.emoji} aria-hidden>
        {tag.emoji}
      </span>
      <span className={s.name}>{tag.name}</span>
    </>
  )
}

export function CategoryTag({
  item,
  tag,
  onClick,
}: {
  item: Entry
  tag?: Tag
  onClick: () => void
}) {
  const Icon = icons[item.kind] ?? CircleHelp
  const label = tag?.label ?? transactionTypes[item.kind]
  const action = tag ? 'Change category' : 'Transaction type'
  return (
    <button
      type="button"
      className={s.tag}
      style={tag && tagColor(tag)}
      data-type={tag ? undefined : item.kind}
      aria-label={`${action} for ${transactionName(item)}: ${label}`}
      aria-haspopup="dialog"
      title={`${action}: ${label}`}
      onClick={onClick}
    >
      {tag ? (
        <Label tag={tag} />
      ) : (
        <>
          <Icon size={14} aria-hidden />
          <span className={s.name}>{label}</span>
        </>
      )}
    </button>
  )
}

export function CategoryLink({ tag, iconClass }: { tag: Tag; iconClass?: string }) {
  return (
    <Link
      href={categoryHref(tag.key)}
      className={iconClass ?? s.tag}
      data-emoji={iconClass ? true : undefined}
      style={tagColor(tag)}
      aria-label={`View category: ${tag.label}`}
      title={`View ${tag.name}`}
    >
      {iconClass ? <span aria-hidden>{tag.emoji}</span> : <Label tag={tag} />}
    </Link>
  )
}

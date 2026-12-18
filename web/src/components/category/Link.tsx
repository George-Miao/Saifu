import type { CSSProperties } from 'react'
import { ArrowLeftRight, BanknoteArrowDown, CircleHelp, Copy, type LucideIcon } from 'lucide-react'
import { Link } from 'wouter'
import type { category } from '@/utils/categories'
import { transactionName, transactionTypes, type CategoryGroup, type Entry } from '@/utils/ledger'
import { categoryHref, groupHref } from '@/utils/routes'
import s from '@/components/category/Link.module.css'

export type Tag = ReturnType<typeof category> & { color?: string; group?: CategoryGroup }

const typeTags: Partial<Record<Entry['kind'], { icon: LucideIcon; text?: string }>> = {
  income: { icon: BanknoteArrowDown },
  transfer: { icon: ArrowLeftRight, text: 'Internal' },
  duplicate: { icon: Copy },
  hold: { icon: Copy, text: 'Possible' },
}

function tagColor({ color }: Tag) {
  return color ? ({ '--color': color } as CSSProperties) : undefined
}

function Label({ tag }: { tag: Tag }) {
  return (
    <>
      <span className={tag.group ? undefined : s.emoji} aria-hidden>
        {tag.group?.categories.length ?? tag.emoji}
      </span>
      <span className={s.name}>{tag.name}</span>
    </>
  )
}

export function CategoryBadge({ tag }: { tag: Tag }) {
  return (
    <span className={s.tag} style={tagColor(tag)}>
      <Label tag={tag} />
    </span>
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
  const type = typeTags[item.kind]
  const Icon = type?.icon ?? CircleHelp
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
          {type?.text && <span className={s.name}>{type.text}</span>}
        </>
      )}
    </button>
  )
}

export function CategoryLink({
  tag,
  iconClass,
  replace,
}: {
  tag: Tag
  iconClass?: string
  replace?: boolean
}) {
  return (
    <Link
      href={tag.group ? groupHref(tag.group.id) : categoryHref(tag.key)}
      replace={replace}
      className={iconClass ?? s.tag}
      data-emoji={iconClass ? true : undefined}
      style={tagColor(tag)}
      aria-label={`View ${tag.group ? 'group' : 'category'}: ${tag.label}`}
      title={`View ${tag.name}`}
    >
      {iconClass ? <span aria-hidden>{tag.emoji}</span> : <Label tag={tag} />}
    </Link>
  )
}

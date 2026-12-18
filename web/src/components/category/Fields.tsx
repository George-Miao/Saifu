import { useId, useState } from 'react'
import { ChevronUp, Ellipsis } from 'lucide-react'
import { category, isEmoji, palette } from '@/utils/categories'
import { Dropdown } from '@/components/Dropdown'
import type { Catalog } from '@/utils/ledger'
import s from '@/components/category/Fields.module.css'

export function readEmoji(form: HTMLFormElement) {
  const input = form.elements.namedItem('emoji')
  if (!(input instanceof HTMLInputElement)) return
  if (input.getAttribute('aria-invalid') === 'true') {
    input.focus()
    return false
  }
  return input.value.trim() || undefined
}

export function EmojiPicker({ current }: { current: string }) {
  const [expanded, setExpanded] = useState(false)
  const [choice, setChoice] = useState('')
  const more = useId()
  const value = choice.trim()
  const invalid = !!value && !isEmoji(value)
  const active = invalid || !value ? current : value
  const toggle = expanded ? 'Fewer emojis' : 'More emojis'
  const options = expanded ? palette : palette.slice(0, 6)
  const extra = !options.some(([emoji]) => emoji === active)
  const visible = !expanded && extra ? options.slice(0, 5) : options

  function option(emoji: string, title: string) {
    return (
      <button
        type="button"
        key={emoji}
        title={title}
        aria-label={`${emoji} ${title}`}
        aria-pressed={active === emoji}
        onClick={() => setChoice(emoji === current ? '' : emoji)}
      >
        {emoji}
      </button>
    )
  }

  return (
    <div className={s.picker} role="group" aria-label="Category emoji">
      <div className={s.heading}>
        Emoji <small>All months</small>
      </div>
      <div className={s.grid}>
        {extra && option(active, active === current ? 'Current emoji' : 'Custom emoji')}
        {visible.map(([emoji, title]) => option(emoji, title))}
        <button
          type="button"
          title={toggle}
          aria-label={toggle}
          aria-expanded={expanded}
          aria-controls={more}
          className={s.more}
          onClick={() => {
            if (invalid) setChoice('')
            setExpanded(!expanded)
          }}
        >
          {expanded ? <ChevronUp size={19} /> : <Ellipsis size={20} />}
        </button>
      </div>
      <div id={more} hidden={!expanded}>
        <input
          type="text"
          name="emoji"
          autoComplete="off"
          aria-label="Custom emoji"
          aria-invalid={invalid}
          value={choice}
          placeholder="Type or paste one emoji"
          onChange={(event) => setChoice(event.target.value)}
        />
        {invalid && <p role="alert">Use a single emoji.</p>}
      </div>
    </div>
  )
}

export function categoryItems(catalog: Catalog, names = Object.keys(catalog)) {
  return names.map((value) => {
    const { emoji, name } = category(value, catalog)
    return {
      value,
      search: name,
      label: (
        <span className={s.option}>
          <span aria-hidden>{emoji}</span>
          <span>{name}</span>
        </span>
      ),
    }
  })
}

export function CategoryFields({
  names,
  catalog,
  selected,
  onSelect,
  errorId,
}: {
  names: string[]
  catalog: Catalog
  selected: string
  onSelect: (name: string) => void
  errorId?: string
}) {
  const [draft, setDraft] = useState('')
  return (
    <>
      {names.length > 0 && (
        <Dropdown
          label="Category"
          name="category"
          value={selected}
          onChange={onSelect}
          items={[{ value: '', label: 'New category' }, ...categoryItems(catalog, names)]}
        />
      )}
      {!selected && (
        <label>
          Category name
          <input
            name="newCategory"
            autoComplete="off"
            required
            aria-invalid={!!errorId}
            aria-describedby={errorId}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
      )}
      <EmojiPicker key={selected} current={category(selected || draft.trim(), catalog).emoji} />
    </>
  )
}

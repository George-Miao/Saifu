import { useId, useMemo, useRef, useState } from 'react'
import { ChevronUp, Ellipsis, Pencil } from 'lucide-react'
import { category, containsEmoji, isEmoji, palette } from '@/utils/categories'
import { Dropdown } from '@/components/Dropdown'
import type { Catalog } from '@/utils/ledger'
import s from '@/components/category/Fields.module.css'

export function readEmoji(form: HTMLFormElement) {
  const search = form.elements.namedItem('emojiSearch')
  if (search instanceof HTMLInputElement && search.getAttribute('aria-invalid') === 'true') {
    search.focus()
    return false
  }
  const input = form.elements.namedItem('emoji')
  if (input instanceof HTMLInputElement) return input.value || undefined
}

export function EmojiPicker({ current }: { current: string }) {
  const [expanded, setExpanded] = useState(false)
  const [choice, setChoice] = useState('')
  const [input, setInput] = useState('')
  const more = useId()
  const value = input.trim()
  const pasted = isEmoji(value)
  const invalid = !pasted && containsEmoji(value)
  const query = pasted || invalid ? '' : value.toLowerCase()
  const selected = pasted ? value : choice
  const active = selected || current
  const toggle = expanded ? 'Fewer emojis' : 'More emojis'
  const options = query
    ? palette.filter(
        ([, title, pattern]) => title.toLowerCase().includes(query) || pattern.test(query),
      )
    : expanded
      ? palette
      : palette.slice(0, 6)
  const extra = !query && !options.some(([emoji]) => emoji === active)
  const visible = !expanded && extra ? options.slice(0, 5) : options

  function choose(emoji: string) {
    setChoice(emoji === current ? '' : emoji)
    setInput('')
  }

  function option(emoji: string, title: string) {
    return (
      <button
        type="button"
        key={emoji}
        title={title}
        aria-label={`${emoji} ${title}`}
        aria-pressed={active === emoji}
        onClick={() => choose(emoji)}
      >
        {emoji}
      </button>
    )
  }

  return (
    <div className={s.picker} role="group" aria-label="Category emoji">
      <input type="hidden" name="emoji" value={selected} />
      <div className={s.heading}>Emoji</div>
      <div className={s.grid}>
        {!visible.length && <span role="status">No matching emojis.</span>}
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
            if (expanded) choose(selected)
            setExpanded(!expanded)
          }}
        >
          {expanded ? <ChevronUp size={19} /> : <Ellipsis size={20} />}
        </button>
      </div>
      <div id={more} hidden={!expanded}>
        <input
          type="text"
          name="emojiSearch"
          autoComplete="off"
          aria-label="Search or paste an emoji"
          aria-invalid={invalid}
          value={input}
          placeholder="Search or paste an emoji"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !query || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (visible.length) choose(visible[0][0])
          }}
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

type NameProps = {
  name: string
  catalog: Catalog
  value: string
  previous?: string
  errorId?: string
  unavailable?: ReadonlyMap<string, string>
  action: 'Edit' | 'Choose'
  onChange: (value: string) => void
  onSelect: (name: string) => void
}

export function CategoryName({
  name,
  catalog,
  value,
  previous,
  errorId,
  unavailable,
  action,
  onChange,
  onSelect,
}: NameProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const term = value.trim()
  const query = term === previous ? '' : term.toLowerCase()
  const items = useMemo(() => Object.keys(catalog).map((key) => category(key, catalog)), [catalog])
  const matches = query
    ? items.filter((item) => item.key !== previous && item.label.toLowerCase().includes(query))
    : []

  return (
    <div className={s.name}>
      <label htmlFor={id}>Category name</label>
      {matches.length > 0 && (
        <div role="group" aria-label="Matching categories" className={s.matches}>
          {matches.map((item) => {
            const reason = unavailable?.get(item.key)
            const label = `${action} category: ${item.name}`
            return (
              <button
                key={item.key}
                type="button"
                disabled={!!reason}
                title={reason ?? label}
                aria-label={reason ? `${item.name}: ${reason}` : label}
                onClick={() => {
                  onSelect(item.key)
                  if (action === 'Edit') input.current?.focus()
                }}
              >
                <span aria-hidden>{item.emoji}</span>
                <span>{item.name}</span>
                {reason ? (
                  <small>{reason}</small>
                ) : (
                  action === 'Edit' && <Pencil size={13} aria-hidden />
                )}
              </button>
            )
          })}
        </div>
      )}
      <input
        ref={input}
        id={id}
        name={name}
        autoComplete="off"
        required
        aria-invalid={!!errorId}
        aria-describedby={errorId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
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
        <CategoryName
          name="newCategory"
          catalog={catalog}
          value={draft}
          errorId={errorId}
          action="Choose"
          onChange={setDraft}
          onSelect={onSelect}
        />
      )}
      <EmojiPicker key={selected} current={category(selected || draft.trim(), catalog).emoji} />
    </>
  )
}

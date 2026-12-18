import { useMemo, useState } from 'react'
import { ArrowUpRight, Check, Plus } from 'lucide-react'
import { Link } from 'wouter'
import { api, entryPath } from '@/utils/api'
import { category } from '@/utils/categories'
import { CategoryDialog } from '@/components/category/Dialog'
import { IconButton } from '@/components/IconButton'
import type { Entry, Month } from '@/utils/ledger'
import { Modal, useModal } from '@/components/Modal'
import { categoryHref } from '@/utils/routes'
import dialog from '@/styles/forms.module.css'
import s from '@/components/category/Picker.module.css'

type Props = {
  month: Month
  close: () => void
  refresh: () => void
} & (
  | { multiple?: false; entry: Entry; saved: (category: string) => void }
  | {
      multiple: true
      selected: ReadonlySet<string>
      unavailable: ReadonlyMap<string, string>
      detail: (key: string) => string
      onSelect: (keys: ReadonlySet<string>) => void
    }
)

export function CategoryPicker(props: Props) {
  const { month, close, refresh } = props
  const modal = useModal(close)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<ReadonlySet<string>>()
  const bank = !props.multiple && props.entry.bank && !props.entry.bank.matched
  const unavailable = props.multiple ? props.unavailable : undefined
  const initial = props.multiple ? props.selected : undefined
  const items = useMemo(() => {
    const keys = Object.keys(month.catalog)
    if (bank) keys.push('')
    if (unavailable && initial) {
      // Keep the order stable while toggling and filtering.
      const rank = (key: string) => (unavailable.has(key) ? 2 : initial.has(key) ? 0 : 1)
      keys.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    }
    return keys.map((key) => category(key, month.catalog))
  }, [month.catalog, bank, unavailable, initial])
  const search = query.trim().toLowerCase()
  const choices = search ? items.filter((item) => item.label.toLowerCase().includes(search)) : items

  async function choose(key: string, created = false) {
    if (saving) return
    if (created) setCreating(false)
    if (props.multiple) {
      const next = new Set(draft ?? props.selected)
      if (!next.delete(key)) next.add(key)
      setDraft(next)
      if (created) {
        setQuery('')
        refresh()
      }
      return
    }
    const { entry } = props
    if (key === entry.category) return modal.dismiss()
    setSaving(true)
    setError('')
    // A matched bill owns the allocation. Reclassifying the bank item would break its match.
    const path = entryPath(entry.bank?.matched ?? entry)
    try {
      const response = await api(bank ? path : `${path}/category`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: key, kind: bank ? entry.kind : undefined }),
      })
      if (!response.ok) {
        setError('Could not assign this category. Refresh and check the transaction.')
      } else {
        modal.dismiss(() => props.saved(key))
        return
      }
    } catch {
      setError('Could not confirm the change. Refresh before trying again.')
    }
    setSaving(false)
    if (created) refresh()
  }

  return (
    <Modal state={modal} busy={saving} className={s.picker}>
      <Modal.Title className={dialog.title}>
        {props.multiple ? 'Choose categories' : 'Choose category'}
      </Modal.Title>
      <div className={s.tools}>
        <input
          type="search"
          aria-label="Search categories"
          placeholder="Name or emoji"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <IconButton
          icon={Plus}
          tone="accent"
          label="New category"
          disabled={saving}
          onClick={() => setCreating(true)}
        />
      </div>
      {error && (
        <p className={dialog.error} role="alert">
          {error}
        </p>
      )}
      <ul className={s.choices} inert={saving}>
        {choices.map(({ key, emoji, name, label }) => {
          const checked = props.multiple
            ? (draft ?? props.selected).has(key)
            : key === props.entry.category
          const reason = unavailable?.get(key)
          const detail = props.multiple ? reason ?? props.detail(key) : undefined
          return (
            <li key={key}>
              <button
                type="button"
                role={props.multiple ? 'checkbox' : undefined}
                aria-checked={props.multiple ? checked : undefined}
                aria-pressed={props.multiple ? undefined : checked}
                aria-label={name}
                aria-description={detail}
                disabled={!!reason}
                onClick={() => choose(key)}
              >
                <span className={s.emoji} aria-hidden>
                  {emoji}
                </span>
                <span className={s.name}>{name}</span>
                {detail && <small>{detail}</small>}
                {props.multiple ? (
                  <span className={s.check} aria-hidden>
                    {checked && <Check size={14} />}
                  </span>
                ) : (
                  checked && <Check size={17} aria-hidden />
                )}
              </button>
              {!props.multiple && (
                <Link
                  href={categoryHref(key)}
                  title={`View ${name}`}
                  aria-label={`View category: ${label}`}
                >
                  <ArrowUpRight size={18} aria-hidden />
                </Link>
              )}
            </li>
          )
        })}
        {!choices.length && (
          <li className={dialog.note}>
            {items.length ? 'No matching categories.' : 'Add a category first.'}
          </li>
        )}
      </ul>
      {props.multiple && (
        <div className={s.footer}>
          <span aria-live="polite">{(draft ?? props.selected).size} selected</span>
          <button
            type="button"
            className={dialog.save}
            onClick={() => modal.dismiss(() => props.onSelect(draft ?? props.selected))}
          >
            Done
          </button>
        </div>
      )}
      {creating && (
        <CategoryDialog
          month={month}
          draft={{ name: query.trim() }}
          unavailable={unavailable}
          pick={(key) => {
            setCreating(false)
            if (!props.multiple || !(draft ?? props.selected).has(key)) void choose(key)
          }}
          close={() => setCreating(false)}
          saved={(name) => choose(name, true)}
        />
      )}
    </Modal>
  )
}

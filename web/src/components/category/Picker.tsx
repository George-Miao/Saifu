import { useState } from 'react'
import { ArrowUpRight, Check, Plus } from 'lucide-react'
import { Link, useLocation } from 'wouter'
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
  entry: Entry
  month: Month
  close: () => void
  refresh: () => void
}

export function CategoryPicker({ entry, month, close, refresh }: Props) {
  const modal = useModal(close)
  const [, navigate] = useLocation()
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const bank = entry.bank && !entry.bank.matched
  const search = query.trim().toLowerCase()
  const keys = Object.keys(month.catalog)
  if (bank) keys.push('')
  const choices = keys
    .map((key) => category(key, month.catalog))
    .filter((item) => item.label.toLowerCase().includes(search))

  async function assign(key: string, created = false) {
    if (saving) return
    if (key === entry.category) return modal.dismiss()
    setCreating(false)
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
        modal.dismiss(() => {
          close()
          refresh()
        })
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
      <Modal.Title className={dialog.title}>Choose category</Modal.Title>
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
        {choices.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              aria-pressed={item.key === entry.category}
              onClick={() => assign(item.key)}
            >
              <span aria-hidden>{item.emoji}</span>
              {item.name}
              {item.key === entry.category && <Check size={17} aria-hidden />}
            </button>
            <Link
              href={categoryHref(item.key)}
              title={`View ${item.name}`}
              aria-label={`View category: ${item.label}`}
              onClick={(event) => {
                event.preventDefault()
                modal.dismiss(() => {
                  close()
                  navigate(categoryHref(item.key))
                })
              }}
            >
              <ArrowUpRight size={18} aria-hidden />
            </Link>
          </li>
        ))}
        {!choices.length && <li className={dialog.note}>No matching categories.</li>}
      </ul>
      {creating && (
        <CategoryDialog
          month={month}
          draft={{ name: query.trim() }}
          close={() => setCreating(false)}
          saved={(name) => assign(name, true)}
        />
      )}
    </Modal>
  )
}

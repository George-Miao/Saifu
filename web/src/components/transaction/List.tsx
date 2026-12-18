import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Circle, Link2, Tag as TagIcon } from 'lucide-react'
import { api, entryPath } from '@/utils/api'
import { CategoryTag, type Tag } from '@/components/category/Link'
import { IconButton } from '@/components/IconButton'
import { transactionName, type Entry } from '@/utils/ledger'
import { useNumbers } from '@/components/Numbers'
import { Skeleton } from '@/components/Skeleton'
import s from '@/components/transaction/List.module.css'

const day = { weekday: 'long', month: 'long', day: 'numeric' } as const
const dayLabel = new Intl.DateTimeFormat('en-US', day)
const datedLabel = new Intl.DateTimeFormat('en-US', { ...day, year: 'numeric' })
const batchSize = 100

export function DatedEntries({
  entries,
  renderEntry,
  heading: Heading = 'h3',
  showYear = false,
  pendingRows = 4,
}: {
  entries: Entry[] | undefined
  pendingRows?: number
  renderEntry: (entry: Entry) => ReactNode
  heading?: 'h3' | 'h4'
  showYear?: boolean
}) {
  // Search and sort the full period, but mount long histories as the user scrolls.
  const [limit, setLimit] = useState(batchSize)
  const more = useRef<HTMLButtonElement>(null)
  const hasMore = !!entries && entries.length > limit
  useEffect(() => {
    if (!hasMore) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setLimit(limit + batchSize)
      },
      { rootMargin: '400px' },
    )
    observer.observe(more.current!)
    return () => observer.disconnect()
  }, [hasMore, limit])

  if (!entries) {
    return (
      <div className={s.entries} aria-hidden>
        {Array.from({ length: pendingRows }, (_, i) => (
          <Fragment key={i}>
            {i % 4 === 0 && (
              <div className={s.day}>
                <Skeleton width="17ch" />
              </div>
            )}
            <div className={s.row}>
              <div className={s.info}>
                <span className={s.name}>
                  <Skeleton width={i % 2 ? '12ch' : '17ch'} />
                </span>
                <div className={s.metadata}>
                  <Skeleton width="10ch" />
                </div>
              </div>
              <b className={s.amount}>
                <Skeleton />
              </b>
              <span className={s.check}>
                <Skeleton width="10px" height="10px" />
              </span>
            </div>
          </Fragment>
        ))}
      </div>
    )
  }
  const label = showYear ? datedLabel : dayLabel
  // Separate adjacent days without regrouping an amount or name sort.
  return (
    <div className={s.entries}>
      {Array.from({ length: Math.min(limit, entries.length) }, (_, index) => {
        const entry = entries[index]
        return (
          <Fragment key={entry.id}>
            {entry.date !== entries[index - 1]?.date && (
              <Heading className={s.day}>
                <time dateTime={entry.date}>
                  {label.format(new Date(`${entry.date}T12:00:00`))}
                </time>
              </Heading>
            )}
            {renderEntry(entry)}
          </Fragment>
        )
      })}
      {hasMore && (
        <button ref={more} className={s.more} onClick={() => setLimit(limit + batchSize)}>
          Show more
        </button>
      )}
    </div>
  )
}

function ReviewButton({
  item,
  refresh,
  setError,
}: {
  item: Entry
  refresh: () => void
  setError: (failed: boolean) => void
}) {
  const [saving, setSaving] = useState(false)
  const label = item.reviewed ? 'Mark as unreviewed' : 'Mark as reviewed'

  async function toggle() {
    if (saving) return
    setSaving(true)
    setError(false)
    try {
      const res = await api(`${entryPath(item)}/review`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewed: !item.reviewed }),
      })
      if (!res.ok) throw Error(String(res.status))
      refresh()
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <IconButton
      icon={item.reviewed ? Check : Circle}
      label={`${label}: ${transactionName(item)}`}
      title={label}
      data-done={item.reviewed}
      aria-busy={saving}
      aria-disabled={saving}
      onClick={toggle}
    />
  )
}

export function transactionTag(item: Entry, lookup: (name: string) => Tag) {
  if (item.kind === 'expense' || item.kind === 'refund') return lookup(item.category)
}

export function TransactionRow({
  item,
  tag,
  open,
  categorize,
  refresh,
  setError,
}: {
  item: Entry
  tag?: Tag
  open: (item: Entry) => void
  categorize: (item: Entry) => void
  refresh: () => void
  setError: (failed: boolean) => void
}) {
  const { hidden, money } = useNumbers()
  const { bank, kind } = item
  const name = transactionName(item)
  const incoming = kind === 'income' || bank?.credit
  const stale = bank?.choice && !bank.matched
  const choosing = stale || bank?.candidates?.length
  const label = choosing ? 'Choose match' : 'Set transaction type'
  const account = bank?.account ?? (item.dueDate ? `Due ${item.dueDate}` : 'Manual entry')
  const suffix = account.match(/ \(\d+\)$/)?.[0]
  return (
    <div className={s.row}>
      <div className={s.info}>
        <button
          className={s.name}
          aria-label={`Transaction details: ${name}`}
          aria-haspopup="dialog"
          title={name}
          onClick={() => open(item)}
        >
          {name}
        </button>
        <small className={s.metadata}>
          <CategoryTag tag={tag} item={item} onClick={() => (tag ? categorize : open)(item)} />
          <span
            className={s.account}
            title={bank && item.dueDate ? `${account} · Due ${item.dueDate}` : account}
          >
            <span>{suffix ? account.slice(0, -suffix.length) : account}</span>
            {suffix}
          </span>
        </small>
      </div>
      <b className={s.amount} data-incoming={incoming}>
        {!hidden && incoming && '+'}
        {money(item.amount)}
      </b>
      {choosing || kind === 'credit' || kind === 'hold' ? (
        <IconButton
          icon={choosing ? Link2 : TagIcon}
          label={`${label}: ${name}`}
          title={stale ? 'Previous match unavailable' : choosing ? 'Check possible matches' : label}
          tone="accent"
          onClick={() => open(item)}
        />
      ) : (
        <ReviewButton item={item} refresh={refresh} setError={setError} />
      )}
    </div>
  )
}

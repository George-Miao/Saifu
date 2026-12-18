import { useMemo, useState } from 'react'
import { ChevronRight, CircleCheck, Inbox, Search } from 'lucide-react'
import { Link, useSearchParams } from 'wouter'
import { Card } from '@/components/Card'
import { CashFlow } from '@/components/CashFlow'
import { Skeleton } from '@/components/Skeleton'
import { DatedEntries, transactionTag } from '@/components/transaction/List'
import { TransactionSort, type TransactionSortProps } from '@/components/transaction/Sort'
import type { MonthlyEntries } from '@/pages/Monthly'
import { sortTransactions, type Entry } from '@/utils/ledger'
import { paths, reviewHref } from '@/utils/routes'
import s from '@/styles/app.module.css'

const noEntries: Entry[] = []

export function TransactionList({
  ledger,
  tag,
  renderEntry,
  sort,
}: MonthlyEntries & { sort?: TransactionSortProps }) {
  const { totals } = ledger ?? {}
  const transactions = totals?.transactions ?? noEntries
  const dashboard = !sort
  const order = sort?.value ?? 'newest'
  const [query, setQuery] = useState('')
  const [params, setParams] = useSearchParams()
  const reviewOnly = !dashboard && params.get('review') === '1'
  const reviewing = dashboard || reviewOnly
  const search = query.trim().toLowerCase()
  const unreviewed = useMemo(() => transactions.filter((item) => !item.reviewed), [transactions])
  const source = reviewing ? unreviewed : transactions
  const ordered = useMemo(() => sortTransactions(source, order), [source, order])
  const rows = search
    ? ordered.filter(
        (item) =>
          item.bank?.nickname?.toLowerCase().includes(search) ||
          `${item.name} ${transactionTag(item, tag)?.label ?? ''}`.toLowerCase().includes(search),
      )
    : ordered
  const transactionHref = !ledger || unreviewed.length ? reviewHref : paths.Transactions

  return (
    <Card
      title={dashboard ? 'To Review' : undefined}
      count={ledger ? rows.length : <Skeleton width="1ch" />}
      more={dashboard ? transactionHref : undefined}
    >
      {sort && (
        <div className={s.filters}>
          <label className={s.search}>
            <Search size={17} />
            <input
              type="search"
              placeholder="Search"
              aria-label="Search transactions"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {ledger && search && (
              <span className={s.count} aria-live="polite">
                {rows.length}
              </span>
            )}
          </label>
          <button
            aria-label={ledger ? `To Review ${unreviewed.length}` : 'To Review'}
            title="To Review"
            aria-pressed={reviewOnly}
            onClick={() => setParams(reviewOnly ? {} : { review: '1' }, { replace: true })}
          >
            <CircleCheck size={16} /> <span>To Review</span>{' '}
            {ledger ? unreviewed.length : <Skeleton width="2ch" />}
          </button>
          <TransactionSort {...sort} />
        </div>
      )}
      {totals && totals.unresolved > 0 && (
        <p className={s.notice}>
          {totals.unresolved} {totals.unresolved === 1 ? 'transaction needs' : 'transactions need'} a
          type to count toward totals.
        </p>
      )}
      {ledger && !rows.length && (
        <div className={s.empty}>
          {search ? (
            <>
              <span className={s.badge}>
                <Search size={20} />
              </span>
              <b>No matching transactions</b>
            </>
          ) : !transactions.length ? (
            <>
              <span className={s.badge}>
                <Inbox size={21} />
              </span>
              <div>
                <b>No transactions yet</b>
                <Link className={s.add} href={paths.Accounts}>
                  Choose accounts <ChevronRight size={16} />
                </Link>
              </div>
            </>
          ) : (
            <>
              <span className={s.badge} data-incoming>
                <CircleCheck size={21} />
              </span>
              <b>All caught up</b>
            </>
          )}
        </div>
      )}
      <DatedEntries
        key={ledger?.month.range?.key ?? ledger?.month.month}
        showYear={!!ledger?.month.range}
        entries={!ledger ? undefined : dashboard ? rows.slice(0, 4) : rows}
        renderEntry={renderEntry}
        pendingRows={dashboard ? 4 : 8}
      />
      {dashboard && rows.length > 4 && (
        <Link className={s.add} href={transactionHref}>
          View all {rows.length} transactions <ChevronRight size={16} />
        </Link>
      )}
    </Card>
  )
}

export function Transactions(props: MonthlyEntries & { sort: TransactionSortProps }) {
  return (
    <div className={s.stack}>
      <CashFlow totals={props.ledger?.totals} />
      <TransactionList {...props} />
    </div>
  )
}

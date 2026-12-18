import {
  ArrowUpRight,
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  Link2,
  Plus,
  Repeat2,
} from 'lucide-react'
import { Link } from 'wouter'
import { Card } from '@/components/Card'
import { CategoryLink, type Tag } from '@/components/category/Link'
import { IconButton } from '@/components/IconButton'
import { useNumbers } from '@/components/Numbers'
import { Suggestions } from '@/components/recurring/Schedules'
import { Skeleton, SkeletonRows } from '@/components/Skeleton'
import { editorLabels } from '@/components/transaction/Editor'
import type { ScheduleState } from '@/hooks/useSchedules'
import type { MonthlyEntries } from '@/pages/Monthly'
import { frequencies, transactionName, type Entry } from '@/utils/ledger'
import { paths } from '@/utils/routes'
import s from '@/styles/app.module.css'

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const fullDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export function BillRow({
  item,
  group,
  today,
  dated,
  showYear,
  openRule,
  pay,
  viewMatch,
}: {
  item: Entry
  group: Tag
  today?: string
  dated: boolean
  showYear?: boolean
  openRule: (schedule: { id: string }) => void
  pay: (item: Entry) => void
  viewMatch: (item: Entry) => void
}) {
  const { money } = useNumbers()
  const { bank, date, dueDate } = item
  const dateLabel = (day: string) =>
    (showYear ? fullDate : shortDate).format(new Date(`${day}T12:00:00`))
  // Matched payments keep the original schedule:due-date ID on the bill counterpart.
  const occurrence = bank?.matched?.id ?? item.id
  const separator = occurrence.indexOf(':')
  // Payments keep their original IDs even after the recurring rule is deleted.
  const id = item.frequency && separator > 0 ? occurrence.slice(0, separator) : undefined
  const name = bank?.nickname ?? bank?.matched?.name ?? item.name
  const amount = money(item.amount)
  const overdue = !dueDate && today && date < today
  const frequency = item.frequency && frequencies[item.frequency]
  const Heading = id ? 'button' : 'div'
  return (
    <div className={s.row}>
      <CategoryLink tag={group} iconClass={s.badge} />
      <div className={s.bill}>
        <Heading
          className={s.billLine}
          aria-label={id ? `Recurring rule for ${name}, ${amount}` : undefined}
          aria-haspopup={id ? 'dialog' : undefined}
          title={id ? `Open recurring rule for ${name}` : name}
          onClick={id ? () => openRule({ id }) : undefined}
        >
          <b className={s.billName}>
            {name}
            {item.possiblePayment && frequency && (
              <span className={s.repeat} role="img" aria-label={frequency} title={frequency}>
                <Repeat2 size={14} aria-hidden />
              </span>
            )}
          </b>
          <b className={s.value}>{amount}</b>
        </Heading>
        <small className={s.billLine}>
          <span className={s.billDetails}>
            {dueDate ? (
              <time dateTime={date}>
                Paid {dateLabel(date)}
                {date !== dueDate && ` · Due ${dateLabel(dueDate)}`}
              </time>
            ) : (
              (!dated || overdue) && (
                <time dateTime={date} className={overdue ? s.overdue : undefined}>
                  {overdue ? 'Overdue' : 'Due'}
                  {!dated && ` ${dateLabel(date)}`}
                </time>
              )
            )}
            <span className={s.billCategory}>{group.name}</span>
            {!dueDate && frequency && <span className={s.frequency}>{frequency}</span>}
          </span>
          {item.possiblePayment && (
            <Link
              className={s.possible}
              href={paths.Transactions}
              title="Check possible payment in Transactions"
              aria-label={`Possible match for ${item.name} in Transactions`}
            >
              Possible match <ArrowUpRight size={14} aria-hidden />
            </Link>
          )}
        </small>
      </div>
      {!dueDate ? (
        <IconButton
          icon={CalendarCheck}
          label={`Manage payment: ${item.name}`}
          title="Manage payment"
          tone="accent"
          onClick={() => pay(item)}
        />
      ) : (
        bank?.matched && (
          <IconButton
            icon={Link2}
            tone="accent"
            label={`View match: ${transactionName(item)}`}
            title="View match"
            onClick={() => viewMatch(item)}
          />
        )
      )}
    </div>
  )
}

export function Upcoming({
  ledger,
  renderEntry,
  addBill,
}: MonthlyEntries & { addBill?: () => void }) {
  const { bills = [], payments = [] } = ledger?.totals ?? {}
  const dashboard = !!addBill
  const ranged = !!ledger?.month.range
  const title = dashboard
    ? ranged
      ? 'Unpaid bills'
      : 'Upcoming'
    : ranged
      ? 'Payments'
      : 'Expected This Month'
  return (
    <Card title={title} more={dashboard ? paths.Recurrings : undefined}>
      {!ledger && <SkeletonRows count={dashboard ? 2 : 4} icon />}
      {ledger && !bills.length && (
        <div className={s.empty}>
          <span className={s.badge} data-tone="bill">
            <CalendarCheck size={20} />
          </span>
          <div>
            <b>{payments.length ? 'All paid' : ranged ? 'No payments' : 'No upcoming payments'}</b>
            {dashboard && (
              <button className={s.add} onClick={addBill}>
                <Plus size={16} /> {editorLabels.bill}
              </button>
            )}
          </div>
        </div>
      )}
      {(dashboard ? bills.slice(0, 3) : bills).map(renderEntry)}
      {!dashboard && payments.map(renderEntry)}
      {dashboard &&
        bills.length > 0 &&
        (bills.length > 3 ? (
          <Link className={s.add} href={paths.Recurrings}>
            {ranged ? 'View all payments' : 'View all upcoming payments'}{' '}
            <ChevronRight size={16} />
          </Link>
        ) : (
          <button className={s.add} onClick={addBill}>
            <Plus size={16} /> {editorLabels.bill}
          </button>
        ))}
    </Card>
  )
}

export function Recurrings({ schedules, ...entries }: MonthlyEntries & { schedules: ScheduleState }) {
  const { money } = useNumbers()
  const { ledger } = entries
  const totals = ledger?.totals
  return (
    <div className={s.grid}>
      <div className={s.recurringSummary}>
        <section className={s.hero}>
          <div className={s.kicker}>
            <CalendarDays size={19} /> Left to Pay
          </div>
          <strong>{totals ? money(totals.reserved) : <Skeleton />}</strong>
          <div className={s.legend}>
            {totals ? (
              `${totals.bills.length} unpaid · ${totals.payments.length} paid`
            ) : (
              <Skeleton width="15ch" />
            )}
          </div>
        </section>
        <Suggestions ledger={ledger} state={schedules} />
      </div>
      <Upcoming {...entries} />
    </div>
  )
}

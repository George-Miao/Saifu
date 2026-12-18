import { CalendarCheck, CalendarDays, ChevronRight, Link2, Plus } from 'lucide-react'
import { Link } from 'wouter'
import { Card } from '@/components/Card'
import { CategoryLink } from '@/components/category/Link'
import { IconButton } from '@/components/IconButton'
import { useNumbers } from '@/components/Numbers'
import { Schedules } from '@/components/recurring/Schedules'
import { Skeleton, SkeletonRows } from '@/components/Skeleton'
import { editorLabels } from '@/components/transaction/Editor'
import type { MonthlyEntries } from '@/pages/Monthly'
import { transactionName, type Entry } from '@/utils/ledger'
import { paths } from '@/utils/routes'
import s from '@/styles/app.module.css'

type PaymentActions = { addBill: () => void } | { open: (item: Entry) => void }

export function Upcoming({
  ledger,
  tag,
  renderEntry,
  ...actions
}: MonthlyEntries & PaymentActions) {
  const { money } = useNumbers()
  const { bills = [], payments = [] } = ledger?.totals ?? {}
  const dashboard = 'addBill' in actions
  return (
    <Card
      title={dashboard ? 'Upcoming' : 'Expected This Month'}
      more={dashboard ? paths.Recurrings : undefined}
    >
      {!ledger && <SkeletonRows count={dashboard ? 2 : 4} icon />}
      {ledger && !bills.length && (
        <div className={s.empty}>
          <span className={s.badge} data-tone="bill">
            <CalendarCheck size={20} />
          </span>
          <div>
            <b>{payments.length ? 'All paid' : 'No upcoming payments'}</b>
            {dashboard && (
              <button className={s.add} onClick={() => actions.addBill()}>
                <Plus size={16} /> {editorLabels.bill}
              </button>
            )}
          </div>
        </div>
      )}
      {(dashboard ? bills.slice(0, 3) : bills).map(renderEntry)}
      {!dashboard &&
        payments.map((item) => {
          const group = tag(item.category)
          return (
            <div className={s.row} key={item.id}>
              <CategoryLink tag={group} iconClass={s.badge} />
              <div className={s.name}>
                <b>{item.bank?.nickname ?? item.bank?.matched?.name ?? item.name}</b>
                <small>
                  {group.name} · Due {item.dueDate} · Paid {item.date}
                </small>
              </div>
              <b className={s.value}>{money(item.amount)}</b>
              {item.bank?.matched && (
                <IconButton
                  icon={Link2}
                  tone="accent"
                  label={`View match: ${transactionName(item)}`}
                  title="View match"
                  onClick={() => actions.open(item)}
                />
              )}
            </div>
          )
        })}
      {dashboard &&
        bills.length > 0 &&
        (bills.length > 3 ? (
          <Link className={s.add} href={paths.Recurrings}>
            View all upcoming payments <ChevronRight size={16} />
          </Link>
        ) : (
          <button className={s.add} onClick={() => actions.addBill()}>
            <Plus size={16} /> {editorLabels.bill}
          </button>
        ))}
    </Card>
  )
}

type Props = MonthlyEntries & {
  managing: boolean
  close: () => void
  saved: () => void
  open: (item: Entry) => void
}

export function Recurrings({ managing, close, saved, ...entries }: Props) {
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
        <Schedules ledger={ledger} managing={managing} saved={saved} close={close} />
      </div>
      <Upcoming {...entries} />
    </div>
  )
}

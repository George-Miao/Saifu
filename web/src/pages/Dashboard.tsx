import type { CSSProperties } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { Link } from 'wouter'
import { Card } from '@/components/Card'
import { CashFlow } from '@/components/CashFlow'
import { CategoryLink } from '@/components/category/Link'
import { useNumbers } from '@/components/Numbers'
import { Skeleton } from '@/components/Skeleton'
import { Spending } from '@/components/Spending'
import type { MonthlyEntries } from '@/pages/Monthly'
import { Upcoming } from '@/pages/Recurrings'
import { TransactionList } from '@/pages/Transactions'
import type { Totals } from '@/utils/categories'
import { groupHref, paths } from '@/utils/routes'
import s from '@/styles/app.module.css'

export function Dashboard({
  edit,
  ...entries
}: MonthlyEntries & { edit: (mode: 'budget' | 'bill') => void }) {
  const { ledger, tag } = entries
  const { money } = useNumbers()
  const totals = ledger?.totals
  const hasBudgets = totals && (totals.categories.length > 0 || totals.budget > 0)

  function budgetDial(c: Totals['categories'][number]) {
    const group = tag(c.name)
    const name = group.name
    const left = c.limit - c.spent - c.reserved
    const spent = Math.max(c.spent, 0)
    const detail = `${money(c.spent)} spent · ${money(c.reserved)} expected · ${money(c.limit)} budgeted`
    const unbudgeted = ledger?.month.range && !c.limit
    const balance = unbudgeted ? (
      <span>{money(c.spent + c.reserved)} spent</span>
    ) : (
      <span data-over={left < 0}>
        {money(Math.abs(left))} {left < 0 ? 'over' : 'left'}
      </span>
    )
    const used = Math.max(c.spent + c.reserved, 0)
    const scale = Math.max(c.limit, used, 1)
    return (
      <div
        key={c.name}
        className={s.dial}
        style={
          { '--color': !unbudgeted && left < 0 ? 'var(--error)' : group.color } as CSSProperties
        }
        title={detail}
      >
        <CategoryLink tag={group} iconClass={s.badge} />
        <svg
          viewBox="-32 -32 64 64"
          fill="none"
          strokeWidth="3.5"
          role="img"
          aria-label={`${name}: ${detail}`}
        >
          <circle r="29" stroke="var(--line)" />
          {used > spent && (
            <circle
              r="29"
              pathLength={100}
              strokeDasharray={`${(100 * used) / scale} 100`}
              opacity=".45"
            />
          )}
          {spent > 0 && (
            <circle r="29" pathLength={100} strokeDasharray={`${(100 * spent) / scale} 100`} />
          )}
        </svg>
        <b title={name}>{name}</b>
        {balance}
      </div>
    )
  }
  const budget = (!ledger || hasBudgets) && (
    <Card title="Budgets" more={paths.Categories}>
      <div className={s.dials}>
        {totals
          ? totals.categories.map(budgetDial)
          : Array.from({ length: 6 }, (_, i) => (
              <div className={s.dial} key={i} aria-hidden>
                <span className={s.emptyDial} />
                <b>
                  <Skeleton width="7ch" />
                </b>
                <span>
                  <Skeleton />
                </span>
              </div>
            ))}
      </div>
      {ledger?.month.groups?.map((group) =>
        group.unassigned > 0 ? (
          <Link className={s.add} key={group.id} href={groupHref(group.id)}>
            {group.name} · {money(group.unassigned * ledger.totals.months)} unassigned{' '}
            <ChevronRight size={16} />
          </Link>
        ) : null,
      )}
      <button className={s.add} disabled={!ledger} onClick={() => edit('budget')}>
        <Plus size={16} /> Set budget
      </button>
    </Card>
  )

  return (
    <>
      <CashFlow totals={totals} />
      <div className={s.grid}>
        <div className={s.stack}>
          <Spending
            ledger={ledger}
            categoriesHref={paths.Categories}
            start={() => edit('budget')}
          />
          {budget}
        </div>
        <div className={s.stack}>
          <TransactionList {...entries} />
          <Upcoming {...entries} addBill={() => edit('bill')} />
        </div>
      </div>
    </>
  )
}

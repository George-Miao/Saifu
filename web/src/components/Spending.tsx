import { ArrowUpRight, Eye, EyeOff, Plus, Wallet } from 'lucide-react'
import { Link } from 'wouter'
import { IconButton } from '@/components/IconButton'
import { rangeLabels, type Ledger } from '@/utils/ledger'
import { Skeleton } from '@/components/Skeleton'
import { useNumbers } from '@/components/Numbers'
import s from '@/styles/app.module.css'

const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const fullDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

function Chart({ ledger }: { ledger: Ledger }) {
  const { money } = useNumbers()
  const { today, totals } = ledger
  const { month: period, range } = ledger.month
  const { budget, spent, daily } = totals
  const format = range ? fullDate : monthDay
  const label = (date: string) => format.format(new Date(`${date}T12:00:00`))
  const first = label(range?.start ?? `${period}-01`)
  const last = label(range?.end ?? `${period}-${daily.length}`)
  const currentMonth = today.slice(0, 7)
  const days =
    range || currentMonth > period
      ? daily.length
      : currentMonth === period
        ? Number(today.slice(-2))
        : 0
  const end = days === daily.length ? days : Math.max(days, daily.findLastIndex((n) => n !== 0) + 1)
  const x = (day: number) => (100 * day) / daily.length
  // Refunds can put net spending below zero or below an earlier peak.
  let low = 0,
    high = budget,
    sum = 0
  for (const value of daily) {
    sum += value
    low = Math.min(low, sum)
    high = Math.max(high, sum)
  }
  const y = (value: number) => 94 - (86 * (value - low)) / Math.max(high - low, 1)
  const base = y(0)
  let line = `M0 ${base}`
  let slope = 0
  sum = 0
  for (let i = 0; i < end; i++) {
    const change = daily[i]
    const next = daily[i + 1] ?? 0
    if (!change) {
      if (next || i + 1 === end) line += `H${x(i + 1)}`
      continue
    }
    const start = y(sum + slope / 3)
    sum += change
    // Harmonic mean tangents keep the curve within each day's totals, even at refunds.
    slope = change * next > 0 ? (2 * change * next) / (change + next) : 0
    line += `C${x(i + 1 / 3)} ${start} ${x(i + 2 / 3)} ${y(sum - slope / 3)} ${x(i + 1)} ${y(sum)}`
  }
  const current = days > 0 && days < daily.length
  return (
    <div
      className={s.plot}
      role="img"
      aria-label={`${range ? `${first} to ${last}: ` : ''}${money(spent)} spent of ${money(budget)} budget`}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="glow" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#c7ff98" stopOpacity=".42" />
            <stop offset="1" stopColor="#c7ff98" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[8, 36, 65, 94].map((level) => (
          <path key={level} d={`M0 ${level}H100`} stroke="white" opacity=".15" />
        ))}
        {(!range || budget > 0) && (
          <path
            d={range ? `M0 ${y(budget)}H100` : `M0 ${base}L100 ${y(budget)}`}
            stroke="white"
            strokeWidth="2"
            strokeDasharray="5 6"
            opacity=".75"
          />
        )}
        {current && (
          <path d={`M${x(days)} 0V100`} stroke="white" opacity=".55" strokeDasharray="2 4" />
        )}
        <path className={s.area} d={`${line}V${base}Z`} fill="url(#glow)" />
        <path
          className={s.line}
          d={line}
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      <i className={s.dot} style={{ left: `${x(end)}%`, top: `${y(spent)}%` }} />
      <div className={s.axis}>
        <span>{first}</span>
        {current && <b style={{ left: `clamp(25%, ${x(days)}%, 75%)` }}>Today</b>}
        <span>{last}</span>
      </div>
    </div>
  )
}

export function Spending({
  ledger,
  categoriesHref,
  start,
}: {
  ledger?: Ledger
  categoriesHref?: string
  start: () => void
}) {
  const { hidden, toggle, money } = useNumbers()
  const privacy = categoriesHref && (
    <IconButton
      icon={hidden ? EyeOff : Eye}
      label={hidden ? 'Show amounts' : 'Hide amounts'}
      onClick={toggle}
    />
  )
  const totals = ledger?.totals
  const range = ledger?.month.range
  const unbudgeted = range && !totals?.budget
  if (totals && !totals.categories.length && !totals.budget) {
    return (
      <section className={`${s.hero} ${s.welcome}`}>
        <img src="/cards.svg" alt="" width="320" height="252" />
        <div className={s.kicker}>
          <Wallet size={18} /> {range ? rangeLabels[range.key] : 'Monthly budget'} {privacy}
        </div>
        <h2>Plan your spending</h2>
        <button onClick={start}>
          <Plus size={18} /> Set budget
        </button>
      </section>
    )
  }
  let heading = range ? 'Budget left' : 'Free to Spend'
  if (!totals) heading = 'Monthly budget'
  else if (unbudgeted) heading = 'Spent'
  else if (totals.left < 0) heading = 'Over Budget'
  return (
    <section className={s.hero}>
      <div className={s.heading}>
        <div className={s.kicker}>
          <Wallet size={19} /> {heading}
        </div>
        {categoriesHref && (
          <Link
            className={s.arrow}
            aria-label="Open Categories"
            title="Open Categories"
            href={categoriesHref}
          >
            <ArrowUpRight size={19} />
          </Link>
        )}
      </div>
      <div className={s.balance}>
        <strong>
          {totals ? (
            money(unbudgeted ? totals.spent : Math.abs(totals.left))
          ) : (
            <Skeleton width="4.5ch" />
          )}
        </strong>
        {privacy}
      </div>
      <div className={s.legend}>
        <i />
        Spent
        {!unbudgeted && (
          <>
            <i />
            {range ? 'Total budget' : 'Budget pace'}
          </>
        )}
      </div>
      {ledger ? (
        <Chart key={range?.key ?? ledger.month.month} ledger={ledger} />
      ) : (
        <div className={s.plot} aria-hidden>
          <Skeleton width="100%" height="100%" />
        </div>
      )}
      <div className={s.stats}>
        <div>
          Spent<b>{totals ? money(totals.spent) : <Skeleton />}</b>
        </div>
        <div>
          Expected<b>{totals ? money(totals.reserved) : <Skeleton />}</b>
        </div>
        <div>
          Budgeted<b>{totals ? money(totals.budget) : <Skeleton />}</b>
        </div>
      </div>
    </section>
  )
}

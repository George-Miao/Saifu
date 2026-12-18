import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Link, Router, useLocation, useSearchParams } from 'wouter'
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BanknoteArrowDown,
  BanknoteArrowUp,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  House,
  Inbox,
  Landmark,
  Link2,
  ListFilter,
  LogOut,
  Plus,
  Repeat2,
  Search,
  SlidersHorizontal,
  Tags,
  Wallet,
} from 'lucide-react'
import '@fontsource-variable/dm-sans/index.css'
import { Editor, editorLabels } from './Editor'
import { category, categoryColor, type CategoryOrder } from './categories'
import { Categories } from './Categories'
import { CategoryDialog } from './CategoryDialog'
import { CategoryLink } from './CategoryLink'
import { CategoryPicker } from './CategoryPicker'
import { api } from './api'
import { DatedEntries, TransactionRow } from './EntryList'
import { Accounts } from './Accounts'
import { IconButton } from './IconButton'
import { Appearance } from './Appearance'
import { NumberPrivacy, useNumbers } from './Numbers'
import { TransactionSort } from './TransactionSort'
import { Spending } from './Spending'
import { Classification } from './Classification'
import { Payment } from './Payment'
import { Rules, type RuleDraft } from './Rules'
import { Schedules } from './Schedules'
import { SessionGate, type Session } from './Session'
import { groupHref, pages, paths, reviewHref, tabNames, type Tab } from './routes'
import {
  frequencies,
  sortTransactions,
  summarize,
  transactionName,
  type Entry,
  type Month,
  type ManualKind,
  type TransactionOrder,
} from './ledger'
import logo from './logo.svg'
import serviceWorker from './sw.js?worker&url'
import s from './App.module.css'

const tabIcons = {
  Dashboard: House,
  Transactions: ListFilter,
  Categories: Tags,
  Recurrings: CalendarDays,
  Accounts: Landmark,
}
type Mode = ManualKind | 'budget'
const actionIcons = {
  budget: Wallet,
  income: BanknoteArrowDown,
  expense: BanknoteArrowUp,
  bill: CalendarPlus,
}
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function Card({
  title,
  count,
  children,
  more,
}: {
  title?: string
  count?: number
  children: ReactNode
  more?: string
}) {
  return (
    <section className={s.card}>
      {title && (
        <div className={s.heading}>
          <h2>
            {title}
            {count !== undefined && <span className={s.count}>{count}</span>}
          </h2>
          {more && (
            <Link
              className={s.arrow}
              aria-label={`View all: ${title}`}
              title={`View all: ${title}`}
              href={more}
            >
              <ArrowUpRight size={17} />
            </Link>
          )}
        </div>
      )}
      {children}
    </section>
  )
}

function Dashboard({
  month,
  today,
  tab,
  order,
  onOrderChange,
  categoryOrder,
  onCategoryOrderChange,
  budgetSaved,
  refresh,
}: {
  month: Month
  today: string
  tab: Tab
  order: TransactionOrder
  onOrderChange: (order: TransactionOrder) => void
  categoryOrder: CategoryOrder
  onCategoryOrderChange: (order: CategoryOrder) => void
  budgetSaved: (name: string, limit: number) => void
  refresh: () => void
}) {
  const { money } = useNumbers()
  const [error, setError] = useState(false)
  const [query, setQuery] = useState('')
  const [params, setParams] = useSearchParams()
  const reviewOnly = tab === 'Transactions' && params.get('review') === '1'
  const [editor, setEditor] = useState<Mode>()
  const [payment, setPayment] = useState<Entry>()
  const [classification, setClassification] = useState<Entry>()
  const [assigning, setAssigning] = useState<Entry>()
  const [rules, setRules] = useState<RuleDraft | 'list'>()
  const [schedules, setSchedules] = useState(false)
  const totals = useMemo(() => summarize(month, today), [month, today])
  const { categories, bills, payments, transactions, income, cashSpent, unresolved } = totals
  const hasBudgets = categories.length > 0 || totals.budget > 0
  const tags = useMemo(
    () =>
      new Map(
        categories.map(({ name }, i) => [
          name,
          {
            ...category(name, month.catalog),
            color: categoryColor(i),
          },
        ]),
      ),
    [categories, month.catalog],
  )
  function tag(item: Entry) {
    if (item.kind !== 'expense' && item.kind !== 'refund') return
    return tags.get(item.category) ?? category(item.category, month.catalog)
  }
  const dashboard = tab === 'Dashboard'
  const reviewing = dashboard || reviewOnly
  const search = tab === 'Transactions' ? query.trim().toLowerCase() : ''
  const unreviewed = useMemo(() => transactions.filter((item) => !item.reviewed), [transactions])
  const source = reviewing ? unreviewed : transactions
  const ordered = useMemo(() => sortTransactions(source, order), [source, order])
  const rows = search
    ? ordered.filter(
        (item) =>
          item.bank?.nickname?.toLowerCase().includes(search) ||
          `${item.name} ${tag(item)?.label ?? ''}`.toLowerCase().includes(search),
      )
    : ordered
  const transactionHref = unreviewed.length ? reviewHref : paths.Transactions
  function closeEditor() {
    setEditor(undefined)
  }
  function savedEditor() {
    closeEditor()
    refresh()
  }
  function row(item: Entry) {
    if (item.kind !== 'bill') {
      return (
        <TransactionRow
          item={item}
          tag={tag(item)}
          open={setClassification}
          categorize={setAssigning}
          refresh={refresh}
          setError={setError}
        />
      )
    }
    const group = tags.get(item.category)!
    return (
      <div key={item.id} className={s.row}>
        <CategoryLink tag={group} iconClass={s.badge} />
        <div className={s.name}>
          <b>{item.name}</b>
          <small>
            {group.name}
            {tab !== 'Categories' &&
              ` · Due ${shortDate.format(new Date(`${item.date}T12:00:00`))}`}
            {item.frequency && ` · ${frequencies[item.frequency]}`}
          </small>
          {item.date < today && <span className={s.attention}>Overdue</span>}
          {item.possiblePayment && (
            <span className={s.attention}>Possible payment in Transactions</span>
          )}
        </div>
        <b className={s.value}>{money(item.amount)}</b>
        <IconButton
          icon={CalendarCheck}
          label={`Manage payment: ${item.name}`}
          title="Manage payment"
          tone="accent"
          onClick={() => setPayment(item)}
        />
      </div>
    )
  }
  function budgetDial(c: (typeof categories)[number]) {
    const group = tags.get(c.name)!
    const name = group.name
    const left = c.limit - c.spent - c.reserved
    const spent = Math.max(c.spent, 0)
    const detail = `${money(c.spent)} spent · ${money(c.reserved)} expected · ${money(c.limit)} budgeted`
    const balance = (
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
        style={{ '--color': left < 0 ? 'var(--error)' : group.color } as CSSProperties}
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
  const budget = dashboard && hasBudgets && (
    <Card title="Budgets" more={paths.Categories}>
      <div className={s.dials}>{categories.map(budgetDial)}</div>
      {month.groups?.map((group) =>
        group.unassigned > 0 ? (
          <Link className={s.add} key={group.id} href={groupHref(group.id)}>
            {group.name} · {money(group.unassigned)} unassigned <ChevronRight size={16} />
          </Link>
        ) : null,
      )}
      <button className={s.add} onClick={() => setEditor('budget')}>
        <Plus size={16} /> Set budget
      </button>
    </Card>
  )
  const transactionList = (dashboard || tab === 'Transactions') && (
    <Card
      title={dashboard ? 'To Review' : undefined}
      count={rows.length}
      more={dashboard ? transactionHref : undefined}
    >
      {!dashboard && (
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
            {search && (
              <span className={s.count} aria-live="polite">
                {rows.length}
              </span>
            )}
          </label>
          <button
            aria-label={`To Review (${unreviewed.length})`}
            title="To Review"
            aria-pressed={reviewOnly}
            onClick={() => setParams(reviewOnly ? {} : { review: '1' }, { replace: true })}
          >
            <CircleCheck size={16} /> <span>To Review</span> {unreviewed.length}
          </button>
          <TransactionSort value={order} onChange={onOrderChange} />
        </div>
      )}
      {unresolved > 0 && (
        <p className={s.notice}>
          Choose a type for {unresolved} {unresolved === 1 ? 'transaction' : 'transactions'}{' '}
          excluded from totals.
        </p>
      )}
      {!rows.length && (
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
      <DatedEntries entries={dashboard ? rows.slice(0, 4) : rows} renderEntry={row} />
      {dashboard && rows.length > 4 && (
        <Link className={s.add} href={transactionHref}>
          View all {rows.length} transactions <ChevronRight size={16} />
        </Link>
      )}
    </Card>
  )
  const upcoming = (dashboard || tab === 'Recurrings') && (
    <Card
      title={dashboard ? 'Upcoming' : 'Expected This Month'}
      more={dashboard ? paths.Recurrings : undefined}
    >
      {!bills.length && (
        <div className={s.empty}>
          <span className={s.badge} data-tone="bill">
            <CalendarCheck size={20} />
          </span>
          <div>
            <b>{payments.length ? 'All paid' : 'No upcoming payments'}</b>
            {dashboard && (
              <button className={s.add} onClick={() => setEditor('bill')}>
                <Plus size={16} /> {editorLabels.bill}
              </button>
            )}
          </div>
        </div>
      )}
      {(dashboard ? bills.slice(0, 3) : bills).map(row)}
      {!dashboard &&
        payments.map((item) => {
          const group = tags.get(item.category)!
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
                  onClick={() => setClassification(item)}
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
          <button className={s.add} onClick={() => setEditor('bill')}>
            <Plus size={16} /> {editorLabels.bill}
          </button>
        ))}
    </Card>
  )
  const net = income - cashSpent
  const cash = (
    <Card>
      <div className={`${s.stats} ${s.cash}`}>
        <div>
          <span>
            <ArrowDownLeft size={16} />
            Income
          </span>
          <b>{money(income)}</b>
        </div>
        <div>
          <span>
            <ArrowUpRight size={16} />
            Spending
          </span>
          <b>{money(cashSpent)}</b>
        </div>
        <div>
          <span>
            <ArrowLeftRight size={16} />
            Net
          </span>
          <b data-over={net < 0} data-incoming={net > 0}>
            {money(net)}
          </b>
        </div>
      </div>
    </Card>
  )
  const dialogs = (
    <>
      {editor === 'budget' ? (
        <CategoryDialog month={month} close={closeEditor} saved={savedEditor} />
      ) : (
        editor && (
          <Editor
            mode={editor}
            month={month}
            today={today}
            close={closeEditor}
            saved={savedEditor}
          />
        )
      )}
      {payment && (
        <Payment
          bill={payment}
          today={today}
          close={() => setPayment(undefined)}
          saved={() => {
            setPayment(undefined)
            refresh()
          }}
        />
      )}
      {assigning && (
        <CategoryPicker
          entry={assigning}
          month={month}
          close={() => setAssigning(undefined)}
          refresh={refresh}
        />
      )}
      {classification && (
        <Classification
          entry={classification}
          month={month}
          createRule={(draft) => {
            setRules(draft)
            setClassification(undefined)
          }}
          close={() => setClassification(undefined)}
          saved={() => {
            setClassification(undefined)
            refresh()
          }}
        />
      )}
      {rules && (
        <Rules
          month={month}
          draft={rules === 'list' ? undefined : rules}
          saved={refresh}
          close={() => setRules(undefined)}
        />
      )}
      {error && <p role="alert">Could not save this change. Refresh and try again.</p>}
    </>
  )
  if (tab === 'Categories') {
    return (
      <>
        {dialogs}
        <Categories
          month={month}
          today={today}
          totals={totals}
          order={categoryOrder}
          onOrderChange={onCategoryOrderChange}
          refresh={refresh}
          budgetSaved={budgetSaved}
          renderEntry={row}
        />
      </>
    )
  }
  const modes: Mode[] = []
  if (tab === 'Recurrings') {
    if (!month.categories.length) modes.push('budget')
    modes.push('bill')
  } else {
    modes.push('income')
    if (Object.keys(month.catalog).length) modes.push('expense')
    else if (!dashboard) modes.push('budget')
  }
  return (
    <>
      {dialogs}
      <div className={s.actions}>
        {tab === 'Recurrings' && (
          <IconButton label="Manage Recurrings" icon={Repeat2} onClick={() => setSchedules(true)} />
        )}
        {tab === 'Transactions' && (
          <IconButton
            label="Transaction Name Rules"
            icon={SlidersHorizontal}
            onClick={() => setRules('list')}
          />
        )}
        {modes.map((mode) => (
          <IconButton
            key={mode}
            label={mode === 'budget' ? 'Set budget' : editorLabels[mode]}
            icon={actionIcons[mode]}
            onClick={() => setEditor(mode)}
          />
        ))}
      </div>
      {dashboard && cash}
      <div className={tab === 'Transactions' ? s.stack : s.grid}>
        {dashboard ? (
          <>
            <div className={s.stack}>
              <Spending
                totals={totals}
                today={today}
                period={month.month}
                categoriesHref={paths.Categories}
                start={() => setEditor('budget')}
              />
              {budget}
            </div>
            <div className={s.stack}>
              {transactionList}
              {upcoming}
            </div>
          </>
        ) : tab === 'Transactions' ? (
          <>
            {cash}
            {transactionList}
          </>
        ) : (
          <>
            <div className={s.recurringSummary}>
              <section className={s.hero}>
                <div className={s.kicker}>
                  <CalendarDays size={19} /> Left to Pay
                </div>
                <strong>{money(totals.reserved)}</strong>
                <div className={s.legend}>
                  {bills.length} unpaid · {payments.length} paid
                </div>
              </section>
              <Schedules
                month={month}
                today={today}
                managing={schedules}
                saved={refresh}
                close={() => setSchedules(false)}
              />
            </div>
            {upcoming}
          </>
        )}
      </div>
    </>
  )
}

function Brand({ height }: { height: number }) {
  return (
    <a
      className={s.brand}
      href="https://github.com/George-Miao/Saifu"
      target="_blank"
      rel="noopener noreferrer"
      title="View Saifu on GitHub"
    >
      <img src={logo} width={height * 3} height={height} alt="Saifu on GitHub" />
    </a>
  )
}

function Header({ tab, session, logout }: { tab: Tab; session: Session; logout: () => void }) {
  const header = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    // Observe the scrolling header, not the nav that changes width and sticks.
    const observer = new IntersectionObserver(
      ([entry]) => setCompact(entry.intersectionRatio < 0.8),
      { threshold: 0.8 },
    )
    observer.observe(header.current!)
    return () => observer.disconnect()
  }, [])

  return (
    <>
      <header ref={header}>
        <Brand height={40} />
        <div className={s.tools}>
          <h1 key={tab} className={tab === 'Dashboard' ? s.dashboardTitle : undefined}>
            {tab}
          </h1>
          <Appearance defaultTheme={session.theme} />
          {session.oidc && (
            <button className={s.arrow} aria-label="Sign out" title="Sign out" onClick={logout}>
              <LogOut size={18} />
            </button>
          )}
        </div>
      </header>
      <nav
        aria-label="Main"
        data-compact={compact}
        style={{ '--active': tabNames.indexOf(tab), '--tabs': tabNames.length } as CSSProperties}
      >
        {tabNames.map((t) => {
          const Icon = tabIcons[t]
          return (
            <Link
              key={t}
              href={paths[t]}
              aria-label={t}
              title={t}
              aria-current={tab === t ? 'page' : undefined}
            >
              <Icon size={18} />
              <span>{t}</span>
            </Link>
          )
        })}
      </nav>
    </>
  )
}

function App({ session }: { session: Session }) {
  const { hidden } = useNumbers()
  const [path] = useLocation()
  const tab = pages.get(path) ?? 'Dashboard'
  const [order, setOrder] = useState<TransactionOrder>('newest')
  const [categoryOrder, setCategoryOrder] = useState<CategoryOrder>('spentDesc')
  useEffect(() => {
    document.title = `Saifu | ${tab}`
  }, [tab])
  const [date, setDate] = useState(() => new Date(`${session.today}T12:00:00`))
  const [logoutError, setLogoutError] = useState(false)
  async function logout() {
    try {
      const response = await api('/api/auth/logout', { method: 'POST' })
      if (response.ok) location.replace('/')
      else setLogoutError(true)
    } catch {
      setLogoutError(true)
    }
  }
  const [month, setMonth] = useState<Month>()
  const [revision, setRevision] = useState(0)
  const [failed, setFailed] = useState(false)
  const key = monthKey(date)
  function refresh() {
    setRevision((n) => n + 1)
  }
  function budgetSaved(name: string, limit: number) {
    setMonth((current) => {
      if (!current) return current
      const index = current.categories.findIndex((c) => c.name === name)
      const next = { name, limit }
      const categories =
        index === -1 ? [...current.categories, next] : current.categories.with(index, next)
      return { ...current, categories }
    })
    refresh()
  }
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    api(`/api/month?month=${key}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw Error(String(response.status))
        return response.json()
      })
      .then((data) => {
        if (!controller.signal.aborted) setMonth(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [key, revision])
  return (
    <div className={s.app} data-hide-numbers={hidden}>
      <Header tab={tab} session={session} logout={logout} />
      <main>
        {logoutError && <p role="alert">Could not sign out. Try again.</p>}
        {tab !== 'Accounts' && (
          <div className={s.month} key={tab}>
            <button
              aria-label="Previous month"
              title="Previous month"
              onClick={() => setDate(new Date(date.getFullYear(), date.getMonth() - 1, 1))}
            >
              <ChevronLeft size={18} />
            </button>
            <time dateTime={key} aria-live="polite">
              <span key={key}>{monthLabel.format(date)}</span>
            </time>
            <button
              aria-label="Next month"
              title="Next month"
              onClick={() => setDate(new Date(date.getFullYear(), date.getMonth() + 1, 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
        {tab === 'Accounts' ? (
          <Accounts refresh={refresh} mcp={session.mcp} />
        ) : failed ? (
          <div className={s.card} role="alert">
            Cannot reach your ledger. <button onClick={refresh}>Try again</button>
          </div>
        ) : month?.month === key ? (
          <Dashboard
            key={`${key}:${tab}`}
            month={month}
            today={session.today}
            tab={tab}
            order={tab === 'Transactions' ? order : 'newest'}
            onOrderChange={setOrder}
            categoryOrder={categoryOrder}
            onCategoryOrderChange={setCategoryOrder}
            budgetSaved={budgetSaved}
            refresh={refresh}
          />
        ) : (
          <p role="status">Loading ledger...</p>
        )}
      </main>
      <footer>
        <Brand height={30} />
        <small>v{session.version}</small>
        <small>by Pop</small>
      </footer>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <Router
    aroundNav={(navigate, to, options) => {
      if (to !== location.pathname + location.search) navigate(to, options)
      if (!options?.replace) window.scrollTo(0, 0)
    }}
  >
    <SessionGate>
      {(session) => (
        <NumberPrivacy defaultHidden={session.hideNumbers}>
          <App session={session} />
        </NumberPrivacy>
      )}
    </SessionGate>
  </Router>,
)
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register(serviceWorker)

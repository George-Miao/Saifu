import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useLocation } from 'wouter'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  House,
  Landmark,
  ListFilter,
  LogOut,
  Tags,
} from 'lucide-react'
import '@fontsource-variable/dm-sans/index.css'
import logo from '@/assets/logo.svg'
import { Appearance } from '@/components/Appearance'
import { ModalNavigation } from '@/components/Modal'
import { NumberPrivacy, useNumbers } from '@/components/Numbers'
import { Skeleton } from '@/components/Skeleton'
import { Accounts } from '@/pages/Accounts'
import { Monthly } from '@/pages/Monthly'
import { SessionGate, type Session } from '@/pages/Session'
import { api } from '@/utils/api'
import { monthOffset, type CategoryOrder } from '@/utils/categories'
import { summarize, type Month, type TransactionOrder } from '@/utils/ledger'
import { pages, paths, tabNames, type Tab } from '@/utils/routes'
import s from '@/styles/app.module.css'

const tabIcons = {
  Dashboard: House,
  Transactions: ListFilter,
  Categories: Tags,
  Recurrings: CalendarDays,
  Accounts: Landmark,
}

const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })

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

function Header({ tab, session, logout }: { tab: Tab; session?: Session; logout: () => void }) {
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
          <h1>{tab}</h1>
          <Appearance defaultTheme={session?.theme ?? 'system'} />
          {session?.oidc && (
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

function LedgerApp({ session }: { session?: Session }) {
  const { hidden } = useNumbers()
  const [path] = useLocation()
  const tab = pages.get(path) ?? 'Dashboard'
  const [order, setOrder] = useState<TransactionOrder>('newest')
  const [categoryOrder, setCategoryOrder] = useState<CategoryOrder>('spentDesc')
  useEffect(() => {
    document.title = `Saifu | ${tab}`
  }, [tab])
  const [period, setPeriod] = useState<string>()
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
  const key = period ?? session?.today.slice(0, 7)
  // Never put the previous month's amounts under the newly selected date.
  const ledger = useMemo(() => {
    if (!session || !month || month.month !== key) return
    const { today } = session
    return { month, today, totals: summarize(month, today) }
  }, [session, month, key])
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
    if (!key) return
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
      <main aria-busy={!session || (tab !== 'Accounts' && !failed && !ledger)}>
        {logoutError && <p role="alert">Could not sign out. Try again.</p>}
        {tab !== 'Accounts' && failed && (
          <div className={s.card} role="alert">
            {ledger ? 'Could not refresh your ledger.' : 'Cannot reach your ledger.'}{' '}
            <button onClick={refresh}>Try again</button>
          </div>
        )}
        {tab !== 'Accounts' && (
          <div className={s.month} key={`month:${tab}`}>
            <button
              aria-label="Previous month"
              title="Previous month"
              disabled={!key}
              onClick={() => key && setPeriod(monthOffset(key, -1))}
            >
              <ChevronLeft size={18} />
            </button>
            <time dateTime={key} aria-live="polite">
              {key ? (
                <span key={key}>{monthLabel.format(new Date(`${key}-01T12:00:00`))}</span>
              ) : (
                <Skeleton width="10ch" />
              )}
            </time>
            <button
              aria-label="Next month"
              title="Next month"
              disabled={!key}
              onClick={() => key && setPeriod(monthOffset(key, 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
        {tab === 'Accounts' ? (
          <Accounts ready={!!session} refresh={refresh} />
        ) : (
          (!failed || ledger) && (
            <Monthly
              key={tab}
              ledger={ledger}
              period={key}
              tab={tab}
              order={order}
              onOrderChange={setOrder}
              categoryOrder={categoryOrder}
              onCategoryOrderChange={setCategoryOrder}
              budgetSaved={budgetSaved}
              refresh={refresh}
            />
          )
        )}
      </main>
      <footer>
        <Brand height={30} />
        <small>{session ? `v${session.version}` : <Skeleton />}</small>
        <small>by Pop</small>
      </footer>
    </div>
  )
}

export function App() {
  return (
    <SessionGate>
      {(session) => (
        <NumberPrivacy defaultHidden={session?.hideNumbers ?? false}>
          <ModalNavigation>
            <LedgerApp session={session} />
          </ModalNavigation>
        </NumberPrivacy>
      )}
    </SessionGate>
  )
}

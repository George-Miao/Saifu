import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { useNumbers } from '@/components/Numbers'
import { SkeletonRows } from '@/components/Skeleton'
import { api } from '@/utils/api'
import s from '@/components/transaction/Rules.module.css'

type Match = {
  name: string
  date: string
  amount: number
  reviewed: boolean
  account?: string | null
}
type Result = { query: string; transactions: Match[] | null }

export function useMatches(
  path: '/api/banks/rules/matches' | '/api/schedules/matches',
  draft?: object,
) {
  const [result, setResult] = useState<Result>()
  const [revision, setRevision] = useState(0)
  const query = draft ? JSON.stringify(draft) : ''

  useEffect(() => {
    if (!query) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const response = await api(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: query,
          signal,
        })
        const transactions: Match[] | null = response.ok ? await response.json() : null
        if (!signal.aborted) setResult({ query, transactions })
      } catch {
        if (!signal.aborted) setResult({ query, transactions: null })
      }
    }, 300)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [path, query, revision])

  return {
    visible: !!query,
    transactions: result?.query === query ? result.transactions : undefined,
    retry() {
      setResult(undefined)
      setRevision((value) => value + 1)
    },
  }
}

export function Matches({
  visible,
  transactions,
  retry,
  title = 'Affected transactions',
}: ReturnType<typeof useMatches> & { title?: string }) {
  const { hidden, money } = useNumbers()
  return (
    <div className={s.results} data-open={visible} aria-hidden={!visible}>
      <div>
        {visible && (
          <section aria-busy={transactions === undefined} aria-label={title}>
            <h3 className={s.heading} aria-live="polite">
              {title} {transactions && <span>{transactions.length}</span>}
            </h3>
            {transactions === undefined ? (
              <SkeletonRows count={2} />
            ) : transactions === null ? (
              <div className={s.retry} role="alert">
                Could not load matches.
                <IconButton label="Retry matches" icon={RefreshCw} onClick={retry} />
              </div>
            ) : !transactions.length ? (
              <p className={s.note}>No matching transactions.</p>
            ) : (
              <ul className={s.transactions} aria-label="Matching transactions" tabIndex={0}>
                {transactions.map((item, i) => (
                  <li key={i}>
                    <div>
                      {item.name}
                      <small>
                        {item.date}
                        {item.account !== undefined && ` · ${item.account ?? 'Manual payment'}`}
                        {item.reviewed && ' · Reviewed'}
                      </small>
                    </div>
                    <strong data-incoming={item.amount > 0}>
                      {!hidden && item.amount > 0 && '+'}
                      {money(item.amount)}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

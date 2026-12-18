import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useSearchParams } from 'wouter'
import { pages, paths, reviewHref } from './routes'
import { api } from './api'
import { Appearance } from './Appearance'
import logo from './logo.svg'
import s from './App.module.css'

export type Session = {
  version: string
  today: string
  oidc: boolean
  mcp: { path: string; access: 'password' | 'oauth' | 'disabled' }
  theme: 'system' | 'light' | 'dark'
  hideNumbers: boolean
}

function SignIn() {
  const [path] = useLocation()
  const [params] = useSearchParams()
  const tab = pages.get(path) ?? 'Dashboard'
  const next = tab === 'Transactions' && params.get('review') === '1' ? reviewHref : paths[tab]
  const login = '/api/auth/login'
  return <a href={next === '/' ? login : `${login}?next=${encodeURIComponent(next)}`}>Sign in</a>
}

export function SessionGate({ children }: { children: (session: Session) => ReactNode }) {
  const [state, setState] = useState<'loading' | 'offline' | 'signed-out' | Session>('loading')
  useEffect(() => {
    const controller = new AbortController()
    const expired = () => setState('signed-out')
    window.addEventListener('saifu:expired', expired)
    api('/api/session', { signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) return
        if (!response.ok) throw Error(String(response.status))
        const session: Session = await response.json()
        if (!controller.signal.aborted) setState(session)
      })
      .catch(() => {
        if (!controller.signal.aborted) setState('offline')
      })
    // Never restore a previous owner's rendered financial data from the back/forward cache.
    function restore(event: PageTransitionEvent) {
      if (event.persisted) location.reload()
    }
    window.addEventListener('pageshow', restore)
    return () => {
      controller.abort()
      window.removeEventListener('saifu:expired', expired)
      window.removeEventListener('pageshow', restore)
    }
  }, [])
  if (typeof state === 'object') return children(state)
  return (
    <main className={s.session}>
      <section className={s.card}>
        <div className={s.heading}>
          <h1 className={s.brand}>
            <img src={logo} width="120" height="40" alt="Saifu" />
          </h1>
          <Appearance defaultTheme="system" />
        </div>
        {state === 'loading' ? (
          <p role="status">Connecting...</p>
        ) : state === 'offline' ? (
          <button onClick={() => location.reload()}>Reconnect</button>
        ) : (
          <SignIn />
        )}
      </section>
    </main>
  )
}

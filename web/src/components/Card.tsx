import type { ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'wouter'
import s from '@/styles/app.module.css'

export function Card({
  title,
  count,
  children,
  more,
}: {
  title?: string
  count?: ReactNode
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

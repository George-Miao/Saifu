import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from 'lucide-react'
import { Card } from '@/components/Card'
import { useNumbers } from '@/components/Numbers'
import { Skeleton } from '@/components/Skeleton'
import type { Ledger } from '@/utils/ledger'
import s from '@/styles/app.module.css'

export function CashFlow({ totals }: { totals?: Ledger['totals'] }) {
  const { money } = useNumbers()
  const net = totals && totals.income - totals.cashSpent
  return (
    <Card>
      <div className={`${s.stats} ${s.cash}`}>
        <div>
          <span>
            <ArrowDownLeft size={16} />
            Income
          </span>
          <b>{totals ? money(totals.income) : <Skeleton />}</b>
        </div>
        <div>
          <span>
            <ArrowUpRight size={16} />
            Spending
          </span>
          <b>{totals ? money(totals.cashSpent) : <Skeleton />}</b>
        </div>
        <div>
          <span>
            <ArrowLeftRight size={16} />
            Net
          </span>
          <b data-over={net !== undefined && net < 0} data-incoming={net !== undefined && net > 0}>
            {net === undefined ? <Skeleton /> : money(net)}
          </b>
        </div>
      </div>
    </Card>
  )
}

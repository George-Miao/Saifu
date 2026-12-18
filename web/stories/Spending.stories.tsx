import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useLocation } from 'wouter'
import { App } from '@/App'
import { CategoryDialog } from '@/components/category/Dialog'
import { useNumbers } from '@/components/Numbers'
import { Spending } from '@/components/Spending'
import { summarize, type Ledger } from '@/utils/ledger'
import { paths } from '@/utils/routes'
import app from '@/styles/app.module.css'
import { getLedger, ledger, month, type MonthScenario } from './fixtures/ledger'

function Hero({ ledger, sidebar }: { ledger?: Ledger; sidebar: boolean }) {
  const [path] = useLocation()
  const { hidden } = useNumbers()
  const [mode, setMode] = useState<'hero' | 'editor' | 'app'>('hero')
  if (path !== paths.Dashboard || mode === 'app') return <App />
  return (
    <div className={app.app} data-hide-numbers={hidden}>
      <div style={{ width: '100%', maxWidth: 680, margin: 'var(--gap) auto' }}>
        <Spending
          ledger={ledger}
          categoriesHref={sidebar ? undefined : paths.Categories}
          start={() => setMode('editor')}
        />
        {mode === 'editor' && ledger && (
          <CategoryDialog
            month={ledger.month}
            close={() => setMode('hero')}
            saved={() => setMode('app')}
            deleted={() => setMode('app')}
          />
        )}
      </div>
    </div>
  )
}

const meta = {
  title: 'Components/Spending',
  component: Hero,
  args: { sidebar: false },
} satisfies Meta<typeof Hero>
export default meta

type Story = StoryObj<typeof meta>

function scenario(month: MonthScenario, sidebar = false): Story {
  return { args: { ledger: getLedger(month), sidebar }, parameters: { saifu: { month } } }
}

function asOf(today: string): Story {
  const entries = month.entries.filter((entry) => entry.kind === 'bill' || entry.date <= today)
  const snapshot = { ...month, entries }
  return { args: { ledger: { month: snapshot, today, totals: summarize(snapshot, today) } } }
}

export const FreeToSpend: Story = { args: { ledger } }
export const Loading: Story = {}
export const Welcome: Story = { ...scenario('empty') }
export const OverBudget: Story = { ...scenario('over') }
export const NothingLeft: Story = { ...scenario('balanced') }
export const NoBudget: Story = { ...scenario('unbudgeted') }
export const AllBillsPaid: Story = { ...scenario('paid') }
export const NetRefunds: Story = { ...scenario('refunds') }
export const LargeAmounts: Story = { ...scenario('long') }
export const PastMonth: Story = { args: { ledger: getLedger('full', '2026-04') } }
export const FutureBillsOnly: Story = { args: { ledger: getLedger('full', '2026-06') } }
export const FirstDay: Story = { ...asOf('2026-05-01') }
export const FirstWeek: Story = { ...asOf('2026-05-06') }
export const LastDay: Story = { ...asOf('2026-05-31') }
export const CategoriesSidebar: Story = { args: { sidebar: true, ledger } }
export const SidebarWelcome: Story = { ...scenario('empty', true) }
export const SidebarLoading: Story = { args: { sidebar: true } }
export const Hidden: Story = { ...FreeToSpend, globals: { privacy: 'hidden' } }
export const Phone: Story = {
  ...FreeToSpend,
  globals: { viewport: { value: 'phone', isRotated: false } },
}
export const PhoneLargeAmounts: Story = { ...LargeAmounts, globals: Phone.globals }

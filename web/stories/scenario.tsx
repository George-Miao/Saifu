import { App } from '@/App'
import type { AccountScenario, McpScenario } from './fixtures/accounts'
import type { MonthScenario } from './fixtures/ledger'
import type { RuleScenario, ScheduleScenario } from './fixtures/recurrings'

export type Scenario = {
  path?: string
  month?: MonthScenario
  accounts?: AccountScenario
  mcp?: McpScenario
  schedules?: ScheduleScenario
  rules?: RuleScenario
  oidc?: boolean
  faults?: Record<string, 'loading' | 'offline' | number>
}

export function view(path: string, options: Omit<Scenario, 'path'> = {}) {
  return {
    render: () => <App />,
    parameters: { saifu: { path, ...options } },
  }
}

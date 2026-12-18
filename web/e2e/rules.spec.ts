import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Entry } from '@/utils/ledger'
import { expect, test } from './fixtures'

test('recurring creation and editing preview the same cross-year payments without saving', async ({
  page,
  request,
}, info) => {
  const db = new DatabaseSync(info.outputPath('ledger.sqlite'))
  try {
    for (const file of ['connection', 'accounts', 'recurring'])
      db.exec(readFileSync(new URL(`../../sql/tests/matches/${file}.sql`, import.meta.url), 'utf8'))
  } finally {
    db.close()
  }
  await page.goto('/recurrings')
  await page.getByRole('button', { name: 'Add bill or recurring payment' }).click()
  const form = page
    .getByRole('dialog')
    .filter({ has: page.getByLabel('Frequency', { exact: true }) })
  const choose = async (field: string, option: string) => {
    await form.getByRole('combobox', { name: field }).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  await form.getByLabel('Name', { exact: true }).fill('Electricity')
  await form.getByLabel('Amount ($)').fill('100')
  await choose('Frequency', 'Yearly')
  await form.getByLabel('First due date').fill('2017-01-01')
  await form.getByLabel('Category name').fill('Utilities')
  const included = form.getByRole('region', { name: 'Included transactions' })
  await expect(included).toContainText('No matching transactions.')
  await form.getByText('Matching rules', { exact: true }).click()
  const days = form.getByLabel('Days before or after due date')
  await days.fill('31')
  await choose('Amount match', 'Range')
  await form.getByLabel('Minimum ($)').fill('98.01')
  await form.getByLabel('Maximum ($)').fill('105.99')
  await choose('Name match', 'Partial')
  const pattern = form.getByLabel('Name to match (optional)')
  await pattern.fill('north power')
  const rows = included.getByRole('listitem')
  const both = [
    /North Power \*227.*2018-02-01.*Checking.*105\.99/,
    /NORTH-POWER 154.*2016-12-01.*98\.01/,
  ]
  await expect(rows).toHaveText(both)
  expect((await (await request.get('/api/schedules')).json()).schedules).toEqual([])
  await form.getByRole('button', { name: 'Confirm recurring payment' }).click()
  await page.getByRole('button', { name: 'Manage Recurrings' }).click()
  await page.getByRole('button', { name: 'Edit recurring rule for Electricity' }).click()
  await expect(rows).toHaveText(both)
  await form.getByText('Matching rules', { exact: true }).click()
  await days.fill('30')
  await expect(included).toContainText('No matching transactions.')
  await days.fill('31')
  await expect(rows).toHaveText(both)
  await form.getByLabel('First due date').fill('2018-01-01')
  await expect(rows).toHaveText([both[0]])
  await form.getByLabel('Name', { exact: true }).fill('Power')
  await choose('Frequency', 'Quarterly')
  await form.getByRole('button', { name: 'Save changes' }).click()
  await page.getByRole('button', { name: 'Edit recurring rule for Power' }).click()
  await expect(form.getByLabel('First due date')).toHaveValue('2018-01-01')
  await expect(form.getByRole('combobox', { name: 'Frequency' })).toContainText('Quarterly')
  await expect(rows).toHaveText([both[0]])
  await form.getByText('Matching rules', { exact: true }).click()
  await pattern.fill('unrelated')
  await expect(included).toContainText('No matching transactions.')
  await form.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Edit recurring rule for Power' }).click()
  await expect(rows).toHaveText([both[0]])
})

test('a draft lists the winning transactions and save reclassifies the whole history', async ({
  page,
  request,
}, info) => {
  const db = new DatabaseSync(info.outputPath('ledger.sqlite'))
  try {
    for (const file of ['connection', 'accounts', 'history'])
      db.exec(readFileSync(new URL(`../../sql/tests/rules/${file}.sql`, import.meta.url), 'utf8'))
  } finally {
    db.close()
  }
  async function month(period: string): Promise<Entry[]> {
    const response = await request.get(`/api/month?month=${period}`)
    await expect(response).toBeOK()
    return (await response.json()).entries
  }
  await page.goto('/transactions')
  await page.getByRole('button', { name: 'Rules', exact: true }).click()
  await page.getByRole('button', { name: 'New rule' }).click()
  const dialog = page.getByRole('dialog')
  const name = dialog.getByLabel('Transaction name')
  const matches = dialog.getByRole('list', { name: 'Matching transactions' })
  const searches: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/banks/rules/matches')) searches.push(req.postDataJSON().merchant)
  })
  const start = Date.now()
  await page.clock.install({ time: start })
  await page.clock.pauseAt(start + 1000)
  await name.fill('Éto')
  await page.clock.runFor(150)
  await name.fill('Étoile 1')
  await page.clock.runFor(180)
  expect(searches).toEqual([])
  await page.clock.resume()
  await expect(matches.getByRole('listitem')).toHaveCount(1)
  await expect(matches).toContainText('Étoile 1')
  expect(searches).toEqual(['Étoile 1'])

  await name.fill('Étoile')
  await expect(dialog.getByText('No matching transactions.')).toBeVisible()
  await dialog.getByLabel('Match type').click()
  await page.getByRole('option', { name: 'Partial Match' }).click()
  await expect(matches.getByRole('listitem')).toHaveCount(64)
  await expect(matches).toContainText('1999-12-01')
  await expect(matches).toContainText('2000-01-01')
  await dialog.getByRole('button', { name: 'New category' }).click()
  await dialog.getByLabel('Category name').fill('Bakery')
  expect((await month('1999-12')).every((item) => !item.category)).toBe(true)
  await dialog.getByRole('button', { name: 'Create rule' }).click()
  await expect(dialog.getByRole('status')).toContainText('Rule saved')
  for (const period of ['1999-12', '2000-01']) {
    const entries = await month(period)
    expect(entries.filter((item) => item.category === 'Bakery')).toHaveLength(32)
  }

  await dialog.getByRole('button', { name: 'Close' }).click()
  const nav = page.getByRole('navigation', { name: 'Main' })
  await nav.getByRole('link', { name: 'Categories' }).click()
  await expect(page).toHaveURL(/\/categories$/)
  await page.getByRole('button', { name: 'Rules', exact: true }).click()
  await dialog.getByRole('button', { name: /Edit rule for Étoile,/ }).click()
  await expect(matches.getByRole('listitem')).toHaveCount(64)
  await dialog.getByLabel('Transaction type').click()
  await page.getByRole('option', { name: 'Regular (refund)' }).click()
  await expect(dialog.getByText('No matching transactions.')).toBeVisible()
  await dialog.getByLabel('Transaction type').click()
  await page.getByRole('option', { name: 'Regular (expense)' }).click()
  await dialog.getByLabel('Match type').click()
  await page.getByRole('option', { name: 'Exact Match' }).click()
  await name.fill('Étoile 1')
  await expect(matches.getByRole('listitem')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'New category' }).click()
  await dialog.getByLabel('Category name').fill('Dining')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog.getByRole('status')).toContainText('Rule saved')
  const december = await month('1999-12')
  expect(december.find((item) => item.name === 'Étoile 1')?.category).toBe('Dining')
  expect(december.filter((item) => item.category === 'Bakery')).toHaveLength(31)
})

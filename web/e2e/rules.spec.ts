import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Entry } from '@/utils/ledger'
import { expect, test } from './fixtures'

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

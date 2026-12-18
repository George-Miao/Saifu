import { expect, test } from './fixtures'

test('Transactions starts with all history and filters cash flow, review and search together', async ({
  page,
  request,
}) => {
  const { today } = await (await request.get('/api/session')).json()
  const year = Number(today.slice(0, 4))
  const older = `${year - 7}-02-07`
  const december = `${year - 1}-12-31`
  const add = async (name: string, date: string, amount: number) => {
    await expect(
      await request.post('/api/entries', {
        data: { name, date, amount, kind: 'income', category: '' },
      }),
    ).toBeOK()
  }
  await add('Old bonus', older, 5000)
  await add('December bonus', december, 3000)
  await add('Current bonus', today, 1000)
  await add('Future bonus', `${year + 1}-01-01`, 10000)

  await page.goto('/')
  const period = page.getByTitle('Choose period')
  const picker = page.getByRole('dialog', { name: 'Choose period' })
  const rows = page.getByRole('button', { name: /^Transaction details:/ })
  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(period).toContainText(String(year))
  await nav.getByRole('link', { name: 'Transactions' }).click()
  await expect(period).toHaveText('All time')
  await expect(rows).toHaveText(['Current bonus', 'December bonus', 'Old bonus'])
  const cash = page.locator('section').filter({ hasText: 'Income' }).locator('b')
  await expect(cash).toHaveText(['$90', '$0', '$90'])
  await expect(page.getByRole('button', { name: 'To Review 3' })).toBeVisible()
  await expect(page.locator(`time[datetime="${older}"]`)).toContainText(String(year - 7))

  async function pick(name: string) {
    await period.click()
    await picker.getByRole('button', { name, exact: true }).click()
    await expect(period).toHaveText(name)
    await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
  }
  const search = page.getByRole('searchbox', { name: 'Search transactions' })
  await search.fill('December')
  await pick('Year to date')
  await expect(page.getByText('No matching transactions')).toBeVisible()
  await expect(cash).toHaveText(['$10', '$0', '$10'])
  await expect(page.getByRole('button', { name: 'To Review 1' })).toBeVisible()
  await search.clear()
  await expect(rows).toHaveText(['Current bonus'])
  await pick('Past 1 year')
  const includesDecember = !today.endsWith('-12-31')
  const income = includesDecember ? '$40' : '$10'
  await expect(rows).toHaveText(
    includesDecember ? ['Current bonus', 'December bonus'] : ['Current bonus'],
  )
  await expect(cash).toHaveText([income, '$0', income])
  await pick('All time')
  await page.getByRole('button', { name: 'Mark as reviewed: Old bonus' }).click()
  await expect(page.getByRole('button', { name: 'To Review 2' })).toBeVisible()

  await period.click()
  await picker.getByTitle('Choose year').click()
  const oldYear = picker.getByRole('button', { name: String(year - 7), exact: true })
  if (!(await oldYear.isVisible())) {
    await picker.getByRole('button', { name: 'Previous 12 years' }).click()
  }
  await oldYear.click()
  await picker.getByRole('button', { name: `February ${year - 7}` }).click()
  await expect(period).toHaveText(`February ${year - 7}`)
  await expect(rows).toHaveText(['Old bonus'])
  await expect(page.getByRole('button', { name: 'Mark as unreviewed: Old bonus' })).toBeVisible()
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(period).toHaveText(`March ${year - 7}`)
  await expect(page.getByText('No transactions yet')).toBeVisible()
  await period.click()
  await picker.getByRole('button', { name: 'This month' }).click()
  await expect(rows).toHaveText(['Current bonus'])
  await page.reload()
  await expect(period).toHaveText('All time')
  await expect(rows).toHaveCount(3)
})

test('range budgets stay monthly when edited and individual chart bars still drill down', async ({
  page,
  request,
}) => {
  const { today } = await (await request.get('/api/session')).json()
  const previous = new Date(`${today.slice(0, 7)}-01T00:00:00Z`)
  previous.setUTCDate(0)
  const priorDate = previous.toISOString().slice(0, 10)
  await expect(
    await request.put('/api/categories', { data: { name: 'Dining', limit: 10000 } }),
  ).toBeOK()
  for (const [name, date] of [['Breakfast', priorDate], ['Lunch', today]]) {
    await expect(
      await request.post('/api/entries', {
        data: { name, category: 'Dining', amount: 500, date, kind: 'expense' },
      }),
    ).toBeOK()
  }
  await page.goto('/categories?category=Dining')
  const period = page.getByTitle('Choose period')
  const picker = page.getByRole('dialog', { name: 'Choose period' })
  await period.click()
  await picker.getByRole('button', { name: 'Past 1 year' }).click()
  const rows = page.getByRole('button', { name: /^Transaction details:/ })
  await expect(rows).toHaveText(['Lunch', 'Breakfast'])
  await expect(page.getByText('$1,200', { exact: true }).first()).toBeVisible()
  const prior = previous.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const bar = page.getByRole('button', { name: `${prior}: $5` })
  await bar.click()
  await expect(rows).toHaveText(['Breakfast'])
  await expect(bar).toHaveCount(1)
  await bar.click()
  await expect(rows).toHaveText(['Lunch', 'Breakfast'])
  await page.getByRole('button', { name: /^Edit category: .*Dining/ }).click()
  const editor = page.getByRole('dialog', { name: 'Edit category' })
  const limit = editor.getByLabel('Monthly budget ($)')
  await expect(limit).toHaveValue('100.00')
  await limit.fill('90')
  await editor.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('$1,080', { exact: true }).first()).toBeVisible()
  await period.click()
  await picker.getByRole('button', { name: 'This month' }).click()
  await expect(page.getByRole('button', { name: '$90, edit budget for Dining' })).toBeVisible()
  await expect(rows).toHaveText(['Lunch'])
})

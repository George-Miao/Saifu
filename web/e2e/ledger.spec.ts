import { expect, test } from './fixtures'

test('a budget spans months, but a purchase and its review belong to the posting month', async ({
  page,
}) => {
  await page.goto('/categories')
  await page.getByRole('button', { name: 'New category' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Category name').fill('Transit')
  await dialog.getByLabel('Budget for all months ($)').fill('100.50')
  await dialog.getByRole('button', { name: 'Add category' }).click()
  const budget = page.getByRole('button', { name: '$100.50, edit budget for Transit' })
  await expect(budget).toHaveText('$100.50')
  await budget.press('Enter')
  const amount = page.getByRole('textbox', { name: 'Monthly budget for Transit ($)' })
  await expect(amount).toBeFocused()
  await amount.fill('150')
  await amount.press('Escape')
  await expect(budget).toBeFocused()
  await expect(budget).toHaveText('$100.50')

  const nav = page.getByRole('navigation', { name: 'Main' })
  await nav.getByRole('link', { name: 'Transactions' }).click()
  await page.getByRole('button', { name: 'Add regular transaction' }).click()
  await dialog.getByLabel('Transaction name').fill('Train ticket')
  await dialog.getByLabel('Expense ($)').fill('12.35')
  await dialog.getByRole('combobox', { name: /Category/ }).click()
  await page.getByRole('option', { name: 'Transit' }).click()
  await dialog.getByRole('button', { name: 'Save transaction' }).click()
  const ticket = page.getByRole('button', { name: 'Transaction details: Train ticket' })
  await expect(ticket).toBeVisible()
  await page.getByRole('button', { name: 'To Review 1' }).click()
  await page.getByRole('button', { name: 'Mark as reviewed: Train ticket' }).click()
  await expect(page.getByText('All caught up')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'To Review 0', pressed: true })).toBeVisible()
  await expect(ticket).toHaveCount(0)
  await page.getByRole('button', { name: 'To Review 0' }).click()
  await expect(ticket).toBeVisible()

  await nav.getByRole('link', { name: 'Categories' }).click()
  await expect(page.getByText('$88.15 left')).toBeVisible()
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByText('$100.50 left')).toBeVisible()
  await expect(budget).toHaveText('$100.50')
  await nav.getByRole('link', { name: 'Transactions' }).click()
  await expect(page.getByText('No transactions yet')).toBeVisible()
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.getByRole('button', { name: 'Mark as unreviewed: Train ticket' })).toBeVisible()
})

test('amount privacy persists without hiding the month or leaking chart values', async ({
  page,
}) => {
  await expect(
    await page.request.post('/api/categories', {
      data: { name: 'Books', limit: 12500 },
    }),
  ).toBeOK()
  await page.goto('/')
  await expect(page.getByRole('img', { name: '$0 spent of $125 budget' })).toBeVisible()
  const month = page.locator('time[aria-live]')
  const period = await month.innerText()
  await page.getByRole('button', { name: 'Hide amounts' }).click()
  await page.reload()
  await expect(page.getByRole('img', { name: '**** spent of **** budget' })).toBeVisible()
  await expect(month).toHaveText(period)
  await expect(page.getByRole('main')).not.toContainText('$125')
  await page.getByRole('button', { name: 'Show amounts' }).click()
  await expect(page.getByText('$125 left')).toBeVisible()
})

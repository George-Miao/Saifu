import { expect, test } from './fixtures'

test('a budget spans months, but a purchase and its review belong to the posting month', async ({
  page,
}) => {
  await page.goto('/categories')
  await page.getByRole('button', { name: 'New category' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Category name').fill('Transit')
  await dialog.getByLabel('Budget ($)').fill('100.50')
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

test('category lookup switches the edit target only on selection and saves the chosen emoji', async ({
  page,
}) => {
  await expect(
    await page.request.put('/api/categories', { data: { name: 'Dining', limit: 12500 } }),
  ).toBeOK()
  await page.goto('/categories')
  await page.getByRole('button', { name: 'New category' }).click()
  const dialog = page.getByRole('dialog')
  const name = dialog.getByLabel('Category name')
  const budget = dialog.getByLabel('Budget ($)')
  await budget.fill('62')
  await name.fill(' INI ')
  const match = dialog.getByRole('button', { name: 'Edit category: Dining' })
  await expect(match).toBeVisible()
  await expect(budget).toHaveValue('62')
  await expect(dialog.getByRole('button', { name: 'Add category' })).toBeVisible()
  await match.click()
  await expect(name).toHaveValue('Dining')
  await expect(budget).toHaveValue('125.00')
  await dialog.getByRole('button', { name: 'More emojis' }).click()
  const search = dialog.getByLabel('Search or paste an emoji')
  await search.fill('no such icon')
  await expect(dialog.getByText('No matching emojis.')).toBeVisible()
  await search.fill('CoF')
  const coffee = dialog.getByRole('button', { name: / Coffee$/ })
  const icon = await coffee.innerText()
  await coffee.click()
  await search.fill('trip')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await page.getByRole('button', { name: 'New category' }).click()
  await name.fill(icon)
  await expect(match).toBeVisible()
  await match.click()
  await expect(dialog.getByRole('button', { pressed: true })).toHaveText(icon)
  await expect(budget).toHaveValue('125.00')
})

test('group selections survive filtering, cancel cleanly and stay exclusive', async ({ page }) => {
  for (const name of ['Dining', 'Groceries']) {
    await expect(
      await page.request.put('/api/categories', { data: { name, limit: 5000 } }),
    ).toBeOK()
  }
  await page.goto('/categories')
  const create = page.getByRole('button', { name: 'New group' })
  const choose = page.getByRole('button', { name: 'Choose categories' })
  const picker = page.getByRole('dialog', { name: 'Choose categories' })
  const search = picker.getByRole('searchbox')
  const member = (name: string) => picker.getByRole('checkbox', { name })
  const done = picker.getByRole('button', { name: 'Done' })

  await create.click()
  await page.getByLabel('Group name').fill('Food')
  await choose.click()
  await search.fill('din')
  await member('Dining').click()
  await search.fill('gro')
  await member('Groceries').click()
  await done.click()
  await expect(choose).toContainText('Dining')
  await expect(choose).toContainText('Groceries')
  await page.getByRole('button', { name: 'Create group' }).click()
  await page.getByRole('button', { name: '$100, edit group budget for Food' }).click()

  await choose.click()
  await expect(member('Dining')).toBeChecked()
  await member('Dining').press('Space')
  await expect(member('Dining')).not.toBeChecked()
  await page.keyboard.press('Escape')
  await expect(choose).toContainText('Dining')

  await choose.click()
  await member('Dining').click()
  await search.fill('Coffee')
  await picker.getByRole('button', { name: 'New category' }).click()
  const category = page.getByRole('dialog', { name: 'New category' })
  await expect(category.getByLabel('Category name')).toHaveValue('Coffee')
  await category.getByLabel('Budget ($)').fill('15')
  await category.getByRole('button', { name: 'Add category' }).click()
  await expect(member('Coffee')).toBeChecked()
  await expect(member('Groceries')).toBeChecked()
  await done.click()
  await expect(choose).not.toContainText('Dining')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('button', { name: '$65, edit group budget for Food' })).toBeVisible()

  await page.reload()
  await create.click()
  await choose.click()
  await expect(member('Coffee')).toBeDisabled()
  await expect(member('Coffee')).toHaveAccessibleDescription('In Food')
  await expect(member('Groceries')).toBeDisabled()
  await expect(member('Dining')).toBeEnabled()
})

for (const interruption of ['resize', 'Back']) {
  test(`${interruption} during a drawer exit keeps navigation usable`, async ({ page, request }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(
      await request.put('/api/categories', { data: { name: 'Transit', limit: 5000 } }),
    ).toBeOK()
    await expect(
      await request.post('/api/category-groups', {
        data: { name: 'Travel', categories: ['Transit'], unassigned: 0 },
      }),
    ).toBeOK()
    await page.goto('/transactions')
    const nav = page.getByRole('navigation', { name: 'Main' })
    await nav.getByRole('link', { name: 'Categories' }).click()
    await page.getByRole('button', { name: /^Travel/ }).click()
    const drawer = page.getByRole('dialog', { name: 'Travel' })
    await drawer.getByRole('button', { name: /Transit$/ }).click()
    if (interruption === 'resize') {
      await page.setViewportSize({ width: 1120, height: 840 })
      await expect(page.getByRole('button', { name: 'Rename category: Transit' })).toBeVisible()
    } else {
      await page.goBack()
      await expect(nav.getByRole('link', { name: 'Transactions' })).toHaveAttribute('aria-current', 'page')
    }
    await nav.getByRole('link', { name: 'Accounts' }).click()
    await expect(page).toHaveURL(/\/accounts$/)
  })
}

test('dismissing a suggestion during a recurring refresh keeps the newly confirmed rule', async ({
  page,
  request,
}) => {
  const { today } = await (await request.get('/api/session')).json()
  const previous = new Date(today)
  previous.setUTCDate(previous.getUTCDate() - 7)
  await expect(
    await request.put('/api/categories', { data: { name: 'Music', limit: 9000 } }),
  ).toBeOK()
  for (const date of [previous.toISOString().slice(0, 10), today]) {
    for (const name of ['Piano', 'Cello']) {
      await expect(
        await request.post('/api/entries', {
          data: { name, date, amount: 2000, category: 'Music', kind: 'expense' },
        }),
      ).toBeOK()
    }
  }
  await page.goto('/recurrings')
  await page.getByRole('button', { name: /^Piano/ }).click()
  const captured = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route('**/api/schedules', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    captured.resolve()
    await release.promise
    await route.fulfill({ response })
  })
  try {
    await page.getByRole('button', { name: 'Confirm recurring payment' }).click()
    await captured.promise
    const dismiss = page.getByRole('button', { name: 'Dismiss suggestion for Cello' })
    await dismiss.click()
    await expect(dismiss).toHaveCount(0)
  } finally {
    release.resolve()
  }
  await expect(page.getByRole('heading', { name: /Suggested 0/ })).toBeVisible()
  await page.getByRole('button', { name: 'Manage Recurrings' }).click()
  await expect(page.getByRole('button', { name: 'Edit recurring rule for Piano' })).toBeVisible()
})

test('pausing and resuming keep the other recurring rows visible and the action focused', async ({
  page,
  request,
}) => {
  const { today } = await (await request.get('/api/session')).json()
  for (const name of ['Internet', 'Power']) {
    await expect(
      await request.post('/api/schedules', {
        data: { name, amount: 4200, category: 'Utilities', frequency: 'monthly', start: today },
      }),
    ).toBeOK()
  }
  await page.goto('/recurrings')
  await page.getByRole('button', { name: 'Manage Recurrings' }).click()
  const dialog = page.getByRole('dialog', { name: 'Manage Recurrings' })
  const pause = dialog.getByRole('button', { name: 'Pause Internet' })
  const resume = dialog.getByRole('button', { name: 'Resume Internet' })
  const other = dialog.getByRole('button', { name: 'Pause Power' })
  await expect(other).toBeVisible()

  // Hold the background ledger refresh so even a brief switch to placeholders is observable.
  const refresh = Promise.withResolvers<void>()
  await page.route(
    '**/api/month?*',
    async (route) => {
      await refresh.promise
      await route.fulfill({ status: 503 })
    },
    { times: 1 },
  )
  try {
    const reloading = page.waitForRequest('**/api/month?*')
    await pause.press('Enter')
    await reloading
    await expect(other).toBeVisible()
    await expect(resume).toBeFocused()
  } finally {
    refresh.resolve()
  }
  const warning = page.getByText('Could not refresh your ledger.')
  await expect(warning).toBeAttached()
  await expect(other).toBeVisible()
  await expect(resume).toBeFocused()
  await resume.press('Enter')
  await expect(pause).toBeFocused()
  await expect(warning).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Manage payment: Internet' })).toBeVisible()
})

test('deleting a paused rule updates Manage Recurrings and removes only its unpaid bills', async ({
  page,
  request,
}) => {
  const { today } = await (await request.get('/api/session')).json()
  for (const amount of [4200, 6100]) {
    await expect(
      await request.post('/api/schedules', {
        data: { name: 'Internet', amount, category: 'Utilities', frequency: 'monthly', start: today },
      }),
    ).toBeOK()
  }
  await page.goto('/recurrings')
  await page.getByRole('button', { name: 'Manage Recurrings' }).click()
  const manager = page.getByRole('dialog', { name: 'Manage Recurrings' })
  const target = manager.getByRole('listitem').filter({ hasText: '$42' })
  await target.getByRole('button', { name: 'Pause Internet' }).click()
  await expect(target.getByRole('button', { name: 'Resume Internet' })).toBeVisible()
  await target.getByRole('button', { name: 'Edit recurring rule for Internet' }).click()
  const editor = page.getByRole('dialog', { name: 'Recurring rule' })
  await editor.getByRole('button', { name: 'Delete recurring rule' }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete Internet?' })
  const remove = confirm.getByRole('button', { name: 'Delete rule' })
  await page.route(/\/api\/schedules\/[0-9a-f-]{36}$/, (route) => route.fulfill({ status: 503 }), { times: 1 })
  await remove.click()
  await expect(confirm.getByRole('alert')).toContainText('Could not delete')
  await remove.click()
  await expect(manager).toBeVisible()
  await expect(target).toHaveCount(0)
  await expect(manager.getByRole('listitem')).toHaveText([/\$61/])
  await page.reload()
  await expect(page.getByText('1 unpaid · 0 paid')).toBeVisible()
  await page.getByRole('button', { name: 'Manage Recurrings' }).click()
  await expect(manager.getByRole('listitem')).toHaveText([/\$61/])
})

test('a category jump waits for Manage Recurrings to finish closing', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const { today } = await (await request.get('/api/session')).json()
  await expect(
    await request.post('/api/schedules', {
      data: {
        name: 'Internet',
        amount: 4200,
        category: 'Utilities',
        frequency: 'monthly',
        start: today,
      },
    }),
  ).toBeOK()
  await page.goto('/recurrings')
  await page.getByRole('button', { name: 'Manage Recurrings' }).click()
  const dialog = page.getByRole('dialog', { name: 'Manage Recurrings' })
  const link = dialog.getByRole('link', { name: /View category: .*Utilities/ })
  await link.click({ trial: true })
  const exit = await dialog.evaluateHandle((element) => {
    const result = { path: '' }
    // The browser can dispatch transitionend after the route has already changed.
    element.addEventListener('transitionrun', (event) => {
      if (event.target !== element) return
      const animations = element.getAnimations()
      if (!animations.length) return
      Promise.allSettled(animations.map((animation) => animation.finished)).then((states) => {
        if (states.every((state) => state.status === 'fulfilled')) result.path = location.pathname
      })
    })
    return result
  })
  await link.click()
  await expect(page.getByRole('button', { name: 'Rename category: Utilities' })).toBeVisible()
  expect(await exit.jsonValue()).toEqual({ path: '/recurrings' })
  await expect(dialog).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Manage Recurrings' })).toBeVisible()
  await expect(dialog).toHaveCount(0)
})

test('expected payments open their own recurring rule, separate from recording a payment', async ({
  page,
  request,
}) => {
  const { today } = await (await request.get('/api/session')).json()
  for (const days of [1, 4]) {
    await expect(
      await request.post('/api/schedules', {
        data: {
          name: 'Pass',
          amount: days * 1000,
          category: 'Transit',
          frequency: 'monthly',
          start: today,
          matching: { days },
        },
      }),
    ).toBeOK()
  }
  await page.goto('/recurrings')
  const row = page.getByText('$40', { exact: true })
  await row.click()
  const dialog = page.getByRole('dialog', { name: 'Recurring rule' })
  const amount = dialog.getByLabel('Expected amount ($)')
  const tolerance = dialog.getByLabel('Days before or after due date')
  await dialog.getByText('Matching rules', { exact: true }).click()
  const save = dialog.getByRole('button', { name: 'Save changes' })
  await expect(amount).toHaveValue('40.00')
  await expect(tolerance).toHaveValue('4')
  for (const invalid of ['0', '41.259']) {
    await amount.fill(invalid)
    await save.click()
    await expect(amount).toBeFocused()
    await expect(amount).toHaveAccessibleDescription(/positive amount/)
  }
  await amount.fill('41.25')
  await tolerance.fill('2')
  await save.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('$51.25', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByText('$41.25', { exact: true }).click()
  await expect(amount).toHaveValue('41.25')
  await expect(tolerance).toHaveValue('2')
  await page.keyboard.press('Escape')
  await page.getByText('$10', { exact: true }).click()
  await expect(amount).toHaveValue('10.00')
  await expect(tolerance).toHaveValue('1')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Manage payment: Pass' }).first().click()
  await expect(page.getByRole('dialog', { name: 'Record payment' })).toBeVisible()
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

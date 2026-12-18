import { AxeBuilder } from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './fixtures'

async function audit(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(
    violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => ({ id, target, failureSummary })),
    ),
  ).toEqual([])
}

async function addPurchase(request: APIRequestContext) {
  const session = await request.get('/api/session')
  await expect(session).toBeOK()
  const { today } = await session.json()
  await expect(
    await request.post('/api/categories', {
      data: { name: 'Transit', limit: 9000 },
    }),
  ).toBeOK()
  await expect(
    await request.post('/api/entries', {
      data: { name: 'Bus pass', amount: 550, category: 'Transit', date: today, kind: 'expense' },
    }),
  ).toBeOK()
}

for (const [path, title] of [
  ['/', 'Dashboard'],
  ['/transactions', 'Transactions'],
  ['/categories', 'Categories'],
  ['/recurrings', 'Recurrings'],
  ['/accounts', 'Accounts'],
]) {
  test(`${title} has a navigable landmark, a unique heading and accessible controls`, async ({
    page,
  }) => {
    await addPurchase(page.request)
    await page.goto(path)
    await expect(page).toHaveTitle(`Saifu | ${title}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    const nav = page.getByRole('navigation', { name: 'Main' })
    await expect(nav.getByRole('link', { name: title })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0)
    if (path === '/categories') await expect(page.getByText('Key metrics')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await audit(page)
  })
}

test('deleting a category preserves the draft on cancel and moves spending without its budget', async ({
  page,
  request,
}) => {
  await addPurchase(request)
  await expect(
    await request.put('/api/categories', { data: { name: 'Travel', limit: 5000 } }),
  ).toBeOK()
  await page.goto('/categories?category=Transit')
  await page.getByRole('button', { name: /^Edit category: .*Transit/ }).click()
  const editor = page.getByRole('dialog', { name: 'Edit category' })
  const remove = editor.getByRole('button', { name: 'Delete category' })
  const confirmation = page.getByRole('dialog', { name: 'Delete Transit?' })
  const cancel = confirmation.getByRole('button', { name: 'Cancel' })
  await editor.getByLabel('Category name').fill('Buses')
  await remove.press('Enter')
  await expect(cancel).toBeFocused()
  await cancel.press('Enter')
  await expect(editor.getByLabel('Category name')).toHaveValue('Buses')
  await remove.click()
  await audit(page)
  const destination = confirmation.getByRole('combobox')
  await expect(destination).toContainText('Uncategorized')
  await destination.click()
  await expect(page.getByRole('option', { name: 'Transit' })).toHaveCount(0)
  await page.getByRole('option', { name: 'Travel' }).click()
  await confirmation.getByRole('button', { name: 'Delete category' }).click()
  await expect(page).toHaveURL(/\/categories$/)
  await expect(page.getByRole('button', { name: 'Transit', exact: true })).toHaveCount(0)
  await expect(page.getByText('$44.50 left')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Travel', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Transaction details: Bus pass' })).toBeVisible()
})

test('recategorizing is saved independently of the optional exact rule', async ({
  page,
  request,
}) => {
  await addPurchase(request)
  await expect(
    await request.put('/api/categories', { data: { name: 'Travel', limit: 5000 } }),
  ).toBeOK()
  await page.goto('/transactions')
  const tag = page.getByRole('button', { name: /Change category for Bus pass/ })
  const picker = page.getByRole('dialog', { name: 'Choose category' })
  const offer = page.getByRole('region', { name: 'Rule suggestions' })
  await tag.click()
  await picker.getByRole('button', { name: 'Transit', exact: true }).click()
  await expect(picker).toHaveCount(0)
  await expect(offer.getByRole('button')).toHaveCount(0)

  await tag.click()
  await picker.getByRole('button', { name: 'Travel', exact: true }).click()
  await expect(offer).toContainText('Bus pass')
  await expect(offer).toContainText('Travel')
  await audit(page)
  await offer.getByRole('button', { name: 'Dismiss rule suggestion' }).click()
  await expect(tag).toHaveAccessibleName(/Travel/)
  expect((await (await request.get('/api/banks/rules')).json()).rules).toEqual([])

  await tag.click()
  await picker.getByRole('button', { name: 'Transit', exact: true }).click()
  await offer.getByRole('button', { name: 'Create rule' }).click()
  const rule = page.getByRole('dialog', { name: 'New rule' })
  await expect(rule.getByLabel('Transaction name')).toHaveValue('Bus pass')
  await expect(rule.getByLabel('Match type')).toHaveText('Exact Match')
  await expect(rule.getByLabel('Category', { exact: true })).toContainText('Transit')
  await rule.getByRole('button', { name: 'Create rule' }).click()
  await expect(page.getByRole('status')).toContainText('Rule saved')
  expect((await (await request.get('/api/banks/rules')).json()).rules).toMatchObject([
    { merchant: 'Bus pass', category: 'Transit', exact: true, kind: 'expense' },
  ])
})

test('keyboard users can correct a described amount error and dismiss back to the opener', async ({
  page,
}) => {
  await page.goto('/transactions')
  const open = page.getByRole('button', { name: 'Add income transaction' })
  await expect(open).toBeEnabled()
  await open.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Add income transaction' })
  const name = dialog.getByLabel('Transaction name')
  await expect(name).toBeFocused()
  await name.fill('Salary')
  await page.keyboard.press('Tab')
  const amount = dialog.getByLabel('Amount ($)')
  await expect(amount).toBeFocused()
  await amount.fill('12.345')
  await amount.press('Enter')
  await expect(amount).toBeFocused()
  await expect(amount).toHaveAttribute('aria-invalid', 'true')
  await expect(dialog.getByRole('alert')).toContainText('at most two decimal places')
  await expect(amount).toHaveAccessibleDescription(/at most two decimal places/)
  await audit(page)
  await amount.fill('12.34')
  await expect(amount).toHaveAttribute('aria-invalid', 'false')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()
})

test.describe('phone in dark mode', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    colorScheme: 'dark',
  })

  test('a rule can be started after a transaction moves out of the open category drawer', async ({
    page,
    request,
  }) => {
    await addPurchase(request)
    await expect(
      await request.put('/api/categories', { data: { name: 'Travel', limit: 5000 } }),
    ).toBeOK()
    await page.goto('/categories?category=Transit')
    await page.getByRole('button', { name: /Change category for Bus pass/ }).tap()
    const picker = page.getByRole('dialog', { name: 'Choose category' })
    await picker.getByRole('button', { name: 'Travel', exact: true }).tap()
    const offer = page.getByRole('region', { name: 'Rule suggestions' })
    await offer.getByRole('button', { name: 'Create rule' }).tap()
    const rule = page.getByRole('dialog', { name: 'New rule' })
    await expect(rule.getByLabel('Transaction name')).toHaveValue('Bus pass')
    await expect(rule.getByLabel('Category', { exact: true })).toContainText('Travel')
    await rule.getByRole('button', { name: 'Close' }).tap()
    await expect(page.getByRole('dialog', { name: /Transit/ })).toBeVisible()
  })

  test('a category jump from a picker over a drawer opens only the destination', async ({
    page,
    request,
  }) => {
    await addPurchase(request)
    await expect(
      await request.put('/api/categories', { data: { name: 'Dining', limit: 5000 } }),
    ).toBeOK()
    await page.goto('/categories?category=Transit')
    const drawer = page.getByRole('dialog', { name: /Transit/ })
    await drawer.getByRole('button', { name: /Change category for Bus pass/ }).tap()
    const picker = page.getByRole('dialog', { name: 'Choose category' })
    await picker.getByRole('link', { name: /View category: .*Dining/ }).tap()
    await expect(page).toHaveURL(/\/categories\?category=Dining$/)
    const dining = page.getByRole('dialog', { name: /Dining/ })
    await expect(dining).toBeInViewport()
    await expect(page.locator('[role="dialog"]')).toHaveCount(1)
    await dining.getByRole('button', { name: 'Close' }).tap()
    await expect(page).toHaveURL(/\/categories$/)
    await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  })

  test('deleting the last category closes the drawer and keeps purchases uncategorized', async ({
    page,
    request,
  }) => {
    await addPurchase(request)
    await expect(
      await request.post('/api/category-groups', {
        data: { name: 'Travel', categories: ['Transit'], unassigned: 1500 },
      }),
    ).toBeOK()
    await page.goto('/categories?category=Transit')
    await page.getByRole('button', { name: /^Edit category: .*Transit/ }).tap()
    await page.getByRole('button', { name: 'Delete category' }).tap()
    const confirmation = page.getByRole('dialog', { name: 'Delete Transit?' })
    await expect(confirmation).toContainText('dissolves the Travel group')
    await expect(confirmation.getByRole('combobox')).toContainText('Uncategorized')
    await audit(page)
    await confirmation.getByRole('button', { name: 'Delete category' }).tap()
    await expect(page).toHaveURL(/\/categories$/)
    await expect(page.locator('[role="dialog"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Uncategorized', exact: true }).tap()
    const drawer = page.getByRole('dialog', { name: /Uncategorized/ })
    await expect(drawer.getByRole('button', { name: 'Transaction details: Bus pass' })).toBeVisible()
    await expect(drawer.getByRole('button', { name: /^Edit category/ })).toHaveCount(0)
  })

  test('category transactions open in a named drawer and do not overflow the screen', async ({
    page,
  }) => {
    await addPurchase(page.request)
    await page.goto('/categories')
    const category = page.getByRole('button', { name: 'Transit', exact: true })
    const purchase = page.getByRole('button', { name: 'Transaction details: Bus pass' })
    await expect(category).toHaveAttribute('aria-haspopup', 'dialog')
    await expect(purchase).toHaveCount(0)
    await audit(page)
    await category.tap()
    const drawer = page.getByRole('dialog', { name: /Transit/ })
    await expect(
      drawer.getByRole('slider', { name: 'Monthly chart budget for Transit' }),
    ).toBeAttached()
    await expect(purchase).toBeVisible()
    await expect(drawer).toBeInViewport()
    expect(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await audit(page)
    await drawer.getByRole('button', { name: 'Close' }).tap()
    await expect(drawer).toHaveCount(0)
    await expect(purchase).toHaveCount(0)
    await expect(category).toBeVisible()
  })
})

test('browser and install colors follow system changes and saved appearance overrides', async ({
  page,
}) => {
  const browser = await page.context().newCDPSession(page)
  async function checkColors(theme: 'light' | 'dark') {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const { data } = await browser.send('Page.getAppManifest')
    const { id, theme_color, background_color } = JSON.parse(data!)
    const { bar, install, background } = await page.evaluate((color: string) => {
      const bars = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
      const active = [...bars].find((meta) => matchMedia(meta.media).matches)
      // Normalize the manifest's hex and the document's computed RGB to the same format.
      const style = document.createElement('span').style
      style.color = color
      const install = style.color
      style.color = active?.content ?? ''
      return {
        bar: style.color,
        install,
        background: getComputedStyle(document.documentElement).backgroundColor,
      }
    }, theme_color)
    expect(bar).toBe(background)
    expect(install).toBe(background)
    expect(background_color).toBe(theme_color)
    return id
  }

  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const id = await checkColors('light')
  await page.emulateMedia({ colorScheme: 'dark' })
  expect(await checkColors('dark')).toBe(id)
  await page.getByRole('button', { name: 'Appearance: System' }).click()
  await page.getByRole('menuitemradio', { name: 'Light' }).click()
  expect(await checkColors('light')).toBe(id)
  await page.reload()
  expect(await checkColors('light')).toBe(id)
  await page.getByRole('button', { name: 'Appearance: Light' }).click()
  await page.getByRole('menuitemradio', { name: 'Dark' }).click()
  await page.emulateMedia({ colorScheme: 'light' })
  await page.reload()
  expect(await checkColors('dark')).toBe(id)
})

test('offline navigation gives an accessible recovery page, never a cached ledger', async ({
  page,
  context,
}) => {
  await addPurchase(page.request)
  await page.goto('/transactions')
  const purchase = page.getByRole('button', { name: 'Transaction details: Bus pass' })
  await expect(purchase).toBeVisible()
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/connect to Saifu/)
  await expect(page.getByRole('link', { name: 'Try again' })).toBeVisible()
  await expect(page.locator('body')).not.toContainText('Bus pass')
  await audit(page)
  await context.setOffline(false)
  await expect(purchase).toBeVisible()
})

test.describe('server-rendered fallback', () => {
  test.use({ javaScriptEnabled: false })

  test('the HTML shell identifies its language and explains when JavaScript is required', async ({
    page,
  }) => {
    await page.goto('/transactions/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page).toHaveTitle(/Saifu/)
    const heading = page.getByRole('main').getByRole('heading', { level: 1 })
    await expect(heading).toBeVisible()
    await expect(heading).toHaveText('Enable JavaScript to use Saifu.')
  })
})

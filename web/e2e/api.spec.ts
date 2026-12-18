import { expect, test } from './fixtures'

test('concurrent settlements record one payment and preserve its allocation after restart', async ({
  request,
  server,
}) => {
  await expect(
    await request.post('/api/entries', {
      data: {
        kind: 'bill',
        name: 'Annual pass',
        category: 'Transit',
        createCategory: true,
        amount: 4250,
        date: '2024-12-31',
      },
    }),
  ).toBeOK()
  const december = await request.get('/api/month?month=2024-12')
  await expect(december).toBeOK()
  expect(december.headers()['cache-control']).toBe('no-store')
  const {
    entries: [bill],
  } = await december.json()
  const pay = () => request.put(`/api/entries/${bill.id}/pay`, { data: { paidOn: '2025-01-02' } })
  const responses = await Promise.all([pay(), pay()])
  expect(responses.map((res) => res.status()).sort()).toEqual([204, 404])

  const url = await server.restart()
  for (const month of ['2024-12', '2025-01']) {
    const result = await request.get(`${url}/api/month?month=${month}`)
    await expect(result).toBeOK()
    expect((await result.json()).entries).toEqual([
      expect.objectContaining({
        id: bill.id,
        amount: 4250,
        kind: 'expense',
        date: '2025-01-02',
        dueDate: '2024-12-31',
      }),
    ])
  }
  const history = await request.get(`${url}/api/categories/history?month=2025-01`)
  await expect(history).toBeOK()
  expect(await history.json()).toEqual({ '2024-12': { Transit: 4250 } })
})

test('invalid entries explain the correction without leaving behind a new category', async ({
  request,
}) => {
  const purchase = {
    name: 'Pass',
    category: 'Bus',
    createCategory: true,
    kind: 'expense',
    amount: 250,
    date: '2025-02-28',
  }
  for (const [change, hint] of [
    [{ date: '2025-02-29' }, 'valid date'],
    [{ amount: 0 }, 'positive amount'],
    [{ amount: 2 ** 53 }, 'whole cents'],
    [{ name: '  ' }, 'printable characters'],
    [{ kind: 'income' }, 'Income cannot have a category'],
  ] as const) {
    const response = await request.post('/api/entries', { data: { ...purchase, ...change } })
    expect(response.status()).toBe(422)
    expect(response.headers()['content-type']).toContain('text/plain')
    expect(await response.text()).toContain(hint)
  }
  const result = await request.get('/api/month?month=2025-02')
  await expect(result).toBeOK()
  const snapshot = await result.json()
  expect(snapshot.entries).toEqual([])
  expect(snapshot.catalog).toEqual({})
})

test('deep links serve the application but missing files and API paths stay 404s', async ({
  request,
}) => {
  const shell = await request.get('/transactions/?review=1')
  await expect(shell).toBeOK()
  expect(shell.headers()['content-type']).toContain('text/html')
  expect(shell.headers()['cache-control']).toBe('no-cache')
  for (const path of ['/api/not-a-route', '/assets/missing.js']) {
    expect((await request.get(path)).status()).toBe(404)
  }
  const manifest = await request.get('/manifest.webmanifest')
  expect(manifest.headers()['content-type']).toContain('application/manifest+json')
  const { start_url } = await manifest.json()
  const start = await request.get(start_url)
  await expect(start).toBeOK()
  expect(start.headers()['content-type']).toContain('text/html')
})

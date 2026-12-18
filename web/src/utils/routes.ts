export const paths = {
  Dashboard: '/',
  Transactions: '/transactions',
  Categories: '/categories',
  Recurrings: '/recurrings',
  Accounts: '/accounts',
}

export const reviewHref = `${paths.Transactions}?review=1`
export const categoryHref = (name: string) =>
  `${paths.Categories}?category=${encodeURIComponent(name)}`
export const groupHref = (id: string) => `${paths.Categories}?group=${encodeURIComponent(id)}`
export type Tab = keyof typeof paths
export const tabNames = Object.keys(paths) as Tab[]
export const pages = new Map<string, Tab>()
for (const tab of tabNames) {
  const path = paths[tab]
  pages.set(path, tab)
  if (path !== '/') pages.set(`${path}/`, tab)
}

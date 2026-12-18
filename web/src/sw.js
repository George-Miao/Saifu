import logo from '@/assets/logo.svg?inline'
import { pages } from '@/utils/routes'

// Control the first visit too, without forcing an update over an open session.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.mode !== 'navigate' || request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !pages.has(url.pathname)) return

  // The worker carries its own offline UI. Never store ledger or sign-in responses.
  event.respondWith(fetch(request).catch(offlinePage))
})

function offlinePage() {
  return new Response(
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#f5f6fb">
  <script>
    try {
      const mode = localStorage.getItem('saifu.theme')
      if (mode === 'dark' || mode === 'light') document.documentElement.style.colorScheme = mode
    } catch {}
  </script>
  <title>Can’t connect · Saifu</title>
  <style>
    body { margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center;
      background: light-dark(#f5f6fb, #10111b); color: light-dark(#191a31, #faf9ff);
      font: 1rem/1.5 system-ui, sans-serif; text-align: center }
    main { max-width: 22rem; margin: 1rem; padding: 2rem; border-radius: 1.5rem;
      background: light-dark(white, #1b1d2b); box-shadow: 0 8px 40px #0b09260b }
    img { display: block; margin: auto }
    @media (max-width: 540px) { img { width: 105px; height: auto } }
    h1 { margin: 1.5rem 0 .5rem; font-size: 1.5rem; letter-spacing: -.04em }
    p { margin: 0 0 1.5rem }
    a { display: inline-block; padding: .75rem 1.5rem; background: #5f46e8; color: white;
      text-decoration: none; font-weight: 700; border-radius: .875rem }
  </style>
</head>
<body>
  <main>
    <img src="${logo}" width="120" height="40" alt="Saifu">
    <h1>Can’t connect to Saifu</h1>
    <p>Reconnect to your server to view or update your budget.</p>
    <a href="">Try again</a>
  </main>
  <script>
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.body).backgroundColor
    window.addEventListener('online', () => location.reload(), { once: true })
  </script>
</body>
</html>`,
    {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    },
  )
}

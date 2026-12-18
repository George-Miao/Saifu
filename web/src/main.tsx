import { createRoot } from 'react-dom/client'
import { Router } from 'wouter'
import { App } from './App'
import serviceWorker from './sw.js?worker&url'

createRoot(document.getElementById('root')!).render(
  <Router
    aroundNav={(navigate, to, options) => {
      if (to !== location.pathname + location.search) navigate(to, options)
      if (!options?.replace) window.scrollTo(0, 0)
    }}
  >
    <App />
  </Router>,
)
if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .register(serviceWorker, { scope: '/', updateViaCache: 'none' })
    .catch((error) => console.warn('Saifu offline page unavailable', error))
}

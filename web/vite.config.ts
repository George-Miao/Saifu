import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type PreviewServer, type ViteDevServer } from 'vite'
import { pages } from './src/utils/routes'

// A manifest accepts one color, not a media query. Keep both installs on the same app ID.
const darkManifest = 'manifest-dark.webmanifest'
const darkBackground = '#10111b'
const darkSource = JSON.stringify({
  ...JSON.parse(readFileSync(new URL('./public/manifest.webmanifest', import.meta.url), 'utf8')),
  theme_color: darkBackground,
  background_color: darkBackground,
})

function servePages({ middlewares }: ViteDevServer | PreviewServer) {
  middlewares.use((request, _, next) => {
    const path = request.url?.split('?', 1)[0]
    if (path && pages.has(path)) request.url = '/index.html'
    next()
  })
}

export default defineConfig({
  appType: 'mpa',
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Keep the bundled service worker at the root so its scope covers every route.
  worker: {
    rolldownOptions: { output: { entryFileNames: '[name].js' } },
  },
  plugins: [
    {
      name: 'saifu-pages',
      configureServer(server) {
        servePages(server)
        server.middlewares.use(`/${darkManifest}`, (_, response) => {
          response.setHeader('Content-Type', 'application/manifest+json')
          response.end(darkSource)
        })
      },
      configurePreviewServer: servePages,
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: darkManifest, source: darkSource })
        this.emitFile({
          type: 'asset',
          fileName: 'routes.txt',
          source: [...pages.keys()].join('\n'),
        })
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    proxy: { '/api': 'http://127.0.0.1:5190' },
  },
})

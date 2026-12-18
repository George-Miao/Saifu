import { defineConfig, type PreviewServer, type ViteDevServer } from 'vite'
import { pages } from './src/routes'

function servePages({ middlewares }: ViteDevServer | PreviewServer) {
  middlewares.use((request, _, next) => {
    const path = request.url?.split('?', 1)[0]
    if (path && pages.has(path)) request.url = '/index.html'
    next()
  })
}

export default defineConfig({
  appType: 'mpa',
  // Keep the bundled service worker at the root so its scope covers every route.
  worker: {
    rolldownOptions: { output: { entryFileNames: '[name].js' } },
  },
  plugins: [
    {
      name: 'saifu-pages',
      configureServer: servePages,
      configurePreviewServer: servePages,
      generateBundle() {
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

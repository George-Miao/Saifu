import type { StorybookConfig } from '@storybook/react-vite'
import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'

const config: StorybookConfig = {
  stories: ['../stories/**/*.stories.tsx'],
  framework: {
    name: '@storybook/react-vite',
    // The app's Vite config owns /, registers PWA assets and proxies /api to the ledger.
    options: { builder: { viteConfigPath: null } },
  },
  staticDirs: ['../public'],
  addons: ['@storybook/addon-a11y'],
  viteFinal(config) {
    return mergeConfig(config, {
      publicDir: false,
      resolve: {
        alias: {
          '@/hooks/usePreference': fileURLToPath(
            new URL('../stories/preferences.ts', import.meta.url),
          ),
          '@': fileURLToPath(new URL('../src', import.meta.url)),
        },
      },
    })
  },
  core: { disableTelemetry: true },
}

export default config

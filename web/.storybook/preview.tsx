import { useLayoutEffect, useMemo, type ReactNode } from 'react'
import type { Preview } from '@storybook/react-vite'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'
import '@fontsource-variable/dm-sans/index.css'
import '@/styles/app.module.css'
import { NumberPrivacy } from '@/components/Numbers'
import { createApi } from '../stories/fixtures/api'
import { isolateClipboard } from '../stories/fixtures/accounts'
import { Preferences } from '../stories/preferences'
import type { Scenario } from '../stories/scenario'
import './preview.css'

function Frame({
  children,
  path,
  theme,
  privacy,
}: {
  children: ReactNode
  path?: string
  theme: string
  privacy: string
}) {
  const router = useMemo(() => memoryLocation({ path }), [path])
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    return () => {
      delete document.documentElement.dataset.theme
    }
  }, [theme])
  const preferences = useMemo(
    () => ({
      'saifu.theme': theme,
      'saifu.hideNumbers': String(privacy === 'hidden'),
    }),
    [theme, privacy],
  )
  return (
    <Router hook={router.hook}>
      <Preferences value={preferences}>
        <NumberPrivacy defaultHidden={privacy === 'hidden'}>{children}</NumberPrivacy>
      </Preferences>
    </Router>
  )
}

function isolate(scenario: Scenario) {
  const original = window.fetch
  const restoreClipboard = isolateClipboard()
  let api: ReturnType<typeof createApi> | undefined
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href)
    if (!url.pathname.startsWith('/api/')) return original(input, init)
    api ??= createApi(scenario)
    return api(new Request(input instanceof Request ? input : url, init))
  }
  // Follow app links via the memory router, never via an actual auth or provider page.
  function guard(event: MouseEvent) {
    const link = event.target instanceof Element && event.target.closest('a')
    if (link && (link.origin !== location.origin || link.pathname.startsWith('/api/')))
      event.preventDefault()
  }
  document.addEventListener('click', guard, true)
  return () => {
    window.fetch = original
    restoreClipboard()
    document.removeEventListener('click', guard, true)
  }
}

const preview: Preview = {
  initialGlobals: { theme: 'system', privacy: 'visible' },
  globalTypes: {
    theme: {
      toolbar: {
        title: 'Theme',
        dynamicTitle: true,
        items: [
          { value: 'system', title: 'System' },
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
      },
    },
    privacy: {
      toolbar: {
        title: 'Amounts',
        dynamicTitle: true,
        items: [
          { value: 'visible', title: 'Show amounts' },
          { value: 'hidden', title: 'Hide amounts' },
        ],
      },
    },
  },
  parameters: {
    layout: 'fullscreen',
    backgrounds: { disable: true },
    viewport: {
      options: {
        compact: {
          name: 'Small phone',
          styles: { width: '320px', height: '640px' },
          type: 'mobile',
        },
        phone: { name: 'Phone', styles: { width: '390px', height: '844px' }, type: 'mobile' },
        tablet: { name: 'Tablet', styles: { width: '768px', height: '1024px' }, type: 'tablet' },
        desktop: { name: 'Desktop', styles: { width: '1280px', height: '900px' }, type: 'desktop' },
      },
    },
    options: {
      storySort: {
        order: [
          'Views',
          ['Dashboard', 'Transactions', 'Categories', 'Recurrings', 'Accounts', 'Session'],
          'Dialogs',
          'Components',
        ],
      },
    },
  },
  beforeEach: ({ parameters }) => isolate(parameters.saifu ?? {}),
  decorators: [
    (Story, { parameters, globals }) => (
      <Frame path={parameters.saifu?.path} theme={globals.theme} privacy={globals.privacy}>
        <Story />
      </Frame>
    ),
  ],
}

export default preview

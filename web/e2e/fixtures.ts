import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test as base } from '@playwright/test'

export { expect } from '@playwright/test'

// Honor Cargo's target directory, including overrides in the development shell.
const { target_directory } = JSON.parse(
  execFileSync('cargo', ['metadata', '--format-version=1', '--no-deps'], {
    cwd: join(import.meta.dirname, '../../server'),
    encoding: 'utf8',
  }),
)
const binary = join(target_directory, 'debug/saifu-server')

type Server = { url: string; restart: () => Promise<string> }

export const test = base.extend<{ server: Server }>({
  server: async ({}, use, info) => {
    let child: ChildProcess | undefined
    async function stop() {
      if (child?.kill()) await once(child, 'close')
    }
    async function start() {
      await stop()
      // Do not inherit a developer's database, identity settings, or provider tokens.
      const proc = spawn(binary, {
        env: {
          SAIFU_BIND: '127.0.0.1:0',
          SAIFU_LOCAL: '1',
          SAIFU_DB: info.outputPath('ledger.sqlite'),
          SAIFU_TIME_ZONE: 'UTC',
          SAIFU_WEB: join(import.meta.dirname, '../dist'),
        },
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      child = proc
      await once(proc, 'spawn')
      for await (const line of createInterface({ input: proc.stdout })) {
        const listening = line.match(/^Saifu API listening on (http:\/\/127\.0\.0\.1:\d+)$/)
        if (listening) return listening[1]
      }
      throw new Error('Saifu exited before announcing its address')
    }
    try {
      await use({ url: await start(), restart: start })
    } finally {
      await stop()
    }
  },
  baseURL: async ({ server }, use) => use(server.url),
})

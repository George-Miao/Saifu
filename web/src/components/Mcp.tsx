import { useEffect, useRef, useState } from 'react'
import { Check, Copy, KeyRound, RefreshCw, Trash2 } from 'lucide-react'
import { api } from '@/utils/api'
import { IconButton } from '@/components/IconButton'
import { Modal, useModal } from '@/components/Modal'
import { Skeleton } from '@/components/Skeleton'
import app from '@/styles/app.module.css'
import editor from '@/styles/forms.module.css'
import s from '@/components/Mcp.module.css'

const endpoint = '/api/settings/mcp'
type Settings = { path: string; revision: number; enabled: boolean }
type Update = { revision: number; token: string | null }
const confirmations = {
  Create: 'Anyone with this token can read and change your ledger and bank connections.',
  Rotate: 'The current token will stop working immediately. Update each client with the new token.',
  Revoke: 'All clients using this token will lose access immediately.',
}
type Prompt = keyof typeof confirmations | { token: string }

function CopyField({ label, value }: { label: 'MCP URL' | 'MCP token'; value: string }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [feedback, setFeedback] = useState<'copied' | 'manual'>()

  useEffect(() => {
    if (feedback !== 'copied') return
    const timer = window.setTimeout(() => setFeedback(undefined), 2000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setFeedback('copied')
    } catch {
      field.current?.focus()
      field.current?.select()
      setFeedback('manual')
    }
  }

  return (
    <div className={s.field}>
      <textarea
        ref={field}
        aria-label={label}
        rows={label === 'MCP URL' ? 1 : 2}
        readOnly
        spellCheck={false}
        autoComplete="off"
        value={value}
        onFocus={(event) => event.currentTarget.select()}
      />
      <IconButton
        icon={feedback === 'copied' ? Check : Copy}
        label={`Copy ${label}`}
        title={feedback === 'copied' ? 'Copied' : `Copy ${label}`}
        tone="accent"
        onClick={copy}
      />
      {feedback && (
        <span role="status" className={s.feedback}>
          {feedback === 'copied' ? `${label} copied` : `${label} selected. Copy it manually.`}
        </span>
      )}
    </div>
  )
}

export function Mcp({ ready }: { ready: boolean }) {
  const [settings, setSettings] = useState<Settings>()
  const [prompt, setPrompt] = useState<Prompt>()
  const modal = useModal(() => setPrompt(undefined))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!ready) return
    const controller = new AbortController()
    const { signal } = controller
    api(endpoint, { signal })
      .then(async (response) => {
        if (!response.ok) throw Error(String(response.status))
        const data: Settings = await response.json()
        if (!signal.aborted) setSettings(data)
      })
      .catch(() => {
        if (!signal.aborted) setError('Could not load MCP settings.')
      })
    return () => controller.abort()
  }, [ready, reload])

  async function confirm() {
    if (saving || !settings || typeof prompt !== 'string') return
    setSaving(true)
    try {
      const response = await api(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: settings.revision,
          action: prompt === 'Revoke' ? 'revoke' : 'issue',
        }),
      })
      if (response.status === 409) {
        setError('The MCP token changed elsewhere. Reload before making changes.')
      } else {
        if (!response.ok) throw Error(String(response.status))
        const { revision, token }: Update = await response.json()
        setSettings({ ...settings, revision, enabled: token !== null })
        if (token) setPrompt({ token })
        else modal.dismiss()
        return
      }
    } catch {
      setError('Could not confirm the change. Reload to check MCP access.')
    } finally {
      setSaving(false)
    }
    setSettings(undefined)
    modal.dismiss()
  }

  return (
    <section className={app.card} aria-labelledby="mcp-title" aria-busy={!settings && !error}>
      <div className={`${app.heading} ${s.heading}`}>
        <h2 id="mcp-title">
          MCP
          {settings && (
            <span className={app.count}>{settings.enabled ? 'Read & write' : 'Off'}</span>
          )}
        </h2>
        {!settings && !error && <Skeleton width="134px" height="40px" />}
        {settings && (
          <div className={s.actions}>
            <button
              className={s.manage}
              onClick={() => setPrompt(settings.enabled ? 'Rotate' : 'Create')}
            >
              {settings.enabled ? <RefreshCw size={16} /> : <KeyRound size={16} />}
              {settings.enabled ? 'Rotate token' : 'Create token'}
            </button>
            {settings.enabled && (
              <IconButton
                label="Revoke MCP token"
                icon={Trash2}
                tone="danger"
                onClick={() => setPrompt('Revoke')}
              />
            )}
          </div>
        )}
      </div>
      {!error ? (
        <div className={s.setup}>
          {settings ? (
            <CopyField
              label="MCP URL"
              value={new URL(settings.path, window.location.origin).href}
            />
          ) : (
            <Skeleton width="100%" height="40px" />
          )}
          <ol>
            <li>
              Add this URL to your client using <strong>Streamable HTTP</strong>.
            </li>
            <li>
              Choose <strong>Bearer token</strong> and paste the token, not your password.
            </li>
          </ol>
        </div>
      ) : (
        <div role="alert">
          {error}
          <button
            onClick={() => {
              setError('')
              setReload((n) => n + 1)
            }}
          >
            Reload
          </button>
        </div>
      )}
      {prompt && (
        <Modal state={modal} busy={saving}>
          <Modal.Title className={editor.title}>
            {typeof prompt === 'string' ? `${prompt} MCP token?` : 'MCP token'}
          </Modal.Title>
          <div className={s.content}>
            {typeof prompt === 'string' ? (
              <>
                <Modal.Description>{confirmations[prompt]}</Modal.Description>
                <button className={editor.save} onClick={confirm} disabled={saving}>
                  {saving ? 'Saving…' : `${prompt} token`}
                </button>
              </>
            ) : (
              <>
                <CopyField label="MCP token" value={prompt.token} />
                <Modal.Description>Copy this token now. You won’t see it again.</Modal.Description>
                <button className={editor.save} onClick={() => modal.dismiss()}>
                  Done
                </button>
              </>
            )}
          </div>
        </Modal>
      )}
    </section>
  )
}

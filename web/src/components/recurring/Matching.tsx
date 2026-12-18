import { useId, useState, type FormEvent } from 'react'
import { RotateCcw } from 'lucide-react'
import { Dropdown } from '@/components/Dropdown'
import { IconButton } from '@/components/IconButton'
import { AmountInput } from '@/components/Numbers'
import type { frequencies } from '@/utils/ledger'
import { cents, dollars } from '@/utils/money'
import s from '@/styles/forms.module.css'
import rules from '@/components/recurring/Schedules.module.css'

export type Matching = {
  days?: number
  amount?: 'exact' | 'range' | 'any'
  min?: number
  max?: number
  name?: 'exact' | 'partial' | 'any'
  pattern?: string
}

export type ScheduleDraft = {
  name: string
  amount: number
  category: string
  start: string
  frequency: keyof typeof frequencies
  matching?: Matching
}

const amountModes = [
  { value: 'exact', label: 'Exact' },
  { value: 'range', label: 'Range' },
  { value: 'any', label: 'Any' },
]
const nameModes = [
  { value: 'exact', label: 'Exact' },
  { value: 'partial', label: 'Partial' },
  { value: 'any', label: 'Any' },
]

export function useMatching(initial?: Matching, matchDays?: number) {
  const [days, setDays] = useState(initial?.days?.toString() ?? '')
  const [amount, setAmount] = useState<string>(initial?.amount ?? 'exact')
  const [min, setMin] = useState(() => (initial?.min ? dollars(initial.min) : ''))
  const [max, setMax] = useState(() => (initial?.max ? dollars(initial.max) : ''))
  const [name, setName] = useState<string>(initial?.name ?? 'exact')
  const [pattern, setPattern] = useState(initial?.pattern ?? '')
  const [error, setError] = useState<{ field: string; message: string }>()
  const errorId = useId()

  function reset() {
    setDays('')
    setAmount('exact')
    setMin('')
    setMax('')
    setName('exact')
    setPattern('')
    setError(undefined)
  }

  function read(form?: HTMLFormElement): Matching | undefined {
    function invalid(field: string, message: string) {
      if (!form) return
      setError({ field, message })
      const input = form.elements.namedItem(field)
      if (input instanceof HTMLElement) {
        const details = input.closest('details')
        if (details) details.open = true
        input.focus()
      }
      return undefined
    }

    const matching: Matching = {}
    const tolerance = days.trim()
    if (tolerance) {
      const value = Number(tolerance)
      if (!/^\d+$/.test(tolerance) || value > 31)
        return invalid('matchDays', 'Enter a whole number of days from 0 to 31.')
      matching.days = value
    }
    if (amount === 'range') {
      const low = cents(min.trim())
      const high = cents(max.trim())
      if (!low)
        return invalid(
          'matchMin',
          'Enter a minimum of $0.01 or more with up to two decimal places.',
        )
      if (!high)
        return invalid(
          'matchMax',
          'Enter a maximum of $0.01 or more with up to two decimal places.',
        )
      if (low > high) return invalid('matchMax', 'The maximum must be at least the minimum.')
      matching.amount = 'range'
      matching.min = low
      matching.max = high
    } else if (amount === 'any') matching.amount = 'any'
    if (name === 'partial' || name === 'any') matching.name = name
    const text = name === 'any' ? '' : pattern.trim()
    if (text) {
      if (!/^[^\p{Cc}]{1,256}$/u.test(text) || !/[\p{L}\p{N}]/u.test(text))
        return invalid('matchPattern', 'Use up to 256 printable characters including a letter or number.')
      matching.pattern = text
    }
    return matching
  }

  function input(name: string, value: string, change: (value: string) => void) {
    const invalid = error?.field === name
    return {
      name,
      value,
      autoComplete: 'off',
      'aria-invalid': invalid,
      'aria-describedby': invalid ? errorId : undefined,
      onChange: (event: FormEvent<HTMLInputElement>) => {
        change(event.currentTarget.value)
        setError(undefined)
      },
    }
  }

  const fields = () => (
    <div className={rules.fields}>
      <div className={rules.tolerance}>
        <label>
          Days before or after due date
          <input
            {...input('matchDays', days, setDays)}
            inputMode="numeric"
            placeholder={matchDays === undefined ? 'Use default' : `Default (${matchDays})`}
          />
        </label>
        <IconButton icon={RotateCcw} label="Reset matching rules" onClick={reset} />
      </div>
      <div className={rules.pair}>
        <Dropdown
          label="Amount match"
          value={amount}
          items={amountModes}
          onChange={(value) => {
            setAmount(value)
            setError(undefined)
          }}
        />
        <Dropdown
          label="Name match"
          value={name}
          items={nameModes}
          onChange={(value) => {
            setName(value)
            setError(undefined)
          }}
        />
      </div>
      <div className={rules.optional} inert={amount !== 'range'}>
        <div className={rules.pair}>
          <label>
            Minimum ($)
            <AmountInput {...input('matchMin', min, setMin)} required={amount === 'range'} />
          </label>
          <label>
            Maximum ($)
            <AmountInput {...input('matchMax', max, setMax)} required={amount === 'range'} />
          </label>
        </div>
      </div>
      <div className={rules.optional} inert={name === 'any'}>
        <label>
          Name to match (optional)
          <input {...input('matchPattern', pattern, setPattern)} placeholder="Use bill name" />
        </label>
      </div>
      {error && (
        <p id={errorId} role="alert" className={s.error}>
          {error.message}
        </p>
      )}
    </div>
  )
  return { fields, read, value: read() }
}

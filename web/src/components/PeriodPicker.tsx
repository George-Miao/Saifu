import { useRef, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { Modal, useModal } from '@/components/Modal'
import { Skeleton } from '@/components/Skeleton'
import { monthOffset } from '@/utils/categories'
import { isRange, rangeLabels } from '@/utils/ledger'
import app from '@/styles/app.module.css'
import form from '@/styles/forms.module.css'
import s from '@/components/PeriodPicker.module.css'

const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long' })
const months = Array.from({ length: 12 }, (_, index) => ({
  number: String(index + 1).padStart(2, '0'),
  name: monthLabel.format(new Date(2000, index, 1)),
}))
const presets = Object.entries(rangeLabels)
const pad = (year: number) => String(year).padStart(4, '0')

type Props = {
  current?: string
  value?: string
  onChange: (value: string) => void
}

function Picker({ current, value, onChange, close }: Required<Props> & { close: () => void }) {
  const modal = useModal(close)
  const heading = useRef<HTMLButtonElement>(null)
  const [year, setYear] = useState(Number((isRange(value) ? current : value).slice(0, 4)))
  const [first, setFirst] = useState<number>()
  const years = first !== undefined
  const last = years ? Math.min(9999, first + 11) : year

  function select(period: string) {
    modal.dismiss(() => {
      close()
      onChange(period)
    })
  }

  function move(direction: number) {
    if (years) setFirst(first + direction * 12)
    else setYear(year + direction)
  }

  return (
    <Modal state={modal} width={392} className={s.picker}>
      <Modal.Title className={form.title}>Choose period</Modal.Title>
      <div className={s.presets}>
        <button aria-pressed={value === current} onClick={() => select(current)}>
          This month
        </button>
        {presets.map(([key, label]) => (
          <button key={key} aria-pressed={value === key} onClick={() => select(key)}>
            {label}
          </button>
        ))}
      </div>
      <div className={s.header}>
        <IconButton
          label={years ? 'Previous 12 years' : 'Previous year'}
          icon={ChevronLeft}
          disabled={(first ?? year) === 1}
          onClick={() => move(-1)}
        />
        <button
          ref={heading}
          className={s.year}
          aria-expanded={years}
          title={years ? 'Show months' : 'Choose year'}
          onClick={() => setFirst(years ? undefined : year - ((year - 1) % 12))}
        >
          <span key={first ?? pad(year)} aria-live="polite">
            {years ? `${pad(first)} - ${pad(last)}` : pad(year)}
          </span>
          <ChevronDown size={16} aria-hidden />
        </button>
        <IconButton
          label={years ? 'Next 12 years' : 'Next year'}
          icon={ChevronRight}
          disabled={last === 9999}
          onClick={() => move(1)}
        />
      </div>
      <div className={s.grid} key={years ? `years:${first}` : year}>
        {years
          ? Array.from({ length: last - first + 1 }, (_, index) => {
              const choice = first + index
              return (
                <button
                  key={choice}
                  aria-pressed={choice === year}
                  onClick={() => {
                    setYear(choice)
                    setFirst(undefined)
                    heading.current?.focus()
                  }}
                >
                  {pad(choice)}
                </button>
              )
            })
          : months.map(({ number, name }) => {
              const month = `${pad(year)}-${number}`
              return (
                <button
                  key={month}
                  aria-label={`${name} ${pad(year)}`}
                  aria-current={month === current ? 'date' : undefined}
                  aria-pressed={month === value}
                  onClick={() => select(month)}
                >
                  {name}
                </button>
              )
            })}
      </div>
    </Modal>
  )
}

export function PeriodPicker({ current, value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const preset = value !== undefined && isRange(value)
  const date =
    value && !preset
      ? `${months[Number(value.slice(5)) - 1].name} ${value.slice(0, 4)}`
      : undefined
  return (
    <div className={app.month} role="group" aria-label="Period">
      {!preset && (
        <IconButton
          label="Previous month"
          icon={ChevronLeft}
          disabled={!value || value === '0001-01'}
          onClick={() => value && onChange(monthOffset(value, -1))}
        />
      )}
      <button
        className={app.period}
        disabled={!value}
        title="Choose period"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {preset ? (
          <>
            <CalendarDays size={16} aria-hidden />
            <span key={value} aria-live="polite">
              {rangeLabels[value]}
            </span>
            <ChevronDown size={16} aria-hidden />
          </>
        ) : (
          <time dateTime={value} aria-live="polite">
            {date ? <span key={value}>{date}</span> : <Skeleton width="9ch" />}
          </time>
        )}
      </button>
      {!preset && (
        <IconButton
          label="Next month"
          icon={ChevronRight}
          disabled={!value || value === '9999-12'}
          onClick={() => value && onChange(monthOffset(value, 1))}
        />
      )}
      {open && value && current && (
        <Picker current={current} value={value} onChange={onChange} close={() => setOpen(false)} />
      )}
    </div>
  )
}

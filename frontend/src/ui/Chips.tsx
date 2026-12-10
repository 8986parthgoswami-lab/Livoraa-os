import { useId, useState, type ReactNode } from 'react'

export interface Chip {
  value: string
  label: ReactNode
  /** A second line, such as "Booked". */
  note?: string
  disabled?: boolean
}

/**
 * One-tap choices: a group of radio buttons drawn as large chips. Arrow keys move between them,
 * and screen readers announce them as a group, like any radio group.
 */
export function Chips({
  label,
  value,
  onChange,
  chips,
  required = false,
  hint,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  chips: Chip[]
  required?: boolean
  hint?: ReactNode
}) {
  const name = useId()
  const [problem, setProblem] = useState('')
  const note = problem || hint
  return (
    <fieldset
      className="chips-field"
      aria-describedby={note ? `${name}-note` : undefined}
      aria-invalid={problem ? true : undefined}
    >
      <legend>{label}</legend>
      <div className="chips">
        {chips.map((c) => (
          <label key={c.value} className={`chip ${c.disabled ? 'chip-off' : ''}`}>
            <input
              type="radio"
              name={name}
              value={c.value}
              checked={value === c.value}
              disabled={c.disabled}
              required={required}
              onInvalid={(e) => {
                e.preventDefault()
                setProblem('Choose one.')
                const first = e.currentTarget.form?.querySelector(
                  ':is(input, textarea, select):invalid',
                )
                if (first === e.currentTarget) {
                  e.currentTarget.focus()
                  e.currentTarget.scrollIntoView?.({ block: 'center' })
                }
              }}
              onChange={() => {
                setProblem('')
                onChange(c.value)
              }}
            />
            <span>
              {c.label}
              {c.note && <span className="chip-note">{c.note}</span>}
            </span>
          </label>
        ))}
      </div>
      {note && (
        <p id={`${name}-note`} className={problem ? 'field-error' : 'hint'}>
          {note}
        </p>
      )}
    </fieldset>
  )
}

import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, Search } from 'lucide-react'

const PATTERN = { numeric: '[0-9]+', decimal: '[0-9]+([.][0-9]{1,2})?' }
const FORMAT_HINT = {
  numeric: 'Use digits only, for example 2',
  decimal: 'Use digits only, for example 2500 or 2499.50',
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

function problemWith(el: Control, formatHint?: string): string {
  const v = el.validity
  if (v.valueMissing) return el instanceof HTMLSelectElement ? 'Choose one.' : 'This is required.'
  if (v.patternMismatch && formatHint) return `${formatHint}.`
  if (v.typeMismatch) {
    return el.type === 'url'
      ? 'Enter a full web address, starting with https://'
      : 'Enter a valid email address.'
  }
  if (v.tooShort && 'minLength' in el) return `Use at least ${el.minLength} characters.`
  return el.validationMessage
}

/**
 * Shows the browser's own validation result under the field instead of in a pop-up bubble.
 * Focus goes to the first field with a problem.
 */
function useValidation(formatHint?: string) {
  const [problem, setProblem] = useState('')
  return {
    problem,
    handlers: {
      onInvalid: (e: React.InvalidEvent<Control>) => {
        e.preventDefault()
        const el = e.currentTarget
        setProblem(problemWith(el, formatHint))
        if (el.form?.querySelector(':is(input, textarea, select):invalid') === el) el.focus()
      },
      onInput: () => setProblem(''),
    },
  }
}

function Shell({
  id,
  label,
  hint,
  problem,
  children,
}: {
  id: string
  label: ReactNode
  hint?: ReactNode
  problem: string
  children: ReactNode
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {problem ? (
        <p id={`${id}-note`} className="field-error">
          {problem}
        </p>
      ) : (
        hint && (
          <p id={`${id}-note`} className="hint">
            {hint}
          </p>
        )
      )}
    </div>
  )
}

export function TextField({
  label,
  value,
  onChange,
  type = 'text',
  long = false,
  inputMode,
  hint,
  ...rest
}: {
  label: ReactNode
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'tel' | 'email' | 'url' | 'time' | 'date' | 'password'
  long?: boolean
  required?: boolean
  maxLength?: number
  minLength?: number
  inputMode?: 'numeric' | 'decimal'
  placeholder?: string
  autoComplete?: string
  autoCapitalize?: string
  hint?: ReactNode
}) {
  const id = useId()
  const { problem, handlers } = useValidation(inputMode && FORMAT_HINT[inputMode])
  const common = {
    ...rest,
    ...handlers,
    id,
    value,
    'aria-invalid': problem ? true : undefined,
    'aria-describedby': problem || hint ? `${id}-note` : undefined,
  }
  return (
    <Shell id={id} label={label} hint={hint} problem={problem}>
      {long ? (
        <textarea {...common} rows={4} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          {...common}
          type={type}
          inputMode={inputMode}
          pattern={inputMode && PATTERN[inputMode]}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Shell>
  )
}

export type Option = readonly [value: string, label: string]

export function SelectField({
  label,
  value,
  onChange,
  options,
  required,
  hideLabel = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: readonly Option[]
  required?: boolean
  /** For filters, where the first option already says what it is. */
  hideLabel?: boolean
}) {
  const id = useId()
  const { problem, handlers } = useValidation()
  const select = (
    <span className="select">
      <select
        {...handlers}
        id={id}
        value={value}
        required={required}
        aria-label={hideLabel ? label : undefined}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-note` : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <ChevronDown size={16} aria-hidden="true" />
    </span>
  )
  if (hideLabel) return select
  return (
    <Shell id={id} label={label} problem={problem}>
      {select}
    </Shell>
  )
}

export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <span className="search">
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </span>
  )
}

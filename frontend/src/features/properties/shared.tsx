import { useState, type ReactNode } from 'react'

export function ErrorNote({ text }: { text: string | null | undefined }) {
  return text ? (
    <p role="alert" className="error">
      {text}
    </p>
  ) : null
}

const PATTERN = { numeric: '[0-9]+', decimal: '[0-9]+([.][0-9]{1,2})?' }
const HINT = {
  numeric: 'Use digits only, for example 2',
  decimal: 'Use digits only, for example 2500 or 2499.50',
}

export function TextField({
  label,
  value,
  onChange,
  type = 'text',
  long = false,
  required = false,
  maxLength,
  inputMode,
  placeholder,
}: {
  label: ReactNode
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'tel' | 'email' | 'url' | 'time'
  long?: boolean
  required?: boolean
  maxLength?: number
  inputMode?: 'numeric' | 'decimal'
  placeholder?: string
}) {
  const common = { value, required, maxLength, placeholder }
  return (
    <label className="field">
      {label}
      {long ? (
        <textarea {...common} rows={4} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          {...common}
          type={type}
          inputMode={inputMode}
          pattern={inputMode && PATTERN[inputMode]}
          title={inputMode && HINT[inputMode]}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  )
}

/** Needs two taps, so one slip cannot hide a property, unit or person. */
export function ConfirmButton({
  label,
  confirmLabel,
  disabled,
  onConfirm,
}: {
  label: string
  confirmLabel: string
  disabled: boolean
  onConfirm: () => void
}) {
  const [asked, setAsked] = useState(false)
  return (
    <button
      type="button"
      className="button-quiet"
      disabled={disabled}
      onBlur={() => setAsked(false)}
      onClick={() => {
        setAsked(!asked)
        if (asked) onConfirm()
      }}
    >
      {asked ? confirmLabel : label}
    </button>
  )
}

/** A read-only detail line; hidden when there is nothing to show. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === '') return null
  return (
    <div>
      <dt className="muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

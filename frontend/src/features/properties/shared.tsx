import type { ReactNode } from 'react'

export function ErrorNote({ text }: { text: string | null | undefined }) {
  return text ? (
    <p role="alert" className="error">
      {text}
    </p>
  ) : null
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
  type?: 'text' | 'tel' | 'url' | 'time'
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
          pattern={inputMode === 'numeric' ? '[0-9]+' : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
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

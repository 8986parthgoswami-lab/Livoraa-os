import { useId } from 'react'
import { Minus, Plus } from 'lucide-react'

/** A number changed with large − and + buttons, for counts such as nights. */
export function Stepper({
  label,
  value,
  onChange,
  min,
  max,
  unit,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  /** Shown after the number, for example "nights". */
  unit: (value: number) => string
}) {
  const id = useId()
  return (
    <div className="stepper" role="group" aria-labelledby={id}>
      <span id={id} className="stepper-label">
        {label}
      </span>
      <div className="stepper-row">
        <button
          type="button"
          className="icon-btn stepper-btn"
          aria-label={`Fewer ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
        >
          <Minus size={20} aria-hidden="true" />
        </button>
        <output className="stepper-value" aria-live="polite">
          {value} {unit(value)}
        </output>
        <button
          type="button"
          className="icon-btn stepper-btn"
          aria-label={`More ${label.toLowerCase()}`}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          <Plus size={20} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

import { useLayoutEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import { Button, IconButton } from './Button'

/**
 * A modal built on the browser's <dialog>, which traps focus, returns it on close and blocks the
 * page behind. Mount it to open it. A click outside does not close it, so typing is never lost.
 */
export function Dialog({
  title,
  subtitle,
  onClose,
  children,
  variant = 'dialog',
  locked = false,
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  /** `editor` is for long forms: only its `.editor-scroll` part scrolls, and it fills a phone. */
  variant?: 'dialog' | 'drawer' | 'alert' | 'editor'
  /** Cannot be dismissed with Escape or the close button. */
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  // Layout effect: the dialog must close while still on the page, or focus is not returned.
  useLayoutEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`dialog dialog-${variant}`}
      aria-labelledby={id}
      onCancel={(e) => {
        // A cancel from something inside, such as a closed file picker, bubbles up to here.
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        if (!locked) onClose()
      }}
      onKeyDown={(e) => {
        if (locked && e.key === 'Escape') e.preventDefault()
      }}
      onClick={
        variant === 'drawer'
          ? (e) => {
              if (e.target === e.currentTarget) onClose()
            }
          : undefined
      }
    >
      <div className="dialog-body">
        <header className="dialog-head">
          <div>
            <h2 id={id}>{title}</h2>
            {subtitle && <p className="hint">{subtitle}</p>}
          </div>
          {!locked && variant !== 'alert' && (
            <IconButton label="Close" icon={X} onClick={onClose} />
          )}
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** A button that asks first, so one slip cannot hide a property, unit or person. */
export function ConfirmButton({
  label,
  title,
  body,
  confirmLabel,
  icon,
  danger = false,
  disabled = false,
  onConfirm,
}: {
  label: string
  title: string
  body: string
  confirmLabel: string
  icon?: LucideIcon
  danger?: boolean
  disabled?: boolean
  onConfirm: () => void
}) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button
        icon={icon}
        className={danger ? 'btn-danger-text' : ''}
        disabled={disabled}
        onClick={() => setAsking(true)}
      >
        {label}
      </Button>
      {asking && (
        <Dialog title={title} variant="alert" onClose={() => setAsking(false)}>
          <p className="secondary">{body}</p>
          <div className="dialog-foot">
            <Button onClick={() => setAsking(false)}>Keep as it is</Button>
            <Button
              variant={danger ? 'danger' : 'primary'}
              onClick={() => {
                setAsking(false)
                onConfirm()
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}

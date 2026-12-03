import { useEffect, useRef, useState, type ReactNode } from 'react'

/** A small drop-down. Closes on Escape, an outside click, or a choice inside it. Arrow keys move. */
export function Menu({
  label,
  trigger,
  children,
  className = '',
}: {
  label: string
  trigger: ReactNode
  children: ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Close only this, not a dialog around it.
      e.preventDefault()
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div
      className={`menu ${className}`}
      ref={root}
      onKeyDown={(e) => {
        if (!open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
        e.preventDefault()
        const items = [...e.currentTarget.querySelectorAll<HTMLElement>('.menu-item')]
        const step = e.key === 'ArrowDown' ? 1 : -1
        const at = items.indexOf(document.activeElement as HTMLElement)
        const next = at < 0 && step < 0 ? -1 : at + step
        items.at(next % items.length)?.focus()
      }}
    >
      <button
        ref={button}
        type="button"
        className="menu-trigger"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {trigger}
      </button>
      {open && (
        <div
          className="menu-panel"
          onClick={(e) => {
            if (!(e.target as Element).closest('.menu-item')) return
            setOpen(false)
            button.current?.focus()
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

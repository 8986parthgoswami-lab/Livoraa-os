import { useCallback, useRef, useState, type ReactNode } from 'react'
import { CircleCheck } from 'lucide-react'
import { ToastContext } from './toast'

const SHOWN_MS = 4000

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([])
  const next = useRef(0)
  const show = useCallback((text: string) => {
    const id = next.current++
    setToasts((t) => [...t.slice(-2), { id, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), SHOWN_MS)
  }, [])
  return (
    <ToastContext value={show}>
      {children}
      <div className="toasts" role="status">
        {toasts.map((t) => (
          <p key={t.id} className="toast">
            <CircleCheck size={16} aria-hidden="true" />
            {t.text}
          </p>
        ))}
      </div>
    </ToastContext>
  )
}

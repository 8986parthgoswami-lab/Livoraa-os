import { useId, type ReactNode } from 'react'
import { ChevronRight, CircleAlert, type LucideIcon } from 'lucide-react'

export function PageHeader({
  title,
  subtitle,
  badge,
  children,
}: {
  title: string
  subtitle?: ReactNode
  badge?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="page-head">
      <div className="page-title">
        <div className="title-row">
          <h1>{title}</h1>
          {badge}
        </div>
        {subtitle && <p className="secondary">{subtitle}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  )
}

export function Card({
  title,
  subtitle,
  action,
  className = '',
  flush = false,
  children,
}: {
  title?: string
  subtitle?: ReactNode
  action?: ReactNode
  className?: string
  /** Content, such as a table, runs to the card's edges. */
  flush?: boolean
  children: ReactNode
}) {
  const id = useId()
  return (
    <section
      className={`card ${flush ? 'card-flush' : ''} ${className}`}
      aria-labelledby={title ? id : undefined}
    >
      {title && (
        <header className="card-head">
          <div>
            <h2 id={id}>{title}</h2>
            {subtitle && <p className="hint">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  compact = false,
}: {
  icon: LucideIcon
  title: string
  children?: ReactNode
  action?: ReactNode
  compact?: boolean
}) {
  return (
    <div className={`empty ${compact ? 'empty-compact' : ''}`}>
      <span className="empty-icon">
        <Icon size={compact ? 18 : 22} aria-hidden="true" />
      </span>
      <p className="empty-title">{title}</p>
      {children && <p className="secondary">{children}</p>}
      {action}
    </div>
  )
}

export function Skeleton({ rows = 3, label = 'Loading…' }: { rows?: number; label?: string }) {
  return (
    <div className="skeletons" role="status">
      <span className="visually-hidden">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skeleton" />
      ))}
    </div>
  )
}

export function ErrorNote({ text }: { text: string | null | undefined }) {
  return text ? (
    <p role="alert" className="note note-error">
      <CircleAlert size={16} aria-hidden="true" />
      <span>{text}</span>
    </p>
  ) : null
}

export interface Crumb {
  label: string
  href?: string
}

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="crumbs">
      <ol>
        {items.map((c, i) => (
          <li key={`${c.label}-${i}`}>
            {i > 0 && <ChevronRight size={14} aria-hidden="true" />}
            {c.href && i < items.length - 1 ? (
              <a href={c.href}>{c.label}</a>
            ) : (
              <span aria-current={i === items.length - 1 ? 'page' : undefined}>{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

/** A read-only detail line; hidden when there is nothing to show. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === '') return null
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

export type Tone = 'success' | 'info' | 'warning' | 'danger' | 'neutral'

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0] ?? '')
    .join('')
    .toUpperCase()
  return (
    <span className={`avatar avatar-${size}`} aria-hidden="true">
      {initials}
    </span>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Building2,
  Check,
  ChevronsUpDown,
  LogOut,
  Menu as MenuIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
} from 'lucide-react'
import { ROLE_LABEL } from '../lib/client'
import { propertyHref } from '../lib/router'
import { Brand } from '../ui/Brand'
import { IconButton } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Avatar, Breadcrumbs, ErrorNote, type Crumb } from '../ui/Layout'
import { Menu } from '../ui/Menu'
import type { NavItem, Section } from './nav'
import { useWorkspace } from './workspace'

const COLLAPSED = 'livoraa:sidebar-collapsed'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED) === '1'
  } catch {
    return false
  }
}

function saveCollapsed(value: boolean) {
  try {
    localStorage.setItem(COLLAPSED, value ? '1' : '0')
  } catch {
    // Storage can be blocked; the choice then lasts until the page is closed.
  }
}

interface NavProps {
  items: NavItem[]
  section: Section
}

function Context({ propertyId, onPick }: { propertyId?: string; onPick?: () => void }) {
  const { me, properties } = useWorkspace()
  const list = properties ?? []
  const current = list.find((p) => p.id === propertyId)
  const shown = current?.name ?? 'All properties'
  return (
    <div className="context">
      <p className="hint">{me.business_name}</p>
      {list.length > 1 && (
        <Menu
          className="switcher"
          label={`Switch property: ${shown}`}
          trigger={
            <>
              <Building2 size={16} aria-hidden="true" />
              <span className="ellipsis">{shown}</span>
              <ChevronsUpDown size={16} aria-hidden="true" />
            </>
          }
        >
          <Choice href="#/properties" current={!current} onPick={onPick} title="All properties" />
          <span className="menu-line" />
          {list.map((p) => (
            <Choice
              key={p.id}
              href={propertyHref(p.id)}
              current={p === current}
              onPick={onPick}
              title={p.name}
              note={p.is_active ? undefined : 'Inactive'}
            />
          ))}
        </Menu>
      )}
    </div>
  )
}

function Choice({
  href,
  current,
  title,
  note,
  onPick,
}: {
  href: string
  current: boolean
  title: string
  note?: string
  onPick?: () => void
}) {
  return (
    <a className="menu-item" href={href} aria-current={current || undefined} onClick={onPick}>
      <span>
        {title}
        {note && <span className="hint block">{note}</span>}
      </span>
      {current && <Check size={16} aria-hidden="true" />}
    </a>
  )
}

function Nav({ items, section, collapsed = false }: NavProps & { collapsed?: boolean }) {
  const show = ({ id, label, icon: Icon }: NavItem) => (
    <a
      key={id}
      href={`#/${id}`}
      className="nav-item"
      data-tip={label}
      aria-label={collapsed ? label : undefined}
      aria-current={section === id ? 'page' : undefined}
    >
      <Icon size={18} strokeWidth={section === id ? 2.25 : 1.75} aria-hidden="true" />
      {!collapsed && label}
    </a>
  )
  return (
    <nav className="nav" aria-label="Main">
      {items.filter((i) => !i.low).map(show)}
      <span className="nav-gap" />
      {items.filter((i) => i.low).map(show)}
    </nav>
  )
}

function UserBlock({ collapsed = false }: { collapsed?: boolean }) {
  const { me } = useWorkspace()
  return (
    <div className="sidebar-user">
      <Avatar name={me.full_name} />
      {!collapsed && (
        <span>
          <span className="ellipsis">{me.full_name}</span>
          <span className="hint">{ROLE_LABEL[me.role]}</span>
        </span>
      )}
    </div>
  )
}

export function Shell({
  items,
  section,
  propertyId,
  crumbs,
  path,
  signOut,
  children,
}: NavProps & {
  propertyId?: string
  crumbs: Crumb[]
  /** Changes whenever a different screen is shown. */
  path: string
  signOut: { busy: boolean; error: string | null; run: () => void }
  children: ReactNode
}) {
  const { me } = useWorkspace()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  // The drawer belongs to the screen it was opened on, so choosing a link closes it.
  const [drawerPath, setDrawerPath] = useState<string | null>(null)
  const main = useRef<HTMLElement>(null)
  const shownPath = useRef(path)
  const title = crumbs.at(-1)?.label ?? ''
  const nav = { items, section }

  useEffect(() => {
    document.title = `${title} · LIVORAA OS`
  }, [title])

  // A new screen starts at the top, and keyboard and screen-reader users land in it.
  useEffect(() => {
    if (shownPath.current === path) return
    shownPath.current = path
    document.documentElement.scrollTop = 0
    main.current?.focus({ preventScroll: true })
  }, [path])

  return (
    <div className={`app ${collapsed ? 'app-collapsed' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar-head">
          <Brand symbolOnly={collapsed} />
          <IconButton
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            icon={collapsed ? PanelLeftOpen : PanelLeftClose}
            onClick={() => {
              saveCollapsed(!collapsed)
              setCollapsed(!collapsed)
            }}
          />
        </div>
        {!collapsed && <Context propertyId={propertyId} />}
        <Nav {...nav} collapsed={collapsed} />
        <UserBlock collapsed={collapsed} />
      </aside>
      {drawerPath === path && (
        <Dialog title="Menu" variant="drawer" onClose={() => setDrawerPath(null)}>
          <Context propertyId={propertyId} onPick={() => setDrawerPath(null)} />
          <div
            className="drawer-nav"
            onClick={(e) => {
              // Also close when the link points at the screen already open.
              if ((e.target as Element).closest('a')) setDrawerPath(null)
            }}
          >
            <Nav {...nav} />
          </div>
          <UserBlock />
        </Dialog>
      )}
      <div className="column">
        <header className="topbar">
          <IconButton
            label="Open menu"
            icon={MenuIcon}
            className="only-mobile"
            onClick={() => setDrawerPath(path)}
          />
          <Breadcrumbs items={crumbs} />
          <Menu label="Profile menu" trigger={<Avatar name={me.full_name} />}>
            <div className="menu-info">
              <strong className="block">{me.full_name}</strong>
              <span className="hint">
                {ROLE_LABEL[me.role]} · {me.business_name}
              </span>
            </div>
            <a className="menu-item" href="#/settings">
              <Settings size={16} aria-hidden="true" />
              Settings
            </a>
            <button
              type="button"
              className="menu-item"
              disabled={signOut.busy}
              onClick={signOut.run}
            >
              <LogOut size={16} aria-hidden="true" />
              Sign out
            </button>
          </Menu>
        </header>
        <main className="main" ref={main} tabIndex={-1}>
          <ErrorNote text={signOut.error} />
          {children}
        </main>
      </div>
    </div>
  )
}

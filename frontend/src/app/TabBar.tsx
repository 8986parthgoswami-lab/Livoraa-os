import { Ellipsis, Plus } from 'lucide-react'
import { useQuick } from '../features/quick/context'
import type { NavItem, Section } from './nav'

// PRD 3.1: Home, Calendar, Bookings, Tasks, More. Tasks joins when Milestone 6 builds it.
const TABS: Section[] = ['overview', 'calendar', 'bookings']
const SHORT: Partial<Record<Section, string>> = { overview: 'Home' }

/** Phones and small tablets: fixed bottom navigation, with Quick Actions in the middle. */
export function TabBar({
  items,
  section,
  onMore,
}: {
  items: NavItem[]
  section: Section
  onMore: () => void
}) {
  const { actions, open } = useQuick()
  const tabs = TABS.map((id) => items.find((i) => i.id === id)).filter((i) => i !== undefined)
  const tab = ({ id, label, icon: Icon }: NavItem) => (
    <a key={id} href={`#/${id}`} className="tab" aria-current={section === id ? 'page' : undefined}>
      <Icon size={22} strokeWidth={section === id ? 2.25 : 1.75} aria-hidden="true" />
      <span>{SHORT[id] ?? label}</span>
    </a>
  )
  const middle = Math.min(2, tabs.length)
  return (
    <nav className="tabbar" aria-label="Tabs">
      {tabs.slice(0, middle).map(tab)}
      {actions.length > 0 && (
        <button
          type="button"
          className="tab tab-add"
          aria-label="Quick actions"
          onClick={() => open('menu')}
        >
          <span className="tab-add-circle">
            <Plus size={26} strokeWidth={2.25} aria-hidden="true" />
          </span>
        </button>
      )}
      {tabs.slice(middle).map(tab)}
      <button
        type="button"
        className="tab"
        data-current={tabs.some((t) => t.id === section) ? undefined : ''}
        onClick={onMore}
      >
        <Ellipsis size={22} aria-hidden="true" />
        <span>More</span>
      </button>
    </nav>
  )
}

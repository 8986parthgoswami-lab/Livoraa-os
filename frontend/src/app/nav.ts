import {
  Activity,
  Building2,
  CalendarCheck,
  CalendarDays,
  DoorOpen,
  LayoutGrid,
  Settings,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

export type Section =
  | 'overview'
  | 'calendar'
  | 'bookings'
  | 'money'
  | 'properties'
  | 'units'
  | 'team'
  | 'activity'
  | 'settings'

export interface NavItem {
  id: Section
  label: string
  icon: LucideIcon
  needs?: string
  /** Sits at the bottom of the sidebar. */
  low?: boolean
}

// Only screens that exist. Guests, Tasks, Reports and QR Portal are added here by the milestones
// that build them.
export const NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid, needs: 'property.view' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, needs: 'booking.view' },
  { id: 'bookings', label: 'Bookings', icon: CalendarCheck, needs: 'booking.view' },
  { id: 'money', label: 'Money', icon: Wallet, needs: 'money.view' },
  { id: 'properties', label: 'Properties', icon: Building2, needs: 'property.view' },
  { id: 'units', label: 'Units', icon: DoorOpen, needs: 'property.view' },
  { id: 'team', label: 'Team', icon: Users, needs: 'team.manage', low: true },
  { id: 'activity', label: 'Activity', icon: Activity, needs: 'audit.view', low: true },
  { id: 'settings', label: 'Settings', icon: Settings, low: true },
]

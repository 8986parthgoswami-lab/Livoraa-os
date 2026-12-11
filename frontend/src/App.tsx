import { useCallback, useEffect, useRef, useState } from 'react'
import { NAV, type Section } from './app/nav'
import { Shell } from './app/Shell'
import { WorkspaceContext, type Workspace } from './app/workspace'
import { Activity } from './features/activity/Activity'
import { ChangePassword } from './features/auth/ChangePassword'
import { Settings } from './features/auth/Settings'
import { SignIn } from './features/auth/SignIn'
import { BookingDetail } from './features/bookings/BookingDetail'
import { Bookings } from './features/bookings/Bookings'
import { Money } from './features/money/Money'
import { Calendar } from './features/bookings/Calendar'
import { Overview } from './features/overview/Overview'
import { QuickHost } from './features/quick/QuickActions'
import { Properties } from './features/properties/Properties'
import { PropertyDetail } from './features/properties/PropertyDetail'
import { Units } from './features/properties/Units'
import { SystemStatus } from './features/system-status/SystemStatus'
import { Team } from './features/team/Team'
import {
  api,
  ApiError,
  errorText,
  SIGNED_OUT,
  type City,
  type Me,
  type Property,
} from './lib/client'
import { useAction, useLoad } from './lib/hooks'
import { propertyHref, useRoute } from './lib/router'
import { Brand } from './ui/Brand'
import { Button } from './ui/Button'
import { Card, EmptyState, ErrorNote, Skeleton, type Crumb } from './ui/Layout'
import { ToastProvider } from './ui/ToastProvider'
import { LogOut, SearchX } from 'lucide-react'

type AuthState =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'error'; message: string }
  | { kind: 'signed-in'; me: Me }

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ kind: 'loading' })

  const refresh = useCallback(
    () =>
      api<Me>('GET', '/auth/me').then(
        (me) => setAuth({ kind: 'signed-in', me }),
        (e: unknown) =>
          setAuth(
            e instanceof ApiError && e.status === 401
              ? { kind: 'signed-out' }
              : { kind: 'error', message: errorText(e) },
          ),
      ),
    [],
  )

  useEffect(() => {
    void refresh()
    const onSignedOut = () => setAuth({ kind: 'signed-out' })
    window.addEventListener(SIGNED_OUT, onSignedOut)
    return () => window.removeEventListener(SIGNED_OUT, onSignedOut)
  }, [refresh])

  if (auth.kind === 'loading') {
    return (
      <main className="solo">
        <Skeleton />
      </main>
    )
  }
  if (auth.kind === 'error') {
    return (
      <main className="solo">
        <div className="solo-head">
          <Brand size={40} />
        </div>
        <ErrorNote text={auth.message} />
        <Button variant="primary" onClick={() => void refresh()}>
          Try again
        </Button>
        {import.meta.env.DEV && <SystemStatus />}
      </main>
    )
  }
  if (auth.kind === 'signed-out') {
    return <SignIn onSignedIn={(me) => setAuth({ kind: 'signed-in', me })} />
  }
  return (
    <ToastProvider key={auth.me.id}>
      <SignedIn
        me={auth.me}
        onSignedOut={() => {
          // The next person must not land on the last person's screen.
          window.history.replaceState(null, '', window.location.pathname)
          setAuth({ kind: 'signed-out' })
        }}
        onChanged={() => void refresh()}
      />
    </ToastProvider>
  )
}

function SignedIn({
  me,
  onSignedOut,
  onChanged,
}: {
  me: Me
  onSignedOut: () => void
  onChanged: () => void
}) {
  const action = useAction()
  const signOut = {
    busy: action.busy,
    error: action.error,
    run: () =>
      void action.run(async () => {
        try {
          await api('POST', '/auth/logout')
        } catch (e) {
          // Already signed out on the server is fine.
          if (!(e instanceof ApiError && e.status === 401)) throw e
        }
        onSignedOut()
      }),
  }

  // PRD 3.5: housekeeping gets one simple screen. Tasks themselves arrive in Milestone 6.
  if (me.must_change_password || me.role === 'housekeeping') {
    return (
      <div className="solo">
        <header className="solo-head">
          <Brand size={36} />
          <p className="secondary">
            {me.full_name} · {me.business_name}
          </p>
        </header>
        <main className="stack" tabIndex={-1}>
          {me.must_change_password ? (
            <ChangePassword role={me.role} forced onChanged={onChanged} />
          ) : (
            <Card>
              <h1>You are signed in</h1>
              <p lang="hi">आप साइन इन हैं।</p>
              <p className="secondary">Cleaning tasks are not available yet.</p>
              <p className="secondary" lang="hi">
                सफ़ाई के काम अभी उपलब्ध नहीं हैं।
              </p>
            </Card>
          )}
          <ErrorNote text={signOut.error} />
          <Button icon={LogOut} busy={signOut.busy} onClick={signOut.run}>
            Sign out
          </Button>
        </main>
      </div>
    )
  }
  return <Workplace me={me} signOut={signOut} />
}

function Workplace({
  me,
  signOut,
}: {
  me: Me
  signOut: { busy: boolean; error: string | null; run: () => void }
}) {
  const { parts, query } = useRoute()
  const path = parts.join('/')
  const properties = useLoad<Property[]>('/properties')
  const cities = useLoad<City[]>('/cities')

  // Opening another screen fetches the list again, so it does not go stale.
  const reloadProperties = properties.reload
  const reloadCities = cities.reload
  const lastPath = useRef(path)
  useEffect(() => {
    if (lastPath.current === path) return
    lastPath.current = path
    reloadProperties()
    reloadCities()
  }, [path, reloadProperties, reloadCities])

  const can = (capability: string) => me.capabilities.includes(capability)
  const items = NAV.filter((i) => !i.needs || can(i.needs))
  // An unknown or forbidden address shows the first screen this role may see.
  const current = items.find((i) => i.id === parts[0]) ?? items[0]
  const section: Section = current.id

  const propertyId = section === 'properties' ? parts[1] : undefined
  const property = properties.data?.find((p) => p.id === propertyId)
  const unitId = property && parts[2] === 'units' ? parts[3] : undefined
  const [unitName, setUnitName] = useState('')

  const crumbs: Crumb[] = [{ label: current.label, href: `#/${section}` }]
  if (property) crumbs.push({ label: property.name, href: propertyHref(property.id) })
  const bookingId = section === 'bookings' ? parts[1] : undefined
  if (bookingId) crumbs.push({ label: 'Booking' })
  if (unitId) crumbs.push({ label: unitName || 'Unit' })

  const workspace: Workspace = {
    me,
    can,
    properties: properties.data,
    cities: cities.data,
    error: properties.error ?? cities.error,
    reloadProperties,
    reloadCities,
  }

  return (
    <WorkspaceContext value={workspace}>
      <QuickHost>
        <Shell
          items={items}
          section={section}
          propertyId={propertyId}
          crumbs={crumbs}
          path={path}
          signOut={signOut}
        >
          {section === 'overview' && <Overview />}
          {section === 'calendar' && <Calendar />}
          {section === 'money' && <Money />}
          {section === 'bookings' && !bookingId && <Bookings />}
          {bookingId && <BookingDetail key={bookingId} id={bookingId} />}
          {section === 'properties' && !propertyId && <Properties />}
          {section === 'properties' && propertyId && property && (
            <PropertyDetail
              key={property.id}
              property={property}
              unitId={unitId}
              onUnitName={setUnitName}
            />
          )}
          {section === 'properties' && propertyId && !property && (
            <Card>
              {workspace.error ? (
                <ErrorNote text={workspace.error} />
              ) : properties.data ? (
                <NotFound what="property" href="#/properties" back="All properties" />
              ) : (
                <Skeleton />
              )}
            </Card>
          )}
          {section === 'units' && (
            <Units key={query.toString()} status={query.get('status') ?? ''} />
          )}
          {section === 'team' && <Team />}
          {section === 'activity' && <Activity />}
          {section === 'settings' && <Settings signOut={signOut} />}
        </Shell>
      </QuickHost>
    </WorkspaceContext>
  )
}

function NotFound({ what, href, back }: { what: string; href: string; back: string }) {
  return (
    <EmptyState
      icon={SearchX}
      title={`This ${what} is not available`}
      action={
        <a className="btn btn-secondary" href={href}>
          {back}
        </a>
      }
    >
      It may have been deactivated, or you may not have access to it.
    </EmptyState>
  )
}

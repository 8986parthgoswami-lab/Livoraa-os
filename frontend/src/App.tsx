import { useCallback, useEffect, useState } from 'react'
import { Activity } from './features/activity/Activity'
import { ChangePassword } from './features/auth/ChangePassword'
import { SignIn } from './features/auth/SignIn'
import { Properties } from './features/properties/Properties'
import { SystemStatus } from './features/system-status/SystemStatus'
import { Team } from './features/team/Team'
import { api, ApiError, errorText, SIGNED_OUT, type Me } from './lib/client'
import { useAction } from './lib/hooks'

type Screen = 'properties' | 'team' | 'activity' | 'account'

// Hiding a tab is only convenience; the API enforces every permission itself.
const TABS: { id: Screen; label: string; needs?: string }[] = [
  { id: 'properties', label: 'Properties', needs: 'property.view' },
  { id: 'team', label: 'Team', needs: 'team.manage' },
  { id: 'activity', label: 'Activity', needs: 'audit.view' },
  { id: 'account', label: 'Account' },
]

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
      <main className="shell shell-narrow">
        <p className="muted">Loading…</p>
      </main>
    )
  }
  if (auth.kind === 'error') {
    return (
      <main className="shell shell-narrow">
        <p role="alert" className="error">
          {auth.message}
        </p>
        <button type="button" className="button" onClick={() => void refresh()}>
          Try again
        </button>
        {import.meta.env.DEV && <SystemStatus />}
      </main>
    )
  }
  if (auth.kind === 'signed-out') {
    return <SignIn onSignedIn={(me) => setAuth({ kind: 'signed-in', me })} />
  }
  return (
    <SignedIn
      key={auth.me.id}
      me={auth.me}
      onSignedOut={() => setAuth({ kind: 'signed-out' })}
      onChanged={() => void refresh()}
    />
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
  const tabs = TABS.filter((t) => !t.needs || me.capabilities.includes(t.needs))
  const [screen, setScreen] = useState<Screen>(tabs[0].id)
  const signOut = useAction()

  const signOutButton = (
    <>
      <button
        type="button"
        className="button-quiet"
        disabled={signOut.busy}
        onClick={() =>
          void signOut.run(async () => {
            try {
              await api('POST', '/auth/logout')
            } catch (e) {
              // Already signed out on the server is fine.
              if (!(e instanceof ApiError && e.status === 401)) throw e
            }
            onSignedOut()
          })
        }
      >
        Sign out
      </button>
      {signOut.error && (
        <p role="alert" className="error">
          {signOut.error}
        </p>
      )}
    </>
  )

  const header = (
    <header className="topbar">
      <p className="eyebrow">{me.business_name}</p>
      <p className="muted">{me.full_name}</p>
    </header>
  )

  if (me.must_change_password) {
    return (
      <div className="shell shell-narrow">
        {header}
        <main className="stack">
          <ChangePassword role={me.role} forced onChanged={onChanged} />
          {signOutButton}
        </main>
      </div>
    )
  }

  // PRD 3.5: housekeeping gets one simple screen. Tasks themselves arrive in Milestone 6.
  if (me.role === 'housekeeping') {
    return (
      <div className="shell shell-narrow">
        {header}
        <main className="stack">
          <section className="card">
            <h1>You are signed in</h1>
            <p lang="hi">आप साइन इन हैं।</p>
            <p className="muted">Cleaning tasks are not available yet.</p>
            <p className="muted" lang="hi">
              सफ़ाई के काम अभी उपलब्ध नहीं हैं।
            </p>
          </section>
          {signOutButton}
        </main>
      </div>
    )
  }

  return (
    <div className="shell with-tabs">
      {header}
      <main className="stack">
        {screen === 'properties' && <Properties me={me} />}
        {screen === 'team' && <Team me={me} />}
        {screen === 'activity' && <Activity />}
        {screen === 'account' && (
          <>
            <ChangePassword role={me.role} />
            {signOutButton}
          </>
        )}
      </main>
      <nav className="tabs" aria-label="Main">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className="tab"
            aria-current={screen === t.id ? 'page' : undefined}
            onClick={() => setScreen(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}

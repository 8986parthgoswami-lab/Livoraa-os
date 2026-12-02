import { useState } from 'react'
import { api, type Me } from '../../lib/client'
import { useAction } from '../../lib/hooks'

export function SignIn({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()

  return (
    <div className="shell shell-narrow">
      <header className="masthead">
        <h1>LIVORAA OS</h1>
        <p className="tagline">One Platform. Every Property. Complete Control.</p>
      </header>
      <main>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () =>
              onSignedIn(await api<Me>('POST', '/auth/login', { identifier, password })),
            )
          }}
        >
          <h2>Sign in</h2>
          <label className="field">
            Email or phone number
            <input
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              required
            />
          </label>
          <label className="field">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="button" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </main>
    </div>
  )
}

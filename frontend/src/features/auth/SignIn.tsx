import { useState } from 'react'
import { api, type Me } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { Brand } from '../../ui/Brand'
import { Button } from '../../ui/Button'
import { TextField } from '../../ui/Field'
import { ErrorNote } from '../../ui/Layout'

export function SignIn({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()

  return (
    <div className="solo">
      <header className="solo-head">
        <Brand size={52} symbolOnly />
        <h1>LIVORAA OS</h1>
        <p className="secondary">One Platform. Every Property. Complete Control.</p>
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
          <TextField
            label="Email or phone number"
            value={identifier}
            onChange={setIdentifier}
            autoComplete="username"
            autoCapitalize="none"
            required
          />
          <TextField
            label="Password"
            type="password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            required
          />
          <ErrorNote text={error} />
          <Button type="submit" variant="primary" className="btn-full" busy={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </main>
    </div>
  )
}

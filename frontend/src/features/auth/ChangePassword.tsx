import { useState } from 'react'
import { api, type Role } from '../../lib/client'
import { useAction } from '../../lib/hooks'

export function ChangePassword({
  role,
  forced = false,
  onChanged,
}: {
  role: Role
  forced?: boolean
  onChanged?: () => void
}) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [done, setDone] = useState(false)
  const { busy, error, run } = useAction()
  const minimum = role === 'owner' || role === 'manager' ? 12 : 8
  const mismatch = repeat !== '' && next !== repeat

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        if (next !== repeat) return
        setDone(false)
        void run(async () => {
          await api('POST', '/auth/change-password', {
            current_password: current,
            new_password: next,
          })
          setCurrent('')
          setNext('')
          setRepeat('')
          setDone(true)
          onChanged?.()
        })
      }}
    >
      <h2>{forced ? 'Choose your own password' : 'Change password'}</h2>
      {forced && <p className="muted">You signed in with a temporary password.</p>}
      <label className="field">
        {forced ? 'Temporary password' : 'Current password'}
        <input
          type="password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoComplete="current-password"
          required
        />
      </label>
      <label className="field">
        New password (at least {minimum} characters)
        <input
          type="password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          autoComplete="new-password"
          minLength={minimum}
          required
        />
      </label>
      <label className="field">
        Repeat new password
        <input
          type="password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          autoComplete="new-password"
          required
        />
      </label>
      {(mismatch || error) && (
        <p role="alert" className="error">
          {mismatch ? 'The new passwords do not match.' : error}
        </p>
      )}
      {done && !error && (
        <p role="status" className="success">
          Password changed. Other devices have been signed out.
        </p>
      )}
      <button className="button" disabled={busy || mismatch}>
        Save password
      </button>
    </form>
  )
}

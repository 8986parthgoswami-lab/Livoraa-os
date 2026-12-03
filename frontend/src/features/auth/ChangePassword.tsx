import { useState } from 'react'
import { api, type Role } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { TextField } from '../../ui/Field'
import { ErrorNote } from '../../ui/Layout'
import { useToast } from '../../ui/toast'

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
  const { busy, error, run } = useAction()
  const toast = useToast()
  const minimum = role === 'owner' || role === 'manager' ? 12 : 8
  const mismatch = repeat !== '' && next !== repeat

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        if (next !== repeat) return
        void run(async () => {
          await api('POST', '/auth/change-password', {
            current_password: current,
            new_password: next,
          })
          setCurrent('')
          setNext('')
          setRepeat('')
          toast('Password changed. Other devices have been signed out.')
          onChanged?.()
        })
      }}
    >
      <div>
        <h2>{forced ? 'Choose your own password' : 'Change password'}</h2>
        <p className="hint">
          {forced
            ? 'You signed in with a temporary password.'
            : 'Your other devices will be signed out.'}
        </p>
      </div>
      <TextField
        label={forced ? 'Temporary password' : 'Current password'}
        type="password"
        value={current}
        onChange={setCurrent}
        autoComplete="current-password"
        required
      />
      <TextField
        label="New password"
        hint={`At least ${minimum} characters`}
        type="password"
        value={next}
        onChange={setNext}
        autoComplete="new-password"
        minLength={minimum}
        required
      />
      <TextField
        label="Repeat new password"
        type="password"
        value={repeat}
        onChange={setRepeat}
        autoComplete="new-password"
        required
      />
      <ErrorNote text={mismatch ? 'The new passwords do not match.' : error} />
      <div className="actions">
        <Button type="submit" variant="primary" busy={busy} disabled={mismatch}>
          Save password
        </Button>
      </div>
    </form>
  )
}

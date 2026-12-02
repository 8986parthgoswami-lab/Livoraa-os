import { useState } from 'react'
import {
  ROLE_LABEL,
  api,
  type Me,
  type Member,
  type MemberCreated,
  type Property,
  type Role,
} from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { changedFields } from '../properties/format'
import { ConfirmButton, TextField } from '../properties/shared'

interface Secret {
  name: string
  password: string
}

export function Team({ me }: { me: Me }) {
  const team = useLoad<Member[]>('/team')
  const properties = useLoad<Property[]>('/properties')
  const [secret, setSecret] = useState<Secret | null>(null)
  const onSecret = (r: MemberCreated) =>
    setSecret({ name: r.member.full_name, password: r.temporary_password })

  return (
    <>
      {secret && (
        <section className="card card-notice" role="status">
          <h2>Temporary password for {secret.name}</h2>
          <p className="secret">{secret.password}</p>
          <p>Share it privately. It is shown only once, and they must replace it at sign-in.</p>
          <button type="button" className="button" onClick={() => setSecret(null)}>
            I have noted it
          </button>
        </section>
      )}
      <section className="card" aria-labelledby="team-heading">
        <h2 id="team-heading">Team</h2>
        {(team.error ?? properties.error) && (
          <p role="alert" className="error">
            {team.error ?? properties.error}
          </p>
        )}
        {!team.data && !team.error && <p className="muted">Loading…</p>}
        <ul className="list">
          {team.data?.map((m) => (
            <MemberRow
              key={m.id}
              member={m}
              isSelf={m.id === me.id}
              properties={properties.data ?? []}
              onSaved={team.reload}
              onSecret={onSecret}
            />
          ))}
        </ul>
      </section>
      {properties.data && (
        <AddMember
          properties={properties.data}
          onAdded={(r) => {
            onSecret(r)
            team.reload()
          }}
        />
      )}
    </>
  )
}

const sameIds = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join()

function PropertyChoices({
  properties,
  selected,
  onChange,
}: {
  properties: Property[]
  selected: string[]
  onChange: (ids: string[]) => void
}) {
  if (properties.length === 0) return <p className="muted">Add a property first to assign it.</p>
  return (
    <fieldset className="choices">
      <legend>Properties they can access</legend>
      {properties.map((p) => (
        <label key={p.id} className="choice">
          <input
            type="checkbox"
            checked={selected.includes(p.id)}
            onChange={(e) =>
              onChange(
                e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id),
              )
            }
          />
          {p.name}
        </label>
      ))}
    </fieldset>
  )
}

function RoleSelect({ value, onChange }: { value: Role; onChange: (r: Role) => void }) {
  return (
    <label className="field">
      Role
      <select value={value} onChange={(e) => onChange(e.target.value as Role)}>
        {Object.entries(ROLE_LABEL).map(([role, label]) => (
          <option key={role} value={role}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}

function MemberRow({
  member,
  isSelf,
  properties,
  onSaved,
  onSecret,
}: {
  member: Member
  isSelf: boolean
  properties: Property[]
  onSaved: () => void
  onSecret: (r: MemberCreated) => void
}) {
  const [editing, setEditing] = useState(false)
  const [contact, setContact] = useState({ full_name: '', email: '', phone: '' })
  const set = (key: keyof typeof contact) => (value: string) =>
    setContact((c) => ({ ...c, [key]: value }))
  const [role, setRole] = useState(member.role)
  const [assigned, setAssigned] = useState(member.property_ids)
  const { busy, error, run } = useAction()
  const patch = (body: object) =>
    run(async () => {
      await api('PATCH', `/team/${member.id}`, body)
      setEditing(false)
      onSaved()
    })
  const access =
    member.role === 'owner'
      ? 'All properties'
      : properties
          .filter((p) => member.property_ids.includes(p.id))
          .map((p) => p.name)
          .join(', ') || 'No properties assigned'

  return (
    <li className="stack item">
      <div className="row-static">
        <span>
          <strong>
            {member.full_name}
            {isSelf && ' (you)'}
          </strong>
          <span className="muted block">
            {ROLE_LABEL[member.role]} · {access}
          </span>
          <span className="muted block">
            {[member.email, member.phone].filter(Boolean).join(' · ')}
          </span>
        </span>
        {!member.is_active && <span className="pill">Inactive</span>}
        {!isSelf && !editing && (
          <button
            type="button"
            className="button-quiet"
            onClick={() => {
              setContact({
                full_name: member.full_name,
                email: member.email ?? '',
                phone: member.phone ?? '',
              })
              setRole(member.role)
              setAssigned(member.property_ids)
              setEditing(true)
            }}
            aria-label={`Edit ${member.full_name}`}
          >
            Edit
          </button>
        )}
      </div>
      {editing && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void patch({
              ...changedFields({ ...member }, contact),
              ...(role === member.role ? {} : { role }),
              ...(sameIds(assigned, member.property_ids) ? {} : { property_ids: assigned }),
            })
          }}
        >
          <TextField
            label="Name"
            value={contact.full_name}
            onChange={set('full_name')}
            maxLength={120}
            required
          />
          <TextField label="Phone" type="tel" value={contact.phone} onChange={set('phone')} />
          <TextField
            label="Email address"
            type="email"
            value={contact.email}
            onChange={set('email')}
          />
          <p className="muted">Changing role, phone or email signs them out.</p>
          <RoleSelect value={role} onChange={setRole} />
          {role !== 'owner' && (
            <PropertyChoices properties={properties} selected={assigned} onChange={setAssigned} />
          )}
          <button className="button" disabled={busy}>
            Save changes
          </button>
          <ConfirmButton
            label="Reset password"
            confirmLabel="Tap again: their old password will stop working"
            disabled={busy}
            onConfirm={() =>
              void run(async () => {
                onSecret(await api<MemberCreated>('POST', `/team/${member.id}/reset-password`))
                setEditing(false)
              })
            }
          />
          <ConfirmButton
            key={String(member.is_active)}
            label={member.is_active ? 'Deactivate' : 'Activate'}
            confirmLabel={
              member.is_active ? 'Tap again: they will be signed out' : 'Tap again to activate'
            }
            disabled={busy}
            onConfirm={() => void patch({ is_active: !member.is_active })}
          />
          <button type="button" className="button-quiet" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </li>
  )
}

function AddMember({
  properties,
  onAdded,
}: {
  properties: Property[]
  onAdded: (r: MemberCreated) => void
}) {
  const [fullName, setFullName] = useState('')
  const [role, setRole] = useState<Role>('reception')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [assigned, setAssigned] = useState<string[]>([])
  const { busy, error, run } = useAction()
  const needsEmail = role === 'owner' || role === 'manager'

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const created = await api<MemberCreated>('POST', '/team', {
            full_name: fullName,
            role,
            email: email || null,
            phone: phone || null,
            property_ids: role === 'owner' ? [] : assigned,
          })
          setFullName('')
          setEmail('')
          setPhone('')
          setAssigned([])
          onAdded(created)
        })
      }}
    >
      <h2>Add a team member</h2>
      <label className="field">
        Full name
        <input
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          maxLength={120}
          required
        />
      </label>
      <RoleSelect value={role} onChange={setRole} />
      <label className="field">
        Phone number
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required={!needsEmail && !email}
        />
      </label>
      <label className="field">
        Email {needsEmail ? '' : '(optional)'}
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required={needsEmail}
        />
      </label>
      {role !== 'owner' && (
        <PropertyChoices properties={properties} selected={assigned} onChange={setAssigned} />
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="button" disabled={busy}>
        Add team member
      </button>
    </form>
  )
}

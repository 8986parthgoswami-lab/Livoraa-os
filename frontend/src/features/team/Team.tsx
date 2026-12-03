import { useState } from 'react'
import { Copy, KeyRound, Pencil, Plus, Power, SearchX } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import {
  ROLE_LABEL,
  api,
  type Member,
  type MemberCreated,
  type Property,
  type Role,
} from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { ConfirmButton, Dialog } from '../../ui/Dialog'
import { SearchField, SelectField, TextField } from '../../ui/Field'
import { Avatar, Badge, Card, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../ui/Layout'
import { Table, type Column } from '../../ui/Table'
import { useToast } from '../../ui/toast'
import { changedFields, options } from '../properties/format'

type Open = { kind: 'add' } | { kind: 'edit'; member: Member }

export function Team() {
  const { me, properties, error } = useWorkspace()
  const team = useLoad<Member[]>('/team')
  const [secret, setSecret] = useState<MemberCreated | null>(null)
  const [open, setOpen] = useState<Open | null>(null)
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const close = () => setOpen(null)

  const access = (m: Member) =>
    m.role === 'owner'
      ? 'All properties'
      : properties
          ?.filter((p) => m.property_ids.includes(p.id))
          .map((p) => p.name)
          .join(', ') || 'None assigned'

  const needle = search.trim().toLowerCase()
  const shown = team.data?.filter(
    (m) =>
      (!needle || [m.full_name, m.email, m.phone].join(' ').toLowerCase().includes(needle)) &&
      (!role || m.role === role) &&
      (!status || m.is_active === (status === 'active')),
  )

  const columns: Column<Member>[] = [
    {
      label: 'Name',
      primary: true,
      render: (m) => (
        <span className="person">
          <Avatar name={m.full_name} />
          <span>
            <strong className="block">
              {m.full_name}
              {m.id === me.id && ' (you)'}
            </strong>
            <span className="hint">{[m.email, m.phone].filter(Boolean).join(' · ')}</span>
          </span>
        </span>
      ),
    },
    { label: 'Role', render: (m) => ROLE_LABEL[m.role] },
    { label: 'Properties', render: access },
    {
      label: 'Account',
      render: (m) => (m.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>),
    },
    {
      label: 'Actions',
      align: 'right',
      render: (m) =>
        m.id === me.id ? (
          <a href="#/settings">Your settings</a>
        ) : (
          <Button
            icon={Pencil}
            aria-label={`Edit ${m.full_name}`}
            onClick={() => setOpen({ kind: 'edit', member: m })}
          >
            Edit
          </Button>
        ),
    },
  ]

  return (
    <>
      <PageHeader title="Team" subtitle="The people who can sign in, and what they can open.">
        {properties && (
          <Button variant="primary" icon={Plus} onClick={() => setOpen({ kind: 'add' })}>
            Add team member
          </Button>
        )}
      </PageHeader>
      <ErrorNote text={team.error ?? error} />
      {team.data && team.data.length > 1 && (
        <div className="filters">
          <SearchField label="Search team" value={search} onChange={setSearch} />
          <SelectField
            hideLabel
            label="Filter by role"
            value={role}
            onChange={setRole}
            options={[['', 'All roles'], ...options(ROLE_LABEL)]}
          />
          <SelectField
            hideLabel
            label="Filter by account status"
            value={status}
            onChange={setStatus}
            options={[
              ['', 'All accounts'],
              ['active', 'Active'],
              ['inactive', 'Inactive'],
            ]}
          />
        </div>
      )}
      {!team.error && (
        <Card flush>
          {!shown ? (
            <Skeleton rows={4} />
          ) : shown.length === 0 ? (
            <EmptyState icon={SearchX} title="Nobody matches">
              Try a different search or filter.
            </EmptyState>
          ) : (
            <Table caption="Team members" columns={columns} rows={shown} rowKey={(m) => m.id} />
          )}
        </Card>
      )}
      {open?.kind === 'add' && properties && (
        <AddMember
          properties={properties}
          onClose={close}
          onAdded={(r) => {
            close()
            setSecret(r)
            team.reload()
          }}
        />
      )}
      {open?.kind === 'edit' && (
        <EditMember
          member={open.member}
          properties={properties ?? []}
          onClose={close}
          onSaved={team.reload}
          onSecret={setSecret}
        />
      )}
      {secret && <SecretDialog secret={secret} onClose={() => setSecret(null)} />}
    </>
  )
}

/** Shown once, so it can only be closed on purpose. */
function SecretDialog({ secret, onClose }: { secret: MemberCreated; onClose: () => void }) {
  const [copied, setCopied] = useState<boolean | null>(null)
  return (
    <Dialog
      title={`Temporary password for ${secret.member.full_name}`}
      variant="alert"
      locked
      onClose={onClose}
    >
      <p className="secret">{secret.temporary_password}</p>
      <p className="secondary">
        Share it privately. It is shown only once, and they must replace it at sign-in.
      </p>
      <p className="hint" role="status">
        {copied === true && 'Copied.'}
        {copied === false && 'Could not copy. Select the password and copy it yourself.'}
      </p>
      <div className="dialog-foot">
        <Button
          icon={Copy}
          onClick={() => {
            // Not every browser or connection allows copying.
            void Promise.resolve()
              .then(() => navigator.clipboard.writeText(secret.temporary_password))
              .then(
                () => setCopied(true),
                () => setCopied(false),
              )
          }}
        >
          Copy
        </Button>
        <Button variant="primary" onClick={onClose}>
          I have noted it
        </Button>
      </div>
    </Dialog>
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
  if (properties.length === 0) return <p className="hint">Add a property first to assign it.</p>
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

const ROLE_NOTE: Partial<Record<Role, string>> = {
  owner: 'Owners can see and change everything, including prices and the team.',
}

function RoleSelect({ value, onChange }: { value: Role; onChange: (r: Role) => void }) {
  return (
    <>
      <SelectField
        label="Role"
        value={value}
        onChange={(v) => onChange(v as Role)}
        options={options(ROLE_LABEL)}
      />
      {ROLE_NOTE[value] && <p className="note">{ROLE_NOTE[value]}</p>}
    </>
  )
}

function EditMember({
  member,
  properties,
  onClose,
  onSaved,
  onSecret,
}: {
  /** As it was when the form opened, so saving never undoes someone else's newer change. */
  member: Member
  properties: Property[]
  onClose: () => void
  onSaved: () => void
  onSecret: (r: MemberCreated) => void
}) {
  const [contact, setContact] = useState({
    full_name: member.full_name,
    email: member.email ?? '',
    phone: member.phone ?? '',
  })
  const set = (key: keyof typeof contact) => (value: string) =>
    setContact((c) => ({ ...c, [key]: value }))
  const [role, setRole] = useState(member.role)
  const [assigned, setAssigned] = useState(member.property_ids)
  const { busy, error, run } = useAction()
  const toast = useToast()
  const patch = (body: object) =>
    run(async () => {
      await api('PATCH', `/team/${member.id}`, body)
      toast('Saved.')
      onSaved()
      onClose()
    })

  return (
    <Dialog title={`Edit ${member.full_name}`} onClose={onClose}>
      <form
        className="form"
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
        <div className="form-grid">
          <TextField label="Phone" type="tel" value={contact.phone} onChange={set('phone')} />
          <TextField
            label="Email address"
            type="email"
            value={contact.email}
            onChange={set('email')}
          />
        </div>
        <RoleSelect value={role} onChange={setRole} />
        <p className="hint">Changing role, phone or email signs them out.</p>
        {role !== 'owner' && (
          <PropertyChoices properties={properties} selected={assigned} onChange={setAssigned} />
        )}
        <div className="actions">
          <ConfirmButton
            label="Reset password"
            icon={KeyRound}
            title={`Reset the password for ${member.full_name}?`}
            body="Their old password will stop working and they will be signed out. You will get a new temporary password to share."
            confirmLabel="Reset it"
            danger
            disabled={busy}
            onConfirm={() =>
              void run(async () => {
                onSecret(await api<MemberCreated>('POST', `/team/${member.id}/reset-password`))
                onClose()
              })
            }
          />
          <ConfirmButton
            label={member.is_active ? 'Deactivate' : 'Activate'}
            icon={Power}
            title={
              member.is_active ? `Deactivate ${member.full_name}?` : `Activate ${member.full_name}?`
            }
            body={
              member.is_active
                ? 'They will be signed out and cannot sign in. Nothing is deleted, and you can activate them again.'
                : 'They will be able to sign in again.'
            }
            confirmLabel={member.is_active ? 'Yes, deactivate' : 'Yes, activate'}
            danger={member.is_active}
            disabled={busy}
            onConfirm={() => void patch({ is_active: !member.is_active })}
          />
        </div>
        <ErrorNote text={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Save changes
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function AddMember({
  properties,
  onClose,
  onAdded,
}: {
  properties: Property[]
  onClose: () => void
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
    <Dialog title="Add a team member" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            onAdded(
              await api<MemberCreated>('POST', '/team', {
                full_name: fullName,
                role,
                email: email || null,
                phone: phone || null,
                property_ids: role === 'owner' ? [] : assigned,
              }),
            )
          })
        }}
      >
        <TextField
          label="Full name"
          value={fullName}
          onChange={setFullName}
          maxLength={120}
          required
        />
        <RoleSelect value={role} onChange={setRole} />
        <div className="form-grid">
          <TextField
            label="Phone number"
            type="tel"
            value={phone}
            onChange={setPhone}
            required={!needsEmail && !email}
          />
          <TextField
            label={needsEmail ? 'Email' : 'Email (optional)'}
            type="email"
            value={email}
            onChange={setEmail}
            required={needsEmail}
          />
        </div>
        {role !== 'owner' && (
          <PropertyChoices properties={properties} selected={assigned} onChange={setAssigned} />
        )}
        <ErrorNote text={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Add member
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

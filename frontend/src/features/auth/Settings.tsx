import { LogOut } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { ROLE_LABEL } from '../../lib/client'
import { Button } from '../../ui/Button'
import { Avatar, Card, Fact, PageHeader } from '../../ui/Layout'
import { InstallHelp } from '../install/InstallHelp'
import { BusinessDetails } from './BusinessDetails'
import { ChangePassword } from './ChangePassword'

export function Settings({ signOut }: { signOut: { busy: boolean; run: () => void } }) {
  const { me, can, properties } = useWorkspace()
  return (
    <>
      <PageHeader title="Settings" subtitle="Your account, password and this device." />
      <div className="grid-2">
        <Card title="Your account">
          <div className="person">
            <Avatar name={me.full_name} size="lg" />
            <span>
              <strong className="block">{me.full_name}</strong>
              <span className="hint">{ROLE_LABEL[me.role]}</span>
            </span>
          </div>
          <dl className="facts">
            <Fact label="Business">{me.business_name}</Fact>
            <Fact label="Properties you can open">
              {can('property.create')
                ? 'All properties'
                : properties?.map((p) => p.name).join(', ') || 'None assigned'}
            </Fact>
          </dl>
          <div className="actions">
            <Button icon={LogOut} busy={signOut.busy} onClick={signOut.run}>
              Sign out
            </Button>
          </div>
        </Card>
        {can('business.manage') && <BusinessDetails />}
        <ChangePassword role={me.role} />
        <InstallHelp />
      </div>
    </>
  )
}

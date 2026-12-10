import { useEffect, useState } from 'react'
import { CircleCheck, Download, Share, SquarePlus } from 'lucide-react'
import { isAppleMobile, useInstallPrompt } from '../../lib/pwa'
import { Button } from '../../ui/Button'
import { Card, Fact } from '../../ui/Layout'

function useScreen() {
  const read = () => ({
    width: window.innerWidth,
    height: window.innerHeight,
    ratio: window.devicePixelRatio || 1,
  })
  const [screen, setScreen] = useState(read)
  useEffect(() => {
    const update = () => setScreen(read())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return screen
}

/** How to put LIVORAA on the Home Screen. iPhone has no install button, so it shows the steps. */
export function InstallHelp() {
  const { installed, install } = useInstallPrompt()
  const screen = useScreen()
  const apple = isAppleMobile()
  return (
    <Card title="Install on this phone">
      {installed ? (
        <p className="note note-ok">
          <CircleCheck size={16} aria-hidden="true" />
          <span>LIVORAA is installed and running from your Home Screen.</span>
        </p>
      ) : apple ? (
        <>
          <p className="secondary">
            Open this page in <strong>Safari</strong>, then:
          </p>
          <ol className="steps">
            <li>
              Tap <Share size={16} aria-hidden="true" /> <strong>Share</strong> at the bottom of the
              screen.
            </li>
            <li>
              Scroll down and tap <SquarePlus size={16} aria-hidden="true" />{' '}
              <strong>Add to Home Screen</strong>.
            </li>
            <li>
              Tap <strong>Add</strong>. Open LIVORAA from the new icon and sign in once more.
            </li>
          </ol>
        </>
      ) : install ? (
        <div className="actions">
          <Button variant="primary" icon={Download} onClick={() => void install()}>
            Install LIVORAA
          </Button>
        </div>
      ) : (
        <p className="secondary">
          Use your browser’s menu and choose <strong>Install app</strong> or{' '}
          <strong>Add to Home screen</strong>. Installing needs a secure (https) address.
        </p>
      )}
      <dl className="facts">
        <Fact label="This screen">
          {screen.width} × {screen.height} points, {screen.ratio}× pixels
        </Fact>
      </dl>
    </Card>
  )
}

import { SystemStatus } from './features/system-status/SystemStatus'

export default function App() {
  return (
    <div className="shell">
      <header className="masthead">
        <p className="eyebrow">Developer preview · Milestone 0</p>
        <h1>LIVORAA OS</h1>
        <p className="tagline">One Platform. Every Property. Complete Control.</p>
      </header>
      <main>
        <SystemStatus />
      </main>
    </div>
  )
}

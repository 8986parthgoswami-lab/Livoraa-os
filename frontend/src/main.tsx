import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/wght.css'
import './index.css'
import App from './App.tsx'
import { GuestNotice } from './features/guest/GuestNotice.tsx'
import { registerServiceWorker } from './lib/pwa.ts'

registerServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>{window.location.pathname.startsWith('/q/') ? <GuestNotice /> : <App />}</StrictMode>,
)

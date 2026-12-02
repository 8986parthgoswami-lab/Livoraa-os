import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { GuestNotice } from './features/guest/GuestNotice.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>{window.location.pathname.startsWith('/q/') ? <GuestNotice /> : <App />}</StrictMode>,
)

import { useEffect, useState } from 'react'

/**
 * Registers the service worker in production builds on a secure address (HTTPS or localhost).
 * Browsers refuse service workers anywhere else, for example http://192.168.x.x on home Wi-Fi.
 */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Only a speed-up: the app works the same without it.
    })
  })
}

/** Running from the Home Screen rather than in a browser tab. */
export function isInstalled(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true
}

/** iPhone or iPad. Recent iPads report themselves as a Mac with a touch screen. */
export function isAppleMobile(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints) {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** Android and desktop Chrome/Edge offer an install prompt; iPhone never does. */
export function useInstallPrompt() {
  const [event, setEvent] = useState<InstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(isInstalled)
  useEffect(() => {
    const offer = (e: Event) => {
      e.preventDefault()
      setEvent(e as InstallPromptEvent)
    }
    const done = () => {
      setInstalled(true)
      setEvent(null)
    }
    window.addEventListener('beforeinstallprompt', offer)
    window.addEventListener('appinstalled', done)
    return () => {
      window.removeEventListener('beforeinstallprompt', offer)
      window.removeEventListener('appinstalled', done)
    }
  }, [])
  const install = event
    ? async () => {
        await event.prompt()
        const { outcome } = await event.userChoice
        if (outcome === 'accepted') setInstalled(true)
        setEvent(null)
      }
    : undefined
  return { installed, install }
}

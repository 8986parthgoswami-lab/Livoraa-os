import { useSyncExternalStore } from 'react'

/** The address after "#", as parts: "#/properties/p1" is ["properties", "p1"]. */
export function parseHash(hash: string): { parts: string[]; query: URLSearchParams } {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?')
  return {
    parts: path.split('/').filter(Boolean).map(safeDecode),
    query: new URLSearchParams(query),
  }
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

export function useRoute() {
  return parseHash(useSyncExternalStore(subscribe, () => window.location.hash))
}

export const propertyHref = (id: string) => `#/properties/${encodeURIComponent(id)}`
export const unitHref = (propertyId: string, unitId: string) =>
  `${propertyHref(propertyId)}/units/${encodeURIComponent(unitId)}`
export const bookingHref = (id: string) => `#/bookings/${encodeURIComponent(id)}`

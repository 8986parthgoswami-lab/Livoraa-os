import { useEffect, useState } from 'react'
import { api } from '../../lib/client'
import { isDay } from './format'

/** Which of a property's units have these nights free. Undefined until known. */
export function useFree(propertyId: string, start: string, end: string) {
  const valid = propertyId !== '' && isDay(start) && isDay(end) && end > start
  const key = valid ? `property_id=${propertyId}&start=${start}&end=${end}` : ''
  const [found, setFound] = useState<{ key: string; ids: string[] }>()
  useEffect(() => {
    if (!key) return
    let cancelled = false
    api<{ id: string }[]>('GET', `/availability?${key}`).then(
      (units) => !cancelled && setFound({ key, ids: units.map((u) => u.id) }),
      // Only a hint: saving checks the dates again.
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [key])
  return found && found.key === key ? found.ids : undefined
}

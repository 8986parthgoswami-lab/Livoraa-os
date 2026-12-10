import { useCallback, useEffect, useState } from 'react'
import { api, errorText, type Unit } from './client'

/** Load a GET endpoint; `reload` fetches it again. Late replies for an old path are ignored. */
export function useLoad<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    api<T>('GET', path).then(
      (data) => !cancelled && setState({ path, data }),
      (e: unknown) => !cancelled && setState({ path, error: errorText(e) }),
    )
    return () => {
      cancelled = true
    }
  }, [path, version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const current = state.path === path ? state : { path }
  return { data: current.data, error: current.error, reload }
}

/**
 * Units of several properties at once. There is no single endpoint for this, so it asks once per
 * property. One failure fails the whole, so totals are never quietly too low.
 */
export function useUnits(propertyIds: string[] | undefined) {
  const key = propertyIds?.join(',')
  const [state, setState] = useState<{ key?: string; data?: Unit[]; error?: string }>({})
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (key === undefined) return
    let cancelled = false
    const ids = key === '' ? [] : key.split(',')
    Promise.all(ids.map((id) => api<Unit[]>('GET', `/properties/${id}/units`))).then(
      (lists) => !cancelled && setState({ key, data: lists.flat() }),
      (e: unknown) => !cancelled && setState({ key, error: errorText(e) }),
    )
    return () => {
      cancelled = true
    }
  }, [key, version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const current = state.key === key ? state : {}
  return { data: current.data, error: current.error, reload }
}

/** Run a save: tracks busy state and the error message. Returns true on success. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      await work()
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, run }
}

/** Calls `reload` whenever this window event fires, such as a booking saved from Quick Actions. */
export function useReloadOn(event: string, reload: () => void) {
  useEffect(() => {
    window.addEventListener(event, reload)
    return () => window.removeEventListener(event, reload)
  }, [event, reload])
}

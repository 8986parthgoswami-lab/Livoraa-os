import { useCallback, useEffect, useState } from 'react'
import { api, errorText } from './client'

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

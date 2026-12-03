import { createContext, useContext } from 'react'
import type { City, Me, Property } from '../lib/client'

export interface Workspace {
  me: Me
  /** Hiding a control is only convenience; the API enforces every permission itself. */
  can: (capability: string) => boolean
  properties?: Property[]
  cities?: City[]
  error?: string
  reloadProperties: () => void
  reloadCities: () => void
}

export const WorkspaceContext = createContext<Workspace | null>(null)

export function useWorkspace(): Workspace {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('useWorkspace needs a signed-in user')
  return value
}

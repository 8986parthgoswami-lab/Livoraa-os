// Typed client for the Milestone 1 API. The session lives in an HttpOnly cookie, never in JS.

export type Role = 'owner' | 'manager' | 'reception' | 'housekeeping'
export type UnitKind = 'room' | 'apartment_suite'

export interface Me {
  id: string
  full_name: string
  role: Role
  business_name: string
  capabilities: string[]
  must_change_password: boolean
}

export interface City {
  id: string
  name: string
  state: string
}

export interface Property {
  id: string
  name: string
  city_id: string
  timezone: string
  is_active: boolean
}

export interface Unit {
  id: string
  property_id: string
  name: string
  kind: UnitKind
  is_active: boolean
}

export interface Member {
  id: string
  full_name: string
  role: Role
  email: string | null
  phone: string | null
  is_active: boolean
  property_ids: string[]
}

export interface MemberCreated {
  member: Member
  temporary_password: string
}

export interface AuditEntry {
  id: number
  action: string
  entity_type: string
  actor_name: string | null
  created_at: string
}

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const TIMEOUT_MS = 15000
export const SIGNED_OUT = 'livoraa:signed-out'

function messageFrom(body: unknown): string {
  const detail =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>).detail : null
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const first: unknown = detail[0]
    if (typeof first === 'object' && first !== null && 'msg' in first) {
      return String(first.msg).replace(/^Value error, /, '')
    }
  }
  return 'Something went wrong. Please try again.'
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Livoraa-Request': '1',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach LIVORAA OS. Check your connection and try again.')
  }
  const data: unknown = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) {
    // Session ended elsewhere (expired, revoked): return to the sign-in screen.
    if (res.status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new Event(SIGNED_OUT))
    }
    throw new ApiError(res.status, messageFrom(data))
  }
  return data as T
}

export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.'
}

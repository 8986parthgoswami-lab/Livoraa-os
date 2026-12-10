import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { request, type FullConfig } from '@playwright/test'
import { authFile, ROLES } from './support'

type Logins = Record<string, Record<string, { email: string; password: string }>>

/**
 * Adds a new fake business per screen size to the TEST database, then signs in each fake person
 * once and keeps the session cookie for the tests.
 */
export default async function globalSetup(config: FullConfig) {
  const { E2E_PYTHON: python, E2E_DATABASE_URL: database } = process.env
  if (!python || !database) {
    throw new Error(
      'Run the browser tests with scripts/e2e.ps1 (sets E2E_PYTHON, E2E_DATABASE_URL).',
    )
  }
  mkdirSync('e2e/.auth', { recursive: true })
  const path = 'e2e/.auth/logins.json'
  // The seed itself refuses any database whose name does not end in _test.
  const names = config.projects.map((p) => p.name)
  execFileSync(python, ['-m', 'tests.e2e_seed', `../frontend/${path}`, ...names], {
    cwd: '../backend',
    env: { ...process.env, DATABASE_URL: database },
    stdio: 'inherit',
  })
  const logins = JSON.parse(readFileSync(path, 'utf8')) as Logins
  const baseURL = config.projects[0].use.baseURL
  for (const project of config.projects) {
    for (const role of ROLES) {
      const login = logins[project.name]?.[role]
      if (!login) throw new Error(`No fake login for ${project.name} ${role}`)
      const api = await request.newContext({ baseURL })
      const res = await api.post('/api/auth/login', {
        headers: { 'X-Livoraa-Request': '1' },
        data: { identifier: login.email, password: login.password },
      })
      if (!res.ok()) throw new Error(`Sign-in failed for ${project.name} ${role}: ${res.status()}`)
      await api.storageState({ path: authFile(project.name, role) })
      await api.dispose()
    }
  }
}

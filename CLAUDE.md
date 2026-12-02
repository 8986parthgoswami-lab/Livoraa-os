# Claude Code Instructions — LIVORAA OS

## Role
Act as senior product engineer and technical lead. Work incrementally, explain decisions, implement real functionality and verify it with tests.

## Read first
- `README.md`
- `docs/LIVORAA_OS_Product_Requirements_V1.pdf`
- `docs/BUILD_PLAN.md`
- `docs/DECISIONS.md`
- `docs/DEV_LOG.md`

The PDF PRD is the product source of truth. Do not silently broaden MVP scope.

## Product
LIVORAA OS is a mobile-first, multi-tenant hospitality operating system for Indian hotels, homestays, serviced apartments, Airbnb operators and property managers. First pilot customer: Livoraa Stays.

## Design
Premium, minimal, mobile-first. Warm ivory/white surfaces, deep forest/olive accents, clear typography, generous spacing and restrained motion. Role-specific interfaces; housekeeping must be especially simple. Usable from 360px width with accessible touch targets.

## Engineering
- Prefer React + TypeScript PWA, FastAPI and PostgreSQL unless a documented reason requires change.
- API-first modular architecture, migrations, typed validation and automated tests.
- Enforce tenant isolation and property-scoped authorization server-side on every relevant operation.
- Enforce booking overlap protection in the database, not only frontend validation.
- Store guest ID files privately; use short-lived access links.
- Audit sensitive actions.
- Use UTC for timestamps and explicit property-local time handling for hospitality dates.
- Keep secrets in environment variables; provide `.env.example` with placeholders only.
- Avoid paid APIs/services unless explicitly approved. Use click-to-chat fallback where WhatsApp API is not ready.
- Never claim integrations, tests, backups or security controls are complete unless verified.
- Never use production guest data in development fixtures.
- Do not make destructive changes without explaining impact and getting approval.

## Milestone workflow
1. State scope and acceptance criteria.
2. Inspect existing files before editing.
3. Implement a complete vertical slice.
4. Run formatting, linting, type checks and relevant tests.
5. Fix failures; report remaining limitations.
6. Update `docs/DEV_LOG.md`.
7. Give exact commands for the user.

Do not create superficial placeholder screens and call them complete. If credentials or external approval are needed, build a clearly labelled integration boundary and document setup steps.

Recommend small Git commits after verified milestones. Never overwrite user work or rewrite history without approval.

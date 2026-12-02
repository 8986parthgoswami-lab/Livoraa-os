You are the lead engineer and technical architect for LIVORAA OS.

Read completely: `CLAUDE.md`, `README.md`, `docs/LIVORAA_OS_Product_Requirements_V1.pdf`, `docs/BUILD_PLAN.md`, `docs/DECISIONS.md` and `docs/DEV_LOG.md`. The PDF PRD is the product source of truth. Do not silently change MVP scope.

IMPORTANT: This is a clean starter package. It does not include the previously discussed Phase 1 backend source code. Do not pretend that code exists. Inspect the actual folder and report what is present.

## First response — before coding
1. Summarize product and V1 boundaries.
2. List files/code actually present.
3. Check installed versions/availability of Git, Docker, Node.js, package manager, Python and Poetry/uv if present.
4. Recommend repository structure and pinned tool versions.
5. Identify risks, open decisions and anything requiring owner approval.
6. Propose Milestone 0 acceptance criteria and exact commands.

Then implement Milestone 0 only if safe:
- Create a clean monorepo structure for frontend and backend.
- Add local PostgreSQL Docker Compose configuration.
- Add `.env.example` files with placeholders only.
- Add health checks and developer scripts.
- Configure formatting, linting, type checks, migrations and tests.
- Add `.gitignore` and setup guide.
- No fake business functionality or real guest data.
- Do not deploy, buy services, configure DNS or add paid APIs.

After implementation, run checks/tests, report exact commands and actual results, update `docs/DEV_LOG.md`, and stop for approval before Milestone 1.

Never expose secrets. Never mark a feature complete unless implemented and verified. Explain what I need to do at each step.

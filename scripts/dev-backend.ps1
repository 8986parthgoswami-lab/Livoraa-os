# Applies pending migrations, then runs the API with auto-reload on http://127.0.0.1:8000
# Requires the database to be running (docker compose up -d db) and backend\.env filled in.
# Usage, from the repo root:  powershell -ExecutionPolicy Bypass -File scripts\dev-backend.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $py)) { throw 'backend\.venv missing. Run scripts\setup.ps1 first.' }

Push-Location (Join-Path $root 'backend')
try {
    & $py -m alembic upgrade head
    if ($LASTEXITCODE -ne 0) { throw 'Migrations failed. Is the database running and backend\.env correct?' }
    & $py -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
} finally { Pop-Location }

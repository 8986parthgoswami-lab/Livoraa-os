# Browser tests at phone, tablet and desktop sizes (Playwright), against the real API and the
# TEST database with fake data. The real database is never touched: the seed refuses any database
# whose name does not end in _test.
# Needs: docker compose up -d db, and once:  cd frontend; pnpm exec playwright install webkit
# Usage, from the repo root:
#   powershell -ExecutionPolicy Bypass -File scripts\e2e.ps1                 # everything
#   powershell -ExecutionPolicy Bypass -File scripts\e2e.ps1 --project=iphone-17-pro-max
# Extra arguments go to "playwright test". Results: frontend\test-results\e2e.json
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $py)) { throw 'backend\.venv missing. Run scripts\setup.ps1 first.' }

# The test database: TEST_DATABASE_URL if set, otherwise DATABASE_URL from backend\.env with the
# database name changed to livoraa_os_test (created by infra\postgres\init on first start).
$url = $env:TEST_DATABASE_URL
if (-not $url) {
    $line = Get-Content (Join-Path $root 'backend\.env') | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
    if (-not $line) { throw 'DATABASE_URL missing from backend\.env' }
    $url = ($line -replace '^DATABASE_URL=', '') -replace '/[^/?]+(\?|$)', '/livoraa_os_test$1'
}
if ($url -notmatch '/[^/?]+_test(\?|$)') { throw 'Refusing to run: the test database name must end in _test.' }

Push-Location (Join-Path $root 'frontend')
try {
    & pnpm build
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    $env:E2E_PYTHON = $py
    $env:E2E_DATABASE_URL = $url
    & pnpm exec playwright test @args
    $code = $LASTEXITCODE
} finally {
    Remove-Item Env:E2E_DATABASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:E2E_PYTHON -ErrorAction SilentlyContinue
    Pop-Location
}
exit $code

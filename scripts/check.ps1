# Runs every quality gate: formatting, linting, type checks, tests, production build.
# Usage, from the repo root:  powershell -ExecutionPolicy Bypass -File scripts\check.ps1
# Integration tests run only if TEST_DATABASE_URL is set (otherwise they are reported as skipped).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$failed = @()

function Invoke-Step([string]$name, [scriptblock]$block) {
    Write-Host "== $name" -ForegroundColor Cyan
    & $block
    if ($LASTEXITCODE -ne 0) { $script:failed += $name; Write-Host "   FAILED: $name" -ForegroundColor Red }
}

$py = Join-Path $root 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $py)) { throw 'backend\.venv missing. Run scripts\setup.ps1 first.' }

Push-Location (Join-Path $root 'backend')
try {
    Invoke-Step 'backend: ruff format --check' { & $py -m ruff format --check . }
    Invoke-Step 'backend: ruff check'          { & $py -m ruff check . }
    Invoke-Step 'backend: mypy (strict)'       { & $py -m mypy }
    Invoke-Step 'backend: pytest'              { & $py -m pytest }
} finally { Pop-Location }

Push-Location (Join-Path $root 'frontend')
try {
    Invoke-Step 'frontend: format, lint, typecheck, test, build' { & pnpm check }
} finally { Pop-Location }

Write-Host ''
if ($failed.Count -gt 0) {
    Write-Host ("FAILED: " + ($failed -join ', ')) -ForegroundColor Red
    exit 1
}
Write-Host 'All checks passed.' -ForegroundColor Green

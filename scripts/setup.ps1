# One-time (and repeatable) local setup. Safe to re-run: never overwrites existing .env files.
# Usage, from the repo root:  powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Copy-EnvExample([string]$dir, [string]$target) {
    $src = Join-Path $dir '.env.example'
    $dst = Join-Path $dir $target
    if (Test-Path $dst) {
        Write-Host "  kept existing $dst"
    } else {
        Copy-Item $src $dst
        Write-Host "  created $dst  <-- edit it and replace CHANGE_ME values" -ForegroundColor Yellow
    }
}

Write-Host '== Environment files'
Copy-EnvExample $root '.env'
Copy-EnvExample (Join-Path $root 'backend') '.env'

Write-Host '== Backend (Python 3.12 virtual environment)'
$backend = Join-Path $root 'backend'
$venvPy = Join-Path $backend '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) {
    & py -3.12 -m venv (Join-Path $backend '.venv')
    if ($LASTEXITCODE -ne 0) { throw 'Could not create venv. Is Python 3.12 installed (py -3.12)?' }
}
& $venvPy -m pip install --upgrade pip --quiet
& $venvPy -m pip install -r (Join-Path $backend 'requirements.lock') --quiet
if ($LASTEXITCODE -ne 0) { throw 'pip install of requirements.lock failed' }
& $venvPy -m pip install -e $backend --no-deps --quiet
if ($LASTEXITCODE -ne 0) { throw 'pip install of backend package failed' }

Write-Host '== Frontend (pnpm)'
Push-Location (Join-Path $root 'frontend')
try {
    & pnpm install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { throw 'pnpm install failed' }
} finally { Pop-Location }

Write-Host ''
Write-Host 'Setup complete. Next: edit .env and backend\.env (same password), then see docs\SETUP.md.' -ForegroundColor Green

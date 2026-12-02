# Runs the web app on http://127.0.0.1:5173 (forwards /api/* to the backend on port 8000).
# Usage, from the repo root:  powershell -ExecutionPolicy Bypass -File scripts\dev-frontend.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location (Join-Path $root 'frontend')
try { & pnpm dev } finally { Pop-Location }

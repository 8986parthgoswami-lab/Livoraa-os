# Back up the local database and prove the backup can be restored.
#   powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
# Writes backups\livoraa_os-<UTC time>.dump (custom format, for pg_restore). The file holds real
# guest details: it stays on this PC (backups\ is ignored by Git). Nothing in the live database is
# changed. The check restores into a temporary database, compares row counts in every table, then
# removes only that temporary database.
param([string]$Container = 'livoraa-os-db-1')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

$line = Get-Content (Join-Path $root 'backend\.env') | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
if ($line -notmatch '://([^:]+):[^@]*@[^/]+/([^?\s]+)') { throw 'DATABASE_URL not found in backend\.env' }
$user = $Matches[1]; $db = $Matches[2]
$check = "${db}_restore_check"

$dir = Join-Path $root 'backups'
New-Item -ItemType Directory -Force $dir | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')
$file = Join-Path $dir "$db-$stamp.dump"
$inside = "/tmp/$db-$stamp.dump"

function Invoke-Db([string[]]$cmd) {
    $out = docker exec $Container @cmd
    if ($LASTEXITCODE -ne 0) { throw "Failed: $($cmd -join ' ')" }
    return $out
}
$countSql = "SELECT string_agg(format('%s=%s', relname, n), ' ' ORDER BY relname) FROM (SELECT c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text AS n FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace WHERE s.nspname = 'public' AND c.relkind = 'r') t"

Write-Host "Backing up '$db' ..."
Invoke-Db @('pg_dump', '-U', $user, '-d', $db, '-Fc', '-f', $inside) | Out-Null
docker cp "${Container}:$inside" $file | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not copy the backup out of the container.' }

Write-Host 'Checking the backup by restoring it into a temporary database ...'
Invoke-Db @('dropdb', '-U', $user, '--if-exists', $check) | Out-Null
Invoke-Db @('createdb', '-U', $user, $check) | Out-Null
try {
    Invoke-Db @('pg_restore', '-U', $user, '-d', $check, '--no-owner', '--exit-on-error', $inside) | Out-Null
    $live = (Invoke-Db @('psql', '-U', $user, '-d', $db, '-tAc', $countSql)).Trim()
    $restored = (Invoke-Db @('psql', '-U', $user, '-d', $check, '-tAc', $countSql)).Trim()
} finally {
    docker exec $Container dropdb -U $user --if-exists $check | Out-Null
    docker exec $Container rm -f $inside | Out-Null
}
if ($live -ne $restored) {
    Write-Host "Live:     $live"; Write-Host "Restored: $restored"
    throw 'Row counts differ (was the app writing during the backup?). Run again.'
}
$size = [math]::Round((Get-Item $file).Length / 1KB, 1)
Write-Host "Backup verified: $file ($size KB)"
Write-Host "Rows per table: $live"
Write-Host "To restore later (REPLACES the database; ask first): see docs\SETUP.md section 7."

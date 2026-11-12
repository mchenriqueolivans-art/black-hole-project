param(
  [string]$DestinationRoot = "",
  [switch]$IncludeEnv
)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path
if ([string]::IsNullOrWhiteSpace($DestinationRoot)) {
  $DestinationRoot = Join-Path (Split-Path -Parent $project) 'Backups'
}
New-Item -ItemType Directory -Path $DestinationRoot -Force | Out-Null
$backupRoot = (Resolve-Path -LiteralPath $DestinationRoot).Path
$destination = Join-Path $backupRoot ('WinnersCup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$destination = [IO.Path]::GetFullPath($destination)
if (-not $destination.StartsWith($backupRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Destino de backup fora da raiz selecionada.'
}
New-Item -ItemType Directory -Path $destination -Force | Out-Null

$excludedFiles = @('winnerscup.sqlite','winnerscup.sqlite-wal','winnerscup.sqlite-shm')
if (-not $IncludeEnv) { $excludedFiles += '.env' }
$null = robocopy $project $destination /E /XD node_modules .git .superpowers /XF $excludedFiles /R:1 /W:1 /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -ge 8) { throw "Falha ao copiar o projeto (robocopy $LASTEXITCODE)." }

$sourceDb = Join-Path $project 'data\winnerscup.sqlite'
$targetData = Join-Path $destination 'data'
New-Item -ItemType Directory -Path $targetData -Force | Out-Null
$targetDb = Join-Path $targetData 'winnerscup.sqlite'
$nodeScript = @'
const { DatabaseSync } = require('node:sqlite');
const source = process.argv[2], target = process.argv[3];
const db = new DatabaseSync(source);
const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check;
if (integrity !== 'ok') throw new Error(`integrity_check: ${integrity}`);
db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
db.close();
'@
$nodeScript | node - $sourceDb $targetDb
if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar snapshot consistente do SQLite.' }

$hash = (Get-FileHash -LiteralPath $targetDb -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Host ('Backup: ' + $destination) -ForegroundColor Green
Write-Host ('SQLite SHA-256: ' + $hash)
if (-not $IncludeEnv) { Write-Host 'O .env não foi incluído. Use -IncludeEnv somente para backup privado protegido.' }

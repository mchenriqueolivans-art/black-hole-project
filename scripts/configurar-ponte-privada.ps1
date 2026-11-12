param(
  [switch]$CopiarChave,
  [switch]$Status
)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $project '.env'
if (!(Test-Path -LiteralPath $envPath)) { throw 'Arquivo .env nao encontrado.' }
$base='https://blackholecup-mp-webhook.blackholecup-esports.workers.dev'
$webhook=$base+'/webhooks/mercadopago'
$lines=[IO.File]::ReadAllLines($envPath)
$values=@{}
foreach ($line in $lines) {
  if ($line -match '^([A-Za-z_][A-Za-z_0-9]*)=(.*)$') {
    $values[$matches[1]]=$matches[2]
  }
}
$token=([string]$values['MP_BRIDGE_TOKEN']).Trim()
if (!$Status -and !$token) {
  $bytes=New-Object byte[] 48
  $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  $token=[BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant()
}
if ($token -and $token.Length -lt 32) { throw 'Chave da ponte existente muito curta. Corrija antes de continuar.' }
if (!$Status) {
  $changes=@{
    MP_BRIDGE_TOKEN=$token
    MP_BRIDGE_BASE_URL=$base
    MP_WEBHOOK_URL=$webhook
  }
  $written=[System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  $output=[System.Collections.Generic.List[string]]::new()
  foreach ($line in $lines) {
    if ($line -match '^([A-Za-z_][A-Za-z_0-9]*)=') {
      $key=$matches[1]
      if ($changes.ContainsKey($key)) {
        if ($written.Add($key)) { $output.Add($key+'='+$changes[$key]) }
        continue
      }
    }
    $output.Add($line)
  }
  foreach ($key in $changes.Keys) {
    if ($written.Add($key)) { $output.Add($key+'='+$changes[$key]) }
  }
  $tmp=$envPath+'.bridge-new'
  try {
    [IO.File]::WriteAllLines($tmp,$output,[Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $tmp -Destination $envPath -Force
  } finally {
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
  }
}
if ($CopiarChave) {
  if (!$token) { throw 'Chave da ponte ainda nao configurada.' }
  Set-Clipboard -Value $token
  Write-Output 'Chave da ponte copiada para AREA DE TRANSFERENCIA neste computador. Cole no campo Secret do Worker Cloudflare.'
} else {
  Write-Output ('PONTE_LOCAL_CONFIGURADA=' + [bool]$token)
  Write-Output ('URL_GATEWAY=' + $base)
  Write-Output ('PAGAMENTOS_ALTERADOS=nao')
}
$token=$null

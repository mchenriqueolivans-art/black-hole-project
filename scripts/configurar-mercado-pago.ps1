param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root '.env'
if (!(Test-Path -LiteralPath $envPath)) { throw 'Arquivo .env nao encontrado na pasta do projeto.' }

function Get-EnvMap([string]$file) {
  $map = @{}
  foreach ($line in [System.IO.File]::ReadAllLines($file)) {
    if ($line -match '^([^#=\s]+)=(.*)$') { $map[$matches[1]] = $matches[2] }
  }
  return $map
}
if ($CheckOnly) {
  $map = Get-EnvMap $envPath
  Write-Host 'BLACK HOLE CUP - status Mercado Pago (sem mostrar credenciais)' -ForegroundColor Cyan
  foreach ($key in @('MP_ACCESS_TOKEN','MP_WEBHOOK_SECRET','PUBLIC_BASE_URL')) {
    $state = if ($map.ContainsKey($key) -and $map[$key]) { 'configurado' } else { 'pendente' }
    Write-Host ($key + ': ' + $state)
  }
  Write-Host ('MP_SANDBOX: ' + $map['MP_SANDBOX'])
  exit 0
}
Write-Host 'Configurar Mercado Pago em MODO TESTE' -ForegroundColor Cyan
Write-Host 'Use SOMENTE credenciais do ambiente TESTE no portal Mercado Pago.'
Write-Host 'As credenciais sao digitadas localmente, sem exibir caracteres na tela.'
$tokenSecure = Read-Host 'Access Token de TESTE (APP_USR...)' -AsSecureString
$secretSecure = Read-Host 'Assinatura secreta de Webhooks' -AsSecureString
$publicUrl = (Read-Host 'URL publica HTTPS do site (sem /webhooks/mercadopago)').Trim().TrimEnd('/')
$token = [System.Net.NetworkCredential]::new('', $tokenSecure).Password.Trim()
$secret = [System.Net.NetworkCredential]::new('', $secretSecure).Password.Trim()
if (!$token.StartsWith('APP_USR')) { throw 'Token parece incorreto: use as credenciais de TESTE APP_USR do Mercado Pago.' }
if ($secret.Length -lt 16) { throw 'Assinatura secreta ausente ou muito curta.' }
$uri = $null
if (![System.Uri]::TryCreate($publicUrl, [System.UriKind]::Absolute, [ref]$uri)) { throw 'URL invalida.' }
if ($uri.Scheme -ne 'https' -or $uri.Host -eq 'localhost' -or $uri.Host -eq '127.0.0.1' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) {
  throw 'Informe uma URL publica HTTPS, sem usuario, consulta ou fragmento.'
}
$updates = @{
  MP_ACCESS_TOKEN = $token
  MP_WEBHOOK_SECRET = $secret
  PUBLIC_BASE_URL = $publicUrl
  MP_SANDBOX = 'true'
}
$rows = [System.Collections.Generic.List[string]]::new()
$seen = [System.Collections.Generic.HashSet[string]]::new()
foreach ($line in [System.IO.File]::ReadAllLines($envPath)) {
  if ($line -match '^([^#=\s]+)=') {
    $key = $matches[1]
    if ($updates.ContainsKey($key)) {
      if ($seen.Add($key)) { $rows.Add($key + '=' + $updates[$key]) }
      continue
    }
  }
  $rows.Add($line)
}
foreach ($key in $updates.Keys) { if ($seen.Add($key)) { $rows.Add($key + '=' + $updates[$key]) } }
$tmp = $envPath + '.updating'
try {
  [System.IO.File]::WriteAllLines($tmp, $rows, [System.Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath $tmp -Destination $envPath -Force
} finally {
  if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
}
$token = $null
$secret = $null
Write-Host 'Credenciais salvas apenas no arquivo .env local (ignorado pelo Git).' -ForegroundColor Green
Write-Host ('Webhook para cadastrar no Mercado Pago: ' + $publicUrl + '/webhooks/mercadopago')
Write-Host 'Reinicie o bot para carregar as configuracoes. Nao habilite producao sem homologacao.'

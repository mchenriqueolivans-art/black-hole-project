# BLACK HOLE CUP - prepara credenciais de producao SEM ativar cobrancas.
# Este script deve ser executado interativamente no PC do proprietario.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
if (!(Test-Path -LiteralPath $envFile)) { throw 'Arquivo .env nao encontrado.' }

Write-Host ''
Write-Host 'BLACK HOLE CUP - Mercado Pago PRODUCAO (configuracao segura)' -ForegroundColor Cyan
Write-Host 'Aplicacao esperada: BLACK HOLE CUP / App ID 1489382665394111.'
Write-Host 'Este script NAO ativa cobrancas, NAO faz pagamentos e NAO publica o site.' -ForegroundColor Yellow
Write-Host 'Utilize SOMENTE credenciais de PRODUCAO da aplicacao acima.'
Write-Host ''
$secureToken = Read-Host 'Access Token de PRODUCAO (caracteres ocultos)' -AsSecureString
$secureSignature = Read-Host 'Assinatura secreta do webhook de PRODUCAO (caracteres ocultos)' -AsSecureString
$baseUrl = (Read-Host 'Dominio HTTPS publico e permanente (ex. https://cup.seudominio.com.br)').Trim().TrimEnd('/')
$token = [System.Net.NetworkCredential]::new('', $secureToken).Password.Trim()
$signature = [System.Net.NetworkCredential]::new('', $secureSignature).Password.Trim()
if ($token.Length -lt 25 -or !$token.StartsWith('APP_USR')) {
  throw 'Access Token ausente ou fora do formato esperado.'
}
if ($signature.Length -lt 20) { throw 'Assinatura secreta muito curta ou ausente.' }
$uri = $null
if (![Uri]::TryCreate($baseUrl,[UriKind]::Absolute,[ref]$uri)) { throw 'Dominio informado invalido.' }
if ($uri.Scheme -ne 'https' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or
    $uri.HostNameType -ne [UriHostNameType]::Dns -or !$uri.DnsSafeHost.Contains('.')) {
  throw 'Informe um dominio DNS publico e HTTPS, sem credenciais, parametros ou fragmentos.'
}
$hostName = $uri.DnsSafeHost.ToLowerInvariant()
$blocked = @('localhost','local','test','invalid','internal','example','example.com','example.net','example.org',
  'trycloudflare.com','ngrok-free.app','ngrok.io')
foreach ($suffix in $blocked) {
  if ($hostName -eq $suffix -or $hostName.EndsWith('.'+$suffix)) {
    throw 'Dominios temporarios, de exemplo ou locais nao sao aceitos para producao.'
  }
}
Write-Host 'Consultando a conta recebedora pela API oficial (sem exibir o token)...'
try {
  $identity = Invoke-RestMethod -Method Get -Uri 'https://api.mercadopago.com/users/me' `
    -Headers @{Authorization=('Bearer '+$token)} -TimeoutSec 20
} catch {
  throw 'Nao foi possivel validar o token pela API do Mercado Pago. Nenhum arquivo foi alterado.'
}
$collectorId = [string]$identity.id
if ($collectorId -notmatch '^\d{4,20}$') { throw 'API nao retornou identificador valido de recebedor.' }
Write-Host ('Conta recebedora verificada: ID '+$collectorId) -ForegroundColor Green
Write-Host 'IMPORTANTE: confirme no portal que as credenciais sao de PRODUCAO (nao de teste).' -ForegroundColor Yellow

$changes = @{
  'MP_ACCESS_TOKEN' = $token
  'MP_WEBHOOK_SECRET' = $signature
  'MP_COLLECTOR_ID' = $collectorId
  'MP_CREDENTIAL_MODE' = 'production'
  'MP_SANDBOX' = 'false'
  'PUBLIC_BASE_URL' = $baseUrl
  'MP_PAYMENTS_ENABLED' = 'false'
}
$lines = [IO.File]::ReadAllLines($envFile)
$seen = [System.Collections.Generic.HashSet[string]]::new()
$out = [System.Collections.Generic.List[string]]::new()
foreach ($line in $lines) {
  if ($line -match '^([^#=\s]+)=') {
    $key = $matches[1]
    if ($changes.ContainsKey($key)) {
      if ($seen.Add($key)) { $out.Add($key+'='+$changes[$key]) }
      continue
    }
  }
  $out.Add($line)
}
foreach ($key in $changes.Keys) {
  if ($seen.Add($key)) { $out.Add($key+'='+$changes[$key]) }
}
$temp = $envFile+'.new'
try {
  [IO.File]::WriteAllLines($temp,$out,[Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath $temp -Destination $envFile -Force
} finally {
  if (Test-Path -LiteralPath $temp) {Remove-Item -LiteralPath $temp -Force}
  $token = $null
  $signature = $null
}
Write-Host ''
Write-Host 'Configuracao salva localmente. Pagamentos continuam DESATIVADOS.' -ForegroundColor Green
Write-Host ('Webhook de producao a cadastrar: '+$baseUrl+'/webhooks/mercadopago')
Write-Host 'Nao altere MP_PAYMENTS_ENABLED antes de testar dominio, webhook, reinicio e pagamento controlado.'

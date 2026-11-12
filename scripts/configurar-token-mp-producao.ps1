# BLACK HOLE CUP - validacao de credencial de producao com interface privada.
# O token e inserido somente na janela local; nao e enviado a comandos remotos.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root '.env'
if (!(Test-Path -LiteralPath $envPath)) {
  [System.Windows.Forms.MessageBox]::Show('Arquivo .env nao localizado no projeto.','BLACK HOLE CUP') | Out-Null
  exit 1
}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$form = New-Object System.Windows.Forms.Form
$form.Text = 'BLACK HOLE CUP - Mercado Pago Producao'
$form.Size = New-Object System.Drawing.Size(660,310)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.TopMost = $true
$form.BackColor = [System.Drawing.Color]::FromArgb(247,248,251)

$title = New-Object System.Windows.Forms.Label
$title.Text = 'Configurar Access Token de PRODUCAO'
$title.Location = New-Object System.Drawing.Point(20,18)
$title.Size = New-Object System.Drawing.Size(590,35)
$title.Font = New-Object System.Drawing.Font('Segoe UI',14,[System.Drawing.FontStyle]::Bold)
$form.Controls.Add($title)

$info = New-Object System.Windows.Forms.Label
$info.Text = 'Copie o token no Mercado Pago Developers e cole abaixo. Nunca envie pelo chat.'
$info.Location = New-Object System.Drawing.Point(20,57)
$info.Size = New-Object System.Drawing.Size(600,22)
$form.Controls.Add($info)

$field = New-Object System.Windows.Forms.TextBox
$field.Location = New-Object System.Drawing.Point(20,88)
$field.Size = New-Object System.Drawing.Size(590,32)
$field.Font = New-Object System.Drawing.Font('Consolas',11)
$field.UseSystemPasswordChar = $true
$form.Controls.Add($field)

$info2 = New-Object System.Windows.Forms.Label
$info2.Text = 'O programa verifica a conta recebedora e salva no .env privado. Pagamentos continuam desligados.'
$info2.Location = New-Object System.Drawing.Point(20,132)
$info2.Size = New-Object System.Drawing.Size(600,35)
$form.Controls.Add($info2)

$button = New-Object System.Windows.Forms.Button
$button.Text = 'Validar token e salvar localmente'
$button.Location = New-Object System.Drawing.Point(20,182)
$button.Size = New-Object System.Drawing.Size(285,40)
$button.BackColor = [System.Drawing.Color]::FromArgb(35,42,61)
$button.ForeColor = [System.Drawing.Color]::White
$form.Controls.Add($button)

$cancel = New-Object System.Windows.Forms.Button
$cancel.Text = 'Cancelar'
$cancel.Location = New-Object System.Drawing.Point(325,182)
$cancel.Size = New-Object System.Drawing.Size(125,40)
$form.Controls.Add($cancel)
$cancel.Add_Click({$form.Close()})

$button.Add_Click({
  $button.Enabled = $false
  $token = $field.Text.Trim()
  try {
    if (!$token.StartsWith('APP_USR-') -or $token.Length -lt 25) {
      throw 'Token invalido: copie o Access Token na aba PRODUCAO do Mercado Pago.'
    }
    $res = Invoke-RestMethod -Uri 'https://api.mercadopago.com/users/me' -Method Get -Headers @{Authorization=('Bearer '+$token)} -TimeoutSec 25
    $collectorId=[string]$res.id
    if ($collectorId -notmatch '^\d{4,20}$') {
      throw 'A API nao confirmou a identidade da conta recebedora.'
    }
    $updates=@{
      MP_ACCESS_TOKEN=$token
      MP_COLLECTOR_ID=$collectorId
      MP_CREDENTIAL_MODE='production'
      MP_PAYMENTS_ENABLED='false'
      MP_SANDBOX='false'
    }
    $lines=[IO.File]::ReadAllLines($envPath)
    $out=[System.Collections.Generic.List[string]]::new()
    $seen=[System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach($line in $lines) {
      if ($line -match '^([A-Za-z_][A-Za-z0-9_]*)=') {
        $key=$matches[1]
        if ($updates.ContainsKey($key)) {
          if ($seen.Add($key)) {$out.Add($key+'='+$updates[$key])}
          continue
        }
      }
      $out.Add($line)
    }
    foreach($key in $updates.Keys) {if ($seen.Add($key)) {$out.Add($key+'='+$updates[$key])}}
    $tmp=$envPath+'.mp-token-new'
    try {
      [IO.File]::WriteAllLines($tmp,$out,[Text.UTF8Encoding]::new($false))
      Move-Item -LiteralPath $tmp -Destination $envPath -Force
    } finally {
      if (Test-Path -LiteralPath $tmp) {Remove-Item -LiteralPath $tmp -Force}
    }
    $field.Clear()
    $token=$null
    [System.Windows.Forms.MessageBox]::Show(
      'Conta recebedora verificada na API. Credencial salva somente no PC. Pagamentos ainda DESATIVADOS.',
      'BLACK HOLE CUP: configuracao concluida','OK','Information') | Out-Null
    $form.Close()
  } catch {
    $field.Clear()
    $token=$null
    [System.Windows.Forms.MessageBox]::Show(
      'Nao foi possivel validar ou salvar o token. Confira a aba PRODUCAO e a conexao com a API. '+$_.Exception.Message,
      'BLACK HOLE CUP: atencao','OK','Warning') | Out-Null
  } finally {$button.Enabled=$true}
})
[void]$form.ShowDialog()

# BLACK HOLE CUP: configurar OAuth Discord na Square Cloud sem compartilhar segredo.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$clientId=& node -e "const c=require(process.argv[1]).config;process.stdout.write(c.clientId)" (Join-Path $root 'src\config.js')
if($LASTEXITCODE -ne 0 -or $clientId -notmatch '^\d{16,22}$'){throw 'DISCORD_CLIENT_ID indisponivel'}
$callback='https://blackholecup-bot.squareweb.app/admin/callback'
$portal='https://discord.com/developers/applications/'+$clientId+'/oauth2'
$appId='8f2e883d4bd0463391fddad4c57170f4'

$form=New-Object System.Windows.Forms.Form
$form.Text='BLACK HOLE CUP - Discord OAuth (Square Cloud)'
$form.Size=New-Object System.Drawing.Size(760,375)
$form.StartPosition='CenterScreen'
$form.FormBorderStyle='FixedDialog'
$form.MaximizeBox=$false
$form.TopMost=$true
$form.BackColor=[System.Drawing.Color]::FromArgb(247,248,252)
$heading=New-Object System.Windows.Forms.Label
$heading.Text='Ativar login administrativo pelo Discord'
$heading.Location=New-Object System.Drawing.Point(20,18)
$heading.Size=New-Object System.Drawing.Size(710,34)
$heading.Font=New-Object System.Drawing.Font('Segoe UI',14,[System.Drawing.FontStyle]::Bold)
$form.Controls.Add($heading)
$instructions=New-Object System.Windows.Forms.Label
$instructions.Text='1) Abra o Developer Portal, salve esta URL em OAuth2 > Redirects e copie o Client Secret.'
$instructions.Location=New-Object System.Drawing.Point(20,62)
$instructions.Size=New-Object System.Drawing.Size(715,38)
$form.Controls.Add($instructions)
$url=New-Object System.Windows.Forms.TextBox
$url.Location=New-Object System.Drawing.Point(20,104)
$url.Size=New-Object System.Drawing.Size(600,27)
$url.Text=$callback
$url.ReadOnly=$true
$form.Controls.Add($url)
$copy=New-Object System.Windows.Forms.Button
$copy.Text='Copiar URL'
$copy.Location=New-Object System.Drawing.Point(630,103)
$copy.Size=New-Object System.Drawing.Size(95,28)
$copy.Add_Click({[System.Windows.Forms.Clipboard]::SetText($callback)})
$form.Controls.Add($copy)
$portalButton=New-Object System.Windows.Forms.Button
$portalButton.Text='Abrir Discord Developer Portal'
$portalButton.Location=New-Object System.Drawing.Point(20,144)
$portalButton.Size=New-Object System.Drawing.Size(270,30)
$portalButton.Add_Click({Start-Process -FilePath $portal})
$form.Controls.Add($portalButton)
$subtitle=New-Object System.Windows.Forms.Label
$subtitle.Text='2) Cole o Client Secret abaixo (campo protegido). Nao e o token do bot.'
$subtitle.Location=New-Object System.Drawing.Point(20,191)
$subtitle.Size=New-Object System.Drawing.Size(710,27)
$form.Controls.Add($subtitle)
$field=New-Object System.Windows.Forms.TextBox
$field.Location=New-Object System.Drawing.Point(20,223)
$field.Size=New-Object System.Drawing.Size(705,30)
$field.UseSystemPasswordChar=$true
$field.Font=New-Object System.Drawing.Font('Consolas',11)
$form.Controls.Add($field)
$save=New-Object System.Windows.Forms.Button
$save.Text='Salvar Client Secret na Square Cloud'
$save.Location=New-Object System.Drawing.Point(20,275)
$save.Size=New-Object System.Drawing.Size(330,42)
$save.BackColor=[System.Drawing.Color]::FromArgb(31,40,59)
$save.ForeColor=[System.Drawing.Color]::White
$form.Controls.Add($save)
$close=New-Object System.Windows.Forms.Button
$close.Text='Agora nao'
$close.Location=New-Object System.Drawing.Point(368,275)
$close.Size=New-Object System.Drawing.Size(140,42)
$close.Add_Click({$form.Close()})
$form.Controls.Add($close)
$save.Add_Click({
  $save.Enabled=$false
  $tmp=$null
  try {
    $secret=$field.Text.Trim()
    if($secret -notmatch '^[A-Za-z0-9._-]{20,256}$'){
      throw 'Client Secret invalido. Copie em OAuth2 > General, no Discord Developer Portal.'
    }
    $tmp=Join-Path ([IO.Path]::GetTempPath()) ('blackholecup-discord-oauth-'+[Guid]::NewGuid().ToString('N')+'.env')
    [IO.File]::WriteAllText($tmp,('DISCORD_CLIENT_SECRET='+$secret+[Environment]::NewLine),[Text.UTF8Encoding]::new($false))
    & squarecloud app env set --app $appId --from-file $tmp 2>&1 | Out-Null
    if($LASTEXITCODE -ne 0){throw 'Square Cloud recusou o Client Secret; tente novamente.'}
    & squarecloud app restart $appId 2>&1 | Out-Null
    if($LASTEXITCODE -ne 0){throw 'Chave enviada, mas reinicio falhou; verifique o painel.'}
    [System.Windows.Forms.MessageBox]::Show('Client Secret salvo. Confira se a URL foi adicionada em OAuth2 Redirects no Discord. Pagamentos continuam DESLIGADOS.','BLACK HOLE CUP','OK','Information')|Out-Null
    $form.Close()
  } catch {
    [System.Windows.Forms.MessageBox]::Show('Nao foi possivel concluir: '+$_.Exception.Message,'BLACK HOLE CUP','OK','Warning')|Out-Null
  } finally {
    $field.Clear()
    $secret=$null
    if($tmp -and (Test-Path -LiteralPath $tmp)){Remove-Item -LiteralPath $tmp -Force}
    $save.Enabled=$true
  }
})
[void]$form.ShowDialog()

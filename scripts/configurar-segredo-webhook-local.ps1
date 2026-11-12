# BLACK HOLE CUP - insere assinatura secreta do Mercado Pago SOMENTE no PC local.
# O aplicativo apenas grava .env, sem ativar cobranças nem transmitir a chave.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$root=Split-Path -Parent $PSScriptRoot
$envPath=Join-Path $root '.env'
if(!(Test-Path -LiteralPath $envPath)){
  [System.Windows.Forms.MessageBox]::Show('Arquivo .env não encontrado.','BLACK HOLE CUP')|Out-Null
  exit 1
}
$form=New-Object System.Windows.Forms.Form
$form.Text='BLACK HOLE CUP - Segredo do webhook'
$form.Size=New-Object System.Drawing.Size(660,300)
$form.StartPosition='CenterScreen'
$form.FormBorderStyle='FixedDialog'
$form.MaximizeBox=$false
$form.TopMost=$true
$form.BackColor=[System.Drawing.Color]::FromArgb(247,248,251)

$title=New-Object System.Windows.Forms.Label
$title.Text='Configurar assinatura secreta do Mercado Pago'
$title.Location=New-Object System.Drawing.Point(20,18)
$title.Size=New-Object System.Drawing.Size(610,36)
$title.Font=New-Object System.Drawing.Font('Segoe UI',13,[System.Drawing.FontStyle]::Bold)
$form.Controls.Add($title)

$instructions=New-Object System.Windows.Forms.Label
$instructions.Text='Copie a assinatura em Webhooks > Produção e cole abaixo. Não envie pelo chat.'
$instructions.Location=New-Object System.Drawing.Point(20,60)
$instructions.Size=New-Object System.Drawing.Size(600,28)
$form.Controls.Add($instructions)

$field=New-Object System.Windows.Forms.TextBox
$field.Location=New-Object System.Drawing.Point(20,95)
$field.Size=New-Object System.Drawing.Size(595,30)
$field.UseSystemPasswordChar=$true
$field.Font=New-Object System.Drawing.Font('Consolas',11)
$form.Controls.Add($field)

$caption=New-Object System.Windows.Forms.Label
$caption.Text='A assinatura fica apenas no .env. As cobranças continuam desativadas.'
$caption.Location=New-Object System.Drawing.Point(20,141)
$caption.Size=New-Object System.Drawing.Size(600,28)
$form.Controls.Add($caption)

$save=New-Object System.Windows.Forms.Button
$save.Text='Salvar assinatura no PC'
$save.Location=New-Object System.Drawing.Point(20,184)
$save.Size=New-Object System.Drawing.Size(270,42)
$save.BackColor=[System.Drawing.Color]::FromArgb(35,42,61)
$save.ForeColor=[System.Drawing.Color]::White
$form.Controls.Add($save)
$cancel=New-Object System.Windows.Forms.Button
$cancel.Text='Cancelar'
$cancel.Location=New-Object System.Drawing.Point(310,184)
$cancel.Size=New-Object System.Drawing.Size(130,42)
$form.Controls.Add($cancel)
$cancel.Add_Click({$form.Close()})

$save.Add_Click({
  $save.Enabled=$false
  try {
    $signature=$field.Text.Trim()
    if($signature.Length -lt 20 -or $signature.Length -gt 1024){
      throw 'Copie a assinatura secreta do webhook de produção, não o Access Token.'
    }
    $lines=[IO.File]::ReadAllLines($envPath)
    $out=[System.Collections.Generic.List[string]]::new()
    $updated=$false
    foreach($line in $lines) {
      if($line -match '^MP_WEBHOOK_SECRET=') {
        if(!$updated) {$out.Add('MP_WEBHOOK_SECRET='+$signature);$updated=$true}
        continue
      }
      if($line -match '^MP_PAYMENTS_ENABLED=') {
        $out.Add('MP_PAYMENTS_ENABLED=false')
        continue
      }
      $out.Add($line)
    }
    if(!$updated) {$out.Add('MP_WEBHOOK_SECRET='+$signature)}
    if(-not ($out -match '^MP_PAYMENTS_ENABLED=')) {$out.Add('MP_PAYMENTS_ENABLED=false')}
    $tmp=$envPath+'.signature-new'
    try {
      [IO.File]::WriteAllLines($tmp,$out,[Text.UTF8Encoding]::new($false))
      Move-Item -LiteralPath $tmp -Destination $envPath -Force
    } finally {
      if(Test-Path -LiteralPath $tmp){Remove-Item -LiteralPath $tmp -Force}
    }
    $field.Clear()
    $signature=$null
    [System.Windows.Forms.MessageBox]::Show('Assinatura salva no PC. Pagamentos continuam DESATIVADOS.','BLACK HOLE CUP','OK','Information')|Out-Null
    $form.Close()
  } catch {
    $field.Clear()
    $signature=$null
    [System.Windows.Forms.MessageBox]::Show('Não foi possível salvar a assinatura. '+$_.Exception.Message,'BLACK HOLE CUP','OK','Warning')|Out-Null
  } finally {$save.Enabled=$true}
})
[void]$form.ShowDialog()

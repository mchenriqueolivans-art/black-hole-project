# Hidra 1.17.0 (v1.19): le o TimeDateStamp (cabecalho COFF) dos apphost.exe / singlefilehost.exe do .NET instalados
# neste PC (packs do SDK e cache do NuGet) e imprime as linhas para PeStampRules.Denylist.
# Motivo: todo app .NET "comum" sai com a MESMA data de compilacao do apphost da versao do SDK; casar essa data
# com uma familia de cheat acusaria qualquer programa .NET. So le arquivos; nao baixa nada.
# Uso: powershell -ExecutionPolicy Bypass -File tools\datas-apphost.ps1
$roots = @(
  (Join-Path $env:ProgramFiles 'dotnet\packs'),
  (Join-Path ${env:ProgramFiles(x86)} 'dotnet\packs'),
  (Join-Path $env:USERPROFILE '.nuget\packages')
) | Where-Object { $_ -and (Test-Path $_) }

$seen = @{}
foreach ($root in $roots) {
  Get-ChildItem -Path $root -Recurse -File -Include 'apphost.exe','singlefilehost.exe' -ErrorAction SilentlyContinue | ForEach-Object {
    $b = [System.IO.File]::ReadAllBytes($_.FullName)
    if ($b.Length -lt 0x40 -or $b[0] -ne 0x4D -or $b[1] -ne 0x5A) { return }
    $pe = [BitConverter]::ToInt32($b, 0x3C)
    if ($pe -lt 0 -or $pe + 24 -gt $b.Length) { return }
    $ts = [BitConverter]::ToUInt32($b, $pe + 8)
    $maq = [BitConverter]::ToUInt16($b, $pe + 4)
    $key = '{0:X8}' -f $ts
    if (-not $seen.ContainsKey($key)) { $seen[$key] = @() }
    $seen[$key] += ('{0} (maq {1})' -f ($_.FullName.Replace($env:USERPROFILE, '%USERPROFILE%')), $maq)
  }
}
foreach ($k in ($seen.Keys | Sort-Object)) {
  $when = [DateTimeOffset]::FromUnixTimeSeconds([Convert]::ToUInt32($k, 16)).UtcDateTime.ToString('yyyy-MM-dd HH:mm:ss')
  "        0x$k, // $when UTC: " + ($seen[$k] -join '; ')
}

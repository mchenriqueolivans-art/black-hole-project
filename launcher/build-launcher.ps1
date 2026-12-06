<#
.SYNOPSIS
  Compila o lancador nativo HidraAC-Iniciar.exe com o MSVC (Visual Studio 2022). Nao roda nada do que compila.

.DESCRIPTION
  O lancador (launcher.c) limpa do ambiente CORECLR_*, COREHOST_*, DOTNET_*, COMPlus_*, COR_ENABLE_PROFILING e
  COR_PROFILER* e abre o HidraAC.exe da mesma pasta. As tarefas agendadas apontam para ele quando ele esta ao lado
  do exe instalado (Platform/Launcher.cs), entao o profiler do .NET nunca carrega no Hidra elevado.

  Publicacao: rodar ANTES do "dotnet publish -p:PublishSingleFile=true". A saida padrao e launcher\bin\HidraAC-Iniciar.exe,
  que o HidraAC.csproj embute no exe unico (recurso HidraAC.launcher.exe); o Hidra instalado grava o lancador em
  Arquivos de Programas\HidraAC na primeira abertura. Sem este passo o Hidra publicado funciona como antes (tarefas
  apontando direto para o HidraAC.exe) e o publish avisa.

  -Test: variante SO para conferir o lancador sem administrador: manifesto asInvoker, sem janelas de erro, e compila
  antes o filho de teste (test\dummy_child.c) como HidraAC.exe na mesma pasta. Nunca usar na publicacao.

.PARAMETER OutputDirectory
  Pasta de saida. Padrao: launcher\bin. Com -Test e obrigatoria (e nunca pode ser launcher\bin).
#>
[CmdletBinding()]
param(
    [string]$OutputDirectory,
    [string]$Version,
    [string]$BuildDirectory,
    [switch]$Test
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$repo = Split-Path $here -Parent
$exeName = 'HidraAC-Iniciar.exe'
$defaultOut = Join-Path $here 'bin'

$vcvars = @(Get-ChildItem -Path 'C:\Program Files\Microsoft Visual Studio\2022\*\VC\Auxiliary\Build\vcvars64.bat' -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty FullName)
if ($vcvars.Count -eq 0) { throw 'vcvars64.bat do Visual Studio 2022 nao encontrado (instale "Desenvolvimento para desktop com C++").' }
$vcvars = $vcvars[0]

if (-not $OutputDirectory) {
    if ($Test) { throw 'Com -Test informe -OutputDirectory (pasta temporaria).' }
    $OutputDirectory = $defaultOut
}
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
if ($Test -and $OutputDirectory.TrimEnd('\') -ieq ([IO.Path]::GetFullPath($defaultOut)).TrimEnd('\')) {
    throw 'O build de teste nunca vai para launcher\bin (seria embutido no Hidra).'
}
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
if (-not $BuildDirectory) { $BuildDirectory = Join-Path ([IO.Path]::GetTempPath()) ('hidra-launcher-' + [Guid]::NewGuid().ToString('N')) }
New-Item -ItemType Directory -Force -Path $BuildDirectory | Out-Null

if (-not $Version) {
    $csproj = Get-Content -LiteralPath (Join-Path $repo 'src\HidraAC\HidraAC.csproj') -Raw
    $match = [regex]::Match($csproj, '<Version>([0-9.]+)</Version>')
    $Version = if ($match.Success) { $match.Groups[1].Value } else { '1.0.0' }
}

function Invoke-Msvc([string[]]$Commands) {
    $script = Join-Path $BuildDirectory ('build-' + [Guid]::NewGuid().ToString('N') + '.cmd')
    $lines = @('@echo off', ('call "{0}" >nul 2>&1' -f $vcvars), ('cd /d "{0}"' -f $BuildDirectory)) +
             ($Commands | ForEach-Object { $_ + ' || exit /b 1' })
    Set-Content -LiteralPath $script -Value $lines -Encoding ASCII
    & (Join-Path $env:SystemRoot 'System32\cmd.exe') /d /c ('"' + $script + '"') | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "MSVC falhou (codigo $LASTEXITCODE)." }
}

$common = '/nologo /O2 /W4 /WX /MT /GS /guard:cf /sdl /DUNICODE /D_UNICODE /DNDEBUG'
# GUI (sem console), DLLs dependentes so do System32 (0x800 = LOAD_LIBRARY_SEARCH_SYSTEM32).
$link = '/link /SUBSYSTEM:WINDOWS /DYNAMICBASE /NXCOMPAT /HIGHENTROPYVA /CETCOMPAT /GUARD:CF /DEPENDENTLOADFLAG:0x800 /MANIFEST:NO'

if ($Test) {
    $child = Join-Path $here 'test\dummy_child.c'
    Invoke-Msvc @(('cl {0} "{1}" /Fe:"{2}" {3}' -f $common, $child, (Join-Path $OutputDirectory 'HidraAC.exe'), $link))
}

$parts = $Version.Split('.') + @('0', '0', '0', '0')
$numeric = ($parts[0..3] | ForEach-Object { [int]$_ }) -join ','
$manifest = Join-Path $here ($(if ($Test) { 'launcher.test.manifest' } else { 'launcher.manifest' }))
$icon = Join-Path $repo 'src\HidraAC\Assets\hidra.ico'
function RcPath([string]$path) { $path.Replace('\', '\\') }
$rc = @('#include <winres.h>')
if (Test-Path -LiteralPath $icon) { $rc += ('1 ICON "{0}"' -f (RcPath $icon)) }
$rc += @(
    ('1 24 "{0}"' -f (RcPath $manifest)),
    'VS_VERSION_INFO VERSIONINFO',
    (' FILEVERSION {0}' -f $numeric),
    (' PRODUCTVERSION {0}' -f $numeric),
    ' FILEFLAGSMASK 0x3fL', ' FILEFLAGS 0x0L', ' FILEOS VOS_NT_WINDOWS32', ' FILETYPE VFT_APP', ' FILESUBTYPE 0x0L',
    'BEGIN', '  BLOCK "StringFileInfo"', '  BEGIN', '    BLOCK "000004b0"', '    BEGIN',
    '      VALUE "CompanyName", "BLACK HOLE Esports"',
    '      VALUE "FileDescription", "Hidra AC - lancador"',
    ('      VALUE "FileVersion", "{0}"' -f ($parts[0..3] -join '.')),
    '      VALUE "InternalName", "HidraAC-Iniciar"',
    '      VALUE "LegalCopyright", "BLACK HOLE Esports"',
    ('      VALUE "OriginalFilename", "{0}"' -f $exeName),
    '      VALUE "ProductName", "Hidra AC"',
    ('      VALUE "ProductVersion", "{0}"' -f $Version),
    '    END', '  END', '  BLOCK "VarFileInfo"', '  BEGIN', '    VALUE "Translation", 0x0, 1200', '  END', 'END'
)
Set-Content -LiteralPath (Join-Path $BuildDirectory 'launcher.rc') -Value $rc -Encoding ASCII

$defines = if ($Test) { '/DLAUNCHER_NO_UI' } else { '' }
$exe = Join-Path $OutputDirectory $exeName
Invoke-Msvc @(
    'rc /nologo /fo launcher.res launcher.rc',
    ('cl {0} {1} "{2}" launcher.res /Fe:"{3}" {4}' -f $common, $defines, (Join-Path $here 'launcher.c'), $exe, $link)
)
if (-not (Test-Path -LiteralPath $exe)) { throw "$exeName (lancador) nao foi gerado." }
Remove-Item -LiteralPath $BuildDirectory -Recurse -Force -ErrorAction SilentlyContinue
Write-Host "Lancador gerado: $exe (versao $Version)"

# Homologacao: verifica backup ZIP do Square Cloud sem imprimir dados pessoais.
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$dir=Join-Path $project '_backups\squarecloud-post-community-20261109'
$zip=Get-ChildItem -LiteralPath $dir -Filter '*.zip' -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if(!$zip){throw 'ZIP_NAO_ENCONTRADO'}
$out=Join-Path $dir '_verify_db'
New-Item -ItemType Directory -Path $out -Force|Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead($zip.FullName)
try {
  foreach($name in @('winnerscup.sqlite','winnerscup.sqlite-wal','winnerscup.sqlite-shm')){
    $entry=$archive.Entries | Where-Object {$_.FullName -eq ('data/'+$name)} | Select-Object -First 1
    if($entry){
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $out $name),$true)
    }
  }
}finally{$archive.Dispose()}
$js=@'
"use strict";
const {DatabaseSync}=require("node:sqlite");
const db=new DatabaseSync(process.argv[2],{readOnly:true});
try{
 const names=["user_accounts","account_sessions","esports_guilds","esports_guild_members",
   "player_claims","tournaments","registrations"];
 const present=names.filter(name=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
 const result=db.prepare("PRAGMA quick_check").get().quick_check;
 console.log(JSON.stringify({backupConsistent:result==="ok",schemaTablesFound:present.length,schemaTablesExpected:names.length}));
 if(result!=="ok"||present.length!==names.length)process.exitCode=1;
}finally{db.close();}
'@
$script=Join-Path $out 'check-db.cjs'
[IO.File]::WriteAllText($script,$js,[Text.UTF8Encoding]::new($false))
& node $script (Join-Path $out 'winnerscup.sqlite')
if($LASTEXITCODE -ne 0){throw 'BACKUP_INTEGRITY_FAIL'}
Write-Output 'BACKUP_RESTORE_TEST=PASS'

"use strict";
/*
 * Backup do banco SQLite (Plano Mestre, Fase 1).
 *
 * Usa VACUUM INTO: gera uma cópia consistente mesmo com o site/bot rodando,
 * sem copiar arquivos -wal/-shm pela metade. Toda cópia é reaberta e
 * verificada antes de ser considerada válida.
 *
 * Uso:  npm run backup            (grava em BACKUP_DIR ou <pasta do banco>/backups)
 * Restaurar: pare o app, copie o arquivo de backup para o caminho de DB_PATH
 * e inicie de novo. Ver docs do Plano Mestre.
 *
 * Atenção: este backup fica no MESMO disco do banco. Cópia externa é item da Fase 12.
 */
const fs=require("node:fs");
const path=require("node:path");
const {DatabaseSync}=require("node:sqlite");

const PREFIX="winnerscup-";
const pad=n=>String(n).padStart(2,"0");
function stamp(date){
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth()+1)}${pad(date.getUTCDate())}-`+
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

/** Abre a cópia em modo leitura e confirma que está íntegra. */
function verifyBackup(file){
  const copy=new DatabaseSync(file,{readOnly:true});
  try{
    const integrity=copy.prepare("PRAGMA integrity_check").get().integrity_check;
    if(integrity!=="ok")throw new Error("Backup corrompido: "+integrity);
    const broken=copy.prepare("PRAGMA foreign_key_check").all().length;
    if(broken)throw new Error(`Backup com ${broken} referência(s) quebrada(s).`);
    const tables=copy.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name);
    const rows={};
    for(const name of tables)rows[name]=copy.prepare(`SELECT COUNT(*) n FROM "${name}"`).get().n;
    return {file,bytes:fs.statSync(file).size,tables:tables.length,rows};
  }finally{copy.close();}
}

function backupDatabase({db,dir,keep=14,now=new Date()}={}){
  if(!db||!dir)throw new Error("Informe o banco e a pasta de destino do backup.");
  if(!Number.isInteger(keep)||keep<1)throw new Error("keep deve ser um inteiro >= 1.");
  fs.mkdirSync(dir,{recursive:true});
  let file=path.join(dir,`${PREFIX}${stamp(now)}.sqlite`);
  for(let n=2;fs.existsSync(file);n++)file=path.join(dir,`${PREFIX}${stamp(now)}-${n}.sqlite`);
  db.prepare("VACUUM INTO ?").run(file);
  let report;
  try{report=verifyBackup(file);}
  catch(error){fs.rmSync(file,{force:true});throw error;}
  // Rotação: só remove backups antigos DEPOIS que o novo foi verificado.
  const old=fs.readdirSync(dir).filter(f=>f.startsWith(PREFIX)&&f.endsWith(".sqlite")).sort().reverse().slice(keep);
  for(const f of old)fs.rmSync(path.join(dir,f),{force:true});
  return {...report,removed:old.length};
}

/**
 * Agenda backups periódicos enquanto o app roda. Faz um backup logo após subir
 * (atrasado alguns segundos) e depois a cada intervalo. Retorna stop().
 * Atenção: os backups ficam no MESMO disco; cópia externa é item futuro.
 */
function scheduleBackups({db,dir,intervalHours,keep=14,log=console.info}={}){
  const hours=Number(intervalHours);
  if(!db||!dir||!Number.isFinite(hours)||hours<=0) return {stop(){}};
  const run=()=>{
    try{const r=backupDatabase({db,dir,keep});log(`[BACKUP] ${r.file} (${r.bytes} bytes, ${r.removed} removido(s))`);}
    catch(error){console.error("[BACKUP] falhou:",error.message);}
  };
  const first=setTimeout(run,10000);          // logo após o boot
  const timer=setInterval(run,hours*3600*1000);
  first.unref&&first.unref();timer.unref&&timer.unref();
  return {stop(){clearTimeout(first);clearInterval(timer);}};
}

module.exports={backupDatabase,verifyBackup,scheduleBackups};

if(require.main===module){
  const {config}=require("./config");
  const store=require("./store");
  const dir=path.resolve(process.env.BACKUP_DIR||path.join(path.dirname(config.dbPath),"backups"));
  try{
    const r=backupDatabase({db:store.db,dir});
    console.info(`[BACKUP] OK ${r.file} (${r.bytes} bytes, ${r.tables} tabelas, ${r.removed} antigo(s) removido(s))`);
  }catch(error){
    console.error("[BACKUP] FALHOU:",error.message);
    process.exitCode=1;
  }finally{store.db.close();}
}

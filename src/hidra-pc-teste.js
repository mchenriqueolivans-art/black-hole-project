"use strict";
/*
 * Hidra AC — PC de teste da staff (Fase 1, 2026-12-05).
 * Antes, para testar o Hidra (abrir um cheat, derrubar serviço, banir a si mesmo) a staff desligava o Hidra System
 * ou apagava tudo com "Limpar" — e com isso o resto dos PCs ficava sem vigia e a prova sumia. Agora o dono marca o
 * PC como "PC de teste" na página do jogador. Os achados desse PC continuam gravados, mas:
 *  - entram já descartados com a nota "PC de teste" → fora dos Alertas, do Suspeito e da análise automática;
 *  - não avisam o Discord, não banem sozinhos (Hacker confirmado) e não tocam o aviso de ban nos outros PCs;
 *  - banir a conta de teste não bane as peças do PC (o PC real do dono continua liberado);
 *  - o PC de teste nunca passa no portão da sala (não serve para jogar campeonato).
 * A marca cai sozinha em 7 dias. Só o dono marca (HIDRA_OWNER_IDS, padrão: o dono do BLACK HOLE).
 * Fica em hidra_settings('test_pcs') = {id_do_pc:{by,at,until}}.
 */
const store=require("./store");

const TEST_MS=7*24*60*60*1000;
const TEST_BY="hidra-teste";
const DEFAULT_OWNER="1005627760485597236";
const hidra=()=>require("./hidra-ac");

function owners(){
  const list=String(process.env.HIDRA_OWNER_IDS||"").split(",").map(x=>x.trim()).filter(x=>/^\d{16,22}$/.test(x));
  return new Set(list.length?list:[DEFAULT_OWNER]);
}
const canMark=adminId=>owners().has(String(adminId||""));

let cache=null;
function read(){
  if(cache&&Date.now()-cache.at<5000)return cache.map;
  let map={};
  try{
    const raw=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key='test_pcs'")?.value||"{}");
    if(raw&&typeof raw==="object"&&!Array.isArray(raw))map=raw;
  }catch{map={};}
  cache={at:Date.now(),map};
  return map;
}
function write(map,adminId,now){
  if(!Object.keys(map).length)store.run("DELETE FROM hidra_settings WHERE key='test_pcs'");
  else store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES('test_pcs',?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,JSON.stringify(map),String(adminId||""),now);
  cache=null;
}
/** Marca do PC (ou null se não é de teste / venceu). */
function testOf(deviceId,now=Date.now()){
  const t=read()[String(Number(deviceId))];
  return t&&Number(t.until)>now?{by:String(t.by||""),at:Number(t.at),until:Number(t.until)}:null;
}
const isTestDevice=(deviceId,now=Date.now())=>Boolean(testOf(deviceId,now));
/** A conta tem algum PC de teste marcado agora? */
function isTestAccount(discordId,now=Date.now()){
  const ids=Object.keys(read()).filter(id=>testOf(id,now));
  if(!ids.length)return false;
  return Boolean(store.row(`SELECT 1 x FROM hidra_devices WHERE discord_id=? AND id IN (${ids.map(()=>"?").join(",")}) LIMIT 1`,String(discordId||""),...ids.map(Number)));
}
function mark(adminId,deviceId,{now=Date.now()}={}){
  const H=hidra();
  if(!canMark(adminId))throw new H.HidraError(403,"owner_only","Só o dono pode marcar PC de teste.");
  const d=store.row("SELECT id,discord_id,device_name FROM hidra_devices WHERE id=? AND revoked_at IS NULL",Number(deviceId));
  if(!d)throw new H.HidraError(404,"not_found","PC não encontrado.");
  const map={...read()};
  map[String(d.id)]={by:String(adminId),at:now,until:now+TEST_MS};
  write(map,adminId,now);
  store.audit("hidra.test_pc.on",Number(d.id),String(adminId),(d.device_name||"PC")+" · "+d.discord_id+" · 7 dias");
}
function unmark(adminId,deviceId,{now=Date.now()}={}){
  const H=hidra();
  if(!canMark(adminId))throw new H.HidraError(403,"owner_only","Só o dono pode tirar a marca de PC de teste.");
  const map={...read()};
  if(!map[String(Number(deviceId))])return;
  delete map[String(Number(deviceId))];
  write(map,adminId,now);
  store.audit("hidra.test_pc.off",Number(deviceId),String(adminId),"");
}
/** Ids dos PCs de teste marcados agora (v1.19: ficam fora da estatistica de "data comum"). */
const testDeviceIds=(now=Date.now())=>Object.keys(read()).filter(id=>testOf(id,now)).map(Number);
/** Tira as marcas vencidas (chamado pela limpeza de hora em hora). */
function purgeExpired(now=Date.now()){
  const map=read(),next={};
  for(const [id,t] of Object.entries(map))if(Number(t?.until)>now)next[id]=t;
  if(Object.keys(next).length!==Object.keys(map).length)write(next,"hidra-auto",now);
}
/** Achados dos PCs de teste nas últimas horas (seção "PC de teste" dos Alertas). */
function recentFindings({now=Date.now(),hours=24,limit=50}={}){
  return store.all(`SELECT f.id,f.code,f.severity,f.label,f.detail,f.first_seen,f.last_seen,f.hits,d.device_name,f.discord_id
      FROM hidra_findings f LEFT JOIN hidra_devices d ON d.id=f.device_id
      WHERE f.decided_by=? AND f.last_seen>? ORDER BY f.last_seen DESC LIMIT ?`,TEST_BY,now-hours*3600000,Number(limit));
}

module.exports={TEST_BY,TEST_MS,owners,canMark,testOf,isTestDevice,isTestAccount,testDeviceIds,mark,unmark,purgeExpired,recentFindings};

"use strict";
/*
 * Hidra AC — falso alarme que ensina (Fase 1, 2026-12-05).
 * Antes, "Descartar" só fechava aquele alerta: na próxima conferência o mesmo programa inocente (overlay, driver de
 * mouse, pasta de instalador) acusava de novo, e a staff descartava de novo. Agora a staff pode marcar
 * "Não avisar mais" — neste PC ou em todos os PCs. O Hidra continua anotando (vira informativo na página do
 * jogador, com "falso alarme conhecido"), só não soma no Suspeito nem aparece nos Alertas.
 *
 * Nunca vale para: achado forte (cheat conhecido, texto de cheat, adulteração do Hidra...), eventos do próprio app
 * (APP_*, caiu/fechou/sumiu na partida) e qualquer coisa durante a análise da staff.
 * Fica em hidra_settings('exceptions') = [{id,key,code,label,sample,scope:"pc"|"todos",device_id,discord_id,by,at}].
 */
const crypto=require("node:crypto");
const store=require("./store");

const MAX_EXCEPTIONS=300;
const clip=(v,n)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,n);
const hidra=()=>require("./hidra-ac");

/** Mesma coisa = mesmo código + mesmo detalhe, sem a hora e o número do processo (mudam a cada vez). */
function keyOf(code,label,detail){
  const text=String(detail||label||"").toLowerCase().replace(/\//g,"\\")
    .replace(/\d{4}-\d{2}-\d{2}[ t]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?z?/g," ")
    .replace(/\bpid[ :=#]*\d+/g," ").replace(/\s+/g," ").trim();
  return String(code)+"|"+text;
}
/** Este tipo de alerta pode virar exceção? */
function canLearn(code){
  const c=String(code||"");
  const H=hidra();
  return Boolean(c)&&!c.startsWith("APP_")&&!H.NEVER_TRUSTED.has(c)&&!H.MATCH_CODES.has(c)&&c!=="MANUAL_SUSPECT";
}

let cache=null;
function list(){
  if(cache&&Date.now()-cache.at<5000)return cache.list;
  let out=[];
  try{
    const raw=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key='exceptions'")?.value||"[]");
    if(Array.isArray(raw))out=raw.filter(e=>e&&typeof e.key==="string"&&typeof e.id==="string"&&(e.scope==="pc"||e.scope==="todos"));
  }catch{out=[];}
  cache={at:Date.now(),list:out};
  return out;
}
function save(next,adminId,now){
  if(!next.length)store.run("DELETE FROM hidra_settings WHERE key='exceptions'");
  else store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES('exceptions',?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,JSON.stringify(next),String(adminId),now);
  cache=null;
}
/** Exceção que vale para este achado neste PC (ou null). */
function match(deviceId,code,label,detail){
  if(!canLearn(code))return null;
  const all=list();
  if(!all.length)return null;
  const key=keyOf(code,label,detail);
  return all.find(e=>e.key===key&&(e.scope==="todos"||Number(e.device_id)===Number(deviceId)))||null;
}

/**
 * "Não avisar mais" num alerta. Fecha esse alerta e os outros abertos iguais (no PC ou em todos) e guarda a exceção.
 * Devolve quantos alertas fechou.
 */
function learn(adminId,findingId,scope,{now=Date.now()}={}){
  const H=hidra();
  const where=scope==="todos"?"todos":scope==="pc"?"pc":null;
  if(!where)throw new H.HidraError(400,"invalid_scope","Escolha neste PC ou em todos os PCs.");
  const f=store.row("SELECT id,device_id,discord_id,code,severity,label,detail FROM hidra_findings WHERE id=?",Number(findingId));
  if(!f)throw new H.HidraError(404,"not_found","Alerta não encontrado.");
  if(!canLearn(f.code))throw new H.HidraError(400,"cannot_learn","Este tipo de alerta não pode ser ignorado (cheat conhecido, adulteração ou queda do Hidra). Use Descartar.");
  if(/^Durante a análise/.test(String(f.label||"")))throw new H.HidraError(400,"cannot_learn","Alerta da análise da staff não vira exceção. Use Descartar.");
  // Grave só pode ser calado no PC dele: "em todos" esconderia o mesmo programa de qualquer cheater.
  if(where==="todos"&&f.severity==="high")throw new H.HidraError(400,"high_all","Alerta grave só pode deixar de avisar neste PC, não em todos.");
  const detail=String(f.detail||"").replace(/ — (contexto do PC \(fora da partida\)|falso alarme conhecido)$/,"");
  const key=keyOf(f.code,f.label,detail);
  const all=list();
  const twin=all.find(e=>e.key===key&&(e.scope==="todos"||(where==="pc"&&Number(e.device_id)===Number(f.device_id))));
  if(!twin){
    if(all.length>=MAX_EXCEPTIONS)throw new H.HidraError(400,"too_many","Já são "+MAX_EXCEPTIONS+" falsos alarmes aprendidos. Remova alguns em Assinaturas.");
    // "Em todos" substitui as de um PC só com a mesma chave.
    const rest=where==="todos"?all.filter(e=>e.key!==key):all;
    rest.push({id:crypto.randomBytes(5).toString("hex"),key,code:f.code,label:clip(f.label,80),sample:clip(detail,160),scope:where,
      device_id:where==="pc"?Number(f.device_id):null,discord_id:where==="pc"?String(f.discord_id):null,by:String(adminId),at:now});
    save(rest,adminId,now);
  }
  // Fecha este e os iguais ainda abertos.
  const open=store.all(`SELECT id,code,label,detail FROM hidra_findings WHERE status='open' AND code=?${where==="pc"?" AND device_id=?":""}`,
    ...(where==="pc"?[f.code,f.device_id]:[f.code]));
  let closed=0;
  const note="Falso alarme: não avisar mais "+(where==="todos"?"(todos os PCs)":"(neste PC)");
  for(const o of open){
    const d=String(o.detail||"").replace(/ — (contexto do PC \(fora da partida\)|falso alarme conhecido)$/,"");
    if(o.id!==f.id&&keyOf(o.code,o.label,d)!==key)continue;
    closed+=store.run("UPDATE hidra_findings SET status='dismissed',decided_by=?,decided_at=?,note=? WHERE id=?",String(adminId),now,note,o.id).changes;
  }
  if(!open.some(o=>o.id===f.id))store.run("UPDATE hidra_findings SET status='dismissed',decided_by=?,decided_at=?,note=? WHERE id=? AND status<>'dismissed'",String(adminId),now,note,f.id);
  store.audit("hidra.exception.add",Number(f.id),String(adminId),(where==="todos"?"todos os PCs":"PC "+f.device_id)+": "+f.code+" "+clip(detail,120));
  return closed;
}
function remove(adminId,id,{now=Date.now()}={}){
  const H=hidra();
  const all=list();
  const ex=all.find(e=>e.id===String(id||""));
  if(!ex)throw new H.HidraError(404,"not_found","Exceção não encontrada.");
  save(all.filter(e=>e.id!==ex.id),adminId,now);
  store.audit("hidra.exception.remove",null,String(adminId),ex.code+" "+clip(ex.sample,120));
}
/** Para a tela: as exceções com o nome do PC/jogador, mais novas primeiro. */
function listForPanel(){
  return list().slice().sort((a,b)=>Number(b.at)-Number(a.at)).map(e=>{
    const d=e.device_id?store.row("SELECT device_name FROM hidra_devices WHERE id=?",Number(e.device_id)):null;
    return {...e,device_name:d?.device_name||null,player:e.discord_id?hidra().accountName(e.discord_id):null,by_name:hidra().accountName(e.by)};
  });
}

module.exports={keyOf,canLearn,match,learn,remove,list,listForPanel,MAX_EXCEPTIONS};

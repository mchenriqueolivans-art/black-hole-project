"use strict";
/*
 * Veredito automático do Hidra AC (Frente 2 do plano mestre, dono, 2026-12-02): "em vez de um painel onde ficamos
 * olhando, o anti-cheat vai trabalhar sozinho". Cada conta recebe um rótulo calculado na hora, sem cron:
 *   - Detectado: conta banida (inclui o ban automático de arquivo "Hacker confirmado");
 *   - Suspeito:  alertas abertos recentes que passam dos limites da staff, OU marcado "Suspeito de cheater" pela staff
 *                no painel de controle (hidra_suspects, dono 2026-12-04) → entra na Fila de revisão;
 *   - Limpo:     o resto.
 * Os alertas já incluem as regras da staff (RULE_MATCH) e as assinaturas, então o veredito é a soma de tudo.
 * Nada aqui pune: o veredito só organiza o trabalho. Banir continua sendo decisão da staff (ou "Hacker confirmado").
 * Os limites ficam em hidra_settings('verdict_limits') e mudam pelo painel, sem deploy (resto da Frente 1).
 */
const store=require("./store");
const hidra=require("./hidra-ac");

const DAY=86400000;
// leves (Frente 3, "sinais fracos somados viram um forte"): muitos avisos leves abertos também deixam suspeito.
const DEFAULTS=Object.freeze({graves:1,medios:3,leves:8,dias:7});
const BOUNDS={graves:[1,10],medios:[1,50],leves:[2,100],dias:[1,60]};
const VERDICTS=["limpo","suspeito","detectado"];
const VERDICT_LABEL={limpo:"Limpo",suspeito:"Suspeito",detectado:"Detectado"};
const MANUAL_CODE="MANUAL_SUSPECT"; // motivo "Marcado suspeito pela staff" na fila de revisão

const clampInt=(v,[lo,hi],fallback)=>{const n=Math.round(Number(v));return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):fallback;};

/** Limites em uso: quantos graves OU médios OU leves abertos, nos últimos N dias, viram "Suspeito". */
function limits(){
  let saved={};
  try{saved=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key='verdict_limits'")?.value||"{}")||{};}catch{saved={};}
  const out={};
  for(const k of Object.keys(DEFAULTS))out[k]=clampInt(saved[k],BOUNDS[k],DEFAULTS[k]);
  return out;
}
function setLimits(adminId,input,{now=Date.now()}={}){
  const next={},current=limits();
  for(const k of Object.keys(DEFAULTS)){
    // Campo que não veio (formulário antigo) mantém o valor atual.
    const raw=input?.[k];
    const n=raw==null||raw===""?current[k]:Math.round(Number(raw));
    if(!Number.isFinite(n)||n<BOUNDS[k][0]||n>BOUNDS[k][1])
      throw new hidra.HidraError(400,"invalid_limit",`O valor de "${k}" precisa ficar entre ${BOUNDS[k][0]} e ${BOUNDS[k][1]}.`);
    next[k]=n;
  }
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES('verdict_limits',?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,JSON.stringify(next),String(adminId),now);
  store.audit("hidra.verdict.limits",null,String(adminId),`graves ${next.graves} · médios ${next.medios} · leves ${next.leves} · ${next.dias} dias`);
  return next;
}

/** Veredito de todas as contas que já conectaram um PC. Map discord_id → {verdict,graves,medios,reasons,last_alert,ban}. */
function verdicts({now=Date.now(),discordId=null}={}){
  const L=limits();
  const since=now-L.dias*DAY;
  const out=new Map();
  // discordId: só uma conta (usado a cada alerta novo, para ligar a análise sozinha sem varrer todo mundo).
  const one=discordId!=null?" AND discord_id=?":"",args=discordId!=null?[String(discordId)]:[];
  for(const r of store.all("SELECT DISTINCT discord_id FROM hidra_devices WHERE 1=1"+one,...args))
    out.set(String(r.discord_id),{discord_id:String(r.discord_id),verdict:"limpo",graves:0,medios:0,leves:0,confirmados:0,reasons:[],last_alert:null,ban:null,manual:null});
  // Alertas abertos (e os marcados "É cheat", que continuam contando: Fase 1, 2026-12-05) recentes, agrupados por motivo (código + nome), do mais grave para o mais leve.
  const rows=store.all(`SELECT discord_id,code,label,severity,COUNT(*) n,SUM(status='confirmed') ok,MAX(last_seen) last
      FROM hidra_findings WHERE status IN ('open','confirmed') AND severity IN ('low','medium','high') AND last_seen>=?${one}
      GROUP BY discord_id,code,label,severity ORDER BY CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,n DESC`,since,...args);
  for(const r of rows){
    const v=out.get(String(r.discord_id));
    if(!v)continue;
    if(r.severity==="high")v.graves+=Number(r.n);else if(r.severity==="medium")v.medios+=Number(r.n);else v.leves+=Number(r.n);
    v.confirmados+=Number(r.ok||0);
    v.reasons.push({code:r.code,label:r.label,severity:r.severity,count:Number(r.n),confirmed:Number(r.ok||0)});
    v.last_alert=Math.max(v.last_alert||0,Number(r.last));
  }
  for(const b of store.all("SELECT discord_id,reason,created_by,created_at FROM hidra_bans WHERE kind='account' AND lifted_at IS NULL"+one,...args)){
    const v=out.get(String(b.discord_id));
    if(v&&!v.ban)v.ban=b;
  }
  // Suspeito marcado à mão (painel de controle): conta como Suspeito mesmo sem alerta. Vai primeiro nos motivos.
  for(const s of store.all("SELECT discord_id,reason,created_by,created_at FROM hidra_suspects WHERE lifted_at IS NULL"+one,...args)){
    const v=out.get(String(s.discord_id));
    if(!v)continue;
    v.manual={reason:s.reason,by:s.created_by,at:Number(s.created_at)};
    v.reasons.unshift({code:MANUAL_CODE,label:s.reason,severity:"high",count:1});
    v.last_alert=Math.max(v.last_alert||0,Number(s.created_at));
  }
  for(const v of out.values()){
    if(v.ban)v.verdict="detectado";
    else if(v.manual||v.graves>=L.graves||v.medios>=L.medios||v.leves>=L.leves)v.verdict="suspeito";
  }
  return out;
}
function verdictOf(discordId,opts={}){
  return verdicts({...opts,discordId}).get(String(discordId))||{discord_id:String(discordId),verdict:"limpo",graves:0,medios:0,leves:0,confirmados:0,reasons:[],last_alert:null,ban:null,manual:null};
}
/** Quantos Limpo / Suspeito / Detectado agora (o "medir" do plano). */
function summary(opts){
  const count={limpo:0,suspeito:0,detectado:0};
  for(const v of verdicts(opts).values())count[v.verdict]++;
  return count;
}
/** Fila de revisão: só os suspeitos, o mais grave e mais recente primeiro. */
function reviewQueue({now=Date.now()}={}){
  return [...verdicts({now}).values()].filter(v=>v.verdict==="suspeito")
    .map(v=>({...v,name:hidra.accountName(v.discord_id)}))
    .sort((a,b)=>(Number(Boolean(b.manual))-Number(Boolean(a.manual)))||(b.graves-a.graves)||(b.medios-a.medios)||(b.leves-a.leves)||((b.last_alert||0)-(a.last_alert||0)));
}
/**
 * "Liberar" na fila: a staff olhou e é falso alarme. Descarta os alertas abertos (leves, médios e graves) da conta (ficam no
 * histórico como descartados, com a nota) e a conta volta a Limpo. Alerta novo depois disso conta de novo.
 */
function release(adminId,discordId,{note="",now=Date.now()}={}){
  const id=String(discordId||"");
  if(!/^\d{16,22}$/.test(id))throw new hidra.HidraError(400,"invalid_account","Conta inválida.");
  const text=("Liberado na fila de revisão"+(String(note||"").trim()?": "+String(note).trim():"")).slice(0,300);
  const r=store.run("UPDATE hidra_findings SET status='dismissed',decided_by=?,decided_at=?,note=? WHERE discord_id=? AND status IN ('open','confirmed') AND severity IN ('low','medium','high')",
    String(adminId),now,text,id);
  // Liberar também tira a suspeita marcada à mão: a staff olhou e a conta volta a Limpo.
  const m=store.run("UPDATE hidra_suspects SET lifted_by=?,lifted_at=? WHERE discord_id=? AND lifted_at IS NULL",String(adminId),now,id);
  store.audit("hidra.verdict.release",null,String(adminId),id+": "+r.changes+" alerta(s)"+(m.changes?" · suspeita tirada":""));
  return r.changes;
}

/*
 * "Marcar suspeito" (painel de controle, dono 2026-12-04): a staff marca a conta como Suspeito de cheater com um
 * motivo curto, sem banir. A conta entra na Fila de revisão e, se o PC estiver conectado, a análise automática
 * (30 min de vigia mais de perto) liga como em qualquer Suspeito. "Tirar suspeita" desfaz.
 */
const ID=/^\d{16,22}$/;
const clip=(t,max)=>String(t??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,max);
function suspectOf(discordId){
  return store.row("SELECT * FROM hidra_suspects WHERE discord_id=? AND lifted_at IS NULL",String(discordId))||null;
}
function markSuspect(adminId,discordId,reason,{now=Date.now()}={}){
  const id=String(discordId||"");
  if(!ID.test(id))throw new hidra.HidraError(400,"invalid_account","Conta inválida.");
  if(!store.row("SELECT 1 x FROM hidra_devices WHERE discord_id=? LIMIT 1",id))throw new hidra.HidraError(404,"not_found","Esse jogador nunca conectou o Hidra AC.");
  const why=clip(reason,200);
  if(why.length<3)throw new hidra.HidraError(400,"invalid_reason","Escreva o motivo da suspeita (pelo menos 3 letras).");
  if(suspectOf(id))throw new hidra.HidraError(409,"already","Esse jogador já está marcado como suspeito.");
  store.run("INSERT INTO hidra_suspects(discord_id,reason,created_by,created_at) VALUES(?,?,?,?)",id,why,String(adminId),now);
  store.audit("hidra.suspect",null,String(adminId),id+": "+why);
  // Mesmo caminho do Suspeito automático: liga a análise de 30 min nos PCs conectados (não liga com o Hidra System desligado).
  try{
    const dev=store.row("SELECT * FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY last_seen DESC LIMIT 1",id);
    if(dev)hidra.autoReview(dev,now);
  }catch(error){console.error("[HIDRA] análise do suspeito:",error.message);}
  return true;
}
function clearSuspect(adminId,discordId,{now=Date.now()}={}){
  const id=String(discordId||"");
  if(!ID.test(id))throw new hidra.HidraError(400,"invalid_account","Conta inválida.");
  const r=store.run("UPDATE hidra_suspects SET lifted_by=?,lifted_at=? WHERE discord_id=? AND lifted_at IS NULL",String(adminId),now,id);
  if(!r.changes)throw new hidra.HidraError(404,"not_found","Esse jogador não está marcado como suspeito.");
  store.audit("hidra.unsuspect",null,String(adminId),id);
  return true;
}

module.exports={limits,setLimits,verdicts,verdictOf,summary,reviewQueue,release,suspectOf,markSuspect,clearSuspect,MANUAL_CODE,DEFAULTS,BOUNDS,VERDICTS,VERDICT_LABEL};

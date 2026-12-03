"use strict";
/*
 * Veredito automático do Hidra AC (Frente 2 do plano mestre, dono, 2026-12-02): "em vez de um painel onde ficamos
 * olhando, o anti-cheat vai trabalhar sozinho". Cada conta recebe um rótulo calculado na hora, sem cron:
 *   - Detectado: conta banida (inclui o ban automático de arquivo "Hacker confirmado");
 *   - Suspeito:  alertas abertos recentes que passam dos limites da staff → entra na Fila de revisão;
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
    out.set(String(r.discord_id),{discord_id:String(r.discord_id),verdict:"limpo",graves:0,medios:0,leves:0,reasons:[],last_alert:null,ban:null});
  // Alertas abertos recentes, agrupados por motivo (código + nome), do mais grave para o mais leve.
  const rows=store.all(`SELECT discord_id,code,label,severity,COUNT(*) n,MAX(last_seen) last
      FROM hidra_findings WHERE status='open' AND severity IN ('low','medium','high') AND last_seen>=?${one}
      GROUP BY discord_id,code,label,severity ORDER BY CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,n DESC`,since,...args);
  for(const r of rows){
    const v=out.get(String(r.discord_id));
    if(!v)continue;
    if(r.severity==="high")v.graves+=Number(r.n);else if(r.severity==="medium")v.medios+=Number(r.n);else v.leves+=Number(r.n);
    v.reasons.push({code:r.code,label:r.label,severity:r.severity,count:Number(r.n)});
    v.last_alert=Math.max(v.last_alert||0,Number(r.last));
  }
  for(const b of store.all("SELECT discord_id,reason,created_by,created_at FROM hidra_bans WHERE kind='account' AND lifted_at IS NULL"+one,...args)){
    const v=out.get(String(b.discord_id));
    if(v&&!v.ban)v.ban=b;
  }
  for(const v of out.values()){
    if(v.ban)v.verdict="detectado";
    else if(v.graves>=L.graves||v.medios>=L.medios||v.leves>=L.leves)v.verdict="suspeito";
  }
  return out;
}
function verdictOf(discordId,opts={}){
  return verdicts({...opts,discordId}).get(String(discordId))||{discord_id:String(discordId),verdict:"limpo",graves:0,medios:0,leves:0,reasons:[],last_alert:null,ban:null};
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
    .sort((a,b)=>(b.graves-a.graves)||(b.medios-a.medios)||(b.leves-a.leves)||((b.last_alert||0)-(a.last_alert||0)));
}
/**
 * "Liberar" na fila: a staff olhou e é falso alarme. Descarta os alertas abertos (leves, médios e graves) da conta (ficam no
 * histórico como descartados, com a nota) e a conta volta a Limpo. Alerta novo depois disso conta de novo.
 */
function release(adminId,discordId,{note="",now=Date.now()}={}){
  const id=String(discordId||"");
  if(!/^\d{16,22}$/.test(id))throw new hidra.HidraError(400,"invalid_account","Conta inválida.");
  const text=("Liberado na fila de revisão"+(String(note||"").trim()?": "+String(note).trim():"")).slice(0,300);
  const r=store.run("UPDATE hidra_findings SET status='dismissed',decided_by=?,decided_at=?,note=? WHERE discord_id=? AND status='open' AND severity IN ('low','medium','high')",
    String(adminId),now,text,id);
  store.audit("hidra.verdict.release",null,String(adminId),id+": "+r.changes+" alerta(s)");
  return r.changes;
}

module.exports={limits,setLimits,verdicts,verdictOf,summary,reviewQueue,release,DEFAULTS,BOUNDS,VERDICTS,VERDICT_LABEL};

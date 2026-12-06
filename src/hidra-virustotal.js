"use strict";
/*
 * Hidra AC — VirusTotal no plano grátis (dono, 2026-12-06: "vamos usar o free... ele tem que ajudar no momento certo,
 * afinal são apenas 4 consultas por minuto").
 *
 *  - Só consulta a IMPRESSÃO DIGITAL (SHA-256). Nunca envia arquivo do jogador para o VirusTotal.
 *  - Liga sozinho quando existe a variável VIRUSTOTAL_API_KEY na Square (o dono coloca; nunca vai no código).
 *  - Ritmo: 1 consulta a cada 16 s (no máximo 4 por minuto) e até HIDRA_VT_POR_DIA por dia (padrão 450; o grátis
 *    deixa 500). Se o VirusTotal pedir calma (429), espera 2 min.
 *  - "Momento certo" = fila com prioridade:
 *      0. arquivo que o cofre pediu (alerta do Hidra, disfarçado, marcado pela staff, "Pedir o arquivo");
 *      1. programa novo sem assinatura digital vindo de Downloads, Área de Trabalho ou Temp (primeira vez no site).
 *    O mesmo arquivo não é consultado de novo por 30 dias.
 *  - Resultado: 5 ou mais antivírus acusando vira assinatura de arquivo (alerta médio; 15 ou mais, grave) — avisa
 *    todo PC que tem o arquivo e o cofre pede uma cópia. Nunca bane sozinho: "Hacker confirmado" continua da staff.
 */
const store=require("./store");

const API="https://www.virustotal.com/api/v3/files/";
const GAP_MS=16000;
const BACKOFF_MS=120000;
const RECHECK_MS=30*86400000;
const MIN_ALERT=5,MIN_HIGH=15;
const HEX64=/^[a-f0-9]{64}$/;
const key=()=>String(process.env.VIRUSTOTAL_API_KEY||"").trim();
const perDay=()=>Math.max(1,Math.min(500,Number(process.env.HIDRA_VT_POR_DIA)||450));
const clip=(v,n)=>String(v??"").replace(/[\u0000-\u001f]/g," ").trim().slice(0,n);
const dayStart=now=>{const d=new Date(now);d.setUTCHours(0,0,0,0);return d.getTime();};

let ready=false;
function ensure(){
  if(ready)return;
  // Tabela própria criada aqui (como o cofre): não mexe na numeração das migrações.
  store.run(`CREATE TABLE IF NOT EXISTS hidra_vt(
    sha256 TEXT PRIMARY KEY,
    priority INTEGER NOT NULL DEFAULT 1,
    reason TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    queued_at INTEGER NOT NULL,
    checked_at INTEGER,
    status TEXT NOT NULL DEFAULT 'fila',
    malicious INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    label TEXT NOT NULL DEFAULT '',
    engines TEXT NOT NULL DEFAULT '[]',
    error TEXT NOT NULL DEFAULT '')`);
  store.run("CREATE INDEX IF NOT EXISTS hidra_vt_fila ON hidra_vt(status,priority,queued_at)");
  ready=true;
}

/** Põe na fila. Prioridade menor passa na frente; arquivo consultado há menos de 30 dias não volta. */
function enqueue(sha,{priority=1,reason="",name="",now=Date.now(),force=false}={}){
  if(!key())return false;
  const s=String(sha||"").toLowerCase();
  if(!HEX64.test(s))return false;
  ensure();
  // Nosso banco primeiro (dono, 2026-12-06): arquivo já marcado ou da lista do LOLDrivers não gasta consulta,
  // a não ser que a staff peça no botão "Enviar para análise".
  if(!force&&(store.row("SELECT 1 x FROM hidra_signatures WHERE kind='hash' AND value=? AND removed_at IS NULL",s)||require("./hidra-loldrivers").lookup(s)))return false;
  const row=store.row("SELECT status,priority,checked_at FROM hidra_vt WHERE sha256=?",s);
  if(!row){
    store.run("INSERT INTO hidra_vt(sha256,priority,reason,name,queued_at) VALUES(?,?,?,?,?)",s,priority,clip(reason,40),clip(name,160),now);
    return true;
  }
  if(row.status==="fila"){
    if(priority<row.priority)store.run("UPDATE hidra_vt SET priority=?,reason=? WHERE sha256=?",priority,clip(reason,40),s);
    return true;
  }
  if(priority===0&&(force&&row.status!=="ok"||!row.checked_at||now-row.checked_at>RECHECK_MS)){
    store.run("UPDATE hidra_vt SET status='fila',priority=0,reason=?,queued_at=? WHERE sha256=?",clip(reason,40),now,s);
    return true;
  }
  return false;
}

function usedToday(now){
  ensure();
  return Number(store.row("SELECT COUNT(*) n FROM hidra_vt WHERE checked_at>=? AND status<>'fila'",dayStart(now)).n);
}

let pausedUntil=0,busy=false;
/** Uma consulta (chamada pelo relógio a cada 16 s). Devolve o que fez, para teste e log. */
async function tick({now=Date.now(),fetchImpl=globalThis.fetch}={}){
  if(!key()||busy||now<pausedUntil)return "parado";
  ensure();
  if(usedToday(now)>=perDay())return "cota";
  const next=store.row("SELECT * FROM hidra_vt WHERE status='fila' ORDER BY priority,queued_at LIMIT 1");
  if(!next)return "vazio";
  busy=true;
  try{
    const res=await fetchImpl(API+next.sha256,{headers:{"x-apikey":key(),accept:"application/json"},signal:AbortSignal.timeout(15000)});
    if(res.status===429){pausedUntil=now+BACKOFF_MS;return "calma";}
    if(res.status===404){
      store.run("UPDATE hidra_vt SET status='nao_achou',checked_at=?,error='' WHERE sha256=?",now,next.sha256);
      return "nao_achou";
    }
    if(!res.ok){
      // Chave errada (401/403) para o relógio por 1 h para não gastar tentativa; o resto tenta de novo depois.
      if(res.status===401||res.status===403)pausedUntil=now+3600000;
      store.run("UPDATE hidra_vt SET error=? WHERE sha256=?","HTTP "+res.status,next.sha256);
      return "erro";
    }
    const a=(await res.json())?.data?.attributes||{};
    const st=a.last_analysis_stats||{};
    const malicious=Number(st.malicious)||0;
    const total=["malicious","suspicious","undetected","harmless"].reduce((n,k)=>n+(Number(st[k])||0),0);
    const label=clip(a.popular_threat_classification?.suggested_threat_label||a.meaningful_name||"",80);
    // Até 6 antivírus que acusaram (nome e o que disseram), para a aba Arquivos do jogador.
    const engines=Object.entries(a.last_analysis_results||{}).filter(([,r])=>r?.category==="malicious")
      .slice(0,6).map(([k,r])=>[clip(r.engine_name||k,30),clip(r.result||"malicioso",40)]);
    store.run("UPDATE hidra_vt SET status='ok',checked_at=?,malicious=?,total=?,label=?,engines=?,error='' WHERE sha256=?",
      now,malicious,total,label,JSON.stringify(engines),next.sha256);
    if(malicious>=MIN_ALERT){mark(next.sha256,malicious,total,label,now);announce(next,malicious,total,label,engines);}
    return "ok";
  }catch(error){
    store.run("UPDATE hidra_vt SET error=? WHERE sha256=?",clip(error.message,120),next.sha256);
    return "erro";
  }finally{busy=false;}
}

/** Muitos antivírus acusando: vira assinatura de arquivo (só alerta) e o cofre pede o arquivo. */
function mark(sha,malicious,total,label,now){
  try{
    require("./hidra-assinaturas").addSignature("virustotal",{kind:"hash",value:sha,
      label:clip(`VirusTotal: ${malicious} de ${total} antivírus acusam${label?" ("+label+")":""}`,80),
      severity:malicious>=MIN_HIGH?"high":"medium"},{now,source:"virustotal"});
  }catch(error){console.error("[HIDRA] virustotal:",error.message);}
}

/** Resultado de um arquivo (aba Arquivos do jogador) e posição na fila. */
function resultOf(sha){
  if(!key())return null;
  ensure();
  const r=store.row("SELECT * FROM hidra_vt WHERE sha256=?",String(sha||"").toLowerCase());
  if(!r)return null;
  let engines=[];try{engines=JSON.parse(r.engines||"[]");}catch{engines=[];}
  const pos=r.status==="fila"?Number(store.row("SELECT COUNT(*) n FROM hidra_vt WHERE status='fila' AND (priority<? OR (priority=? AND queued_at<=?))",r.priority,r.priority,r.queued_at).n):0;
  return {...r,engines,pos};
}
const ligado=()=>Boolean(key());

/** Arquivo acusado: dashboard do VirusTotal no canal da staff (dono, 2026-12-06). Nunca trava a fila. */
function announce(row,malicious,total,label,engines){
  try{
    const s=store.row("SELECT s.discord_id,s.name,d.device_name FROM hidra_file_sightings s LEFT JOIN hidra_devices d ON d.id=s.device_id WHERE s.sha256=? ORDER BY s.last_seen DESC LIMIT 1",row.sha256);
    const hidra=require("./hidra-ac");
    const player=s?hidra.accountName(s.discord_id):"";
    const base=String(require("./config").config.publicBaseUrl||"").replace(/\/+$/,"");
    const name=s?.name||row.name||"arquivo";
    Promise.race([require("./hidra-card").forFile({name,player,device:s?.device_name||"",malicious,total,label,engines,bank:"Marcado como cheat (só alerta)"}),
      new Promise(r=>setTimeout(()=>r(null),8000).unref())]).catch(()=>null)
      .then(png=>require("./discord").sendHidraAlert({title:`Hidra AC · VirusTotal: ${malicious} de ${total} antivírus acusam ${name}`,
        url:base&&s?base+"/admin/hidra/jogador/"+s.discord_id+"?aba=arquivos":"",mention:malicious>=MIN_HIGH,
        fields:[["Jogador",player||"—"],["Arquivo",name]],image:png||undefined}))
      .catch(error=>console.warn("[HIDRA] virustotal no Discord:",error?.message||error));
  }catch(error){console.warn("[HIDRA] virustotal no Discord:",error.message);}
}

/** Resumo para o painel. */
function info({now=Date.now()}={}){
  if(!key())return {ligado:false};
  ensure();
  return {ligado:true,fila:Number(store.row("SELECT COUNT(*) n FROM hidra_vt WHERE status='fila'").n),
    hoje:usedToday(now),porDia:perDay(),
    acusados:store.all("SELECT sha256,name,malicious,total,label,checked_at FROM hidra_vt WHERE status='ok' AND malicious>0 ORDER BY checked_at DESC LIMIT 10")};
}

let timer=null;
function start(){
  if(timer||!key())return;
  timer=setInterval(()=>{tick().catch(error=>console.error("[HIDRA] virustotal:",error.message));},GAP_MS);
  timer.unref();
  console.info("[HIDRA] VirusTotal ligado (só impressão digital, até 4 por minuto).");
}
function stop(){if(timer){clearInterval(timer);timer=null;}}

module.exports={enqueue,tick,info,resultOf,ligado,start,stop,MIN_ALERT,MIN_HIGH,_reset:()=>{pausedUntil=0;busy=false;}};

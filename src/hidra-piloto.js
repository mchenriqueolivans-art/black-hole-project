"use strict";
/*
 * Hidra AC — piloto (Fase 2, 2026-12-05). Antes de valer em campeonato, 5 a 10 PCs de jogadores de verdade usam o
 * Hidra só observando. O "modo piloto" fica ligado enquanto isso e muda DUAS coisas:
 *  1. Ninguém é banido sozinho. O arquivo "Hacker confirmado" vira o alerta grave "Teria banido sozinho" e o Discord
 *     avisa — a staff decide. O resto (alertas, Discord, análise escondida, senha da sala) funciona igual.
 *  2. O site mede cada PC: tempo com o Hidra ligado, tempo com cada jogo aberto e quedas do sinal.
 * O relatório (aba Piloto) junta essas medidas com os alertas do período e responde "está pronto para valer?".
 *
 * Tudo fica em hidra_settings (sem migração): 'pilot' = {on,started_at,ended_at,by} e 'piloto:<id do PC>' =
 * {on,game,games:{jogo:ms},gaps,gap_game,first,last} em milissegundos.
 */
const store=require("./store");

const hidra=()=>require("./hidra-ac");
const HOUR=3600000;
// Critérios do "pronto para valer" (decisão minha de 5 Dez; o dono pode mudar).
const CRITERIA=Object.freeze({
  min_game_hours:20,       // amostra: horas de jogo somadas
  min_pcs:5,               // amostra: PCs com pelo menos 1 h de jogo
  max_drops_per_10h:1,     // Hidra caiu/fechou com o jogo aberto
  max_noise_per_10h:1,     // alertas médios/graves descartados (falso alarme)
});
// Queda do Hidra com o jogo aberto (acusadas pelo servidor, não dependem do PC).
const DROP_CODES=["APP_SILENT_IN_GAME","APP_CLOSED_IN_GAME","APP_OFFLINE_IN_MATCH"];

function readJson(key,fallback){
  try{const v=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",key)?.value||"null");return v??fallback;}catch{return fallback;}
}
function writeJson(key,value,by,now){
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,key,JSON.stringify(value),String(by||""),now);
}

let cache=null;
/** {on, started_at, ended_at, by} — ou null se nunca houve piloto. */
function state(){
  if(cache&&Date.now()-cache.at<5000)return cache.value;
  const v=readJson("pilot",null);
  const value=v&&Number(v.started_at)>0?{on:v.on===true,started_at:Number(v.started_at),ended_at:Number(v.ended_at)||0,by:String(v.by||"")}:null;
  cache={at:Date.now(),value};
  return value;
}
const isOn=()=>Boolean(state()?.on);

function start(adminId,{now=Date.now()}={}){
  const H=hidra();
  if(isOn())throw new H.HidraError(409,"pilot_on","O piloto já está ligado.");
  // Piloto novo começa do zero: as medidas do anterior saem.
  store.run("DELETE FROM hidra_settings WHERE key LIKE 'piloto:%'");
  meters.clear();
  writeJson("pilot",{on:true,started_at:now,ended_at:0,by:String(adminId)},adminId,now);
  cache=null;
  store.audit("hidra.pilot.on",null,String(adminId),"");
}
function stop(adminId,{now=Date.now()}={}){
  const H=hidra();
  const s=state();
  if(!s?.on)throw new H.HidraError(409,"pilot_off","O piloto já está desligado.");
  writeJson("pilot",{on:false,started_at:s.started_at,ended_at:now,by:s.by},adminId,now);
  cache=null;
  store.audit("hidra.pilot.off",null,String(adminId),"");
}

// ---- medida de cada PC (chamada a cada sinal do app, ~10 s) -----------------------------------
const meters=new Map();
function meterOf(deviceId){
  if(!meters.has(deviceId))meters.set(deviceId,readJson("piloto:"+deviceId,null)||{on:0,game:0,games:{},gaps:0,gap_game:0,first:0,last:0});
  return meters.get(deviceId);
}
/**
 * device = linha do PC ANTES deste sinal (last_seen, boot_id e game_id antigos). Sinal seguido (mesma abertura do app,
 * até 45 s depois do anterior) soma o intervalo; silêncio maior na mesma abertura conta como queda.
 */
function tick(device,{bootId,game,now=Date.now()}={}){
  const s=state();
  if(!s?.on||!device?.id)return;
  if(require("./hidra-pc-teste").isTestDevice(device.id,now))return;
  const m=meterOf(device.id);
  const prev=Number(device.last_seen||0),gap=now-prev;
  if(prev>=s.started_at&&device.boot_id===bootId&&gap>0){
    if(gap<=hidra().ONLINE_MS){
      m.on+=gap;
      if(game&&device.game_id===game){m.game+=gap;m.games[game]=(Number(m.games[game])||0)+gap;}
    }else{
      m.gaps++;
      if(device.game_id)m.gap_game++;
    }
  }
  if(!m.first)m.first=now;
  m.last=now;
  writeJson("piloto:"+device.id,m,"hidra-piloto",now);
}

// ---- relatório ------------------------------------------------------------------------------------
const per10h=(n,ms)=>ms>0?n/(ms/(10*HOUR)):0;
function report({now=Date.now()}={}){
  const H=hidra();
  const s=state();
  if(!s)return null;
  const from=s.started_at,to=s.on?now:s.ended_at||now;
  const rows=store.all("SELECT key,value FROM hidra_settings WHERE key LIKE 'piloto:%'");
  const official=H.officialBuilds();
  const min=H.POLICY.min_app_version;
  const pcs=[];
  for(const r of rows){
    const id=Number(String(r.key).slice(7));
    if(!Number.isSafeInteger(id))continue;
    let m;try{m=JSON.parse(r.value);}catch{continue;}
    const d=store.row("SELECT id,discord_id,device_name,app_version,build_hash,revoked_at FROM hidra_devices WHERE id=?",id);
    if(!d)continue;
    const versionOk=H.versionAtLeast(d.app_version,min)&&(!official.size||official.has(String(d.build_hash||"").toLowerCase()));
    pcs.push({id,discord_id:String(d.discord_id),name:H.accountName(d.discord_id),device_name:d.device_name||"PC",app_version:d.app_version||"?",
      version_ok:versionOk,on_ms:Number(m.on)||0,game_ms:Number(m.game)||0,games:m.games&&typeof m.games==="object"?m.games:{},
      gaps:Number(m.gaps)||0,gap_game:Number(m.gap_game)||0,last:Number(m.last)||0,
      alerts:0,noise:0,confirmed:0,open:0,drops:0});
  }
  const byId=new Map(pcs.map(p=>[p.id,p]));
  // Alertas médios/graves do período, menos os do PC de teste.
  const findings=store.all(`SELECT device_id,code,severity,status,decided_by FROM hidra_findings
      WHERE first_seen BETWEEN ? AND ? AND severity IN ('medium','high') AND COALESCE(decided_by,'')<>'hidra-teste'`,from,to);
  const codes=new Map();
  let noise=0,confirmed=0,open=0,drops=0,gameNotSeen=0,held=0;
  for(const f of findings){
    const p=byId.get(Number(f.device_id));
    const c=codes.get(f.code)||{code:f.code,total:0,noise:0};
    c.total++;
    if(p)p.alerts++;
    if(f.status==="dismissed"){c.noise++;noise++;if(p)p.noise++;}
    else if(f.status==="confirmed"){confirmed++;if(p)p.confirmed++;}
    else{open++;if(p)p.open++;}
    if(DROP_CODES.includes(f.code)){drops++;if(p)p.drops++;}
    if(f.code==="GAME_NOT_SEEN")gameNotSeen++;
    if(f.code==="AUTO_BAN_HELD")held++;
    codes.set(f.code,c);
  }
  const gameMs=pcs.reduce((a,p)=>a+p.game_ms,0);
  const onMs=pcs.reduce((a,p)=>a+p.on_ms,0);
  const games=new Map();
  for(const p of pcs)for(const [g,ms] of Object.entries(p.games))games.set(g,(games.get(g)||0)+(Number(ms)||0));
  const pcsWithHour=pcs.filter(p=>p.game_ms>=HOUR).length;
  const badVersion=pcs.filter(p=>!p.version_ok).length;
  const discordFail=H.discordFail();
  // Cada item: ok (passou), fail (não passou) ou wait (ainda sem dados suficientes para dizer).
  const sample=gameMs>=CRITERIA.min_game_hours*HOUR&&pcsWithHour>=CRITERIA.min_pcs;
  const checks=[
    {key:"amostra",label:"Horas de jogo suficientes",goal:`${CRITERIA.min_game_hours} h de jogo em ${CRITERIA.min_pcs} PCs ou mais`,
      value:`${hours(gameMs)} em ${pcsWithHour} ${pcsWithHour===1?"PC":"PCs"}`,result:sample?"ok":"wait"},
    {key:"versao",label:"Todos na versão oficial",goal:"versão "+min+" ou mais nova, instalador oficial",
      value:pcs.length?(badVersion?badVersion+" fora":"todos ok"):"nenhum PC ainda",result:!pcs.length?"wait":badVersion?"fail":"ok"},
    {key:"quedas",label:"Hidra ligado durante o jogo",goal:`no máximo ${CRITERIA.max_drops_per_10h} queda a cada 10 h de jogo`,
      value:`${drops} ${drops===1?"queda":"quedas"}`,result:!gameMs?"wait":per10h(drops,gameMs)<=CRITERIA.max_drops_per_10h?(sample?"ok":"wait"):"fail"},
    {key:"jogo",label:"Jogo reconhecido",goal:"nenhum “jogo não abriu no PC do Hidra” depois da senha da sala",
      value:gameNotSeen?gameNotSeen+" vez"+(gameNotSeen===1?"":"es"):"nenhum",result:gameNotSeen?"fail":sample?"ok":"wait"},
    {key:"ruido",label:"Poucos falsos alarmes",goal:`no máximo ${CRITERIA.max_noise_per_10h} alerta descartado a cada 10 h de jogo`,
      value:`${noise} ${noise===1?"descartado":"descartados"}`,result:!gameMs?"wait":per10h(noise,gameMs)<=CRITERIA.max_noise_per_10h?(sample?"ok":"wait"):"fail"},
    {key:"revisado",label:"Todo alerta revisado",goal:"nenhum alerta médio ou grave aberto",
      value:open?open+" "+(open===1?"aberto":"abertos"):"nenhum aberto",result:open?"fail":"ok"},
    // Roteiro de testes de burla (src/hidra-burla.js): só passa quando o Hidra pegou todos os testes principais.
    (()=>{const b=require("./hidra-burla").status({now});
      return {key:"burla",label:"Testes de burla",goal:"o Hidra pegou todos os testes principais do roteiro",
        value:`${b.core_caught} de ${b.core_total}`,result:b.core_caught>=b.core_total?"ok":"wait"};})(),
    {key:"discord",label:"Discord recebendo os avisos",goal:"nenhuma falha de entrega",
      value:discordFail?"falhou":"ok",result:discordFail?"fail":"ok"}
  ];
  const verdict=checks.some(c=>c.result==="fail")?"nao":checks.some(c=>c.result==="wait")?"aguarde":"pronto";
  return {state:s,from,to,pcs:pcs.sort((a,b)=>b.game_ms-a.game_ms),checks,verdict,
    totals:{on_ms:onMs,game_ms:gameMs,alerts:findings.length,noise,confirmed,open,drops,game_not_seen:gameNotSeen,held},
    codes:[...codes.values()].sort((a,b)=>b.noise-a.noise||b.total-a.total),
    games:[...games.entries()].map(([id,ms])=>({id,name:H.gameNameOf(id)||id,ms})).sort((a,b)=>b.ms-a.ms)};
}
/** "12 h 30 min", "45 min", "0 min". */
function hours(ms){
  const total=Math.floor((Number(ms)||0)/60000),h=Math.floor(total/60),m=total%60;
  return h?(m?`${h} h ${m} min`:`${h} h`):`${m} min`;
}

module.exports={CRITERIA,DROP_CODES,state,isOn,start,stop,tick,report,hours};

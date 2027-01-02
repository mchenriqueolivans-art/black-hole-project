"use strict";
/*
 * Contas ligadas (dono, 2026-12-03: "é possível pegar contas secundárias do Discord?").
 * O Discord não conta para o site quais são as outras contas de alguém, então ligamos por pistas:
 *   1. Mesmo navegador (forte): a cada login o site guarda uma marca aleatória no navegador (cookie de 1 ano,
 *      sem dado pessoal). A mesma marca entrando com duas contas liga as duas.
 *   2. Mesmo PC (forte): contas que parearam o Hidra AC num PC com alguma peça igual (ID da máquina, placa, disco).
 *   4. Mesma internet (fraca): mesmo endereço de internet no login nos últimos 30 dias. Pode ser família ou lan
 *      house; endereço usado por mais de 5 contas não aparece.
 * Marca do navegador e internet ficam guardadas embaralhadas (HMAC com um segredo do próprio banco).
 * Só a staff vê (página do jogador no Hidra). Nada aqui bane ou alerta sozinho.
 */
const crypto=require("node:crypto");
const store=require("./store");
require("./community"); // migrações antes do primeiro uso.

const BROWSER_COOKIE="bh_nav";
const BROWSER_MAX_AGE=365*86400;
const IP_DAYS=30;
/* Trava mais leve (dono, 2 Jan 2027: "e se ficar travando jogadores que realmente gostam de ir X1"): uma conta que
 * entrou UMA vez num navegador (menos de 1 dia de uso) e não voltou há mais de 15 dias não conta mais como o mesmo
 * aparelho na Partida Valendo. Uso de verdade (vários dias) e o mesmo PC no Hidra continuam travando. */
// TEM que ser maior que a sessão do site (14 dias fixos, community.newSession): quem continua usando aquele navegador
// precisa entrar de novo com o Discord, o login renova last_at e a marca volta a travar. Não baixar para 14 ou menos.
const VISITA_DIAS=15;
/** Pares que a staff disse que NÃO são a mesma pessoa: hidra_settings 'contas_liberadas' + env CONTAS_LIBERADAS="id:id,id:id". */
const LIBERADAS_KEY="contas_liberadas";
const IP_MAX_ACCOUNTS=5;
const IP_KEEP_DAYS=90;
const ID=/^\d{16,22}$/;
const DAY=86400000;

let cachedSalt=null;
function salt(){
  if(cachedSalt)return cachedSalt;
  const row=store.row("SELECT value FROM hidra_settings WHERE key='link_salt'");
  if(row&&/^[a-f0-9]{64}$/.test(row.value))return (cachedSalt=row.value);
  const value=crypto.randomBytes(32).toString("hex");
  store.run("INSERT OR IGNORE INTO hidra_settings(key,value,updated_by,updated_at) VALUES('link_salt',?,'system',?)",value,Date.now());
  return (cachedSalt=store.row("SELECT value FROM hidra_settings WHERE key='link_salt'").value);
}
const hash=(kind,value)=>crypto.createHmac("sha256",salt()).update(kind+":"+String(value)).digest("hex");
const newBrowserId=()=>crypto.randomBytes(16).toString("hex");
const validBrowserId=v=>/^[a-f0-9]{32}$/.test(String(v||""));

/** No login: anota a marca do navegador e a internet desta conta. */
function record(discordId,{browserId,ip}={},now=Date.now()){
  const id=String(discordId||"");
  if(!ID.test(id))return;
  const marks=[];
  if(validBrowserId(browserId))marks.push(["browser",browserId]);
  const net=String(ip||"").trim();
  if(net&&net!=="desconhecido")marks.push(["ip",net]);
  for(const [kind,value] of marks){
    store.run(`INSERT INTO account_marks(discord_id,kind,value_hash,first_at,last_at) VALUES(?,?,?,?,?)
      ON CONFLICT(discord_id,kind,value_hash) DO UPDATE SET last_at=excluded.last_at`,id,kind,hash(kind,value),now,now);
  }
  store.run("DELETE FROM account_marks WHERE kind='ip' AND last_at<?",now-IP_KEEP_DAYS*DAY);
}

const PART_LABEL={hw_machine:"ID da máquina",hw_board:"placa-mãe",hw_disk:"disco"};
/** Outras contas ligadas a esta, com o motivo de cada ligação. Fortes primeiro; banidas marcadas. */
function linkedAccounts(discordId,now=Date.now()){
  const me=String(discordId||"");
  if(!ID.test(me))return [];
  const found=new Map();
  const add=(id,reason)=>{
    if(!ID.test(String(id))||id===me)return;
    if(!found.has(id))found.set(id,{discord_id:id,reasons:[]});
    const list=found.get(id).reasons;
    if(!list.some(r=>r.kind===reason.kind&&r.text===reason.text))list.push(reason);
  };
  // 1. mesmo navegador
  for(const r of store.all(`SELECT o.discord_id,MAX(o.last_at) at FROM account_marks m JOIN account_marks o
      ON o.kind='browser' AND o.value_hash=m.value_hash AND o.discord_id<>m.discord_id
      WHERE m.discord_id=? AND m.kind='browser' GROUP BY o.discord_id`,me))
    add(r.discord_id,{kind:"browser",strong:true,text:"Mesmo navegador",at:r.at});
  // 2. mesmo PC no Hidra (qualquer peça igual)
  const mine=store.all("SELECT hw_machine,hw_board,hw_disk FROM hidra_devices WHERE discord_id=?",me);
  for(const part of Object.keys(PART_LABEL)){
    const values=[...new Set(mine.map(d=>d[part]).filter(v=>v&&String(v).length>=16))];
    for(const v of values){
      for(const r of store.all(`SELECT discord_id,MAX(COALESCE(last_seen,created_at)) at FROM hidra_devices WHERE ${part}=? AND discord_id<>? GROUP BY discord_id`,v,me))
        add(r.discord_id,{kind:"pc",strong:true,text:"Mesmo PC ("+PART_LABEL[part]+")",at:r.at});
    }
  }
  // 4. mesma internet (fraca), últimos 30 dias, endereço com no máximo 5 contas
  const since=now-IP_DAYS*DAY;
  for(const m of store.all("SELECT value_hash FROM account_marks WHERE discord_id=? AND kind='ip' AND last_at>=?",me,since)){
    const users=store.all("SELECT discord_id,last_at FROM account_marks WHERE kind='ip' AND value_hash=? AND last_at>=?",m.value_hash,since);
    if(users.length>IP_MAX_ACCOUNTS)continue;
    for(const u of users)add(u.discord_id,{kind:"ip",strong:false,text:"Mesma internet",at:u.last_at});
  }
  let name=id=>id;
  try{const hidra=require("./hidra-ac");name=id=>hidra.accountName(id);}catch{/* sem nome: mostra o ID */}
  const livres=liberadas();
  return [...found.values()].map(x=>({...x,name:name(x.discord_id),strong:x.reasons.some(r=>r.strong),liberada:livres.has(par(me,x.discord_id)),
      banned:Boolean(store.row("SELECT 1 x FROM hidra_bans WHERE discord_id=? AND lifted_at IS NULL LIMIT 1",x.discord_id))}))
    .sort((a,b)=>Number(b.strong)-Number(a.strong)||Number(b.banned)-Number(a.banned)||String(a.name).localeCompare(String(b.name),"pt-BR"));
}

/**
 * Partida Valendo (dono, 27 Dez 2026): contas do mesmo aparelho não jogam valendo uma contra a outra. Recebe os times
 * ([[ids],[ids],...]) e devolve o primeiro par de times DIFERENTES com o mesmo navegador ou o mesmo PC (só sinais
 * fortes; mesma internet não conta, porque pode ser irmão ou lan house), ou null.
 */
const par=(a,b)=>[String(a),String(b)].sort().join(":");
function liberadas(){
  const out=new Set();
  for(const x of String(process.env.CONTAS_LIBERADAS||"").split(/[\s,;]+/)){const [a,b]=x.split(":");if(ID.test(a||"")&&ID.test(b||"")&&a!==b)out.add(par(a,b));}
  try{const row=store.row("SELECT value FROM hidra_settings WHERE key=?",LIBERADAS_KEY);for(const x of JSON.parse(row?.value||"[]"))out.add(String(x));}catch{/* valor estragado: ignora */}
  return out;
}
const liberado=(a,b)=>liberadas().has(par(a,b));
/** A staff marca (sim=true) ou desmarca que duas contas NÃO são a mesma pessoa. */
function liberarPar(actor,a,b,sim=true){
  a=String(a||"");b=String(b||"");
  if(!ID.test(a)||!ID.test(b)||a===b){const e=new Error("Contas inválidas.");e.status=400;e.expose=true;throw e;}
  let lista=[];
  try{lista=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",LIBERADAS_KEY)?.value||"[]").map(String);}catch{lista=[];}
  const k=par(a,b);lista=lista.filter(x=>x!==k);if(sim)lista.push(k);
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,LIBERADAS_KEY,JSON.stringify(lista),String(actor||""),Date.now());
  store.audit(sim?"contas.liberou":"contas.religou",null,String(actor||""),k);
  return sim;
}

function aparelhoEmComum(times,now=Date.now()){
  const lado=new Map();
  times.forEach((ids,i)=>ids.forEach(id=>{if(ID.test(String(id)))lado.set(String(id),i);}));
  if(new Set(lado.values()).size<2)return null;
  const ids=[...lado.keys()],q=ids.map(()=>"?").join(",");
  const visto=new Map(),livres=liberadas();
  const acha=(chave,id)=>{
    if(!visto.has(chave)){visto.set(chave,[id]);return null;}
    const outro=visto.get(chave).find(x=>lado.get(x)!==lado.get(id)&&!livres.has(par(x,id)));
    visto.get(chave).push(id);
    return outro?[outro,id]:null;
  };
  // Visita antiga e única (menos de 1 dia de uso, parada há mais de VISITA_DIAS) não conta.
  for(const r of store.all(`SELECT discord_id,value_hash FROM account_marks WHERE kind='browser' AND discord_id IN (${q})
      AND NOT (last_at<? AND last_at-first_at<?)`,...ids,now-VISITA_DIAS*DAY,DAY)){
    const par=acha("nav:"+r.value_hash,String(r.discord_id));if(par)return par;
  }
  for(const r of store.all(`SELECT discord_id,hw_machine,hw_board,hw_disk FROM hidra_devices WHERE discord_id IN (${q})`,...ids))
    for(const part of Object.keys(PART_LABEL))if(r[part]&&String(r[part]).length>=16){
      const par=acha(part+":"+r[part],String(r.discord_id));if(par)return par;
    }
  return null;
}

module.exports={aparelhoEmComum,liberarPar,liberado,VISITA_DIAS,BROWSER_COOKIE,BROWSER_MAX_AGE,IP_DAYS,IP_MAX_ACCOUNTS,record,linkedAccounts,newBrowserId,validBrowserId};

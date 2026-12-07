"use strict";
/*
 * Hidra AC — assinaturas aprendidas (dono, 2026-12-02): "toda vez que achar um cheat e ver em outro PC
 * novamente, já sabe que é cheat". Protocolo: hidra-ac/docs/PROTOCOLO.md, seção v1.3.
 *
 *  - Os apps mandam a impressão digital (SHA-256) dos executáveis que encontram (POST /api/ac/arquivos);
 *    aqui fica onde cada arquivo já foi visto (hidra_files + hidra_file_sightings).
 *  - A staff marca um arquivo como cheat (ou cadastra processo, janela, driver, DLL, aparelho, string)
 *    → hidra_signatures. A política servida aos apps junta as fixas (src/hidra-ac.js) com estas, e a
 *    versão muda junto: todos os apps baixam de novo no próximo sinal.
 *  - O servidor confere sozinho cada impressão digital que chega: arquivo já marcado = alerta grave,
 *    mesmo que o app do jogador tenha sido adulterado para não acusar.
 *  - Sugestões: arquivos sem assinatura digital, raros, vistos em PCs de contas banidas.
 */
const crypto=require("node:crypto");
const store=require("./store");
const hidra=require("./hidra-ac");
const pe=require("./hidra-pe");
const loldrivers=require("./hidra-loldrivers");
const screenshare=require("./hidra-screenshare");
const vt=require("./hidra-virustotal");

const KINDS={process:"processes",window:"windows",driver:"drivers",module:"modules",device:"devices",string:"strings",hash:"hashes",file:"file_names"};
const KIND_LABEL={process:"Programa (processo)",window:"Título de janela",driver:"Driver",module:"DLL no jogo",device:"Aparelho (USB/PCI)",string:"Texto dentro do executável (string)",hash:"Impressão digital do arquivo (SHA-256)",file:"Nome de cheat (arquivo/pasta)"};
/** Tipos do cadastro genérico. "file" tem seção própria ("Nomes de cheat") para não poluir a tela. */
const GENERIC_KINDS=Object.keys(KIND_LABEL).filter(k=>k!=="file");
const FILE_NAME_LABEL="Arquivo com nome de cheat";
/** Palavra de nome de cheat: minúscula, espaços únicos, 4 a 40 letras/números (menos que 4 pega arquivo inocente). */
function normFileWord(value){
  const v=String(value||"").toLowerCase().replace(/[^\p{L}\p{N} ]+/gu," ").replace(/\s+/g," ").trim();
  return v.length>=4&&v.length<=40?v:null;
}
const SEVERITIES=["low","medium","high"];
const HEX64=/^[a-f0-9]{64}$/;
// v1.19: "rastro" = exe que ainda existe achado pelo BAM/Amcache; "uso_dados" = achado pelo Uso de dados (SRUM).
const SOURCES=new Set(["process","driver","module","downloads","desktop","temp","rastro","uso_dados"]);
const MAX_FILES_PER_DEVICE=20000;
const clip=(v,n)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,n);

// ScreenShare-Signatures (2026-12-06): soma à lista fixa sem repetir. Para os tipos comparados por trecho,
// nome novo que já contém um nome da lista não acrescenta nada (o antigo já pega) e fica de fora. Aparelho é
// exceção: o app escolhe o trecho mais longo, então VEN_10EE&DEV_7011 entra mesmo havendo VEN_10EE.
const EXTRA_REV=crypto.createHash("sha256").update(JSON.stringify(screenshare.signatures)).digest("hex").slice(0,6);
function addExtra(signatures,extra){
  for(const [k,list] of Object.entries(extra)){
    const cur=signatures[k]||(signatures[k]=[]);
    for(const e of list){
      const m=e.match.toLowerCase();
      const dup=k==="file_names"||k==="devices"?cur.some(c=>c.match.toLowerCase()===m):cur.some(c=>m.includes(String(c.match).toLowerCase()));
      if(!dup)cur.push(e);
    }
  }
}
// ---- política dinâmica ------------------------------------------------------------------------
let cache=null;
function invalidate(){cache=null;}
/** Política entregue aos apps: a fixa + as assinaturas do painel. Versão muda quando o painel muda. */
function policy(){
  if(cache&&Date.now()-cache.at<10000)return cache.value;
  const rows=store.all("SELECT id,kind,value,label,severity FROM hidra_signatures WHERE removed_at IS NULL ORDER BY id");
  const base=hidra.POLICY;
  const signatures={...base.signatures,hashes:[],strings:[]};
  for(const k of ["processes","windows","drivers","modules","devices","file_names"])signatures[k]=[...base.signatures[k]];
  addExtra(signatures,screenshare.signatures);
  for(const r of rows){
    const list=KINDS[r.kind];
    if(r.kind==="hash")signatures.hashes.push({sha256:r.value,label:r.label,severity:r.severity});
    else signatures[list].push({match:r.value,label:r.label,severity:r.severity});
  }
  const keys=probeKeys().keys;
  const {games,custom}=gameExes();
  // v1.19: familias por data de compilacao (do cofre). Entram no rev: a versao muda quando uma familia nasce ou some.
  signatures.pe_timestamps=[...(base.signatures.pe_timestamps||[]),...peFamilies()];
  const fam=signatures.pe_timestamps.length?signatures.pe_timestamps:0;
  const rev=crypto.createHash("sha256").update(JSON.stringify([rows,keys,EXTRA_REV,custom.size||games.some(g=>g.added)?games:0,...(fam?[fam]:[])])).digest("hex").slice(0,8);
  const value={...base,version:base.version+"+"+rev,signatures,menu_probe_keys:keys,games};
  cache={at:Date.now(),value};
  return value;
}

// ---- familias por data de compilacao (protocolo v1.19) ---------------------------------------------
/*
 * Data de compilacao (TimeDateStamp do PE) igual a de um cheat ja marcado = pista de "mesma familia" (cheat renomeado).
 * Regras contra falso positivo (src/hidra-pe.js):
 *  - so data lida pelo SITE do proprio arquivo do cofre (source 'cofre', bytes conferidos pelo SHA-256) vira familia;
 *    a data que o app informa ('app') nunca vira familia;
 *  - so com o hash marcado como cheat e ativo (tirar a marcacao tira a familia);
 *  - sem REPRO, sem .NET, fora da lista DENY e entre 2005 e agora+2 d (usable);
 *  - data "comum": vista em 2 ou mais arquivos (SHA) com assinatura digital, vindos de 3 ou mais contas -> fora;
 *  - gravidade no maximo "medium" (pista, nunca bane). Teto de 500.
 * Revisao 2026-12-06: o "comum" usa dado que o PC informa (pe_ts e signer do /api/ac/arquivos), entao um autor de
 * cheat com contas pareadas podia mandar SHAs inventados com a data do proprio build para a familia sumir. Agora:
 *  - nao contam contas banidas, PCs de teste, nem arquivo que e ele mesmo um hash marcado como cheat;
 *  - precisa de 3 contas distintas (antes 2);
 *  - a staff pode FORCAR a familia (aba Cofre): a data volta para a politica mesmo sendo "comum";
 *  - as linhas 'app' saem na retencao e nos "Limpar" (src/hidra-ac.js), junto com os arquivos vistos.
 * O arquivo enviado pelo app nao traz se a assinatura e VALIDA (so o assinante); por isso a trava e o minimo de
 * contas, as exclusoes e o "forcar" da staff, e a tela do cofre mostra quando uma data foi tirada por ser comum.
 */
const MAX_PE_FAMILIES=500;
const SEV_RANK={low:0,medium:1,high:2};
const COMMON_MIN_SHAS=2,COMMON_MIN_ACCOUNTS=3;
const FORCED_KEY="pe_familias_forcadas";
function commonStamps({now=Date.now()}={}){
  let test=[];try{test=require("./hidra-pc-teste").testDeviceIds(now);}catch{/* sem marca */}
  const notTest=test.length?` AND f.device_id NOT IN (${test.map(()=>"?").join(",")})`:"";
  return new Set(store.all(`SELECT p.ts FROM hidra_pe_stamps p JOIN hidra_file_sightings f ON f.sha256=p.sha256 AND f.signer<>''
      WHERE p.ts IN (SELECT ts FROM hidra_pe_stamps WHERE source='cofre')
        AND p.sha256 NOT IN (SELECT value FROM hidra_signatures WHERE kind='hash' AND removed_at IS NULL)
        AND f.discord_id NOT IN (SELECT discord_id FROM hidra_bans WHERE kind='account' AND lifted_at IS NULL AND discord_id IS NOT NULL)${notTest}
      GROUP BY p.ts HAVING COUNT(DISTINCT p.sha256)>=? AND COUNT(DISTINCT f.discord_id)>=?`,...test,COMMON_MIN_SHAS,COMMON_MIN_ACCOUNTS).map(r=>Number(r.ts)));
}
/** Datas que a staff forcou como familia (mesmo sendo "comuns"). hidra_settings('pe_familias_forcadas') = {ts:{by,at}}. */
function forcedStamps(){
  try{
    const raw=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",FORCED_KEY)?.value||"{}");
    return raw&&typeof raw==="object"&&!Array.isArray(raw)?raw:{};
  }catch{return {};}
}
/** Staff forca (on=true) ou solta (on=false) a familia de uma data. So data aproveitavel e lida do cofre. */
function forceFamily(adminId,ts,on=true,{now=Date.now()}={}){
  const t=Number(ts);
  if(!pe.usable({ts:t,repro:false,managed:false},now)||!store.row("SELECT 1 x FROM hidra_pe_stamps WHERE ts=? AND source='cofre' AND repro=0 AND managed=0",t))
    throw new hidra.HidraError(400,"invalid_stamp","Essa data n\u00e3o veio de um arquivo do cofre ou n\u00e3o serve para comparar.");
  const map=forcedStamps();
  if(on)map[String(t)]={by:String(adminId||""),at:now};else delete map[String(t)];
  if(Object.keys(map).length)store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,FORCED_KEY,JSON.stringify(map),String(adminId||""),now);
  else store.run("DELETE FROM hidra_settings WHERE key=?",FORCED_KEY);
  store.audit(on?"hidra.pe.forcar":"hidra.pe.soltar",null,String(adminId||""),String(t));
  invalidate();
  return true;
}
function peFamilies({now=Date.now()}={}){
  const rows=store.all(`SELECT p.ts,p.machine,s.label,s.severity FROM hidra_pe_stamps p
      JOIN hidra_signatures s ON s.kind='hash' AND s.value=p.sha256 AND s.removed_at IS NULL
      WHERE p.source='cofre' AND p.repro=0 AND p.managed=0 ORDER BY s.id`);
  if(!rows.length)return [];
  const common=commonStamps({now}),forced=forcedStamps(),seen=new Set(),out=[];
  for(const r of rows){
    const ts=Number(r.ts),maq=Number(r.machine)||0;
    if(!pe.usable({ts,machine:maq,repro:false,managed:false},now)||(common.has(ts)&&!forced[String(ts)]))continue;
    const key=ts+"|"+maq;
    if(seen.has(key))continue;
    seen.add(key);
    const severity=(SEV_RANK[r.severity]??1)>=SEV_RANK.medium?"medium":"low";
    out.push({ts,maq,label:clip("Fam\u00edlia "+(r.label||"de cheat"),80),severity});
    if(out.length>=MAX_PE_FAMILIES)break;
  }
  return out;
}
/** Grava a data de compilacao de um arquivo. Primeiro relato vale (INSERT OR IGNORE). */
function recordStamp(sha,source,info,{deviceId=null,now=Date.now()}={}){
  if(!HEX64.test(String(sha||""))||(source!=="app"&&source!=="cofre"))return false;
  const ts=info?Number(info.ts):0;
  const r=store.run("INSERT OR IGNORE INTO hidra_pe_stamps(sha256,source,ts,machine,repro,managed,device_id,first_seen) VALUES(?,?,?,?,?,?,?,?)",
    sha,source,Number.isInteger(ts)&&ts>=0?ts:0,Number(info?.machine)||0,info?.repro?1:0,info?.managed?1:0,deviceId,now);
  if(r.changes&&source==="cofre")invalidate();
  return Boolean(r.changes);
}
const U32=v=>typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=4294967295;
const U16=v=>typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=65535;

// ---- teclas do teste de menu ------------------------------------------------------------------
// Só nomes que o app conhece (hidra-ac: MenuProbeRules.VirtualKey). Tecla desconhecida o app ignora,
// então recusar aqui evita a staff achar que testou uma tecla que nunca foi apertada.
// Desde o app 1.6.0 só valem teclas que não escrevem no chat do jogo (PROTOCOLO v1.6, "Política").
const PROBE_KEY=/^(?:insert|home|end|delete|pageup|pagedown|rightshift|rightctrl|rightalt|pause|scrolllock|f(?:[1-9]|1[0-2]))$/i;
const MAX_PROBE_KEYS=10;
/** Teclas em uso: as fixas, ou as guardadas pela staff em hidra_settings('menu_probe_keys'). */
function probeKeys(){
  const fixed=hidra.POLICY.menu_probe_keys;
  try{
    const saved=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key='menu_probe_keys'")?.value||"null");
    if(Array.isArray(saved)&&saved.length&&saved.length<=MAX_PROBE_KEYS&&saved.every(k=>typeof k==="string"&&PROBE_KEY.test(k)))return {keys:saved,custom:true};
  }catch{/* fica com as fixas */}
  return {keys:[...fixed],custom:false};
}
/** Staff troca as teclas (texto separado por vírgula ou espaço). Vazio = volta para as fixas. */
function setProbeKeys(adminId,text,{now=Date.now()}={}){
  const seen=new Set(),keys=[];
  for(const raw of String(text??"").split(/[\s,;]+/)){
    const k=raw.trim();
    if(!k)continue;
    if(!PROBE_KEY.test(k))throw new hidra.HidraError(400,"invalid_key","Tecla desconhecida: \""+clip(k,20)+"\". Use Insert, Home, End, Delete, PageUp, PageDown, F1 a F12, RightShift, RightCtrl, RightAlt, Pause ou ScrollLock (letras e números escreveriam no chat do jogo).");
    if(seen.has(k.toLowerCase()))continue;
    seen.add(k.toLowerCase());keys.push(k);
  }
  if(keys.length>MAX_PROBE_KEYS)throw new hidra.HidraError(400,"too_many_keys","No máximo "+MAX_PROBE_KEYS+" teclas (cada uma leva alguns segundos no PC do jogador).");
  if(!keys.length)store.run("DELETE FROM hidra_settings WHERE key='menu_probe_keys'");
  else store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES('menu_probe_keys',?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,JSON.stringify(keys),String(adminId),now);
  store.audit("hidra.probe_keys",null,String(adminId),keys.length?keys.join(", "):"padrão");
  invalidate();
  return probeKeys();
}

// ---- executáveis dos jogos --------------------------------------------------------------------
// Os nomes fixos de alguns jogos são palpites (ver "confirmar" em src/hidra-ac.js). A staff corrige
// pelo painel sem publicar: hidra_settings('game_exes') = {id_do_jogo:["Nome.exe",...]}.
// O app compara o nome inteiro do processo (com .exe), sem diferenciar maiúsculas (PROTOCOLO, "games").
const GAME_EXE=/^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,58}\.exe$/i;
const MAX_GAME_EXES=8;
// Processo do Windows como "jogo" deixaria o app achando que o jogo está sempre aberto (prints sem parar).
const SYSTEM_EXES=()=>new Set([...hidra.POLICY.masquerade.map(m=>m.name.toLowerCase()),"system","registry","searchhost.exe","textinputhost.exe"]);
function savedGameExes(){
  try{
    const saved=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key='game_exes'")?.value||"null");
    return saved&&typeof saved==="object"&&!Array.isArray(saved)?saved:{};
  }catch{return {};}
}
/** Jogos com os .exe em uso: os fixos (trocados pelos que a staff salvou) e os adicionados pela staff. */
function gameExes(){
  const saved=savedGameExes(),custom=new Set();
  const games=hidra.allGames().map(g=>{
    if(g.added)return {...g,exe:[...g.exe]};
    const list=saved[g.id];
    if(Array.isArray(list)&&list.length&&list.length<=MAX_GAME_EXES&&list.every(x=>typeof x==="string"&&GAME_EXE.test(x))){
      custom.add(g.id);
      return {...g,exe:[...list]};
    }
    return {...g,exe:[...g.exe]};
  });
  return {games,custom};
}
/** Lista de .exe digitada pela staff (vírgula, ponto e vírgula ou linha), conferida e sem repetidos. */
function parseExes(text){
  const seen=new Set(),list=[],system=SYSTEM_EXES();
  for(const raw of String(text??"").split(/[,;\r\n]+/)){
    const x=raw.trim();
    if(!x)continue;
    if(!GAME_EXE.test(x))throw new hidra.HidraError(400,"invalid_exe","Nome inválido: \""+clip(x,40)+"\". Use o nome do processo como aparece no Gerenciador de Tarefas → Detalhes, terminando em .exe (ex.: FateTrigger-Win64-Shipping.exe).");
    if(system.has(x.toLowerCase()))throw new hidra.HidraError(400,"system_exe","\""+clip(x,40)+"\" é um programa do Windows, não do jogo: o app acharia que o jogo está sempre aberto.");
    if(seen.has(x.toLowerCase()))continue;
    seen.add(x.toLowerCase());list.push(x);
  }
  if(list.length>MAX_GAME_EXES)throw new hidra.HidraError(400,"too_many_exes","No máximo "+MAX_GAME_EXES+" nomes por jogo.");
  return list;
}
/** Staff troca os .exe de um jogo (separados por vírgula). Vazio = volta para os nomes fixos. */
function setGameExes(adminId,gameId,text,{now=Date.now()}={}){
  const game=hidra.allGames().find(g=>g.id===String(gameId||""));
  if(!game)throw new hidra.HidraError(400,"invalid_game","Jogo desconhecido.");
  const list=parseExes(text);
  if(game.added){
    if(!list.length)throw new hidra.HidraError(400,"empty_exes","Coloque pelo menos um .exe. Para tirar o jogo da lista, use Remover.");
    saveCustomGames(adminId,hidra.customGames().map(g=>g.id===game.id?{...g,exe:list}:g),now);
    store.audit("hidra.game_exes",null,String(adminId),game.name+": "+list.join(", "));
    return gameExes();
  }
  const saved=savedGameExes();
  if(list.length)saved[game.id]=list;else delete saved[game.id];
  if(!Object.keys(saved).length)store.run("DELETE FROM hidra_settings WHERE key='game_exes'");
  else store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES('game_exes',?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,JSON.stringify(saved),String(adminId),now);
  store.audit("hidra.game_exes",null,String(adminId),game.name+": "+(list.length?list.join(", "):"padrão"));
  invalidate();
  return gameExes();
}

// ---- jogos adicionados pela staff (dono, 2026-12-05) -------------------------------------------
// "a possibilidade de eu mesmo adicionar o arquivo e jogo ali e salvar". Se o nome bate com um jogo do site
// (src/games.js), usa o mesmo id: o vigia da partida liga o campeonato daquele jogo ao Hidra.
const MAX_CUSTOM_GAMES=30;
function saveCustomGames(adminId,list,now){
  const clean=list.map(g=>({id:g.id,name:g.name,exe:g.exe}));
  if(!clean.length)store.run("DELETE FROM hidra_settings WHERE key='game_custom'");
  else store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES('game_custom',?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,JSON.stringify(clean),String(adminId),now);
  hidra.forgetCustomGames();invalidate();
}
const slug=t=>String(t||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,40);
function addGame(adminId,{name="",exes=""}={},{now=Date.now()}={}){
  const label=clip(name,40);
  if(label.length<2)throw new hidra.HidraError(400,"invalid_name","Escreva o nome do jogo (pelo menos 2 letras).");
  const {GAMES}=require("./games");
  const site=GAMES.find(g=>g.name.toLowerCase()===label.toLowerCase()||g.id===slug(label));
  const id=site?site.id:slug(label);
  if(!hidra.GAME_ID.test(id))throw new hidra.HidraError(400,"invalid_name","Use letras ou números no nome do jogo.");
  const all=hidra.allGames();
  const twin=all.find(g=>g.id===id||g.name.toLowerCase()===label.toLowerCase());
  if(twin)throw new hidra.HidraError(409,"game_exists","\""+twin.name+"\" já está na lista. Troque os .exe na linha dele.");
  const list=parseExes(exes);
  if(!list.length)throw new hidra.HidraError(400,"empty_exes","Coloque pelo menos um .exe do jogo (Gerenciador de Tarefas → Detalhes, com o jogo aberto).");
  const taken=new Map(all.flatMap(g=>g.exe.map(x=>[x.toLowerCase(),g.name])));
  const dup=list.find(x=>taken.has(x.toLowerCase()));
  if(dup)throw new hidra.HidraError(409,"exe_taken","\""+dup+"\" já é de "+taken.get(dup.toLowerCase())+".");
  const custom=hidra.customGames();
  if(custom.length>=MAX_CUSTOM_GAMES)throw new hidra.HidraError(400,"too_many_games","No máximo "+MAX_CUSTOM_GAMES+" jogos adicionados.");
  saveCustomGames(adminId,[...custom,{id,name:site?site.name:label,exe:list}],now);
  store.audit("hidra.game_add",null,String(adminId),(site?site.name:label)+": "+list.join(", "));
  return id;
}
/** Só os jogos adicionados pela staff saem; os fixos do Hidra só trocam de .exe. */
function removeGame(adminId,gameId,{now=Date.now()}={}){
  const custom=hidra.customGames();
  const game=custom.find(g=>g.id===String(gameId||""));
  if(!game)throw new hidra.HidraError(400,"invalid_game","Só dá para remover jogo adicionado pela staff.");
  saveCustomGames(adminId,custom.filter(g=>g.id!==game.id),now);
  store.audit("hidra.game_remove",null,String(adminId),game.name);
}

// ---- cadastro pela staff ----------------------------------------------------------------------
function validValue(kind,value){
  const v=clip(value,120);
  if(kind==="hash")return HEX64.test(v.toLowerCase())?v.toLowerCase():null;
  if(kind==="string")return v.length>=4&&v.length<=80?v:null;
  if(kind==="file")return normFileWord(v);
  // Menos de 4 letras casa com meio mundo ("ce" pega "service.exe"): acusaria gente inocente.
  return v.length>=4&&v.length<=80?v.toLowerCase():null;
}
function addSignature(adminId,{kind,value,label,severity,autoBan=false},{now=Date.now(),source="manual"}={}){
  if(!KINDS[kind])throw new hidra.HidraError(400,"invalid_kind","Tipo de assinatura inválido.");
  const v=validValue(kind,value);
  if(!v)throw new hidra.HidraError(400,"invalid_value",kind==="file"?"A palavra precisa ter de 4 a 40 letras ou números (menos que isso acusaria arquivos inocentes).":kind==="hash"?"A impressão digital precisa ter 64 letras/números (SHA-256).":kind==="string"?"O texto precisa ter de 4 a 80 caracteres.":"O valor precisa ter de 4 a 80 caracteres (menos que isso acusaria programas inocentes).");
  // Nome de cheat só alerta (médio), igual à lista fixa; repetir uma palavra fixa não faz nada de novo.
  if(kind==="file"&&hidra.POLICY.signatures.file_names.some(f=>f.match===v))
    throw new hidra.HidraError(409,"already_fixed","Essa palavra já está na lista fixa do Hidra.");
  const name=kind==="file"?FILE_NAME_LABEL:clip(label,80)||(kind==="hash"?"Arquivo marcado como cheat":v);
  const sev=kind==="file"?"medium":SEVERITIES.includes(severity)?severity:"high";
  // "Hacker confirmado" (bane sozinho) só existe para arquivo exato: texto e nome pegam coisa demais.
  const confirmed=Boolean(autoBan)&&kind==="hash";
  const existing=store.row("SELECT id,auto_ban FROM hidra_signatures WHERE kind=? AND value=? AND removed_at IS NULL",kind,v);
  if(existing){
    if(confirmed&&!existing.auto_ban){
      store.run("UPDATE hidra_signatures SET auto_ban=1,severity='high' WHERE id=?",existing.id);
      store.audit("hidra.signature.confirm",existing.id,String(adminId),v.slice(0,80));
      invalidate();
      wantSample(v,"hacker",adminId,now);
    }
    return existing.id;
  }
  const id=Number(store.run("INSERT INTO hidra_signatures(kind,value,label,severity,source,created_by,created_at,auto_ban) VALUES(?,?,?,?,?,?,?,?)",
    kind,v,name,confirmed?"high":sev,source,String(adminId),now,confirmed?1:0).lastInsertRowid);
  store.audit(confirmed?"hidra.signature.confirm":"hidra.signature.add",id,String(adminId),kind+": "+v.slice(0,80));
  invalidate();
  // Arquivo já visto em outros PCs vira alerta neles agora mesmo (não espera o arquivo aparecer de novo).
  if(kind==="hash")flagExistingSightings(v,name,sev,now);
  // Cofre de cheats (2026-12-05): marcou o arquivo, o site pede o próprio arquivo ao PC que tem.
  if(kind==="hash")wantSample(v,confirmed?"hacker":"cheat",adminId,now);
  return id;
}
function wantSample(sha,reason,by,now){
  try{require("./hidra-cofre").want(sha,{reason,by,now});}catch(error){console.error("[HIDRA] cofre:",error.message);}
  try{vt.enqueue(sha,{priority:0,reason,now});}catch(error){console.error("[HIDRA] virustotal:",error.message);}
}
function removeSignature(adminId,id,{now=Date.now()}={}){
  const r=store.run("UPDATE hidra_signatures SET removed_at=?,removed_by=? WHERE id=? AND removed_at IS NULL",now,String(adminId),Number(id));
  if(!r.changes)throw new hidra.HidraError(404,"not_found","Assinatura não encontrada.");
  store.audit("hidra.signature.remove",Number(id),String(adminId),"");
  invalidate();
}
/** Seção "Nomes de cheat": as palavras fixas do Hidra e as que a staff cadastrou. */
function fileNameWords(){
  return {fixed:hidra.POLICY.signatures.file_names.map(f=>f.match),
    custom:store.all("SELECT id,value,created_by,created_at FROM hidra_signatures WHERE kind='file' AND removed_at IS NULL ORDER BY value")};
}
function signatures(){
  return store.all(`SELECT s.*,(SELECT COUNT(DISTINCT discord_id) FROM hidra_file_sightings f WHERE s.kind='hash' AND f.sha256=s.value) accounts
    FROM hidra_signatures s WHERE s.removed_at IS NULL AND s.kind<>'file' ORDER BY s.id DESC LIMIT 500`);
}

// ---- impressões digitais vindas dos apps ------------------------------------------------------
function flagExistingSightings(sha,label,severity,now){
  for(const s of store.all("SELECT * FROM hidra_file_sightings WHERE sha256=?",sha)){
    const device=store.row("SELECT * FROM hidra_devices WHERE id=?",s.device_id);
    if(device)hidra.addFindings(device,{findings:[{code:"HASH_MATCH",severity,label,detail:s.path||s.name}]},{now});
  }
}
/*
 * Arquivo disfarçado (dono, 2026-12-02: "existe xiater dentro de png e jpg, pdf também"). O jeito honesto e certeiro
 * de pegar isso é a DUPLA EXTENSÃO: um executável que finge ser imagem/documento ("cheat.png.exe", "mapa.pdf.scr").
 * Um .png de verdade não roda; um .png.exe é sempre um programa se passando por foto. Não varre o conteúdo das
 * imagens (lento, invasivo e não acha cheat): olha só o nome do que o app já mandou.
 */
const DISGUISE=/\.(png|jpe?g|gif|bmp|webp|pdf|txt|docx?|xlsx?|pptx?|mp4|mp3|zip|rar|jpg)\.(exe|scr|bat|cmd|com|pif|vbs|js|jse|wsf|lnk|ps1|msi)$/i;
function disguiseHit(f){
  const name=clip(f?.name,160),path=clip(f?.path,400);
  const alvo=path||name;
  if(!DISGUISE.test(name)&&!DISGUISE.test(path))return null;
  if(hidra.trustedPath(alvo))return null;
  const real=(/\.([a-z0-9]+)$/i.exec(name)||[])[1]||"";
  return {code:"MASQUERADE",severity:"high",label:"Arquivo disfarçado de imagem ou documento",
    detail:clip(name+" é na verdade um ."+real.toLowerCase()+" — "+(path||""),300)};
}
/** POST /api/ac/arquivos. */
function addFiles(device,body,{now=Date.now()}={}){
  const list=Array.isArray(body?.files)?body.files:null;
  if(!list||list.length>500)throw new hidra.HidraError(400,"invalid_request","Envie de 1 a 500 arquivos.");
  const known=new Map(store.all("SELECT value,label,severity,auto_ban FROM hidra_signatures WHERE kind='hash' AND removed_at IS NULL").map(r=>[r.value,r]));
  const hits=[],known_hits=[],wanted=[];let accepted=0;
  // Teto de arquivos diferentes por PC (um PC de verdade tem alguns milhares de executáveis): passou disso,
  // só atualiza os já conhecidos e confere as assinaturas — não guarda mais nada novo.
  let room=MAX_FILES_PER_DEVICE-store.row("SELECT COUNT(*) n FROM hidra_file_sightings WHERE device_id=?",device.id).n;
  store.tx(()=>{
    for(const f of list){
      const sha=String(f?.sha256||"").toLowerCase();
      if(!HEX64.test(sha))continue;
      if(room<=0&&!store.row("SELECT 1 x FROM hidra_file_sightings WHERE sha256=? AND device_id=?",sha,device.id)){
        const sig=known.get(sha)||loldrivers.lookup(sha);
        if(sig){hits.push({code:"HASH_MATCH",severity:sig.severity,label:sig.label,detail:clip(f.path,400)||clip(f.name,160)});
          if(sig.malicious!==false)known_hits.push({sha,sig,signer:clip(f.signer,120),detail:clip(f.path,400)||clip(f.name,160)});}
        continue;
      }
      room--;
      const name=clip(f.name,160),path=clip(f.path,400),signer=clip(f.signer,120);
      const size=Number.isSafeInteger(Number(f.size))&&Number(f.size)>=0?Number(f.size):0;
      const source=SOURCES.has(f.source)?f.source:"process";
      // VirusTotal (2026-12-06): programa sem assinatura que chega por Downloads/Área de Trabalho/Temp e que o site
      // nunca viu entra na fila (prioridade 1, depois do que o cofre pediu).
      const vtNovo=!signer&&source!=="process"&&source!=="driver"&&source!=="module"&&!store.row("SELECT 1 x FROM hidra_files WHERE sha256=?",sha);
      // Auditoria 2026-12-06: o assinante mandado por UM PC não vira dado global do arquivo (um PC qualquer marcava o
      // hash de um cheat como "assinado" e desligava o banimento automático para todos). Ele vale só para este envio.
      store.run(`INSERT INTO hidra_files(sha256,first_name,size,signer,first_seen,last_seen) VALUES(?,?,?,'',?,?)
        ON CONFLICT(sha256) DO UPDATE SET last_seen=excluded.last_seen`,
        sha,name,size,now,now);
      // 2ª rodada: o assinante fica no avistamento DESTE PC (migração 46) — a tela do jogador, as regras e o cofre
      // leem daqui; nunca vira decisão global sobre o arquivo.
      store.run(`INSERT INTO hidra_file_sightings(sha256,device_id,discord_id,name,path,source,first_seen,last_seen,signer) VALUES(?,?,?,?,?,?,?,?,?)
        ON CONFLICT(sha256,device_id) DO UPDATE SET last_seen=excluded.last_seen,name=excluded.name,path=excluded.path,source=excluded.source,signer=excluded.signer`,
        sha,device.id,device.discord_id,name,path,source,now,now,signer);
      accepted++;
      if(vtNovo)vt.enqueue(sha,{priority:1,reason:"novo",name,now});
      // v1.19: data de compilacao informada pelo app. So guarda a aproveitavel (nunca vira familia; ver peFamilies).
      if(U32(f.pe_ts)&&f.pe_repro!==true){
        const info={ts:f.pe_ts,machine:U16(f.pe_maq)?f.pe_maq:0,repro:false,managed:false};
        if(pe.usable(info,now))recordStamp(sha,"app",info,{deviceId:device.id,now});
      }
      // Assinatura do painel; se não houver, a lista pública do LOLDrivers (drivers de cheat). Driver só
      // vulnerável alerta mas não vai ao cofre (é arquivo de fabricante, já conhecido).
      const sig=known.get(sha)||loldrivers.lookup(sha);
      if(sig){hits.push({code:"HASH_MATCH",severity:sig.severity,label:sig.label,detail:path||name});
        if(sig.malicious!==false)known_hits.push({sha,sig,signer,detail:path||name});}
      const disg=disguiseHit({name,path});
      if(disg){hits.push(disg);wanted.push(sha);}
    }
  });
  if(hits.length)hidra.addFindings(device,{findings:hits.slice(0,50)},{now});
  else if(accepted)try{require("./hidra-regras").evaluateDevice(device,{now});}catch(error){console.error("[HIDRA] regras:",error.message);}
  // Cofre de cheats: arquivo conhecido ou disfarçado — o site pede o próprio arquivo (no próximo sinal deste PC).
  for(const sha of new Set([...known_hits.map(k=>k.sha),...wanted]))wantSample(sha,"alerta","",now);
  const banned=autoBan(device,known_hits,now);
  return banned?{accepted,known:hits.length,banned:true}:{accepted,known:hits.length};
}
/*
 * Banimento automático (dono, 2026-12-02: "banir sozinho quando vir um cheater já salvo que já conhecemos... um arquivo
 * específico"; depois: "só aqueles que forem marcados como hacker confirmado"). Só quando o MESMO arquivo (impressão
 * digital SHA-256 exata) que a staff marcou como "Hacker confirmado" (auto_ban=1) aparece de novo num PC. A gravidade
 * não conta: alerta grave e "Marcar como cheat" continuam só alertando. Travas contra inocente:
 *  - só assinatura de arquivo (hash) com auto_ban, nunca texto/nome/regra/print;
 *  - nunca arquivo com assinatura digital (programa de empresa) nem nas pastas do Hidra/Otimizador;
 *  - nunca arquivo visto em muitas contas (mais de AUTO_BAN_MAX_ACCOUNTS): marcação errada de algo comum;
 *  - marcar um arquivo NÃO bane quem já tinha ele antes (flagExistingSightings só alerta): só bane quando reaparece.
 * Tudo fica registrado e a staff desbane no painel se precisar.
 */
const AUTO_BAN_MAX_ACCOUNTS=5;
const AUTO_BAN_BY="hidra-auto";
const heldAt=new Map(); // piloto: não repete a auditoria do mesmo arquivo no mesmo PC por 30 min
const HELD_MS=30*60000;
// Otimização do servidor (2026-12-06): a marca com mais de 30 min já não segurava nada; agora ela sai do mapa, numa
// varredura no máximo a cada 30 min (antes ficava uma entrada por PC+arquivo para sempre).
let heldSweptAt=0;
function sweepHeld(now){
  if(now-heldSweptAt<HELD_MS)return;
  heldSweptAt=now;
  for(const [k,t] of heldAt)if(now-t>=HELD_MS)heldAt.delete(k);
}
function autoBan(device,list,now){
  if(!list.length||!device?.discord_id)return false;
  if(hidra.isPaused())return false; // análise pausada pela staff: ninguém é banido, só fica o alerta
  if(require("./hidra-pc-teste").isTestDevice(device.id,now))return false; // PC de teste: testar cheat conhecido não bane o dono
  if(hidra.activeBan({discordId:device.discord_id}))return false;
  const hit=list.find(h=>{
    if(!h.sig.auto_ban)return false;
    // Só a assinatura que ESTE PC mandou agora (o valor global do arquivo pode ter vindo de outro PC).
    if(h.signer)return false;
    if(hidra.trustedPath(h.detail))return false;
    const n=store.row("SELECT COUNT(DISTINCT discord_id) n FROM hidra_file_sightings WHERE sha256=?",h.sha).n;
    return n<=AUTO_BAN_MAX_ACCOUNTS;
  });
  if(!hit)return false;
  // Piloto (Fase 2): ninguém é banido sozinho. Vira o alerta grave "Teria banido sozinho" (o Discord avisa pelo caminho
  // normal dos graves) e a staff decide.
  if(require("./hidra-piloto").isOn()){
    const detail="Hacker confirmado: "+hit.sig.label+" · "+String(hit.detail||"—");
    hidra.addFindings(device,{findings:[{code:"AUTO_BAN_HELD",severity:"high",label:"Teria banido sozinho (modo piloto)",detail}]},{now});
    const key=device.id+"|"+hit.sha;
    if(now-(heldAt.get(key)||0)>=HELD_MS){
      heldAt.set(key,now);
      sweepHeld(now);
      store.audit("hidra.autoban.held",null,AUTO_BAN_BY,String(device.discord_id)+": "+hit.sha.slice(0,16)+" "+String(hit.detail||"").slice(0,120));
    }
    return false;
  }
  try{
    hidra.ban(AUTO_BAN_BY,device.discord_id,"Banido sozinho: cheat conhecido ("+hit.sig.label+")",{now});
  }catch(error){console.error("[HIDRA] banimento automático:",error.message);return false;}
  store.audit("hidra.autoban",null,AUTO_BAN_BY,String(device.discord_id)+": "+hit.sha.slice(0,16)+" "+String(hit.detail||"").slice(0,120));
  const base=String(require("./config").config.publicBaseUrl||"").replace(/\/+$/,"");
  const alert={title:"Hidra AC · BANIDO SOZINHO: "+hidra.accountName(device.discord_id),
    url:base?base+"/admin/hidra/jogador/"+device.discord_id:"",
    fields:[["Motivo","Arquivo marcado como Hacker confirmado: "+hit.sig.label],["Arquivo",hit.detail||"—"],["PC",device.device_name||"PC"],
      ["Errou?","Desbanir na página do jogador no painel do Hidra."]],
    footer:"Hidra AC · banimento automático: arquivo marcado como Hacker confirmado"};
  Promise.resolve().then(()=>(autoBanNotifier||require("./discord").sendHidraAlert)(alert)).catch(()=>{});
  return true;
}
let autoBanNotifier=null;
function setAutoBanNotifier(fn){autoBanNotifier=fn;}
/** Arquivos executáveis vistos nos PCs de uma conta (página do jogador). Sem assinatura digital primeiro. */
function filesFor(discordId,limit=150){
  return store.all(`SELECT s.sha256,s.name,s.path,s.source,s.first_seen,s.last_seen,s.signer,f.size,
      COALESCE(pc.ts,pa.ts) pe_ts,COALESCE(pc.machine,pa.machine) pe_maq,COALESCE(pc.repro,pa.repro,0) pe_repro,COALESCE(pc.managed,pa.managed,0) pe_managed,
      pc.ts pe_cofre_ts,
      (SELECT COUNT(DISTINCT discord_id) FROM hidra_file_sightings x WHERE x.sha256=s.sha256) accounts,
      (SELECT id FROM hidra_signatures g WHERE g.kind='hash' AND g.value=s.sha256 AND g.removed_at IS NULL) signature_id,
      (SELECT auto_ban FROM hidra_signatures g WHERE g.kind='hash' AND g.value=s.sha256 AND g.removed_at IS NULL) auto_ban
    FROM hidra_file_sightings s JOIN hidra_files f ON f.sha256=s.sha256
      LEFT JOIN hidra_pe_stamps pc ON pc.sha256=s.sha256 AND pc.source='cofre'
      LEFT JOIN hidra_pe_stamps pa ON pa.sha256=s.sha256 AND pa.source='app'
    WHERE s.discord_id=? ORDER BY (s.signer='') DESC,s.last_seen DESC LIMIT ?`,String(discordId),limit);
}
/**
 * Sugestões: vistos em PCs de contas banidas e em no máximo 3 contas, ainda não marcados. Auditoria 2026-12-06: o
 * assinante global podia ter vindo de um PC só (e esconder o cheat daqui); não filtra mais por ele.
 */
function suggestions(limit=50){
  return store.all(`SELECT f.sha256,f.first_name name,f.size,f.signer,f.last_seen,
      COUNT(DISTINCT s.discord_id) accounts,
      SUM(CASE WHEN EXISTS(SELECT 1 FROM hidra_bans b WHERE b.discord_id=s.discord_id AND b.kind='account' AND b.lifted_at IS NULL) THEN 1 ELSE 0 END) banned,
      MAX(s.path) path
    FROM hidra_files f JOIN hidra_file_sightings s ON s.sha256=f.sha256
    WHERE NOT EXISTS(SELECT 1 FROM hidra_signatures g WHERE g.kind='hash' AND g.value=f.sha256 AND g.removed_at IS NULL)
    GROUP BY f.sha256 HAVING banned>0 AND accounts<=3 ORDER BY banned DESC,f.last_seen DESC LIMIT ?`,limit);
}
/** Impressão digital vista neste aparelho com este caminho (para o botão "Marcar como cheat" nos alertas). */
function shaForPath(deviceId,path){
  return store.row("SELECT sha256 FROM hidra_file_sightings WHERE device_id=? AND path=? ORDER BY last_seen DESC LIMIT 1",Number(deviceId),String(path||""))?.sha256||null;
}

module.exports={policy,invalidate,peFamilies,commonStamps,forcedStamps,forceFamily,recordStamp,probeKeys,setProbeKeys,gameExes,setGameExes,addGame,removeGame,addSignature,removeSignature,signatures,addFiles,autoBan,setAutoBanNotifier,AUTO_BAN_MAX_ACCOUNTS,filesFor,suggestions,shaForPath,KINDS,KIND_LABEL,GENERIC_KINDS,fileNameWords,normFileWord,_heldSize:()=>heldAt.size};

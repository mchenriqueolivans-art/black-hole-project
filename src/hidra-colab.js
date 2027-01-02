"use strict";
/*
 * Hidra AC — Cofre colaborativo (dono, 2026-12-07: "uma aba do site aonde apenas pessoas de cargo X no meu Discord
 * terão acesso. Lá elas podem enviar arquivos encontrados... automático pra esse banco de dados... uma API que envia
 * esse arquivo pro nosso banco e uma API que usa nosso banco e sistema para ajudar eles a detectarem arquivos").
 *
 *  - Quem entra: somente membros com o cargo Discord 1580442651528798369. Conta banida no Hidra não entra.
 *  - Enviar: pela página /hidra/cofre ou por POST /api/cofre/enviar (chave pessoal). O arquivo entra no MESMO cofre
 *    do Hidra (cifrado, Blob da Square quando houver chave), vai para a fila do VirusTotal na frente (só o SHA-256)
 *    e entra na análise semanal. Fica 90 dias; marcado como cheat pela staff, fica para sempre.
 *  - Consultar: GET/POST /api/cofre/consulta pela impressão digital (SHA-256). Responde o veredito do nosso banco
 *    (assinaturas do Hidra, LOLDrivers, VirusTotal). NUNCA devolve o arquivo nem nada de jogador.
 *  - Chave da API: uma por pessoa, gerada na página e mostrada UMA vez (guardamos só o hash). Gerar de novo
 *    derruba a antiga. Perdeu o cargo: a chave para de funcionar sozinha.
 *  - Quem marca como cheat continua sendo a staff (aba Cofre / Assinaturas). Colaborador nunca bane ninguém.
 */
const crypto=require("node:crypto");
const store=require("./store");
const {config}=require("./config");

const HEX64=/^[a-f0-9]{64}$/;
const ID=/^\d{16,22}$/;
const KEY_RE=/^bhc_[A-Za-z0-9_-]{43}$/;
const PER_DAY=()=>Math.max(1,Math.min(500,Number(process.env.HIDRA_COLAB_POR_DIA)||40));
const MAX_BATCH=100;
const mesmoNome=v=>String(v||"").normalize("NFC").trim().toLowerCase();
const clip=(v,n)=>String(v??"").replace(/[\u0000-\u001f]/g," ").trim().slice(0,n);
const COLAB_ROLE_ID="1580442651528798369";
const role=()=>COLAB_ROLE_ID;
const hashKey=k=>crypto.createHash("sha256").update(String(k)).digest("hex");

let ready=false;
function ensure(){
  if(ready)return;
  // Tabelas próprias (como o cofre e o VirusTotal): não mexe na numeração das migrações.
  store.run(`CREATE TABLE IF NOT EXISTS hidra_colab_envios(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sha256 TEXT NOT NULL,
    discord_id TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    via TEXT NOT NULL DEFAULT 'site',
    size INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL)`);
  store.run("CREATE INDEX IF NOT EXISTS hidra_colab_envios_quem ON hidra_colab_envios(discord_id,created_at)");
  store.run(`CREATE TABLE IF NOT EXISTS hidra_colab_chaves(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    discord_id TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    hint TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    last_used INTEGER,
    uses INTEGER NOT NULL DEFAULT 0,
    revoked_at INTEGER)`);
  ready=true;
}

class ColabError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}

// ---- quem pode ---------------------------------------------------------------------------------------------------
let testeOverride=null;
/** Confere o cargo no Discord a cada acesso; admin e dono também precisam dele. */
async function pode(discordId){
  const id=String(discordId||"");
  if(!ID.test(id))return false;
  try{if(require("./hidra-ac").activeBan({discordId:id}))return false;}catch{/* sem tabela de ban ainda */}
  if(testeOverride)return Boolean(await testeOverride(id));
  try{
    const {client}=require("./discord");
    if(!client.isReady())return false;
    const guild=await client.guilds.fetch(config.guildId);
    const membro=await guild.members.fetch({user:id,force:true}).catch(()=>null);
    return Boolean(membro?.roles.cache.has(COLAB_ROLE_ID));
  }catch(error){console.warn("[HIDRA] cofre colaborativo, conferir cargo:",error.message);return false;}
}

// ---- enviar -----------------------------------------------------------------------------------------------------
function sentToday(discordId,now=Date.now()){
  ensure();
  return Number(store.row("SELECT COUNT(*) n FROM hidra_colab_envios WHERE discord_id=? AND created_at>? AND created_at<=?",String(discordId),now-86400000,now).n);
}
/** O .dll de que este .exe depende, se a pessoa ainda não o mandou (os envios ficam até 90 dias no cofre). */
function oQueFalta(discordId,data,now=Date.now()){
  const nome=require("./hidra-falta").dllQueFalta(data);
  if(!nome)return null;
  const jaMandou=store.all("SELECT DISTINCT name FROM hidra_colab_envios WHERE discord_id=? AND created_at>?",String(discordId),now-90*86400000)
    .some(r=>mesmoNome(r.name)===mesmoNome(nome));
  return jaMandou?null:nome;
}
/** Guarda o arquivo no cofre, registra quem mandou e põe na frente da fila do VirusTotal. */
function enviar(discordId,data,{name="",note="",via="site",now=Date.now()}={}){
  ensure();
  if(sentToday(discordId,now)>=PER_DAY())throw new ColabError(429,"limite","Você chegou ao limite de "+PER_DAY()+" envios em 24 horas. Tente amanhã.");
  const cofre=require("./hidra-cofre");
  let r;
  try{r=cofre.storeDirect(data,{name,by:discordId,now});}
  catch(error){if(error?.status)throw new ColabError(error.status,error.code,error.message);throw error;}
  if(!r.stored&&r.full)throw new ColabError(507,"cheio","O cofre está cheio agora: só entram arquivos já marcados como cheat. Avise a organização.");
  const sha=r.sha256;
  store.run("INSERT INTO hidra_colab_envios(sha256,discord_id,name,note,via,size,created_at) VALUES(?,?,?,?,?,?,?)",
    sha,String(discordId),clip(name,160)||"arquivo",clip(note,300),via==="api"?"api":"site",data.length,now);
  try{require("./hidra-virustotal").enqueue(sha,{priority:0,reason:"colab",name:clip(name,160),now});}catch{/* VT desligado */}
  const falta=oQueFalta(discordId,data,now);
  return {sha256:sha,ja_tinha:Boolean(r.already),...consultar(sha),...(falta?{falta}:{})};
}

// ---- consultar --------------------------------------------------------------------------------------------------
/**
 * O que o nosso banco sabe de uma impressão digital. Nunca devolve jogador, PC nem o arquivo.
 * veredito: cheat_confirmado | cheat | driver_malicioso | driver_vulneravel | suspeito | em_analise | sem_deteccao | desconhecido
 */
function consultar(sha){
  const s=String(sha||"").toLowerCase();
  if(!HEX64.test(s))return {sha256:s,veredito:"invalido",texto:"Impressão digital inválida (precisa ser SHA-256 com 64 caracteres)."};
  const sig=store.row("SELECT label,severity,auto_ban,source,created_at FROM hidra_signatures WHERE kind='hash' AND value=? AND removed_at IS NULL",s);
  const lol=require("./hidra-loldrivers").lookup(s);
  let vt=null;try{vt=require("./hidra-virustotal").resultOf(s);}catch{vt=null;}
  const cofre=require("./hidra-cofre").statusOf(s);
  const out={sha256:s,veredito:"desconhecido",texto:"Nosso banco ainda não conhece esse arquivo.",no_cofre:cofre?.status==="stored",fontes:{}};
  if(vt&&vt.status==="ok")out.fontes.virustotal={acusam:Number(vt.malicious)||0,total:Number(vt.total)||0,classificacao:vt.label||""};
  if(vt&&vt.status==="fila")out.fontes.virustotal={na_fila:true};
  if(lol)out.fontes.loldrivers=lol.label;
  if(sig)out.fontes.hidra={rotulo:sig.label,gravidade:sig.severity,hacker_confirmado:Boolean(sig.auto_ban)};
  if(sig?.auto_ban)return {...out,veredito:"cheat_confirmado",texto:"Hacker confirmado pela staff do Hidra: "+sig.label};
  if(sig)return {...out,veredito:"cheat",texto:"Marcado como cheat no Hidra: "+sig.label};
  if(lol)return {...out,veredito:lol.malicious?"driver_malicioso":"driver_vulneravel",texto:lol.label};
  if(vt?.status==="ok"&&Number(vt.malicious)>0)return {...out,veredito:"suspeito",texto:`${vt.malicious} de ${vt.total} antivírus acusam no VirusTotal (abaixo de 5: ainda não vira cheat sozinho).`};
  if(vt?.status==="fila"||cofre?.status==="stored")return {...out,veredito:"em_analise",texto:"Está no cofre e ainda em análise."};
  if(vt?.status==="ok")return {...out,veredito:"sem_deteccao",texto:"Nenhum antivírus acusou no VirusTotal e a staff não marcou. Não quer dizer que é limpo."};
  return out;
}
/** Várias de uma vez (até 100). */
function consultarVarios(list){
  if(!Array.isArray(list))throw new ColabError(400,"invalido","Mande {\"sha256\":[\"...\",\"...\"]}.");
  if(list.length>MAX_BATCH)throw new ColabError(413,"muitos","No máximo "+MAX_BATCH+" por consulta.");
  return [...new Set(list.map(x=>String(x||"").toLowerCase()))].map(consultar);
}

// ---- chave da API -----------------------------------------------------------------------------------------------
/** Gera a chave da pessoa (a antiga para de valer). Devolve o texto da chave: mostrar uma vez só. */
function novaChave(discordId,now=Date.now()){
  ensure();
  const key="bhc_"+crypto.randomBytes(32).toString("base64url");
  store.run("UPDATE hidra_colab_chaves SET revoked_at=? WHERE discord_id=? AND revoked_at IS NULL",now,String(discordId));
  store.run("INSERT INTO hidra_colab_chaves(discord_id,key_hash,hint,created_at) VALUES(?,?,?,?)",String(discordId),hashKey(key),key.slice(-4),now);
  store.audit("hidra.colab.chave",null,String(discordId),"nova chave …"+key.slice(-4));
  return key;
}
function apagarChave(discordId,now=Date.now()){
  ensure();
  const r=store.run("UPDATE hidra_colab_chaves SET revoked_at=? WHERE discord_id=? AND revoked_at IS NULL",now,String(discordId));
  store.audit("hidra.colab.chave",null,String(discordId),"chave apagada");
  return r;
}
function chaveDe(discordId){
  ensure();
  return store.row("SELECT hint,created_at,last_used,uses FROM hidra_colab_chaves WHERE discord_id=? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1",String(discordId))||null;
}
/** "Bearer bhc_..." -> discord_id (ainda precisa conferir o cargo com pode()). */
function donoDaChave(header,now=Date.now()){
  ensure();
  const m=/^Bearer\s+(\S+)$/i.exec(String(header||""));
  if(!m||!KEY_RE.test(m[1]))return null;
  const r=store.row("SELECT id,discord_id FROM hidra_colab_chaves WHERE key_hash=? AND revoked_at IS NULL",hashKey(m[1]));
  if(!r)return null;
  store.run("UPDATE hidra_colab_chaves SET last_used=?,uses=uses+1 WHERE id=?",now,r.id);
  return r.discord_id;
}

// ---- tela -------------------------------------------------------------------------------------------------------
function meusEnvios(discordId,limit=50){
  ensure();
  return store.all("SELECT sha256,name,note,via,size,created_at FROM hidra_colab_envios WHERE discord_id=? ORDER BY id DESC LIMIT ?",String(discordId),limit)
    .map(r=>({...r,...consultar(r.sha256)}));
}
function resumo(){
  ensure();
  const r=store.row("SELECT COUNT(*) n,COUNT(DISTINCT discord_id) pessoas,COUNT(DISTINCT sha256) arquivos FROM hidra_colab_envios");
  return {envios:Number(r.n||0),pessoas:Number(r.pessoas||0),arquivos:Number(r.arquivos||0)};
}

// ---- o banco inteiro (dono, 2026-12-07: "ter nesse banco de dados tudo que temos, e tudo que foi encontrado com o
// VirusTotal") ------------------------------------------------------------------------------------------------------
/*
 * Tudo o que o Hidra usa para acusar, junto num lugar só, para quem tem o cargo: as assinaturas do painel (impressões
 * digitais e nomes), a lista do ScreenShare-Signatures, o LOLDrivers e os arquivos que o VirusTotal acusou.
 * Nunca entra: jogador, PC, caminho, print, o arquivo em si, nem as teclas do menu/jogos (configuração do app).
 */
const NAME_KINDS=[["processes","Programa"],["windows","Janela"],["drivers","Driver"],["modules","DLL"],["devices","Aparelho"],["strings","Texto dentro do programa"],["file_names","Nome de arquivo"]];
const pick=list=>(list||[]).map(x=>({valor:x.match,rotulo:x.label,gravidade:x.severity}));
function vtAcusados(limit=5000){
  try{
    require("./hidra-virustotal").info();
    return store.all("SELECT sha256,name,malicious,total,label,checked_at FROM hidra_vt WHERE status='ok' AND malicious>0 ORDER BY malicious DESC,checked_at DESC LIMIT ?",limit);
  }catch{return [];}
}
let bancoCache=null;
/** Exportação completa (JSON). Guardada 60 s: a lista do LOLDrivers sozinha tem mais de 2 mil linhas. */
function banco(now=Date.now()){
  if(bancoCache&&now-bancoCache.at<60000)return bancoCache.value;
  const sig=require("./hidra-assinaturas").policy().signatures;
  const marcados=store.all("SELECT value sha256,label,severity,auto_ban,source,created_at FROM hidra_signatures WHERE kind='hash' AND removed_at IS NULL ORDER BY id");
  const lol=(()=>{try{return require("./hidra-loldrivers.json");}catch{return {hashes:{}};}})();
  const nomes={};for(const [k] of NAME_KINDS)nomes[k]=pick(sig[k]);
  const value={gerado_em:new Date(now).toISOString(),
    aviso:"Banco do Hidra AC (BLACK HOLE). Uso só para detectar cheat. Não repasse. Fontes públicas: LOLDrivers (loldrivers.io) e ScreenShare-Signatures (com consentimento do autor).",
    hidra:{impressoes_digitais:marcados.map(r=>({sha256:r.sha256,rotulo:r.label,gravidade:r.severity,hacker_confirmado:Boolean(r.auto_ban),origem:r.source||"manual"})),nomes},
    loldrivers:{atualizado:lol.atualizado||"",impressoes_digitais:Object.entries(lol.hashes||{}).map(([sha,v])=>({sha256:sha,tipo:v[0]==="m"?"malicioso":"vulneravel",nome:v.slice(2)}))},
    virustotal:vtAcusados().map(r=>({sha256:r.sha256,nome:r.name||"",acusam:Number(r.malicious),total:Number(r.total),classificacao:r.label||""}))};
  bancoCache={at:now,value};
  return value;
}
/** Números para a página. */
function resumoBanco(){
  const b=banco();
  const nomes=Object.values(b.hidra.nomes).reduce((n,l)=>n+l.length,0);
  const lol=b.loldrivers.impressoes_digitais;
  let cofre={stored:0};try{cofre=require("./hidra-cofre").stats();}catch{/* sem tabela ainda */}
  let ss={};try{ss=require("./hidra-screenshare").signatures;}catch{ss={};}
  return {hashes:b.hidra.impressoes_digitais.length,confirmados:b.hidra.impressoes_digitais.filter(x=>x.hacker_confirmado).length,nomes,
    porTipo:NAME_KINDS.map(([k,t])=>[t,b.hidra.nomes[k].length]),
    lolMal:lol.filter(x=>x.tipo==="malicioso").length,lolVul:lol.filter(x=>x.tipo==="vulneravel").length,lolData:b.loldrivers.atualizado,
    screenshare:Object.values(ss).reduce((n,l)=>n+(Array.isArray(l)?l.length:0),0),
    vt:b.virustotal.length,vtFortes:b.virustotal.filter(x=>x.acusam>=5).length,cofre:Number(cofre.stored||0),
    ultimosVt:b.virustotal.slice(0,30)};
}
const normWords=v=>" "+String(v||"").toLowerCase().replace(/[^\p{L}\p{N} ]+/gu," ").replace(/\s+/g," ").trim()+" ";
/** Consulta por NOME (programa, janela, driver, DLL ou arquivo): o que bate nas listas de nomes, como o app faz. */
function consultarNome(nome){
  const n=clip(nome,200).toLowerCase();
  if(n.length<3)return {nome:n,veredito:"invalido",texto:"Mande pelo menos 3 letras.",achados:[]};
  const sig=require("./hidra-assinaturas").policy().signatures;
  const achados=[];
  for(const [k,tipo] of NAME_KINDS){
    if(k==="devices"||k==="strings")continue;
    for(const s of sig[k]||[]){
      const m=String(s.match||"").toLowerCase();
      if(!m)continue;
      // Nomes de arquivo batem por palavra inteira (como o app); o resto, por pedaço do nome.
      const hit=k==="file_names"?normWords(n).includes(normWords(m)):n.includes(m);
      if(hit)achados.push({tipo,valor:s.match,rotulo:s.label,gravidade:s.severity});
    }
  }
  if(!achados.length)return {nome:n,veredito:"desconhecido",texto:"Esse nome não bate em nenhuma lista nossa. Nome sozinho não prova nada: consulte também a impressão digital.",achados};
  const grave=achados.some(a=>a.gravidade==="high");
  return {nome:n,veredito:grave?"cheat":"suspeito",texto:(grave?"Nome de cheat conhecido: ":"Nome parecido com cheat: ")+achados[0].rotulo,achados:achados.slice(0,20)};
}

module.exports={pode,enviar,consultar,consultarVarios,consultarNome,banco,resumoBanco,novaChave,apagarChave,chaveDe,donoDaChave,meusEnvios,resumo,sentToday,
  ColabError,role,PER_DAY,MAX_BATCH,ensure,_limparBanco:()=>{bancoCache=null;},
  _teste:{definir(fn){testeOverride=fn;}}};

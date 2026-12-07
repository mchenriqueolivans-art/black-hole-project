"use strict";
/*
 * Hidra AC — Cofre de cheats (dono, 2026-12-05: "o app pega esse arquivo do cheater, lá no site marcamos como cheater
 * e ele é salvo no banco de dados com esse cheater confirmado"). Protocolo v1.17 (app 1.15.0).
 *
 * O que já existia: a impressão digital (SHA-256) de cada executável que o app acha e o botão "Hacker confirmado",
 * que bane sozinho quem aparecer com o mesmo arquivo. O cofre guarda o PRÓPRIO arquivo, para a staff ter a prova
 * na mão (abrir num PC de testes, mandar para análise, conferir no VirusTotal) antes e depois de marcar.
 *
 *  - O site pede: a staff clicou em "Pedir o arquivo", marcou como cheat/Hacker confirmado, ou um alerta apontou
 *    para um executável. Só o site decide; o app nunca escolhe sozinho o que mandar.
 *  - No sinal do PC que tem o arquivo vai `amostras: [sha256]` (até 2 por sinal, cada PC no máximo a cada 10 min).
 *  - O app só manda arquivo que ELE MESMO já tinha listado como executável (impressão digital enviada antes): o
 *    site manda só a impressão digital, nunca um caminho. Documento, foto ou qualquer outra coisa do PC nunca sai.
 *  - O site confere a impressão digital do que chegou, cifra com a HIDRA_DATA_KEY e guarda. Onde: no Blob storage
 *    da Square quando a variável HIDRA_BLOB_KEY existe (separado do site, como o dono pediu), senão no disco do
 *    site (data/hidra/cofre). Com a chave nova, o que estava no disco sobe para o Blob sozinho, um por vez.
 *  - Baixar: só o dono (HIDRA_OWNER_IDS), num .zip com a senha "infected" (o padrão de quem estuda vírus: o Windows
 *    não apaga o arquivo no download e ninguém roda sem querer). Vai para a auditoria.
 *  - Limite: 25 MB por arquivo (dono, 2026-12-07; o app do PC ainda manda só até 16 MB); o cofre todo até HIDRA_COFRE_MAX_MB (padrão 700). Cheio, só entra o que estiver
 *    marcado como cheat. Arquivo não marcado sai em 30 dias; marcado fica (é o banco de cheats).
 */
const fs=require("node:fs"),path=require("node:path"),zlib=require("node:zlib"),crypto=require("node:crypto");
const store=require("./store");
const hidra=require("./hidra-ac");
const C=require("./hidra-crypto");
const pe=require("./hidra-pe");

const MAX_BYTES=25*1024*1024;
const MAX_GZ=MAX_BYTES+2*1024*1024;
const ASK_GAP_MS=10*60000;
const ASK_PER_BEAT=2;
const KEEP_UNMARKED_MS=30*86400000;
const HEX64=/^[a-f0-9]{64}$/;
const REASONS={hacker:"Hacker confirmado",cheat:"Marcado como cheat",pedido:"Pedido pela staff",alerta:"Alerta do Hidra",colab:"Enviado por colaborador"};
const RANK={hacker:0,cheat:1,pedido:2,colab:2,alerta:3};
// Cofre colaborativo (dono, 2026-12-07): arquivo enviado por quem tem o cargo fica 90 dias sem marca (o resto, 30).
const KEEP_COLAB_MS=90*86400000;
const MISS={sumiu:"O arquivo sumiu do PC",grande:"Maior que 16 MB",mudou:"O arquivo mudou no PC",erro:"O app não conseguiu ler o arquivo"};
const BLOB_API="https://blob.squarecloud.app/v1";
const BLOB_PREFIX="hidra-cofre";
const clip=(v,n)=>String(v??"").replace(/[\u0000-\u001f]/g," ").trim().slice(0,n);
const capBytes=()=>Math.max(50,Number(process.env.HIDRA_COFRE_MAX_MB)||700)*1e6;
const blobKey=()=>String(process.env.HIDRA_BLOB_KEY||"").trim();

let ready=false;
function ensure(){
  if(ready)return;
  // Tabela própria criada aqui (não é migração): o cofre pode chegar sem mexer na numeração das migrações.
  store.run(`CREATE TABLE IF NOT EXISTS hidra_samples(
    sha256 TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'wanted',
    reason TEXT NOT NULL DEFAULT 'pedido',
    requested_by TEXT NOT NULL DEFAULT '',
    requested_at INTEGER NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    stored_at INTEGER,
    stored_size INTEGER NOT NULL DEFAULT 0,
    sealed INTEGER NOT NULL DEFAULT 0,
    device_id INTEGER,
    discord_id TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL DEFAULT '',
    place TEXT NOT NULL DEFAULT '',
    blob_id TEXT NOT NULL DEFAULT '',
    misses TEXT NOT NULL DEFAULT '{}',
    last_error TEXT NOT NULL DEFAULT '')`);
  ready=true;
}
const dir=()=>path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hidra","cofre");
const diskFile=sha=>path.join(dir(),sha+".hac");
const get=sha=>{ensure();return store.row("SELECT * FROM hidra_samples WHERE sha256=?",String(sha||"").toLowerCase());};
function misses(row){try{const m=JSON.parse(row?.misses||"{}");return m&&typeof m==="object"&&!Array.isArray(m)?m:{};}catch{return {};}}
const marked=sha=>store.row("SELECT auto_ban FROM hidra_signatures WHERE kind='hash' AND value=? AND removed_at IS NULL",sha);
function usedBytes(){ensure();return Number(store.row("SELECT COALESCE(SUM(size),0) n FROM hidra_samples WHERE status='stored'").n);}
// Auditoria 2026-12-06: teto por conta para arquivos não marcados (HIDRA_COFRE_CONTA_MB, padrão 64) e o envio só
// vale até 1 h depois de o sinal pedir o arquivo a este PC.
const ASKED_VALID_MS=60*60000;
const accountCapBytes=()=>Math.max(20,Number(process.env.HIDRA_COFRE_CONTA_MB)||64)*1e6;
function accountUnmarkedBytes(discordId){
  ensure();
  return Number(store.row(`SELECT COALESCE(SUM(size),0) n FROM hidra_samples WHERE status='stored' AND discord_id=?
      AND sha256 NOT IN (SELECT value FROM hidra_signatures WHERE kind='hash' AND removed_at IS NULL)`,String(discordId||"")).n);
}

/**
 * Pede o arquivo. Motivo: hacker | cheat | pedido | alerta. Já guardado: nada muda. Já pedido: fica o motivo mais
 * forte. Devolve a linha do cofre.
 */
function want(sha,{reason="pedido",by="",now=Date.now()}={}){
  ensure();
  sha=String(sha||"").toLowerCase();
  if(!HEX64.test(sha))throw new hidra.HidraError(400,"invalid_sha","Impressão digital inválida.");
  const why=RANK[reason]!==undefined?reason:"pedido";
  const row=get(sha);
  if(!row){
    const f=store.row("SELECT first_name,size FROM hidra_files WHERE sha256=?",sha);
    store.run("INSERT INTO hidra_samples(sha256,status,reason,requested_by,requested_at,name,size) VALUES(?,?,?,?,?,?,?)",
      sha,"wanted",why,String(by||""),now,clip(f?.first_name,160),Number(f?.size)||0);
    if(by&&why!=="alerta")store.audit("hidra.cofre.pedido",null,String(by),sha.slice(0,16)+" "+REASONS[why]);
  }else if(RANK[why]<RANK[row.reason]){
    store.run("UPDATE hidra_samples SET reason=?,requested_by=CASE WHEN ?<>'' THEN ? ELSE requested_by END WHERE sha256=?",why,String(by||""),String(by||""),sha);
  }
  return get(sha);
}

/** Alertas médios/graves que apontam para um executável já visto neste PC (o detalhe é o caminho): pede o arquivo. */
function fromFindings(device,findings,{now=Date.now()}={}){
  if(!Array.isArray(findings)||!device?.id)return 0;
  let n=0;
  for(const f of findings.slice(0,50)){
    if(f?.severity!=="high"&&f?.severity!=="medium")continue;
    const p=clip(f?.detail,400);
    if(!p||hidra.trustedPath(p))continue;
    const s=store.row("SELECT x.sha256 FROM hidra_file_sightings x WHERE x.device_id=? AND x.path=? ORDER BY x.last_seen DESC LIMIT 1",device.id,p);
    // Programa com assinatura digital (de empresa) não entra sozinho; a staff ainda pode pedir no botão.
    // Auditoria 2026-12-06: vale a assinatura que este PC mandou no próprio achado, não o valor global do arquivo
    // (que um PC qualquer podia preencher para o cofre parar de pedir um cheat).
    const d=f?.data&&typeof f.data==="object"?f.data:{};
    // Só assinatura VÁLIDA conta (2ª rodada): o app manda o assinante também quando a assinatura é inválida
    // (certificado próprio, vencido ou arquivo adulterado), e esse arquivo continua sendo pedido.
    const signedHere=String(d.assinatura||d.signature||"").toLowerCase()==="valida";
    if(!s||signedHere)continue;
    want(s.sha256,{reason:"alerta",now});n++;
  }
  return n;
}

// ---- pedido no sinal ---------------------------------------------------------------------------------------------
const asked=new Map();
/** Impressões digitais que este PC deve mandar agora (vai no sinal como `amostras`). */
function asksFor(device,{now=Date.now()}={}){
  ensure();
  maybeSync(now);
  maybeBackfill(now);
  if(!device?.id)return [];
  const rows=store.all(`SELECT s.sha256,s.reason,s.size,s.misses,x.path FROM hidra_samples s
      JOIN hidra_file_sightings x ON x.sha256=s.sha256 AND x.device_id=?
      WHERE s.status='wanted' ORDER BY CASE s.reason WHEN 'hacker' THEN 0 WHEN 'cheat' THEN 1 WHEN 'pedido' THEN 2 ELSE 3 END,s.requested_at LIMIT 30`,device.id);
  if(!rows.length)return [];
  const full=usedBytes()>=capBytes();
  // Teto por conta (2ª rodada): arquivo não marcado que estouraria o limite desta conta nem é pedido. Antes o site
  // pedia de novo a cada 10 min e o app relia e mandava até 16 MB só para ouvir "não". Volta sozinho se a staff
  // marcar o arquivo ou se a limpeza liberar espaço na conta.
  const acct=accountUnmarkedBytes(device.discord_id),acap=accountCapBytes();
  const out=[];
  for(const r of rows){
    if(out.length>=ASK_PER_BEAT)break;
    if(misses(r)[device.id])continue;                       // este PC já disse que não tem/não dá
    if(Number(r.size)>MAX_BYTES)continue;                    // grande demais: nem pede
    if(hidra.trustedPath(r.path))continue;                   // Hidra/Otimizador nunca
    if(full&&!marked(r.sha256))continue;                     // cofre cheio: só o que está marcado como cheat
    if(!marked(r.sha256)&&acct+Number(r.size||0)>acap)continue; // estouraria o limite desta conta
    const k=device.id+"|"+r.sha256;
    if(now-(asked.get(k)||0)<ASK_GAP_MS)continue;
    asked.set(k,now);
    out.push(r.sha256);
  }
  if(asked.size>5000)asked.clear();
  return out;
}

/** POST /api/ac/amostra em JSON: o app avisa que não deu para mandar (sumiu, grande, mudou, erro). */
function miss(device,body,{now=Date.now()}={}){
  ensure();
  const sha=String(body?.sha256||"").toLowerCase();
  const why=MISS[body?.falta]?body.falta:"erro";
  const row=HEX64.test(sha)?get(sha):null;
  if(!row||row.status!=="wanted")return {noted:false};
  if(!store.row("SELECT 1 x FROM hidra_file_sightings WHERE sha256=? AND device_id=?",sha,device.id))return {noted:false};
  const m=misses(row);m[device.id]={why,at:now};
  store.run("UPDATE hidra_samples SET misses=? WHERE sha256=?",JSON.stringify(m),sha);
  return {noted:true};
}

/** POST /api/ac/amostra: o arquivo (gzip). Confere a impressão digital, cifra e guarda. */
function receive(device,{sha,name,gz},{now=Date.now()}={}){
  ensure();
  sha=String(sha||"").toLowerCase();
  if(!HEX64.test(sha))throw new hidra.HidraError(400,"invalid_sha","Mande a impressão digital em X-AC-Sha256.");
  const row=get(sha);
  if(row?.status==="stored")return {stored:true,already:true};
  if(!row)throw new hidra.HidraError(409,"not_wanted","O site não pediu esse arquivo.");
  const seen=store.row("SELECT path,name FROM hidra_file_sightings WHERE sha256=? AND device_id=?",sha,device.id);
  if(!seen)throw new hidra.HidraError(409,"not_wanted","O site não pediu esse arquivo para este PC.");
  // Auditoria 2026-12-06: só entra o que o sinal pediu a ESTE PC há pouco (antes, qualquer PC mandava direto).
  const askedAt=asked.get(device.id+"|"+sha)||0;
  if(!askedAt||now-askedAt>ASKED_VALID_MS)throw new hidra.HidraError(409,"not_wanted","O site não pediu esse arquivo para este PC.");
  let plain;
  try{plain=zlib.gunzipSync(gz,{maxOutputLength:MAX_BYTES});}
  catch(error){
    if(error?.code==="ERR_BUFFER_TOO_LARGE"||/maxOutputLength|too large/i.test(String(error?.message)))throw new hidra.HidraError(413,"too_large","Arquivo maior que 25 MB.");
    throw new hidra.HidraError(400,"invalid_sample","Arquivo comprimido inválido.");
  }
  const got=crypto.createHash("sha256").update(plain).digest("hex");
  if(got!==sha)throw new hidra.HidraError(400,"sample_mismatch","O arquivo que chegou não bate com a impressão digital.");
  // v1.19: data de compilacao lida do proprio arquivo (bytes conferidos acima). So esta fonte vira familia.
  stamp(sha,plain,device.id,now);
  if(usedBytes()+plain.length>capBytes()&&!marked(sha)){
    store.run("UPDATE hidra_samples SET last_error=? WHERE sha256=?","Cofre cheio: só entram arquivos marcados como cheat.",sha);
    return {stored:false,full:true};
  }
  // Teto por conta para arquivo NÃO marcado (um PC só não lota o cofre com lixo e trava a coleta dos outros).
  if(!marked(sha)&&accountUnmarkedBytes(device.discord_id)+plain.length>accountCapBytes()){
    // Grava o tamanho real (o pedido pode ter nascido com 0): o próximo sinal já não pede este arquivo a esta conta.
    // Seguro: o total do cofre só soma o que está guardado (status 'stored').
    store.run("UPDATE hidra_samples SET last_error=?,size=? WHERE sha256=?","Limite do cofre por conta: só entram arquivos marcados como cheat.",plain.length,sha);
    return {stored:false,full:true};
  }
  const sealed=C.seal(plain);
  fs.mkdirSync(dir(),{recursive:true});
  const tmp=diskFile(sha)+".tmp";
  fs.writeFileSync(tmp,sealed);fs.renameSync(tmp,diskFile(sha));
  let fileName=clip(name,160);
  try{fileName=clip(decodeURIComponent(fileName),160);}catch{/* fica como veio */}
  store.run(`UPDATE hidra_samples SET status='stored',stored_at=?,size=?,stored_size=?,sealed=?,device_id=?,discord_id=?,path=?,
      name=?,place='disco',blob_id='',last_error='' WHERE sha256=?`,
    now,plain.length,sealed.length,C.enabled()?1:0,device.id,String(device.discord_id||""),clip(seen.path,400),fileName||clip(seen.name,160)||row.name,sha);
  store.audit("hidra.cofre.guardado",null,"hidra-app",String(device.discord_id||"")+": "+sha.slice(0,16)+" "+(fileName||seen.name||"").slice(0,80));
  // Sobe para o Blob em segundo plano (o app não espera a Square).
  if(blobKey())Promise.resolve().then(()=>pushToBlob(sha)).catch(()=>{});
  return {stored:true};
}

/**
 * Cofre colaborativo (dono, 2026-12-07): arquivo enviado direto por quem tem o cargo (site ou API), sem PC pareado.
 * Mesma guarda do resto (cifrado, Blob quando houver chave). Já guardado: só devolve. Cofre cheio: só o que está
 * marcado. Quem enviou fica em discord_id; o caminho fica vazio (não veio de PC nenhum).
 */
function storeDirect(plain,{name="",by="",now=Date.now()}={}){
  ensure();
  if(!Buffer.isBuffer(plain)||!plain.length)throw new hidra.HidraError(400,"empty","Arquivo vazio.");
  if(plain.length>MAX_BYTES)throw new hidra.HidraError(413,"too_large","Arquivo maior que 25 MB.");
  const sha=crypto.createHash("sha256").update(plain).digest("hex");
  const row=get(sha);
  if(row?.status==="stored")return {sha256:sha,stored:true,already:true};
  if(usedBytes()+plain.length>capBytes()&&!marked(sha))return {sha256:sha,stored:false,full:true};
  const sealed=C.seal(plain);
  fs.mkdirSync(dir(),{recursive:true});
  const tmp=diskFile(sha)+".tmp";
  fs.writeFileSync(tmp,sealed);fs.renameSync(tmp,diskFile(sha));
  const fileName=clip(name,160)||"arquivo";
  if(!row)store.run("INSERT INTO hidra_samples(sha256,status,reason,requested_by,requested_at,name,size) VALUES(?,?,?,?,?,?,?)",
    sha,"wanted","colab",String(by||""),now,fileName,plain.length);
  store.run(`UPDATE hidra_samples SET status='stored',stored_at=?,size=?,stored_size=?,sealed=?,device_id=NULL,discord_id=?,path='',
      name=?,place='disco',blob_id='',last_error='' WHERE sha256=?`,now,plain.length,sealed.length,C.enabled()?1:0,String(by||""),fileName,sha);
  store.audit("hidra.cofre.colab",null,String(by||""),sha.slice(0,16)+" "+fileName.slice(0,80));
  if(blobKey())Promise.resolve().then(()=>pushToBlob(sha)).catch(()=>{});
  return {sha256:sha,stored:true};
}

// ---- Blob storage da Square ----------------------------------------------------------------------------------------
let fetcher=(...a)=>fetch(...a);
/** Testes: troca o fetch (Blob de mentira). */
function setFetch(fn){fetcher=fn||((...a)=>fetch(...a));}
async function blobCall(method,route,{body,headers={},query}={}){
  const url=BLOB_API+route+(query?"?"+new URLSearchParams(query).toString():"");
  const res=await fetcher(url,{method,headers:{Authorization:blobKey(),...headers},body,signal:AbortSignal.timeout(60000)});
  let data=null;try{data=await res.json();}catch{data=null;}
  if(!res.ok||data?.status==="error"){
    const code=String(data?.code||data?.error||res.status);
    const e=new Error("Blob "+code);e.code=code;throw e;
  }
  return data?.response||{};
}
let pushing=false;
/** Sobe um arquivo guardado no disco para o Blob (privado) e apaga a cópia do disco. */
async function pushToBlob(sha){
  if(!blobKey()||pushing)return false;
  const row=get(sha);
  if(!row||row.status!=="stored"||row.place!=="disco")return false;
  pushing=true;
  try{
    const buf=fs.readFileSync(diskFile(sha));
    const form=new FormData();
    form.append("file",new Blob([buf]),sha+".hac");
    const r=await blobCall("POST","/objects",{body:form,query:{name:sha,prefix:BLOB_PREFIX,private:"true",security_hash:"true",
      checksum_sha256:crypto.createHash("sha256").update(buf).digest("hex")}});
    if(!r.id)throw new Error("Blob sem id");
    store.run("UPDATE hidra_samples SET place='blob',blob_id=?,last_error='' WHERE sha256=?",String(r.id),sha);
    try{fs.unlinkSync(diskFile(sha));}catch{/* já saiu */}
    return true;
  }catch(error){
    store.run("UPDATE hidra_samples SET last_error=? WHERE sha256=?",clip("Blob: "+(error.code||error.message),200),sha);
    console.error("[HIDRA] cofre → Blob:",error.code||error.message);
    return false;
  }finally{pushing=false;}
}
let lastSync=0;
/** Com a chave do Blob, o que ficou no disco sobe aos poucos (um a cada 30 s, puxado pelos sinais dos apps). */
function maybeSync(now=Date.now()){
  if(!blobKey()||pushing||now-lastSync<30000)return;
  lastSync=now;
  const r=store.row("SELECT sha256 FROM hidra_samples WHERE status='stored' AND place='disco' ORDER BY stored_at LIMIT 1");
  if(r)Promise.resolve().then(()=>pushToBlob(r.sha256)).catch(()=>{});
}
// ---- data de compilacao (protocolo v1.19) ---------------------------------------------------------------------------
function stamp(sha,plain,deviceId,now){
  try{require("./hidra-assinaturas").recordStamp(sha,"cofre",pe.peStamp(plain),{deviceId,now});}
  catch(error){console.error("[HIDRA] cofre data:",error.message);}
}
const BACKFILL_GAP_MS=10*60000;
const BACKFILL_PER_RUN=5;
let lastBackfill=0,backfilling=false;
const backfillFailed=new Set(); // amostra que nao deu para ler (Blob fora, chave trocada): nao trava as outras
/**
 * Amostras ja guardadas (de antes da v1.19) com hash marcado como cheat e ainda sem data 'cofre': le o arquivo
 * (readSample decifra e busca no Blob) e grava a data. Ate 5 por vez.
 */
async function backfill({now=Date.now(),limit=BACKFILL_PER_RUN}={}){
  ensure();
  const rows=store.all(`SELECT s.sha256,s.device_id FROM hidra_samples s WHERE s.status='stored'
      AND EXISTS(SELECT 1 FROM hidra_signatures g WHERE g.kind='hash' AND g.value=s.sha256 AND g.removed_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM hidra_pe_stamps p WHERE p.sha256=s.sha256 AND p.source='cofre')
    ORDER BY s.stored_at LIMIT 200`).filter(r=>!backfillFailed.has(r.sha256)).slice(0,limit);
  let done=0;
  for(const r of rows){
    try{const {data}=await readSample(r.sha256);stamp(r.sha256,data,r.device_id,now);done++;}
    catch(error){backfillFailed.add(r.sha256);console.error("[HIDRA] cofre data (antigo):",error.code||error.message);}
  }
  if(backfillFailed.size>5000)backfillFailed.clear();
  return done;
}
/** No mesmo laco do maybeSync (puxado pelos sinais dos apps): no maximo a cada 10 min. */
function maybeBackfill(now=Date.now()){
  if(backfilling||now-lastBackfill<BACKFILL_GAP_MS)return;
  lastBackfill=now;backfilling=true;
  Promise.resolve().then(()=>backfill({now})).catch(error=>console.error("[HIDRA] cofre data:",error.message)).finally(()=>{backfilling=false;});
}

/** O arquivo original (decifrado). */
async function readSample(sha){
  const row=get(sha);
  if(!row||row.status!=="stored")throw new hidra.HidraError(404,"not_found","Arquivo não está no cofre.");
  let buf;
  if(row.place==="blob"){
    if(!blobKey())throw new hidra.HidraError(503,"blob_off","O arquivo está no Blob storage e a variável HIDRA_BLOB_KEY sumiu do site.");
    const link=await blobCall("GET","/objects/download",{query:{object:row.blob_id,expires:"60",redirect:"false"}});
    const res=await fetcher(link.url,{signal:AbortSignal.timeout(60000)});
    if(!res.ok)throw new hidra.HidraError(502,"blob_read","O Blob storage não entregou o arquivo (código "+res.status+").");
    buf=Buffer.from(await res.arrayBuffer());
  }else{
    try{buf=fs.readFileSync(diskFile(sha));}catch{throw new hidra.HidraError(404,"not_found","O arquivo sumiu do disco do site.");}
  }
  const plain=C.open(buf);
  if(crypto.createHash("sha256").update(plain).digest("hex")!==row.sha256)throw new hidra.HidraError(500,"corrupt","O arquivo do cofre não bate com a impressão digital.");
  return {row,data:plain};
}
async function dropStored(row){
  if(row.place==="blob"&&row.blob_id&&blobKey()){
    try{await blobCall("DELETE","/objects",{body:JSON.stringify({object:row.blob_id}),headers:{"Content-Type":"application/json"}});}
    catch(error){if(error.code!=="OBJECT_NOT_FOUND")throw error;}
  }
  try{fs.unlinkSync(diskFile(row.sha256));}catch{/* não estava no disco */}
}
/** Apaga do cofre (só o dono). */
async function remove(adminId,sha){
  const row=get(sha);
  if(!row)throw new hidra.HidraError(404,"not_found","Arquivo não está no cofre.");
  await dropStored(row);
  store.run("DELETE FROM hidra_samples WHERE sha256=?",row.sha256);
  store.audit("hidra.cofre.apagado",null,String(adminId),row.sha256.slice(0,16)+" "+String(row.name||"").slice(0,80));
}
/** Limpeza diária: arquivo não marcado como cheat (e de conta sem ban ativo) sai em 30 dias; pedido sem resposta também. */
function purge(now=Date.now()){
  ensure();
  const old=store.all(`SELECT * FROM hidra_samples s WHERE COALESCE(s.stored_at,s.requested_at)<CASE WHEN s.reason='colab' THEN ? ELSE ? END
      AND NOT EXISTS(SELECT 1 FROM hidra_signatures g WHERE g.kind='hash' AND g.value=s.sha256 AND g.removed_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM hidra_bans b WHERE b.discord_id=s.discord_id AND b.kind='account' AND b.lifted_at IS NULL)`,now-KEEP_COLAB_MS,now-KEEP_UNMARKED_MS);
  for(const r of old){
    Promise.resolve().then(()=>dropStored(r)).catch(error=>console.error("[HIDRA] cofre limpeza:",error.code||error.message));
    store.run("DELETE FROM hidra_samples WHERE sha256=?",r.sha256);
  }
  return old.length;
}

// ---- tela ----------------------------------------------------------------------------------------------------------
function list(limit=300){
  ensure();
  return store.all(`SELECT s.*,
      (SELECT COUNT(DISTINCT discord_id) FROM hidra_file_sightings x WHERE x.sha256=s.sha256) accounts,
      (SELECT id FROM hidra_signatures g WHERE g.kind='hash' AND g.value=s.sha256 AND g.removed_at IS NULL) signature_id,
      (SELECT auto_ban FROM hidra_signatures g WHERE g.kind='hash' AND g.value=s.sha256 AND g.removed_at IS NULL) auto_ban,
      (SELECT label FROM hidra_signatures g WHERE g.kind='hash' AND g.value=s.sha256 AND g.removed_at IS NULL) signature_label,
      -- Assinante do avistamento do PC da amostra; sem ele, o mais recente. Em duas subconsultas (e não ORDER BY com
      -- s.device_id): o SQLite do Node 22 não aceita a coluna de fora no ORDER BY da subconsulta.
      COALESCE((SELECT x.signer FROM hidra_file_sightings x WHERE x.sha256=s.sha256 AND x.device_id=s.device_id LIMIT 1),
        (SELECT x.signer FROM hidra_file_sightings x WHERE x.sha256=s.sha256 ORDER BY x.last_seen DESC LIMIT 1)) signer,
      COALESCE(NULLIF(s.discord_id,''),(SELECT x.discord_id FROM hidra_file_sightings x WHERE x.sha256=s.sha256 ORDER BY x.last_seen DESC LIMIT 1)) holder,
      -- v1.19: data de compilacao lida do arquivo e quantos PCs tem arquivo com a mesma data (familia).
      pc.ts pe_ts,pc.machine pe_maq,pc.repro pe_repro,pc.managed pe_managed,
      (SELECT COUNT(DISTINCT x.device_id) FROM hidra_pe_stamps q JOIN hidra_file_sightings x ON x.sha256=q.sha256
        WHERE q.ts=pc.ts AND pc.ts>0 AND q.repro=0 AND q.managed=0) family_pcs
    FROM hidra_samples s LEFT JOIN hidra_pe_stamps pc ON pc.sha256=s.sha256 AND pc.source='cofre' ORDER BY (s.status='stored') DESC,COALESCE(s.stored_at,s.requested_at) DESC LIMIT ?`,limit);
}
function stats(){
  ensure();
  const r=store.row("SELECT SUM(status='stored') stored,SUM(status='wanted') wanted,COALESCE(SUM(CASE WHEN status='stored' THEN size END),0) bytes,SUM(status='stored' AND place='disco') disk FROM hidra_samples");
  return {stored:Number(r.stored||0),wanted:Number(r.wanted||0),bytes:Number(r.bytes||0),onDisk:Number(r.disk||0),cap:capBytes(),
    blob:Boolean(blobKey()),sealed:C.enabled()};
}
/** Situação curta de um arquivo (lista de arquivos do jogador, assinaturas). */
function statusOf(sha){
  try{ensure();return store.row("SELECT status,place FROM hidra_samples WHERE sha256=?",String(sha||"").toLowerCase())||null;}catch{return null;}
}
const missText=why=>MISS[why]||MISS.erro;

// ---- .zip com senha (ZipCrypto, o que o Windows e o 7-Zip abrem) ---------------------------------------------------
const CRC_TABLE=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
const crcStep=(c,b)=>(CRC_TABLE[(c^b)&0xff]^(c>>>8))>>>0;
function crc32(buf){let c=0xffffffff;for(let i=0;i<buf.length;i++)c=crcStep(c,buf[i]);return (c^0xffffffff)>>>0;}
function zipCipher(password){
  let k0=0x12345678,k1=0x23456789,k2=0x34567890;
  const update=b=>{k0=crcStep(k0,b);k1=(k1+(k0&0xff))>>>0;k1=(Math.imul(k1,134775813)+1)>>>0;k2=crcStep(k2,k1>>>24);};
  const key=()=>{const t=(k2|2)&0xffff;return (Math.imul(t,t^1)>>>8)&0xff;};
  for(const b of Buffer.from(password,"utf8"))update(b);
  return {
    encrypt(buf){const out=Buffer.alloc(buf.length);for(let i=0;i<buf.length;i++){const p=buf[i];out[i]=p^key();update(p);}return out;},
    decrypt(buf){const out=Buffer.alloc(buf.length);for(let i=0;i<buf.length;i++){const p=buf[i]^key();out[i]=p;update(p);}return out;}
  };
}
function dosTime(d){
  return {time:((d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1))&0xffff,
    date:(((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate())&0xffff};
}
/** Um arquivo dentro de um .zip com senha (padrão "infected"). */
function zip(fileName,data,password="infected",at=new Date()){
  const name=Buffer.from(fileName,"utf8");
  const crc=crc32(data);
  const deflated=zlib.deflateRawSync(data,{level:9});
  const head=crypto.randomBytes(12);head[11]=(crc>>>24)&0xff;
  const cipher=zipCipher(password);
  const body=Buffer.concat([cipher.encrypt(head),cipher.encrypt(deflated)]);
  const {time,date}=dosTime(at);
  const flags=0x0001|0x0800; // criptografado + nome em UTF-8
  const local=Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(flags,6);local.writeUInt16LE(8,8);
  local.writeUInt16LE(time,10);local.writeUInt16LE(date,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(body.length,18);
  local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);local.writeUInt16LE(0,28);
  const central=Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(flags,8);
  central.writeUInt16LE(8,10);central.writeUInt16LE(time,12);central.writeUInt16LE(date,14);central.writeUInt32LE(crc,16);
  central.writeUInt32LE(body.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);
  // 30..45: extra, comentário, disco, atributos e posição do cabeçalho local = 0
  const cdOffset=local.length+name.length+body.length,cdSize=central.length+name.length;
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(cdSize,12);end.writeUInt32LE(cdOffset,16);
  return Buffer.concat([local,name,body,central,name,end]);
}
/** Nome seguro do arquivo dentro do .zip: "menu.exe" vira "menu.exe.amostra" (não roda com dois cliques). */
function sampleName(row){
  const base=String(row?.name||"").replace(/[^\w .()-]/g,"_").replace(/^\.+/,"").slice(0,100)||row.sha256.slice(0,16);
  return base+".amostra";
}

module.exports={want,fromFindings,asksFor,miss,receive,storeDirect,readSample,remove,purge,list,stats,statusOf,missText,zip,zipCipher,crc32,sampleName,
  pushToBlob,maybeSync,backfill,maybeBackfill,setFetch,ensure,MAX_BYTES,MAX_GZ,REASONS,MISS,ASK_GAP_MS};

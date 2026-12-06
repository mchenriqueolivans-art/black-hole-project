"use strict";
/*
 * Hidra AC — atualização automática do app (Fase 3, dono 2026-12-05; protocolo v1.18, app 1.16.0).
 *
 * O instalador publicado (data/hidra/HidraAC.json + pedaços) é a versão oficial. Quando o PC roda uma versão mais
 * velha, o sinal leva {version, sha256, size}; o app baixa o .exe por GET /api/ac/atualizacao (com o token do PC),
 * confere tamanho, impressão digital e versão, fecha do jeito normal ("sair") e a versão nova se instala sozinha
 * em %ProgramFiles%\HidraAC.
 *
 * Nunca oferece no meio do jogo: só com o jogo fechado, sem análise da staff, sem comando pendente e fora da janela
 * da partida (senha da sala entregue e o jogo ainda não visto). HIDRA_AUTO_UPDATE=off desliga.
 * Só apps 1.16.0+ entendem o campo (os mais velhos ignoram); a 1ª ida para a 1.16.0 é pelo instalador do site.
 */
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const store=require("./store");

const MIN_UPDATER="1.16.0";              // primeira versão do app que sabe se atualizar
const DOWNLOAD_GAP_MS=10*60*1000;         // cada PC baixa no máximo 1 vez a cada 10 min
const MATCH_KEEP_MS=6*3600000;            // igual à anotação da partida (src/hidra-portao.js)
const lastDownload=new Map();

/*
 * Assinatura do instalador (auditoria 2026-12-06). O dono assina OFFLINE, com a chave privada que só ele tem, o texto
 * "hidra-update|v1|{version}|{sha256}|{size}" (ECDSA P-256 / SHA-256, formato IEEE P1363, base64) e grava em "sig"
 * no HidraAC.json. O site NUNCA assina: só confere com a chave pública abaixo. Sem "sig" válido o site não oferece
 * a atualização nem serve o instalador (quem mexer nos arquivos do site não consegue empurrar um .exe falso).
 */
const UPDATE_PUBLIC_KEY="MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE2y4Gm15lPqzmC6YuYglF6VZ/8uTxCrkYWxU/+lNimlReoCCuhR+U5PbAuQ6uyN2CVLpCG/fzdreO8Zh4ARvhbg==";
let testPublicKey=null;   // só os testes trocam (setTestPublicKey); produção usa sempre a chave embutida
let verified={key:"",ok:false};
const signedText=({version,sha256,size})=>`hidra-update|v1|${version}|${sha256}|${size}`;
/*
 * Versão em 3 partes, igual à ferramenta de assinatura (tools/assinar-atualizacao.js, normalizeVersion) e ao app
 * (UpdateRules.Clean, v.ToString(3)): aceita 2 a 4 partes numéricas, tira espaços, a 4ª some e a 3ª falta vira 0
 * ("1.17.0.0" e "1.17" assinam "1.17.0"). Fora disso: "" (o índice não vale).
 */
function normalizeVersion(v){
  const parts=String(v??"").trim().split(".");
  if(parts.length<2||parts.length>4||!parts.every(p=>/^\d+$/.test(p)))return "";
  const n=parts.map(p=>parseInt(p,10));
  if(n.some(x=>!Number.isSafeInteger(x)||x>2147483647))return "";
  return `${n[0]}.${n[1]}.${parts.length>=3?n[2]:0}`;
}
/** Confere a assinatura do índice. true só com "sig" válido para exatamente esta versão, impressão digital e tamanho. */
function signatureOk(m,{publicKey=null}={}){
  const sig=String(m?.sig||"");
  if(!/^[A-Za-z0-9+/]{86}(==)?$/.test(sig)||Buffer.from(sig,"base64").length!==64)return false;
  const text=signedText(m);
  const der=publicKey||testPublicKey||UPDATE_PUBLIC_KEY;
  const cacheKey=der+"|"+text+"|"+sig;
  if(verified.key===cacheKey)return verified.ok;
  let ok=false;
  try{
    const key=crypto.createPublicKey({key:Buffer.from(der,"base64"),format:"der",type:"spki"});
    ok=crypto.verify("sha256",Buffer.from(text,"utf8"),{key,dsaEncoding:"ieee-p1363"},Buffer.from(sig,"base64"));
  }catch{ok=false;}
  verified={key:cacheKey,ok};
  return ok;
}
/** Testes: chave pública (SPKI DER em base64) de um par gerado no próprio teste. null volta para a chave oficial. */
function setTestPublicKey(der){testPublicKey=der||null;verified={key:"",ok:false};}
let warnedAt=0,warnedFor="";
function warnUnsigned(why){
  const now=Date.now();
  if(warnedFor===why&&now-warnedAt<3600000)return;
  warnedAt=now;warnedFor=why;
  console.warn("[HIDRA] ALERTA instalador: "+why+" — atualização e download do Hidra AC suspensos até o dono assinar o HidraAC.json.");
}

const dir=()=>path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hidra");
const enabled=()=>String(process.env.HIDRA_AUTO_UPDATE||"").trim().toLowerCase()!=="off";

/*
 * Instalador publicado pela organização em data/hidra/ (fora do repositório). Duas formas:
 *  - HidraAC.exe inteiro; ou
 *  - HidraAC.json + pedaços (a Square Cloud aceita até 10 MB por arquivo):
 *    {"version":"1.0.0","size":71883980,"sha256":"<hex>","parts":["HidraAC.exe.001",...]}
 * O índice só vale se todos os pedaços existem e a soma dos tamanhos bate com "size".
 * Auditoria 2026-12-06: e só com "sig" válido (ver signatureOk). O .exe inteiro sem índice não é mais servido.
 */
function installer(base=dir(),{publicKey=null}={}){
  try{
    const index=path.join(base,"HidraAC.json");
    if(fs.existsSync(index)){
      const m=JSON.parse(fs.readFileSync(index,"utf8"));
      const parts=Array.isArray(m.parts)?m.parts:[];
      if(!parts.length||parts.length>64||!parts.every(n=>/^HidraAC\.exe\.\d{3}$/.test(String(n))))return null;
      const files=parts.map(n=>path.join(base,n));
      if(!files.every(f=>fs.existsSync(f)))return null;
      const size=files.reduce((t,f)=>t+fs.statSync(f).size,0);
      if(size!==Number(m.size))return null;
      // A versão conferida (e oferecida) é a normalizada, a mesma que a ferramenta assina.
      const version=normalizeVersion(m.version),sha256=/^[a-f0-9]{64}$/.test(String(m.sha256))?String(m.sha256):"";
      const sig=String(m.sig||"");
      if(!version||!sha256||!signatureOk({version,sha256,size,sig},{publicKey})){
        warnUnsigned(sig?"assinatura do HidraAC.json não confere":"HidraAC.json sem assinatura (campo sig)");
        return null;
      }
      return {files,size,version,sha256,sig};
    }
    if(fs.existsSync(path.join(base,"HidraAC.exe")))warnUnsigned("HidraAC.exe sem índice assinado");
  }catch(error){console.error("[HIDRA] instalador:",error.message);}
  return null;
}

/** a > b (versões "1.15.0"). */
function newer(a,b){
  const x=String(a||"").split(".").map(n=>parseInt(n,10)||0),y=String(b||"").split(".").map(n=>parseInt(n,10)||0);
  for(let i=0;i<Math.max(x.length,y.length);i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)>(y[i]||0);}
  return false;
}
const atLeast=(v,min)=>!newer(min,v);

/** Senha da sala entregue para esta conta e o jogo ainda não apareceu: não é hora de fechar o Hidra. */
function inMatchWindow(discordId,now){
  for(const r of store.all("SELECT value FROM hidra_settings WHERE key LIKE ?","partida:%:"+String(discordId))){
    let v=null;try{v=JSON.parse(r.value);}catch{v=null;}
    if(v&&!v.seen&&now-Number(v.at||0)<MATCH_KEEP_MS)return true;
  }
  return false;
}

/**
 * O que vai no sinal (ou null). `appVersion` é a versão que o app acabou de mandar; `game` o jogo aberto agora;
 * `busy` = análise da staff ou comando pendente.
 */
function offer(device,{appVersion="",game=null,busy=false,now=Date.now(),inst=null}={}){
  if(!enabled()||!device)return null;
  const v=String(appVersion||device.app_version||"");
  if(!atLeast(v,MIN_UPDATER))return null;
  if(game||busy)return null;
  const i=inst||installer();
  if(!i||!i.version||!i.sha256||!newer(i.version,v))return null;
  // A assinatura é conferida de novo aqui (vale também para `inst` vindo de fora): sem ela, nada é oferecido.
  if(!signatureOk(i))return null;
  if(inMatchWindow(device.discord_id,now))return null;
  return {version:i.version,sha256:i.sha256,size:i.size,sig:i.sig};
}

/** GET /api/ac/atualizacao: o .exe oficial inteiro para este PC. 1 vez a cada 10 min por PC. */
function startDownload(device,{now=Date.now(),inst=null}={}){
  const hidra=require("./hidra-ac");
  if(!enabled())throw new hidra.HidraError(404,"no_update","Atualização automática desligada.");
  const i=inst||installer();
  if(!i||!i.version||!i.sha256||!signatureOk(i))throw new hidra.HidraError(404,"no_update","Nenhuma versão publicada.");
  const last=lastDownload.get(device.id)||0;
  if(now-last<DOWNLOAD_GAP_MS)throw new hidra.HidraError(429,"rate_limited","Espere alguns minutos para baixar de novo.");
  lastDownload.set(device.id,now);
  if(lastDownload.size>5000)lastDownload.clear();
  try{store.audit("hidra.update.download",String(device.discord_id),"sistema",i.version);}catch{/* auditoria não derruba o download */}
  return i;
}
function resetLimits(){lastDownload.clear();}
/** Baixou a versão nova há pouco: o "sair" que vem logo depois é o app fechando para se atualizar. */
function downloadedRecently(deviceId,now=Date.now()){const last=lastDownload.get(deviceId)||0;return last>0&&now-last<DOWNLOAD_GAP_MS;}

module.exports={installer,offer,startDownload,newer,inMatchWindow,resetLimits,downloadedRecently,signatureOk,signedText,normalizeVersion,setTestPublicKey,UPDATE_PUBLIC_KEY,MIN_UPDATER,DOWNLOAD_GAP_MS};

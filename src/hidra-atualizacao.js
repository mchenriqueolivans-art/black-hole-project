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
const store=require("./store");

const MIN_UPDATER="1.16.0";              // primeira versão do app que sabe se atualizar
const DOWNLOAD_GAP_MS=10*60*1000;         // cada PC baixa no máximo 1 vez a cada 10 min
const MATCH_KEEP_MS=6*3600000;            // igual à anotação da partida (src/hidra-portao.js)
const lastDownload=new Map();

const dir=()=>path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hidra");
const enabled=()=>String(process.env.HIDRA_AUTO_UPDATE||"").trim().toLowerCase()!=="off";

/*
 * Instalador publicado pela organização em data/hidra/ (fora do repositório). Duas formas:
 *  - HidraAC.exe inteiro; ou
 *  - HidraAC.json + pedaços (a Square Cloud aceita até 10 MB por arquivo):
 *    {"version":"1.0.0","size":71883980,"sha256":"<hex>","parts":["HidraAC.exe.001",...]}
 * O índice só vale se todos os pedaços existem e a soma dos tamanhos bate com "size".
 */
function installer(base=dir()){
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
      return {files,size,version:String(m.version||"").slice(0,20),sha256:/^[a-f0-9]{64}$/.test(String(m.sha256))?String(m.sha256):""};
    }
    const whole=path.join(base,"HidraAC.exe");
    if(fs.existsSync(whole))return {files:[whole],size:fs.statSync(whole).size,version:"",sha256:""};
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
  if(inMatchWindow(device.discord_id,now))return null;
  return {version:i.version,sha256:i.sha256,size:i.size};
}

/** GET /api/ac/atualizacao: o .exe oficial inteiro para este PC. 1 vez a cada 10 min por PC. */
function startDownload(device,{now=Date.now(),inst=null}={}){
  const hidra=require("./hidra-ac");
  if(!enabled())throw new hidra.HidraError(404,"no_update","Atualização automática desligada.");
  const i=inst||installer();
  if(!i||!i.version||!i.sha256)throw new hidra.HidraError(404,"no_update","Nenhuma versão publicada.");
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

module.exports={installer,offer,startDownload,newer,inMatchWindow,resetLimits,downloadedRecently,MIN_UPDATER,DOWNLOAD_GAP_MS};

"use strict";
/*
 * Capas de campeonato coladas como link de anexo do Discord (12 Dez 2026). Esses links expiram em cerca de 24h
 * (parametros ex/is/hm), e a capa sumia do site e do Discord "do nada". Aqui o site renova o link pela API do
 * Discord (attachments/refresh-urls, com o token do bot), baixa a imagem, confere que e PNG/JPEG/WebP de verdade,
 * guarda em data/uploads/torneios e troca o banner do campeonato pelo endereco proprio (que nunca expira).
 * Roda no inicio e a cada 3 minutos. Falhou? Tenta de novo na proxima volta; o banner antigo fica como estava.
 */
const fs=require("fs");
const path=require("path");
const crypto=require("crypto");
const {config}=require("./config");
const store=require("./store");
const {imageInfo,serveImageFile}=require("./guild-uploads");

const PREFIX="/uploads/torneios/";
const MAX_BYTES=8*1024*1024;
const LOCAL=/^\/uploads\/torneios\/[1-9]\d{0,14}-[a-f0-9]{32}\.(png|jpg|webp)$/;
const DISCORD_ATTACHMENT=/^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\/\d{5,22}\/\d{5,22}\/[^?#\s]{1,200}/i;
const TYPES={"image/png":"image/png","image/jpeg":"image/jpeg","image/jpg":"image/jpeg","image/webp":"image/webp"};

function directoryFor(options={}){
  return path.resolve(options.directory||path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"uploads","torneios"));
}
const isDiscordAttachment=url=>typeof url==="string"&&DISCORD_ATTACHMENT.test(url.trim());
const base=()=>String(config.publicBaseUrl||"").replace(/\/+$/,"");

/** Link novo (valido por ~24h) para um anexo do Discord. */
async function refreshUrl(url,{fetcher=fetch,token=config.botToken}={}){
  if(!token)throw new Error("sem token do bot");
  const response=await fetcher("https://discord.com/api/v10/attachments/refresh-urls",{method:"POST",
    headers:{Authorization:"Bot "+token,"Content-Type":"application/json"},body:JSON.stringify({attachment_urls:[url]}),
    signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error("Discord HTTP "+response.status);
  const data=await response.json();
  const fresh=String(data?.refreshed_urls?.[0]?.refreshed||"");
  if(!isDiscordAttachment(fresh))throw new Error("Discord devolveu um link estranho");
  return fresh;
}

// Le o corpo contando os bytes: passou do limite, para na hora (o cabe\u00e7alho de tamanho pode mentir).
async function readCapped(response){
  if(!response.body||typeof response.body.getReader!=="function"){
    const buf=Buffer.from(await response.arrayBuffer());
    if(buf.length>MAX_BYTES)throw new Error("capa grande demais");
    return buf;
  }
  const reader=response.body.getReader(),parts=[];let total=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    total+=value.length;
    if(total>MAX_BYTES){try{await reader.cancel();}catch{}throw new Error("capa grande demais");}
    parts.push(Buffer.from(value));
  }
  return Buffer.concat(parts,total);
}
async function download(url,{fetcher=fetch}={}){
  const response=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error("imagem HTTP "+response.status);
  const type=TYPES[String(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase()];
  if(!type)throw new Error("a capa nao e PNG, JPEG ou WebP");
  const declared=Number(response.headers.get("content-length")||0);
  if(declared>MAX_BYTES)throw new Error("capa grande demais");
  const data=await readCapped(response);
  const info=imageInfo(data,type,MAX_BYTES);
  return {data,extension:info.extension};
}

/** Guarda a capa de um campeonato e troca o banner pelo endereco proprio. Devolve o novo endereco ou null. */
async function cacheTournamentBanner(tournament,options={}){
  const url=String(tournament?.banner_url||"").trim();
  if(!isDiscordAttachment(url)||!base())return null;
  const id=Number(tournament.id);
  if(!Number.isSafeInteger(id)||id<1)return null;
  const fresh=await refreshUrl(url,options);
  const {data,extension}=await download(fresh,options);
  const dir=directoryFor(options);
  fs.mkdirSync(dir,{recursive:true});
  const name=`${id}-${crypto.createHash("sha256").update(data).digest("hex").slice(0,32)}.${extension}`;
  const file=path.join(dir,name);
  if(!fs.existsSync(file))fs.writeFileSync(file,data,{mode:0o600});
  const local=base()+PREFIX+name;
  // So troca se ninguem mudou o banner enquanto baixava.
  store.run("UPDATE tournaments SET banner_url=? WHERE id=? AND banner_url=?",local,id,tournament.banner_url);
  return local;
}

let running=false;
async function cacheAll(options={}){
  if(running)return {done:0,failed:0};
  running=true;
  let done=0,failed=0;
  try{
    const rows=store.all("SELECT id,banner_url FROM tournaments WHERE banner_url LIKE '%discord%/attachments/%' LIMIT 50");
    for(const row of rows){
      try{if(await cacheTournamentBanner(row,options))done++;}
      catch(error){failed++;console.error("[capas] campeonato",row.id,"nao guardou a capa:",String(error.message||error).slice(0,120));}
    }
  }finally{running=false;}
  if(done)console.info("[capas]",done,"capa(s) do Discord guardada(s) no site");
  return {done,failed};
}

function start(){
  const run=()=>cacheAll().catch(error=>console.error("[capas]",String(error.message||error).slice(0,160)));
  const first=setTimeout(run,20000);first.unref?.();
  const timer=setInterval(run,3*60*1000);timer.unref?.();
  return {stop(){clearTimeout(first);clearInterval(timer);},run};
}

function serveBanner(req,res,pathname,options={}){
  if(typeof pathname!=="string"||!pathname.startsWith(PREFIX)||!["GET","HEAD"].includes(req.method))return false;
  const headers={"X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"cross-origin","Content-Security-Policy":"default-src 'none'; sandbox"};
  const missing=()=>{res.writeHead(404,{...headers,"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"});res.end(req.method==="HEAD"?undefined:"Imagem não encontrada.");return true;};
  if(String(req.url||"").includes("?")||!LOCAL.test(pathname))return missing();
  const dir=directoryFor(options),file=path.resolve(dir,pathname.slice(PREFIX.length));
  if(path.dirname(file)!==dir)return missing();
  return serveImageFile(req,res,file,MAX_BYTES,headers,missing);
}

/** Banner enviado no painel ao criar o campeonato: confere o arquivo e devolve o endere\u00e7o pr\u00f3prio. */
function saveUploadedBanner(data,contentType,options={}){
  const info=imageInfo(data,contentType,MAX_BYTES);
  const dir=directoryFor(options);
  fs.mkdirSync(dir,{recursive:true});
  const name=`${Date.now()}-${crypto.createHash("sha256").update(data).digest("hex").slice(0,32)}.${info.extension}`;
  const file=path.join(dir,name);
  if(!fs.existsSync(file))fs.writeFileSync(file,data,{mode:0o600});
  return (base()||"https://localhost")+PREFIX+name;
}

module.exports={saveUploadedBanner,isDiscordAttachment,refreshUrl,cacheTournamentBanner,cacheAll,start,serveBanner,PREFIX};

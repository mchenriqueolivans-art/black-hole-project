"use strict";
/*
 * HIDRA CORE (app de transmitir tela e controlar PC), dono 2026-12-12: download pelo painel do bot, só para o
 * cargo de download (o mesmo do Hidra AC e do teste do HIDRA Optimizer, src/hidra-acesso.js).
 *
 * O Setup NÃO fica no site: o site busca no servidor do HIDRA CORE (o mesmo pacote da atualização automática do
 * app, publicado por tela-app/instalador/publicar-atualizacao.js). Uma publicação vale para os dois.
 *   versao.json = {"versao":"1.2.0","tamanho":12500000,"sha256":"<hex>","partes":["HIDRA-CORE-1.2.0.001",...],...}
 */
const BASE=String(process.env.HIDRA_CORE_UPDATE_URL||"https://hidra-core.squareweb.app/atualizacao/").replace(/\/?$/,"/");
const PART=/^HIDRA-CORE-\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{3}$/;
const MAX_SIZE=300*1024*1024;
const SEM_ACESSO="🔒 Você não tem acesso para baixar o HIDRA CORE.";

let cache=null; // {at, value}

/** Versão publicada agora (ou null se o servidor do HIDRA CORE não responder). Guarda 60 s. */
async function info(fetchImpl=fetch){
  if(cache&&Date.now()-cache.at<60_000)return cache.value;
  let value=null;
  try{
    const r=await fetchImpl(BASE+"versao.json",{signal:AbortSignal.timeout(8000),headers:{"cache-control":"no-store"}});
    if(r.ok){
      const m=await r.json();
      const parts=Array.isArray(m.partes)?m.partes.map(String):[];
      const size=Number(m.tamanho);
      const version=String(m.versao||"");
      if(parts.length&&parts.length<=80&&parts.every(p=>PART.test(p))&&Number.isInteger(size)&&size>0&&size<=MAX_SIZE&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(version))
        value={version,size,parts,sha256:/^[a-f0-9]{64}$/.test(String(m.sha256))?String(m.sha256):"",
          assinatura:/^[a-f0-9]{128}$/.test(String(m.assinatura))?String(m.assinatura):""};
    }
  }catch(error){console.warn("[HIDRA-CORE] versão:",error.message);}
  cache={at:Date.now(),value};
  return value;
}

/** Manda o Setup inteiro, juntando os pedaços em ordem (para no meio se o download for cancelado). */
async function stream(res,inf,headers,fetchImpl=fetch){
  res.writeHead(200,headers({"Content-Type":"application/octet-stream",
    "Content-Disposition":`attachment; filename="HIDRA-CORE-Setup-${inf.version}.exe"`,
    "Content-Length":String(inf.size),"Cache-Control":"no-store","X-Robots-Tag":"noindex",
    ...require("./launcher-gate").assinaturaApp(inf.version,inf.assinatura)}));
  let sent=0;
  try{
    for(const p of inf.parts){
      if(res.destroyed)return;
      const r=await fetchImpl(BASE+p,{signal:AbortSignal.timeout(60_000)});
      if(!r.ok||!r.body)throw new Error(`pedaço ${p}: HTTP ${r.status}`);
      for await(const chunk of r.body){
        if(res.destroyed)return;
        sent+=chunk.length;
        if(sent>inf.size)throw new Error("maior que o publicado");
        if(!res.write(chunk))await new Promise(ok=>res.once("drain",ok));
      }
    }
    if(sent!==inf.size)throw new Error("tamanho diferente do publicado");
    res.end();
  }catch(error){
    console.error("[HIDRA-CORE] download:",error.message);
    res.destroy();
  }
}

function _resetCache(){cache=null;}

module.exports={info,stream,SEM_ACESSO,BASE,_resetCache};

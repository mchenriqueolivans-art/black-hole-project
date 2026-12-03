"use strict";
/*
 * Versão de TESTE do Hermes Optimizer para amigos (dono, 2026-12-03). O .exe roda sempre em modo teste (não altera
 * nada no Windows), mas o login do Discord funciona de verdade (licença normal, liberada em /admin/hermes).
 * Download só pelo painel do bot no canal do otimizador e só para o cargo de download (o mesmo do Hidra AC,
 * HIDRA_DOWNLOAD_ROLE_ID) — ver src/hidra-acesso.js.
 *
 * Arquivo em data/hermes-teste/ (fora do repositório). A Square aceita até 10 MB por arquivo, então vai em pedaços:
 *   HermesTeste.json = {"version":"1.0.0","size":76750000,"sha256":"<hex>","parts":["Hermes-Optimizer-Teste.exe.001",...]}
 * O índice só vale se todos os pedaços existem e a soma dos tamanhos bate com "size".
 */
const fs=require("node:fs");
const path=require("node:path");

const FILE_NAME="Hermes-Optimizer-Teste.exe";
const PART=/^Hermes-Optimizer-Teste\.exe\.\d{3}$/;

function dir(){return path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hermes-teste");}

function installer(base=dir()){
  try{
    const index=path.join(base,"HermesTeste.json");
    if(!fs.existsSync(index))return null;
    const m=JSON.parse(fs.readFileSync(index,"utf8"));
    const parts=Array.isArray(m.parts)?m.parts:[];
    if(!parts.length||parts.length>64||!parts.every(n=>PART.test(String(n))))return null;
    const files=parts.map(n=>path.join(base,n));
    if(!files.every(f=>fs.existsSync(f)))return null;
    const size=files.reduce((t,f)=>t+fs.statSync(f).size,0);
    if(size!==Number(m.size))return null;
    return {files,size,version:String(m.version||"").slice(0,20),sha256:/^[a-f0-9]{64}$/.test(String(m.sha256))?String(m.sha256):""};
  }catch(error){console.error("[HERMES-TESTE] instalador:",error.message);return null;}
}

/** Manda os pedaços em ordem, um depois do outro. */
function stream(res,inst,headers){
  res.writeHead(200,headers({"Content-Type":"application/octet-stream","Content-Disposition":`attachment; filename="${FILE_NAME}"`,
    "Content-Length":String(inst.size),"Cache-Control":"no-store","X-Robots-Tag":"noindex"}));
  (async()=>{
    try{for(const file of inst.files){
      for await(const chunk of fs.createReadStream(file)){if(!res.write(chunk))await new Promise(r=>res.once("drain",r));}
    }res.end();}
    catch(error){console.error("[HERMES-TESTE] download:",error.message);res.destroy();}
  })();
}

const SEM_ACESSO="🔒 Você não tem acesso para baixar a versão de teste do Hermes Optimizer.";

module.exports={installer,stream,dir,FILE_NAME,SEM_ACESSO};

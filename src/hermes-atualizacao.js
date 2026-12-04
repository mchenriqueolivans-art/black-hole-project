"use strict";
/*
 * Atualização automática do Hermes Optimizer (dono, 2026-12-03). O app renova a licença ao abrir e a cada 6 h; quando
 * existe versão mais nova que a dele, a resposta do /api/hermes/renovar leva "atualizacao" e o botão OTIMIZAR AGORA do
 * app vira ATUALIZAR AGORA. O download (/api/hermes/atualizacao/baixar) exige o mesmo login do app (token + PC + licença).
 *
 * Arquivo em data/hermes-app/ (fora do repositório, igual à versão de teste). A Square aceita até 10 MB por arquivo:
 *   HermesApp.json = {"version":"1.0.2","size":76750000,"sha256":"<hex>","notes":"...","parts":["Hermes-Optimizer-atualizacao.zip.001",...]}
 * Gerado pelo publish.ps1 -Atualizacao do app. Subir os pedaços primeiro e o índice POR ÚLTIMO.
 * O índice só vale se todos os pedaços existem e a soma dos tamanhos bate com "size".
 *
 * Assinatura: o site assina "BLACKHOLE-ATUALIZACAO-v1\n<versao>\n<tamanho>\n<sha256>" com a mesma chave dos recibos
 * (HERMES_LICENSE_KEY). O app confere com a chave pública embutida e, depois de baixar, o tamanho e o SHA-256.
 */
const fs=require("node:fs");
const path=require("node:path");

const FILE_NAME="Hermes-Optimizer-atualizacao.zip";
const PART=/^Hermes-Optimizer-atualizacao\.zip\.\d{3}$/;
const VERSION=/^\d{1,3}\.\d{1,4}\.\d{1,4}$/;

function dir(){return path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hermes-app");}

/** O pacote publicado, ou null (sem índice, pedaço faltando, tamanho ou versão inválidos). */
function pkg(base=dir()){
  try{
    const index=path.join(base,"HermesApp.json");
    if(!fs.existsSync(index))return null;
    const m=JSON.parse(fs.readFileSync(index,"utf8"));
    const parts=Array.isArray(m.parts)?m.parts:[];
    if(!parts.length||parts.length>64||!parts.every(n=>PART.test(String(n))))return null;
    const version=String(m.version||"");
    const sha256=String(m.sha256||"").toLowerCase();
    if(!VERSION.test(version)||!/^[a-f0-9]{64}$/.test(sha256))return null;
    const files=parts.map(n=>path.join(base,n));
    if(!files.every(f=>fs.existsSync(f)))return null;
    const size=files.reduce((t,f)=>t+fs.statSync(f).size,0);
    if(size!==Number(m.size)||size<=0)return null;
    const notes=String(m.notes||"").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,"").trim().slice(0,600);
    return {files,size,version,sha256,notes};
  }catch(error){console.error("[HERMES-ATT] pacote:",error.message);return null;}
}

/** a > b em "x.y.z" (versão inválida de b conta como 0.0.0: app antigo sem versão recebe a atualização). */
function newer(a,b){
  const pa=String(a||"").split(".").map(Number),pb=VERSION.test(String(b||""))?String(b).split(".").map(Number):[0,0,0];
  for(let i=0;i<3;i++){if((pa[i]||0)!==(pb[i]||0))return (pa[i]||0)>(pb[i]||0);}
  return false;
}

const signedText=p=>["BLACKHOLE-ATUALIZACAO-v1",p.version,String(p.size),p.sha256].join("\n");

/**
 * O que vai na resposta da renovação: {versao,tamanho,sha256,notas,assinatura}, ou null quando o app já está na
 * versão publicada (ou mais nova), quando não há pacote ou quando não há chave para assinar.
 */
function offer(currentVersion,sign,base=dir()){
  const p=pkg(base);
  if(!p||!newer(p.version,currentVersion))return null;
  const assinatura=sign(signedText(p));
  if(!assinatura)return null;
  return {versao:p.version,tamanho:p.size,sha256:p.sha256,notas:p.notes,assinatura};
}

/** Manda os pedaços em ordem, um depois do outro. */
/** Envia os pedaços em sequência. `fileName` só muda o nome salvo (o instalador do site usa Hermes-Optimizer-<ver>.zip). */
function stream(res,p,headers,fileName=FILE_NAME){
  const name=/^[A-Za-z0-9._-]{1,80}$/.test(String(fileName))?fileName:FILE_NAME;
  res.writeHead(200,headers({"Content-Type":"application/zip","Content-Disposition":`attachment; filename="${name}"`,
    "Content-Length":String(p.size),"Cache-Control":"no-store","X-Robots-Tag":"noindex","X-Hermes-Versao":p.version}));
  (async()=>{
    try{for(const file of p.files){
      for await(const chunk of fs.createReadStream(file)){if(!res.write(chunk))await new Promise(r=>res.once("drain",r));}
    }res.end();}
    catch(error){console.error("[HERMES-ATT] download:",error.message);res.destroy();}
  })();
}

module.exports={pkg,newer,offer,stream,signedText,dir,FILE_NAME};

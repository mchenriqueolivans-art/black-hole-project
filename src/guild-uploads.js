"use strict";
// Logos ficam junto do banco, fora da allowlist dos assets versionados.
// Não importa config/store: nenhum banco ou arquivo de ambiente é aberto aqui.
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {TextDecoder}=require("node:util");
const {pipeline}=require("node:stream");
const MAX_IMAGE_BYTES=2*1024*1024;
const MAX_FORM_BYTES=65536;
const PREFIX="/uploads/guildas/";
const LOCAL_LOGO=/^\/uploads\/guildas\/[1-9]\d{0,14}-[a-f0-9]{32}\.(png|jpg|webp)$/;
const utf8=new TextDecoder("utf-8",{fatal:true});
function problem(message,statusCode=400){return Object.assign(new Error(message),{statusCode});}
function imageLimitMessage(maxImageBytes){return `A imagem deve ter no máximo ${Math.round(maxImageBytes/(1024*1024))} MB.`;}
function directoryFor(options={}){
  return path.resolve(options.directory||path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"uploads","guildas"));
}
function text(bytes){try{return utf8.decode(bytes);}catch{throw problem("Texto do formulário inválido.");}}
function uniqueFields(form){
  const seen=new Set();
  for(const [name,value] of form){
    if(!/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(name)||seen.has(name)||value.length>8192||seen.size>=32)
      throw problem("Campos repetidos ou inválidos no formulário.");
    seen.add(name);
  }
  return form;
}
// Orçamento global de memória para corpos em leitura: vários envios lentos ou
// simultâneos não conseguem segurar mais do que isso de uma vez.
const UPLOAD_BUDGET_BYTES=48*1024*1024;
const IDLE_MS=20000;
let inFlight=0;
const BUSY_MESSAGE="Muitos envios de imagem agora. Tente de novo em instantes.";
function readBytes(req,max,{idleMs=IDLE_MS,budgetBytes=UPLOAD_BUDGET_BYTES}={}){
  return new Promise((resolve,reject)=>{
    const declared=req.headers?.["content-length"];
    if(declared!==undefined&&(!/^\d+$/.test(String(declared))||Number(declared)>max)){
      req.resume?.();reject(problem("Imagem ou formulário excede o tamanho permitido.",413));return;
    }
    let held=declared!==undefined?Number(declared):0;
    if(inFlight+held>budgetBytes){req.resume?.();reject(problem(BUSY_MESSAGE,503));return;}
    inFlight+=held;
    let count=0,settled=false,timer=null;const chunks=[];
    // Idempotente: devolve a reserva, desarma o relógio e solta os ouvintes uma única vez.
    const release=()=>{
      if(settled)return false;
      settled=true;inFlight-=held;held=0;
      clearTimeout(timer);
      req.off("data",data);req.off("end",end);req.off("error",error);req.off("aborted",aborted);req.off("close",closed);
      return true;
    };
    const fail=(e,destroy=false)=>{
      if(!release())return;
      if(destroy)req.destroy?.();else req.resume?.();
      reject(e);
    };
    const arm=()=>{
      clearTimeout(timer);
      timer=setTimeout(()=>fail(problem("O envio da imagem demorou demais.",408),true),idleMs);
      timer.unref?.();
    };
    const error=e=>fail(e);
    const aborted=()=>fail(problem("Envio da imagem interrompido."));
    const closed=()=>fail(problem("Envio da imagem interrompido."));
    const data=chunk=>{
      if(settled)return;
      const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
      count+=bytes.length;
      if(count>max){fail(problem("Imagem ou formulário excede o tamanho permitido.",413));return;}
      if(count>held){
        const extra=count-held;
        if(inFlight+extra>budgetBytes){fail(problem(BUSY_MESSAGE,503),true);return;}
        inFlight+=extra;held=count;
      }
      chunks.push(bytes);
      arm();
    };
    const end=()=>{if(release())resolve(Buffer.concat(chunks,count));};
    req.on("data",data);req.once("end",end);req.once("error",error);req.once("aborted",aborted);req.once("close",closed);
    arm();
  });
}

/** Lê apenas campos simples e um arquivo opcional com o nome esperado. */
async function readImageForm(req,fileField,{maxImageBytes=MAX_IMAGE_BYTES,idleMs,budgetBytes}={}){
  const limits={idleMs,budgetBytes};
  const type=String(req.headers?.["content-type"]||"");
  if(/^application\/x-www-form-urlencoded(?:\s*;.*)?$/i.test(type)){
    return {form:uniqueFields(new URLSearchParams(text(await readBytes(req,MAX_FORM_BYTES,limits)))),file:null};
  }
  const media=/^multipart\/form-data\s*;\s*boundary=(?:"([a-zA-Z0-9'()+_,.\/:=? -]{1,70})"|([a-zA-Z0-9'()+_,.\/:=?-]{1,70}))\s*$/i.exec(type);
  if(!media)throw problem("Use formulário ou envie uma imagem PNG, JPEG ou WebP.",415);
  const boundary=media[1]||media[2];
  if(boundary.endsWith(" "))throw problem("Separador do formulário inválido.");
  // O corpo inclui limites e cabeçalhos do multipart; o arquivo em si continua
  // limitado abaixo, depois de separado do formulário.
  const bytes=await readBytes(req,maxImageBytes+MAX_FORM_BYTES,limits);
  const delimiter=Buffer.from("--"+boundary);
  const separator=Buffer.from("\r\n--"+boundary);
  const headerEnd=Buffer.from("\r\n\r\n");
  if(!bytes.subarray(0,delimiter.length).equals(delimiter))throw problem("Formulário incompleto.");
  let offset=delimiter.length,file=null;const form=new URLSearchParams(),seen=new Set();
  while(true){
    if(bytes.subarray(offset,offset+2).toString()==="--"){
      offset+=2;
      if(bytes.subarray(offset,offset+2).toString()==="\r\n")offset+=2;
      if(offset!==bytes.length)throw problem("Dados extras no formulário.");
      return {form,file};
    }
    if(bytes.subarray(offset,offset+2).toString()!=="\r\n")throw problem("Separador do formulário inválido.");
    offset+=2;
    const end=bytes.indexOf(headerEnd,offset);
    if(end<0||end-offset>8192)throw problem("Cabeçalho de imagem inválido.");
    const headers=new Map();
    for(const line of bytes.subarray(offset,end).toString("latin1").split("\r\n")){
      const m=/^([a-zA-Z-]+):[ \t]*([^\r\n]*)$/.exec(line);
      if(!m||headers.has(m[1].toLowerCase()))throw problem("Cabeçalho de imagem inválido.");
      headers.set(m[1].toLowerCase(),m[2]);
    }
    if([...headers.keys()].some(key=>!['content-disposition','content-type'].includes(key)))throw problem("Cabeçalho de imagem não suportado.");
    const disposition=/^form-data;\s*name="([a-zA-Z_][a-zA-Z0-9_]{0,63})"(?:;\s*filename="([^"\r\n]*)")?\s*$/i.exec(headers.get("content-disposition")||"");
    if(!disposition)throw problem("Campo de imagem inválido.");
    const name=disposition[1];
    if(seen.has(name)||seen.size>=32)throw problem("Campos repetidos ou inválidos no formulário.");
    seen.add(name);
    offset=end+4;
    let next=bytes.indexOf(separator,offset);
    // Um prefixo parecido dentro do binário não encerra a parte.
    while(next>=0){
      const suffix=bytes.subarray(next+separator.length,next+separator.length+2).toString();
      if(suffix==="--"||suffix==="\r\n")break;
      next=bytes.indexOf(separator,next+separator.length);
    }
    if(next<0)throw problem("Envio da imagem incompleto.");
    const value=bytes.subarray(offset,next);
    if(disposition[2]!==undefined){
      if(name!==fileField)throw problem("Só é permitido enviar a imagem deste formulário.");
      if(value.length>maxImageBytes)throw problem(imageLimitMessage(maxImageBytes),413);
      if(disposition[2]!==""||value.length){
        const contentType=String(headers.get("content-type")||"").toLowerCase();
        imageInfo(value,contentType,maxImageBytes);
        file={data:value,contentType};
      }
    }else{
      if(value.length>8192)throw problem("Campo do formulário muito grande.");
      form.append(name,text(value));
    }
    offset=next+separator.length;
  }
}
function readGuildForm(req){return readImageForm(req,"logo");}
function validDimensions(width,height){
  return width>0&&height>0&&width<=8192&&height<=8192&&width*height<=16777216;
}
function pngValid(data){
  if(data.length<57||!data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return false;
  if(data.readUInt32BE(8)!==13||data.toString("ascii",12,16)!=="IHDR"||!validDimensions(data.readUInt32BE(16),data.readUInt32BE(20)))return false;
  let offset=8,idat=false,chunks=0;
  while(offset+12<=data.length){
    // Teto de iterações: milhares de chunks minúsculos não prendem a CPU.
    if(++chunks>16384)return false;
    const size=data.readUInt32BE(offset),kind=data.toString("ascii",offset+4,offset+8);
    if(size>data.length-offset-12||!/^[A-Za-z]{4}$/.test(kind))return false;
    if(offset!==8&&kind==="IHDR")return false;
    if(kind==="IDAT")idat=true;
    offset+=12+size;
    if(kind==="IEND")return size===0&&idat&&offset===data.length;
  }
  return false;
}
function jpegValid(data){
  if(data.length<12||data[0]!==255||data[1]!==216||data[data.length-2]!==255||data[data.length-1]!==217)return false;
  let offset=2,dimensions=false,markers=0;
  while(offset+4<=data.length){
    if(++markers>1024)return false;
    if(data[offset++]!==255)return false;
    while(data[offset]===255)offset++;
    const marker=data[offset++];
    if(marker===0xd9)return false;
    const size=data.readUInt16BE(offset);
    if(size<2||offset+size>data.length)return false;
    if([0xc0,0xc1,0xc2].includes(marker)){
      if(size<8||!validDimensions(data.readUInt16BE(offset+5),data.readUInt16BE(offset+3)))return false;
      dimensions=true;
    }
    if(marker===0xda)return dimensions&&offset+size<data.length-2;
    offset+=size;
  }
  return false;
}
function webpValid(data){
  if(data.length<26||data.toString("ascii",0,4)!=="RIFF"||data.readUInt32LE(4)!==data.length-8||data.toString("ascii",8,12)!=="WEBP")return false;
  let offset=12,dimensions=false,image=false,chunks=0;
  while(offset+8<=data.length){
    if(++chunks>64)return false;
    const kind=data.toString("ascii",offset,offset+4),size=data.readUInt32LE(offset+4),start=offset+8;
    if(size>data.length-start)return false;
    if(kind==="VP8X"){
      if(size!==10||!validDimensions(data.readUIntLE(start+4,3)+1,data.readUIntLE(start+7,3)+1))return false;
      dimensions=true;
    }else if(kind==="VP8L"){
      if(size<5||data[start]!==0x2f)return false;
      const bits=data.readUInt32LE(start+1);
      if(!validDimensions((bits&0x3fff)+1,((bits>>>14)&0x3fff)+1))return false;
      dimensions=true;image=true;
    }else if(kind==="VP8 "){
      if(size<10||data[start+3]!==0x9d||data[start+4]!==0x01||data[start+5]!==0x2a||!validDimensions(data.readUInt16LE(start+6)&0x3fff,data.readUInt16LE(start+8)&0x3fff))return false;
      dimensions=true;image=true;
    }else if(kind==="ANIM"||kind==="ANMF"){
      // Logo animada não é necessária: mantém os limites de pixels previsíveis.
      return false;
    }
    offset=start+size+(size%2);
  }
  return dimensions&&image&&offset===data.length;
}
function imageInfo(data,contentType,maxImageBytes=MAX_IMAGE_BYTES){
  if(!Buffer.isBuffer(data)||!data.length)throw problem("Escolha uma imagem PNG, JPEG ou WebP válida.",415);
  if(data.length>maxImageBytes)throw problem(imageLimitMessage(maxImageBytes),413);
  const validators={"image/png":["png",pngValid],"image/jpeg":["jpg",jpegValid],"image/webp":["webp",webpValid]};
  const entry=validators[contentType];
  if(!entry||!entry[1](data))throw problem("A imagem deve ser PNG, JPEG ou WebP válida, com até 16 milhões de pixels.",415);
  return {extension:entry[0],contentType};
}
function localPath(url,options){
  if(typeof url!=="string"||!LOCAL_LOGO.test(url))return null;
  const dir=directoryFor(options),file=path.resolve(dir,url.slice(PREFIX.length));
  return path.dirname(file)===dir?file:null;
}
/** Valida antes de gravar. O nome original nunca é usado no disco. */
function saveGuildLogo(guildId,file,options={}){
  if(!/^[1-9]\d{0,14}$/.test(String(guildId)))throw problem("Guilda inválida.");
  const info=imageInfo(file?.data,file?.contentType),dir=directoryFor(options);
  fs.mkdirSync(dir,{recursive:true});
  const name=`${guildId}-${crypto.randomBytes(16).toString("hex")}.${info.extension}`;
  const destination=path.join(dir,name);
  // Abra antes do bloco de limpeza: EEXIST nunca pode remover o arquivo alheio.
  const handle=fs.openSync(destination,"wx",0o600);
  try{fs.writeFileSync(handle,file.data);}
  catch(error){fs.closeSync(handle);try{fs.rmSync(destination,{force:true});}catch{}throw error;}
  fs.closeSync(handle);
  return PREFIX+name;
}
function removeGuildLogo(url,options={}){
  const file=localPath(url,options);
  if(!file)return false;
  try{
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.isSymbolicLink())return false;
    fs.unlinkSync(file);forgetValidated(file);return true;
  }catch(error){if(error.code==="ENOENT")return false;throw error;}
}
// Arquivos já validados nesta execução, pela assinatura do disco. Se o arquivo
// mudar (tamanho, datas ou inode), ele é lido e validado de novo antes de sair.
const VALIDATED_LIMIT=20000;
const validated=new Map();
const signature=stat=>`${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
function forgetValidated(file){validated.delete(file);}
function remember(file,sig){
  validated.delete(file);
  if(validated.size>=VALIDATED_LIMIT)validated.delete(validated.keys().next().value);
  validated.set(file,sig);
}
const IMAGE_TYPES={png:"image/png",jpg:"image/jpeg",webp:"image/webp"};
/** Serve uma imagem enviada: valida na primeira leitura e depois transmite por stream. */
function serveImageFile(req,res,file,maxImageBytes,headers,missing){
  const contentType=IMAGE_TYPES[path.extname(file).slice(1)];
  if(!contentType)return missing();
  let fd=null;
  const close=()=>{if(fd!==null){try{fs.closeSync(fd);}catch{}fd=null;}};
  try{
    const link=fs.lstatSync(file);
    if(!link.isFile()||link.isSymbolicLink()||link.size>maxImageBytes)return missing();
    fd=fs.openSync(file,"r");
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.size>maxImageBytes){close();return missing();}
    const sig=signature(stat);
    const okHeaders=length=>({...headers,"Content-Type":contentType,"Content-Length":length,"Cache-Control":"public, max-age=31536000, s-maxage=86400, immutable"});
    if(validated.get(file)===sig){
      res.writeHead(200,okHeaders(stat.size));
      if(req.method==="HEAD"){close();res.end();return true;}
      const stream=fs.createReadStream(file,{fd,highWaterMark:65536,autoClose:true});
      fd=null; // o stream passa a ser dono do descritor
      pipeline(stream,res,()=>{});
      return true;
    }
    const bytes=fs.readFileSync(fd);close();
    try{imageInfo(bytes,contentType,maxImageBytes);}catch{validated.delete(file);return missing();}
    remember(file,sig);
    res.writeHead(200,okHeaders(bytes.length));
    res.end(req.method==="HEAD"?undefined:bytes);return true;
  }catch(error){close();if(error.code==="ENOENT"||error.code==="ENOTDIR")return missing();throw error;}
}
function serveGuildLogo(req,res,pathname,options={}){
  if(typeof pathname!=="string"||!pathname.startsWith(PREFIX)||!["GET","HEAD"].includes(req.method))return false;
  const baseHeaders={"X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin","Content-Security-Policy":"default-src 'none'; sandbox","X-Frame-Options":"DENY"};
  const missing=()=>{res.writeHead(404,{...baseHeaders,"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"});res.end(req.method==="HEAD"?undefined:"Imagem não encontrada.");return true;};
  // Query string varia a chave do cache sem mudar o arquivo: não é servida.
  if(String(req.url||"").includes("?"))return missing();
  const file=localPath(pathname,options);
  if(!file)return missing();
  return serveImageFile(req,res,file,MAX_IMAGE_BYTES,baseHeaders,missing);
}
const _uploadInFlight=()=>inFlight;
module.exports={localPath,MAX_IMAGE_BYTES,readImageForm,readGuildForm,imageInfo,saveGuildLogo,removeGuildLogo,serveGuildLogo,serveImageFile,forgetValidated,_uploadInFlight};

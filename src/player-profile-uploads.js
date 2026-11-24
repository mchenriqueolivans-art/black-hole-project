"use strict";
// Fotos de jogador são separadas das logos: diretório e URL próprios, mas a
// mesma validação binária rigorosa de PNG/JPEG/WebP é compartilhada.
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {readImageForm,imageInfo,serveImageFile,forgetValidated}=require("./guild-uploads");

const PLAYER_MAX_IMAGE_BYTES=10*1024*1024;

const PREFIX="/uploads/jogadores/";
const LOCAL_PHOTO=/^\/uploads\/jogadores\/\d{16,22}-[a-f0-9]{32}\.(png|jpg|webp)$/;
const problem=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
function directoryFor(options={}){return path.resolve(options.directory||path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"uploads","jogadores"));}
// Links externos de foto foram desligados: o navegador de quem visita o perfil
// não deve buscar imagem num servidor de terceiros. Só vale arquivo enviado.
function safePlayerPhotoUrl(){return null;}
function safePlayerPhotoReference(value){
  if(value===""||value===null||value===undefined)return "";
  return typeof value==="string"&&LOCAL_PHOTO.test(value)?value:null;
}
const localPlayerPhoto=value=>typeof value==="string"&&LOCAL_PHOTO.test(value)?value:"";
function localPath(url,options){
  if(typeof url!=="string"||!LOCAL_PHOTO.test(url))return null;
  const directory=directoryFor(options),file=path.resolve(directory,url.slice(PREFIX.length));
  return path.dirname(file)===directory?file:null;
}
function readPlayerProfileForm(req){return readImageForm(req,"photo",{maxImageBytes:PLAYER_MAX_IMAGE_BYTES});}
function savePlayerProfilePhoto(discordId,file,options={}){
  const id=String(discordId||"");if(!/^\d{16,22}$/.test(id))throw problem("Jogador inválido.");
  const info=imageInfo(file?.data,file?.contentType,PLAYER_MAX_IMAGE_BYTES),directory=directoryFor(options);
  fs.mkdirSync(directory,{recursive:true});
  const name=`${id}-${crypto.randomBytes(16).toString("hex")}.${info.extension}`;
  const destination=path.join(directory,name),handle=fs.openSync(destination,"wx",0o600);
  try{fs.writeFileSync(handle,file.data);}catch(error){fs.closeSync(handle);try{fs.rmSync(destination,{force:true});}catch{}throw error;}
  fs.closeSync(handle);return PREFIX+name;
}
function removePlayerProfilePhoto(url,options={}){
  const file=localPath(url,options);if(!file)return false;
  try{const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink())return false;fs.unlinkSync(file);forgetValidated(file);return true;}
  catch(error){if(error.code==="ENOENT")return false;throw error;}
}
function servePlayerProfilePhoto(req,res,pathname,options={}){
  if(typeof pathname!=="string"||!pathname.startsWith(PREFIX)||!["GET","HEAD"].includes(req.method))return false;
  const headers={"X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin","Content-Security-Policy":"default-src 'none'; sandbox","X-Frame-Options":"DENY"};
  const missing=()=>{res.writeHead(404,{...headers,"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"});res.end(req.method==="HEAD"?undefined:"Imagem não encontrada.");return true;};
  // Query string varia a chave do cache sem mudar o arquivo: não é servida.
  if(String(req.url||"").includes("?"))return missing();
  const file=localPath(pathname,options);if(!file)return missing();
  return serveImageFile(req,res,file,PLAYER_MAX_IMAGE_BYTES,headers,missing);
}

module.exports={PLAYER_MAX_IMAGE_BYTES,readPlayerProfileForm,savePlayerProfilePhoto,removePlayerProfilePhoto,servePlayerProfilePhoto,safePlayerPhotoUrl,safePlayerPhotoReference,localPlayerPhoto};

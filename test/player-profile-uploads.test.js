"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Readable}=require("node:stream");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");

const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64");
function request(body,type){
  const req=Readable.from([Buffer.isBuffer(body)?body:Buffer.from(body)]);
  req.method="POST";req.headers={"content-type":type};return req;
}
function multipart(parts,boundary="PlayerPhotoBoundary"){
  const chunks=[];
  for(const part of parts){
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${part.file?'; filename="player.png"':''}\r\n${part.file?"Content-Type: "+(part.type||"image/png")+"\r\n":""}\r\n`));
    chunks.push(Buffer.isBuffer(part.value)?part.value:Buffer.from(part.value));chunks.push(Buffer.from("\r\n"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));return Buffer.concat(chunks);
}
// O validador estrutural de PNG não depende do CRC. Esta imagem continua com
// chunks válidos e permite testar precisamente os limites sem uma imagem real
// gigante no repositório.
function paddedPng(bytes){
  const iend=png.subarray(png.length-12),prefix=png.subarray(0,png.length-12);
  const padding=bytes-png.length-12;
  if(padding<0)throw new RangeError("Tamanho de teste menor que o PNG base.");
  const idat=Buffer.alloc(12+padding);
  idat.writeUInt32BE(padding,0);idat.write("IDAT",4,"ascii");
  return Buffer.concat([prefix,idat,iend]);
}
function response(){return {status:null,headers:null,body:null,writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};}

test("player photo accepts only a validated image in the dedicated upload namespace",async()=>{
  const uploads=require("../src/player-profile-uploads");
  const parsed=await uploads.readPlayerProfileForm(request(multipart([{name:"csrf",value:"token"},{name:"nickname",value:"Defeat"},{name:"photo",file:true,value:png}]),"multipart/form-data; boundary=PlayerPhotoBoundary"));
  assert.equal(parsed.form.get("csrf"),"token");assert.deepEqual(parsed.file,{data:png,contentType:"image/png"});
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"bh-player-photo-"));
  try{
    const url=uploads.savePlayerProfilePhoto("900000000000000001",parsed.file,{directory});
    assert.match(url,/^\/uploads\/jogadores\/900000000000000001-[a-f0-9]{32}\.png$/);
    const served=response();assert.equal(uploads.servePlayerProfilePhoto({method:"GET"},served,url,{directory}),true);
    assert.equal(served.status,200);assert.equal(served.headers["Content-Type"],"image/png");assert.deepEqual(served.body,png);
    assert.equal(uploads.removePlayerProfilePhoto(url,{directory}),true);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test("player photo rejects HTML, MIME lies, non-HTTPS links and traversal",async()=>{
  const uploads=require("../src/player-profile-uploads");
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"bh-player-photo-invalid-"));
  try{
    await assert.rejects(uploads.readPlayerProfileForm(request(multipart([{name:"photo",file:true,type:"image/png",value:"<img src=x onerror=alert(1)>"}]),"multipart/form-data; boundary=PlayerPhotoBoundary")),error=>error.statusCode===415);
    assert.throws(()=>uploads.savePlayerProfilePhoto("900000000000000001",{data:png,contentType:"image/jpeg"},{directory}),error=>error.statusCode===415);
    for(const value of ["http://example.test/a.png","data:image/png;base64,abc","<img src=x>","https://example.test/"+"x".repeat(301),"https://cdn.example.test/avatar.png"])assert.equal(uploads.safePlayerPhotoUrl(value),null);
    // Só arquivo enviado ao site vale como foto; link externo e caminho forjado não.
    const local="/uploads/jogadores/900000000000000001-"+"a".repeat(32)+".png";
    assert.equal(uploads.localPlayerPhoto(local),local);
    for(const value of ["https://cdn.example.test/avatar.png","/uploads/jogadores/../x.png","/uploads/guildas/1-"+"a".repeat(32)+".png",null,undefined,42])assert.equal(uploads.localPlayerPhoto(value),"");
    assert.equal(uploads.safePlayerPhotoReference(local),local);
    for(const value of ["",null,undefined])assert.equal(uploads.safePlayerPhotoReference(value),"");
    for(const value of ["https://cdn.example.test/avatar.png","data:image/png;base64,abc",{toString:()=>local}])assert.equal(uploads.safePlayerPhotoReference(value),null);
    const blocked=response();assert.equal(uploads.servePlayerProfilePhoto({method:"GET"},blocked,"/uploads/jogadores/../secret.png",{directory}),true);assert.equal(blocked.status,404);
    assert.equal(uploads.removePlayerProfilePhoto("/uploads/jogadores/../secret.png",{directory}),false);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test("player photo supports up to 10 MB and names that limit on rejection",async()=>{
  const uploads=require("../src/player-profile-uploads");
  const overLegacyLimit=paddedPng(2*1024*1024+1);
  const parsed=await uploads.readPlayerProfileForm(request(multipart([{name:"photo",file:true,value:overLegacyLimit}]),"multipart/form-data; boundary=PlayerPhotoBoundary"));
  assert.equal(parsed.file.data.length,overLegacyLimit.length);
  const tooLarge=paddedPng(uploads.PLAYER_MAX_IMAGE_BYTES+1);
  await assert.rejects(uploads.readPlayerProfileForm(request(multipart([{name:"photo",file:true,value:tooLarge}]),"multipart/form-data; boundary=PlayerPhotoBoundary")),error=>error.statusCode===413&&/10 MB/.test(error.message));
});

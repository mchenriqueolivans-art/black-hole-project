"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Readable}=require("node:stream");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");

// A real, complete 1x1 PNG; changing validation to trust MIME alone breaks the
// disguised-file tests, and weakening filename validation breaks confinement.
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64");
function request(body,type,method="POST"){
  const req=Readable.from([Buffer.isBuffer(body)?body:Buffer.from(body)]);
  req.method=method;
  req.headers={"content-type":type};
  return req;
}
function multipart(parts,boundary="GuildBoundary1"){
  const bytes=[];
  for(const part of parts){
    bytes.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${part.file?'; filename="../../ignored.png"':''}\r\n${part.file?'Content-Type: '+(part.type||'image/png')+'\r\n':''}\r\n`));
    bytes.push(Buffer.isBuffer(part.value)?part.value:Buffer.from(part.value));
    bytes.push(Buffer.from("\r\n"));
  }
  bytes.push(Buffer.from(`--${boundary}--\r\n`));
  return Buffer.concat(bytes);
}
function fakeResponse(){return {status:null,headers:null,body:null,writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};}

test("guild form keeps binary logo intact and reads CSRF without trusting filename",async()=>{
  const {readGuildForm}=require("../src/guild-uploads");
  const result=await readGuildForm(request(multipart([{name:"csrf",value:"token"},{name:"name",value:"Órbita"},{name:"logo",file:true,value:png}]),"multipart/form-data; boundary=GuildBoundary1"));
  assert.equal(result.form.get("csrf"),"token");
  assert.equal(result.form.get("name"),"Órbita");
  assert.deepEqual(result.file,{data:png,contentType:"image/png"});
});

test("guild form supports URL encoding and an empty optional file",async()=>{
  const {readGuildForm}=require("../src/guild-uploads");
  const result=await readGuildForm(request("name=Guilda&csrf=token","application/x-www-form-urlencoded; charset=UTF-8"));
  assert.equal(result.form.get("name"),"Guilda");assert.equal(result.file,null);
  const body=Buffer.from('--x\r\nContent-Disposition: form-data; name="logo"; filename=""\r\nContent-Type: application/octet-stream\r\n\r\n\r\n--x--\r\n');
  assert.equal((await readGuildForm(request(body,"multipart/form-data; boundary=x"))).file,null);
});

test("guild form rejects duplicate security fields, extra files, malformed endings and oversize streams",async()=>{
  const {readGuildForm,MAX_IMAGE_BYTES}=require("../src/guild-uploads");
  await assert.rejects(readGuildForm(request("csrf=first&csrf=second","application/x-www-form-urlencoded")),e=>e.statusCode===400);
  for(const parts of [[{name:"csrf",value:"a"},{name:"csrf",value:"b"}],[{name:"other",file:true,value:png}],[{name:"logo",file:true,value:png},{name:"logo",file:true,value:png}]]){
    await assert.rejects(readGuildForm(request(multipart(parts),"multipart/form-data; boundary=GuildBoundary1")),e=>e.statusCode===400);
  }
  await assert.rejects(readGuildForm(request(Buffer.concat([multipart([{name:"csrf",value:"a"}]),Buffer.from("garbage")]),"multipart/form-data; boundary=GuildBoundary1")),e=>e.statusCode===400);
  await assert.rejects(readGuildForm(request(multipart([{name:"logo",file:true,value:Buffer.alloc(MAX_IMAGE_BYTES+1)}]),"multipart/form-data; boundary=GuildBoundary1")),e=>e.statusCode===413);
  await assert.rejects(readGuildForm(request(Buffer.alloc(MAX_IMAGE_BYTES+65537),"multipart/form-data; boundary=x")),e=>e.statusCode===413);
});

test("guild logo validates real bytes, image dimensions and MIME before writing",()=>{
  const {saveGuildLogo}=require("../src/guild-uploads");
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-upload-validation-"));
  try{
    assert.throws(()=>saveGuildLogo(1,{data:Buffer.from('<svg onload="alert(1)"/>'),contentType:"image/png"},{directory}),e=>e.statusCode===415);
    assert.throws(()=>saveGuildLogo(1,{data:png,contentType:"image/jpeg"},{directory}),e=>e.statusCode===415);
    assert.throws(()=>saveGuildLogo(1,{data:png.subarray(0,30),contentType:"image/png"},{directory}),e=>e.statusCode===415);
    const huge=Buffer.from(png);huge.writeUInt32BE(100000,16);
    assert.throws(()=>saveGuildLogo(1,{data:huge,contentType:"image/png"},{directory}),e=>e.statusCode===415);
    assert.equal(fs.readdirSync(directory).length,0);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test("guild logo uses random server names and serves only validated local files",()=>{
  const {saveGuildLogo,removeGuildLogo,serveGuildLogo}=require("../src/guild-uploads");
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-upload-storage-"));
  try{
    const first=saveGuildLogo(42,{data:png,contentType:"image/png"},{directory});
    const second=saveGuildLogo(42,{data:png,contentType:"image/png"},{directory});
    assert.match(first,/^\/uploads\/guildas\/42-[a-f0-9]{32}\.png$/);assert.notEqual(first,second);
    const res=fakeResponse();assert.equal(serveGuildLogo({method:"GET"},res,first,{directory}),true);
    assert.equal(res.status,200);assert.equal(res.headers["Content-Type"],"image/png");assert.equal(res.headers["X-Content-Type-Options"],"nosniff");assert.deepEqual(res.body,png);
    const head=fakeResponse();serveGuildLogo({method:"HEAD"},head,first,{directory});assert.equal(head.status,200);assert.equal(head.body,undefined);
    for(const bad of ["/uploads/guildas/../secret.png","/uploads/guildas/%2e%2e%2fsecret.png","/uploads/guildas/42-other.svg"]){
      const blocked=fakeResponse();assert.equal(serveGuildLogo({method:"GET"},blocked,bad,{directory}),true);assert.equal(blocked.status,404);assert.equal(removeGuildLogo(bad,{directory}),false);
    }
    assert.equal(removeGuildLogo("https://example.com/logo.png",{directory}),false);
    assert.equal(removeGuildLogo(first,{directory}),true);assert.equal(removeGuildLogo(first,{directory}),false);
    const absent=fakeResponse();serveGuildLogo({method:"GET"},absent,first,{directory});assert.equal(absent.status,404);
    assert.equal(serveGuildLogo({method:"GET"},fakeResponse(),"/other",{directory}),false);
    assert.throws(()=>saveGuildLogo("../escape",{data:png,contentType:"image/png"},{directory}),e=>e.statusCode===400);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test("guild logo accepts the project's real WebP and rejects a broken RIFF length",()=>{
  const {saveGuildLogo,serveGuildLogo}=require("../src/guild-uploads");
  const realWebp=fs.readFileSync(path.join(__dirname,"../web/images/buraco-negro-roxo-poster.webp"));
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-upload-webp-"));
  try{
    const url=saveGuildLogo(5,{data:realWebp,contentType:"image/webp"},{directory});
    const res=fakeResponse();serveGuildLogo({method:"GET"},res,url,{directory});
    assert.equal(res.status,200);assert.equal(res.headers["Content-Type"],"image/webp");assert.deepEqual(res.body,realWebp);
    const broken=Buffer.from(realWebp);broken.writeUInt32LE(1,4);
    assert.throws(()=>saveGuildLogo(5,{data:broken,contentType:"image/webp"},{directory}),e=>e.statusCode===415);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test("guild logo accepts a complete JPEG and rejects a truncated scan",()=>{
  const {saveGuildLogo,serveGuildLogo}=require("../src/guild-uploads");
  // A 1x1 JPEG encoded by System.Drawing, independent of the validator.
  const jpeg=Buffer.from("/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==","base64");
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-upload-jpeg-"));
  try{
    const url=saveGuildLogo(6,{data:jpeg,contentType:"image/jpeg"},{directory});
    const res=fakeResponse();serveGuildLogo({method:"GET"},res,url,{directory});
    assert.equal(res.status,200);assert.equal(res.headers["Content-Type"],"image/jpeg");assert.deepEqual(res.body,jpeg);
    assert.throws(()=>saveGuildLogo(6,{data:jpeg.subarray(0,jpeg.length-2),contentType:"image/jpeg"},{directory}),e=>e.statusCode===415);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test("guild logo never serves a tampered image with a valid generated filename",()=>{
  const {saveGuildLogo,serveGuildLogo}=require("../src/guild-uploads");
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-upload-tamper-"));
  try{
    const url=saveGuildLogo(7,{data:png,contentType:"image/png"},{directory});
    fs.writeFileSync(path.join(directory,path.basename(url)),"<html>not a PNG</html>");
    const res=fakeResponse();serveGuildLogo({method:"GET"},res,url,{directory});assert.equal(res.status,404);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test("a filename collision never overwrites or deletes an existing logo",()=>{
  const {saveGuildLogo}=require("../src/guild-uploads");
  const crypto=require("node:crypto"),original=crypto.randomBytes;
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-upload-collision-"));
  const existing=path.join(directory,"8-"+"0".repeat(32)+".png");
  fs.writeFileSync(existing,png);
  try{
    crypto.randomBytes=()=>Buffer.alloc(16);
    assert.throws(()=>saveGuildLogo(8,{data:png,contentType:"image/png"},{directory}),e=>e.code==="EEXIST");
    assert.deepEqual(fs.readFileSync(existing),png);
  }finally{crypto.randomBytes=original;fs.rmSync(directory,{recursive:true,force:true});}
});

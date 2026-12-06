"use strict";
// Auditoria 2026-12-06 (itens 9 e 22): download cancelado no meio deixava o arquivo aberto para sempre (o laço
// esperava um "drain" que nunca vinha). Agora os 4 envios usam streamFiles (pipeline), que fecha o arquivo.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http"),crypto=require("node:crypto");
const {once}=require("node:events");
const DIR=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-sec-dl-"));
process.env.DB_PATH=path.join(DIR,"d.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
const {streamFiles,headers}=require("../src/http-kit");
const hermesTeste=require("../src/hermes-teste");
const hermesAtt=require("../src/hermes-atualizacao");

// Dois pedaços de 4 MB: bem mais que os buffers do socket, então o servidor fica esperando o cliente ler.
const partA=crypto.randomBytes(4*1024*1024),partB=crypto.randomBytes(4*1024*1024);
const files=[path.join(DIR,"x.001"),path.join(DIR,"x.002")];
fs.writeFileSync(files[0],partA);fs.writeFileSync(files[1],partB);
const inst={files,size:partA.length+partB.length,version:"1.0.0",sha256:"a".repeat(64)};

// Guarda todo ReadStream aberto pelo código do site.
const opened=[];
const original=fs.createReadStream;
fs.createReadStream=function(...args){const s=original.apply(this,args);opened.push(s);return s;};
test.after(()=>{fs.createReadStream=original;});

let server,base,mode="kit";
test.before(async()=>{
  server=http.createServer((req,res)=>{
    if(mode==="kit"){res.writeHead(200,headers({"Content-Type":"application/octet-stream","Content-Length":String(inst.size)}));streamFiles(res,files,"[teste]");}
    else if(mode==="hermes-teste")hermesTeste.stream(res,inst,headers);
    else hermesAtt.stream(res,inst,headers);
  });
  server.listen(0,"127.0.0.1");await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>server.close());

/** Começa o download, lê um pedaço e cancela. */
function abortAfterFirstChunk(){
  return new Promise((resolve,reject)=>{
    const req=http.get(base+"/",res=>{res.once("data",()=>{req.destroy();resolve();});});
    req.on("error",e=>{if(e.code!=="ECONNRESET")reject(e);});
  });
}
async function allClosed(list,ms=4000){
  const end=Date.now()+ms;
  while(Date.now()<end){if(list.every(s=>s.closed||s.destroyed))return true;await new Promise(r=>setTimeout(r,20));}
  return list.every(s=>s.closed||s.destroyed);
}

for(const m of ["kit","hermes-teste","hermes-atualizacao"]){
  test(`download cancelado fecha o arquivo (${m})`,async()=>{
    mode=m;
    const before=opened.length;
    for(let i=0;i<5;i++)await abortAfterFirstChunk();
    const mine=opened.slice(before);
    assert.ok(mine.length>=5,"abriu os arquivos");
    assert.ok(await allClosed(mine),"nenhum arquivo fica aberto depois do cancelamento");
  });
}

test("download completo chega inteiro e na ordem",async()=>{
  mode="kit";
  const before=opened.length;
  const r=await fetch(base+"/");
  const got=Buffer.from(await r.arrayBuffer());
  assert.equal(got.length,inst.size);
  assert.ok(got.equals(Buffer.concat([partA,partB])));
  assert.ok(await allClosed(opened.slice(before)));
});

test("os 4 envios usam streamFiles (o laço com 'drain' saiu)",()=>{
  const src=f=>fs.readFileSync(path.join(__dirname,"..","src",f),"utf8");
  for(const f of ["hermes-teste.js","hermes-atualizacao.js","routes/hidra.js"])
    assert.doesNotMatch(src(f),/once\("drain"/,f);
  assert.equal((src("routes/hidra.js").match(/streamFiles\(res,inst\.files/g)||[]).length,2,"/api/ac/atualizacao e /hidra/arquivo");
});

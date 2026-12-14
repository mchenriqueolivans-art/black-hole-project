"use strict";
// Entrega dos módulos ES: imports relativos entre arquivos da lista branca saem com
// ?v=<hash> (cache imutável também para three.module/three.core), o <head> pré-carrega
// a árvore de módulos e o texto sai em brotli no nível máximo.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const zlib=require("node:zlib");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-mod-"));
process.env.DB_PATH=path.join(temp,"mod.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const {assetUrl,modulePreloads}=require("../src/static-assets");
const {createHttp}=require("../src/http");
const c=require("../web/components");
const requestContext=require("../src/request-context");

let server,base;
const get=(url,headers={})=>fetch(base+url,{redirect:"manual",headers});
const raw=(url,headers={})=>new Promise((resolve,reject)=>{
  require("node:http").get(base+url,{headers},res=>{
    const chunks=[];
    res.on("data",chunk=>chunks.push(chunk));
    res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
  }).on("error",reject);
});
const esc=s=>s.replace(/[.?]/g,"\\$&");
test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{server.close();require("../src/store").db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("o blackhole.js servido importa o three com ?v= e o three.module importa o three.core com ?v=",async()=>{
  const bh=await (await get(assetUrl("motion/blackhole.js"),{"Accept-Encoding":"identity"})).text();
  assert.match(bh,new RegExp('import \\* as THREE from "'+esc(".."+assetUrl("vendor/three.module.min.js"))+'"'));
  const login=await (await get(assetUrl("motion/login-scene.js"),{"Accept-Encoding":"identity"})).text();
  assert.match(login,new RegExp('from "'+esc(".."+assetUrl("vendor/three.module.min.js"))+'"'));
  const three=await (await get(assetUrl("vendor/three.module.min.js"),{"Accept-Encoding":"identity"})).text();
  const core="./three.core.min.js?v="+assetUrl("vendor/three.core.min.js").split("?v=")[1];
  assert.ok(three.includes('}from"'+core+'"'),"import/export do three.core versionado");
  assert.ok(!three.includes('"./three.core.min.js"'),"nenhum import do three.core sem versão");
});

test("page() com modules emite modulepreload do módulo, do three.module e do three.core, sem repetir",()=>{
  const html=requestContext.run({session:null},()=>c.page({title:"Home",body:"<h1>X</h1>",
    modules:["motion/blackhole.js","motion/login-scene.js"]}));
  const head=html.slice(0,html.indexOf("</head>"));
  for(const file of ["motion/blackhole.js","motion/login-scene.js","vendor/three.module.min.js","vendor/three.core.min.js"]){
    const tag='<link rel="modulepreload" href="'+assetUrl(file)+'">';
    assert.equal(head.split(tag).length-1,1,file);
  }
  assert.deepEqual(modulePreloads("motion/blackhole.js"),[assetUrl("vendor/three.module.min.js"),assetUrl("vendor/three.core.min.js")]);
  // O <script type="module"> continua no fim do body.
  assert.match(html,new RegExp('<script type="module" src="'+esc(assetUrl("motion/blackhole.js"))+'"></script>.*</body>'));
  assert.doesNotMatch(head,/<script/);
});

test("JS versionado (inclusive o three.core) sai com Cache-Control immutable e brotli máximo",async()=>{
  for(const file of ["vendor/three.module.min.js","vendor/three.core.min.js"]){
    // node:http (e não fetch) para ler os bytes ainda comprimidos.
    // 1ª resposta: nunca espera o brotli 11 — sai na hora (brotli rápido) e já correta.
    const first=await raw(assetUrl(file),{"Accept-Encoding":"br"});
    assert.equal(first.status,200,file);
    // A versão rápida (brotli 5) não pode ficar guardada: sai com no-store. A máxima sai imutável.
    const max11=zlib.brotliCompressSync(zlib.brotliDecompressSync(first.body),{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:11,[zlib.constants.BROTLI_PARAM_SIZE_HINT]:zlib.brotliDecompressSync(first.body).length}});
    assert.equal(first.headers["cache-control"],first.body.length===max11.length?"public, max-age=31536000, immutable":"no-store",file);
    assert.equal(first.headers["content-encoding"],"br",file);
    const identity=Buffer.from(await (await get(assetUrl(file),{"Accept-Encoding":"identity"})).arrayBuffer());
    assert.ok(zlib.brotliDecompressSync(first.body).equals(identity),file);
    // Depois do preparo em segundo plano, passa a sair no brotli máximo (11).
    const max=zlib.brotliCompressSync(identity,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:11,[zlib.constants.BROTLI_PARAM_SIZE_HINT]:identity.length}});
    let body=first.body,last=first;
    for(let i=0;i<100&&body.length!==max.length;i++){
      await new Promise(r=>setTimeout(r,100));
      last=await raw(assetUrl(file),{"Accept-Encoding":"br"});
      body=last.body;
    }
    assert.match(last.headers["cache-control"],/immutable/,file+" (brotli 11 com cache de 1 ano)");
    assert.ok(zlib.brotliDecompressSync(body).equals(identity),file);
    assert.equal(body.length,max.length,file+" em brotli 11");
  }
  // Sem ?v continua no-cache (revalida por ETag).
  // (sem compressão: a 1ª resposta comprimida logo após o boot é a rápida, que sai com no-store)
  assert.match((await get("/vendor/three.core.min.js",{"Accept-Encoding":"identity"})).headers.get("cache-control"),/no-cache/);
});

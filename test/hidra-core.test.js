"use strict";
const test=require("node:test");
const assert=require("node:assert");
const core=require("../src/hidra-core");

const fake=(map)=>async url=>{const v=map[url];if(v===undefined)return {ok:false,status:404};
  if(typeof v==="object"&&!Buffer.isBuffer(v))return {ok:true,json:async()=>v};
  return {ok:true,status:200,body:(async function*(){yield Buffer.from(v);})()};};

test("hidra-core: índice válido e download juntando pedaços",async()=>{
  core._resetCache();
  const B=core.BASE;
  const f=fake({[B+"versao.json"]:{versao:"1.2.0",tamanho:6,sha256:"a".repeat(64),assinatura:"b".repeat(128),partes:["HIDRA-CORE-1.2.0.001","HIDRA-CORE-1.2.0.002"]},
    [B+"HIDRA-CORE-1.2.0.001"]:Buffer.from("abc"),[B+"HIDRA-CORE-1.2.0.002"]:Buffer.from("def")});
  const inf=await core.info(f);
  assert.equal(inf.version,"1.2.0");
  const out=[];let head=null,ended=false;
  const res={destroyed:false,writeHead:(c,h)=>{head=h;},write:c=>{out.push(c);return true;},end:()=>{ended=true;},destroy(){this.destroyed=true;},once(){}};
  await core.stream(res,inf,h=>h,f);
  assert.equal(Buffer.concat(out).toString(),"abcdef");
  assert.ok(ended);
  assert.equal(head["X-BlackHole-App-Versao"],"1.2.0");assert.equal(head["X-BlackHole-App-Assinatura"],"b".repeat(128));
  assert.match(head["Content-Disposition"],/HIDRA-CORE-Setup-1\.2\.0\.exe/);
});

test("hidra-core: recusa nome de pedaço estranho e corta download maior",async()=>{
  core._resetCache();
  const B=core.BASE;
  assert.equal(await core.info(fake({[B+"versao.json"]:{versao:"1.2.0",tamanho:3,partes:["../servidor.js"]}})),null);
  core._resetCache();
  const f=fake({[B+"versao.json"]:{versao:"1.2.0",tamanho:2,partes:["HIDRA-CORE-1.2.0.001"]},[B+"HIDRA-CORE-1.2.0.001"]:Buffer.from("abc")});
  const inf=await core.info(f);
  const res={destroyed:false,writeHead(){},write:()=>true,end(){throw new Error("não devia terminar");},destroy(){this.destroyed=true;},once(){}};
  const err=console.error;console.error=()=>{};
  await core.stream(res,inf,h=>h,f);
  console.error=err;
  assert.ok(res.destroyed);
});

test("hidra-core: painel do bot",()=>{
  const {_test}=require("../src/discord");
  const p=_test.hidraCorePanel("https://x",{version:"1.2.0"});
  assert.equal(p.components[0].components[0].data.url,"https://x/launcher");
  assert.match(p.embeds[0].data.footer.text,/1\.2\.0/);
});

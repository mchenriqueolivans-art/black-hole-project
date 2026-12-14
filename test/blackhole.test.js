"use strict";
// Fase 5 do Plano Mestre: a cena 3D do buraco negro. O WebGL em si roda no
// navegador (conferido à parte); aqui garantimos a entrega do módulo, a marcação
// do hero com fallback, o <script type="module"> e a CSP compatível.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-bh-"));
process.env.DB_PATH=path.join(temp,"bh.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const {assetUrl}=require("../src/static-assets");
const {createHttp}=require("../src/http");
const c=require("../web/components");
const requestContext=require("../src/request-context");
const BH=fs.readFileSync(path.join(__dirname,"..","web","motion","blackhole.js"),"utf8");

let server,base;
const get=(url,headers={})=>fetch(base+url,{redirect:"manual",headers});
test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{server.close();require("../src/store").db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("o módulo do buraco negro é servido como JavaScript, com cache imutável",async()=>{
  const url=assetUrl("motion/blackhole.js");
  assert.match(url,/^\/motion\/blackhole\.js\?v=[a-f0-9]{16}$/);
  // Sem compressão: logo após o boot a 1ª resposta comprimida é a rápida (brotli 5), que sai com no-store de propósito.
  const r=await get(url,{"Accept-Encoding":"identity"});
  assert.equal(r.status,200);
  assert.match(r.headers.get("content-type"),/javascript/);
  assert.match(r.headers.get("cache-control"),/immutable/);
});

test("o hero monta o contêiner com fallback e carrega o módulo do Three.js",()=>{
  const html=requestContext.run({session:null},()=>c.page({
    title:"Home",body:c.blackHoleHero("<h1>Boas-Vindas ao VOID</h1>"),modules:["motion/blackhole.js"]}));
  assert.match(html,/data-blackhole/,"contêiner da cena");
  assert.match(html,/class="bh-bh"/,"tem o fundo estático de CSS (fallback)");
  assert.match(html,/aria-hidden="true"/,"a cena é decorativa para leitores de tela");
  assert.match(html,new RegExp('<script type="module" src="'+assetUrl("motion/blackhole.js").replace(/[.?]/g,"\\$&")+'">'));
  // O módulo vem DEPOIS das libs clássicas; three é importado pelo próprio módulo, não como <script>.
  assert.doesNotMatch(html,/<script[^>]*vendor\/three/,"three não entra como script global");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
});

test("módulos só entram quando a página pede (não poluem outras telas)",()=>{
  const semModulo=requestContext.run({session:null},()=>c.page({title:"X",body:"<h1>Sem 3D</h1>"}));
  assert.doesNotMatch(semModulo,/type="module"/);
  assert.doesNotMatch(semModulo,/blackhole\.js/);
});

test("a CSP permite o que o Three.js precisa, sem afrouxar o resto",async()=>{
  const csp=(await get("/")).headers.get("content-security-policy");
  assert.match(csp,/worker-src 'self' blob:/,"workers do Three.js");
  assert.match(csp,/connect-src 'self'/);
  assert.match(csp,/script-src 'self'/);
  assert.doesNotMatch(csp,/unsafe-inline|unsafe-eval|https:\/\//);
});

test("o código da cena importa o Three.js local, exporta mount e trata ausência de WebGL",()=>{
  assert.match(BH,/import \* as THREE from "\.\.\/vendor\/three\.module\.min\.js"/,"importa o three fixado no projeto");
  assert.match(BH,/export \{mount\}/);
  assert.doesNotMatch(BH,/bh-reduce|matchMedia\([^)]*prefers-reduced-motion/,"anima sempre: sem modo reduzido (decisão do dono)");
  assert.match(BH,/supportsWebGL/,"detecta ausência de WebGL");
  assert.match(BH,/is-static/,"cai no fallback estático quando não pode rodar");
  assert.match(BH,/IntersectionObserver/,"pausa fora da tela");
  assert.match(BH,/visibilitychange/,"pausa com a aba oculta");
  assert.match(BH,/setPixelRatio/,"limita o pixel ratio (orçamento de desempenho)");
  assert.match(BH,/dispose\(\)/,"libera memória da GPU ao destruir");
  // Não usa a build WebGPU nem recursos que a CSP bloquearia.
  assert.doesNotMatch(BH,/three\.webgpu/);
  assert.doesNotMatch(BH,/eval\(|new Function/);
});

"use strict";
// Fase 10 (rotas): loja/resgate no site e gestão no painel. O código vem de
// licensing (já testado); aqui garante-se acesso, CSRF e o fluxo de resgate.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-shop-"));
process.env.DB_PATH=path.join(temp,"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const lic=require("../src/licensing");
const {createHttp}=require("../src/http");

const ana="2222222222222222222",org="5555555555555555555";
let server,base,sAna,sOrg,productId;
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function api(url,who,body){return fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:who.cookie,"X-CSRF-Token":who.csrf,"Content-Type":"application/json"},body:JSON.stringify(body)});}
function form(url,who,fields){return fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:who.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...fields,csrf:who.csrf})});}
function freshCode(){const o=lic.createOrder(ana,"otimizador-pro");return lic.confirmOrderPayment(o.id,"mp-"+o.id).code;}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sAna=signIn(ana,"Ana",false);sOrg=signIn(org,"Org",true);
  productId=lic.createProduct({slug:"otimizador-pro",name:"Otimizador PRO",priceCents:1500}).id;
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("loja e resgate exigem conta; admin da loja é só da organização",async()=>{
  assert.equal((await get("/loja")).status,302);
  assert.equal((await get("/resgatar")).status,302);
  assert.equal((await get("/loja",sAna)).status,200);
  assert.equal((await get("/resgatar",sAna)).status,200);
  assert.equal((await get("/admin/loja",sAna)).status,403);
  assert.equal((await get("/admin/loja",sOrg)).status,200);
});

test("a loja destaca o P3ninha Otimizador e manda a compra para o site dele",async()=>{
  const html=await (await get("/loja",sAna)).text();
  assert.match(html,/P3ninha <span>Otimizador<\/span>/,"o destaque é o P3ninha Otimizador");
  assert.match(html,/href="https:\/\/p3ninha\.com\/checkout\?escolher=1&ref=DESCONTO" target="_blank" rel="noopener"/,"compra no site do P3ninha, em outra aba");
  assert.match(html,/href="\/resgatar"/,"quem já tem código continua resgatando aqui");
  assert.doesNotMatch(html,/\/loja\/comprar/,"a compra interna não aparece na vitrine");
  assert.doesNotMatch(html,/ style="/);
});

test("página de resgate traz o campo de código e carrega o script",async()=>{
  const html=await (await get("/resgatar",sAna)).text();
  assert.match(html,/data-bh-code/);
  assert.match(html,/ui\/redeem\.js/);
  assert.match(html,/action="\/resgatar"/,"fallback sem JS posta no servidor");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
});

test("resgate pela API: CSRF obrigatório, funciona uma vez, falha na segunda",async()=>{
  const code=freshCode();
  const noCsrf=await fetch(base+"/api/me/redeem",{method:"POST",headers:{Cookie:sAna.cookie,"Content-Type":"application/json"},body:JSON.stringify({code})});
  assert.equal(noCsrf.status,403);
  const ok=await api("/api/me/redeem",sAna,{code});
  assert.equal(ok.status,200);
  const data=await ok.json();
  assert.equal(data.ok,true);
  assert.equal(data.product.slug,"otimizador-pro");
  const again=await api("/api/me/redeem",sAna,{code});
  assert.equal(again.status,400);
  assert.equal((await again.json()).error,"redeem_failed");
});

test("resgate sem JavaScript (POST /resgatar) mostra página de sucesso",async()=>{
  const code=freshCode();
  const r=await form("/resgatar",sAna,{code});
  assert.equal(r.status,200);
  assert.match(await r.text(),/Código válido|resgatad/i);
  // Código errado volta erro, sem página de sucesso.
  const bad=await form("/resgatar",sAna,{code:"VOID-AAAA-AAAA-AAAA"});
  assert.equal(bad.status,400);
});

test("painel: criar produto e revogar código funcionam pelo visual novo",async()=>{
  const create=await form("/admin/produto",sOrg,{name:"Otimizador Lite",slug:"otimizador-lite",price:"9.90",description:"Básico"});
  assert.equal(create.status,302);
  assert.ok(lic.product("otimizador-lite"),"produto criado");
  // Revogar um código emitido.
  const o=lic.createOrder(ana,"otimizador-pro");
  lic.confirmOrderPayment(o.id,"mp-rev");
  const revoke=await form("/admin/codigo/revogar",sOrg,{id:String(o.id)});
  assert.equal(revoke.status,302);
  assert.equal(lic.codeStatusByOrder(o.id).status,"revoked");
  // Membro não cria produto.
  assert.equal((await form("/admin/produto",sAna,{name:"X",slug:"x",price:"1"})).status,403);
});

test("cartão de produto: setas só aparecem quando há mais de uma foto",()=>{
  const {merchCard}=require("../web/components/shop");
  const one=merchCard(["kit-masc-branco-1","Camisa <b>","vestuario","Linha"]);
  assert.equal((one.match(/data-shop-shot/g)||[]).length,1);
  assert.doesNotMatch(one,/data-shop-step|data-shop-gallery|bh-shop-dots/);
  assert.doesNotMatch(one,/<b>/,"nome do produto escapado");
  const two=merchCard([["kit-masc-preto-1","kit-masc-preto-2"],"Kit","feminino","Linha"]);
  assert.equal((two.match(/data-shop-shot/g)||[]).length,2);
  assert.equal((two.match(/data-shop-shot hidden/g)||[]).length,1,"só a primeira foto começa visível");
  assert.match(two,/data-shop-step="-1"/);assert.match(two,/data-shop-step="1"/);
  assert.equal((two.match(/<i[ >]/g)||[]).length,2,"um pontinho por foto");
  assert.match(merchCard(["kit-masc-branco-1","Kit","feminino","Linha","retrato"]),/data-shop-shape="retrato"/,"foto em pé (modelo de corpo inteiro)");
  assert.doesNotMatch(two,/ style="/);
});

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

test("loja é vitrine aberta; resgate antigo e admin da loja seguem protegidos",async()=>{
  const vitrine=await get("/loja");
  assert.equal(vitrine.status,200);
  assert.doesNotMatch(await vitrine.text(),/name="csrf"/,"visitante não recebe formulário");
  assert.equal((await get("/loja",sAna)).status,200);
  assert.equal((await get("/resgatar",sAna)).status,404,"o endereço do resgate foi apagado (dono, 2026-12-05)");
  assert.equal((await get("/admin/loja",sAna)).status,403);
  assert.equal((await get("/admin/loja",sOrg)).status,200);
});

test("vitrine nova: destaque troca de produto, Hermes com planos, programas por último; sem NoPing nem P3ninha",async()=>{
  const html=await (await get("/loja",sAna)).text();
  for(const id of ["hermes","hidra","anuncie"])assert.match(html,new RegExp(`data-st-show="${id}"`),"cartãozinho "+id);
  assert.ok(html.includes("Seu anúncio <span>aqui</span>"),"espaço de anúncio no lugar da Coleção");
  assert.ok(html.includes('href="https://mail.google.com/mail/?view=cm&amp;fs=1&amp;to=mchenrique.olivans%40gmail.com&amp;su='),"e-mail abre o Gmail no navegador");
  assert.ok(html.includes('data-ad-copy="mchenrique.olivans@gmail.com"'),"botão de copiar o e-mail");
  assert.doesNotMatch(html,/href="mailto:/,"sem mailto: (nem todo PC tem programa de e-mail)");
  assert.ok(html.includes('href="https://wa.me/5573981907374?text='),"botão de WhatsApp");
  assert.ok(html.includes("<summary>Contrate-nos</summary>"),"Contrate-nos no Hidra");
  assert.match(html,/<summary>Contrate-nos<\/summary>\s*<div class="bh-hd-pop" role="dialog"/,"Contrate-nos abre um painel flutuante");
  assert.doesNotMatch(html.replace(/<[^>]+>/g," "),/98190|olivans/,"e-mail e número só no link, não escritos na tela");
  assert.doesNotMatch(html,/data-st-show="mochila"|Página do Hidra/,"sem Mochila no destaque e sem botão Página do Hidra");
  assert.doesNotMatch(html,/data-shop-step|data-shop-gallery|kit-casaco-fem-4|kit-masc-preto-2/,"uma foto por card, sem setas, sem as fotos tiradas");
  assert.equal((html.match(/class="bh-st-card" data-shop-cat=/g)||[]).length,10,"10 cards de roupas e acessórios");
  assert.match(html,/data-st-pane="hermes"/);
  assert.doesNotMatch(html,/name="plano"|R\$ 34,58/,"a loja não mostra planos nem preço (dono, 6 Dez): isso é no checkout");
  assert.match(html,/class="bh-lj-hud"/,"vidro animado do Modo de Jogo");
  assert.match(html,/href="\/otimizador" data-st-next/,"botão abre a página do Optimizer");
  assert.match(html,/Pix em breve/,"com o Mercado Pago desligado, o botão diz a verdade");
  assert.match(html,/Diagnóstico do PC<\/b>/);
  assert.doesNotMatch(html,/Diagnóstico em PDF/);
  assert.match(html,/data-shop-filter="programas"/);
  assert.ok(html.indexOf("<h3>Mochila</h3>")<html.indexOf("<h3>HIDRA Optimizer</h3>"),"programas por último na grade");
  assert.doesNotMatch(html,/P3ninha|NoPing|nopi\.ng/i,"parceiros antigos saíram");
  assert.doesNotMatch(html,/\/resgatar/,"o site não oferece mais resgate de código");
  assert.doesNotMatch(html,/ style="/);
  const visitante=await (await get("/loja")).text();
  assert.match(visitante,/Entrar com Discord para comprar/);
  assert.doesNotMatch(visitante,/name="csrf"/);
});

test("planos do Hermes: sem Mercado Pago ligado nenhuma cobrança começa",async()=>{
  const {HERMES_SLUGS}=require("../web/components/shop");
  for(const slug of HERMES_SLUGS)assert.ok(lic.product(slug),"produto "+slug+" cadastrado pela migração 35");
  assert.equal(lic.product("hermes-1-ano").price_cents,27990);
  assert.equal(lic.product("hermes-30-dias").price_cents,3458);
  const compra=await form("/loja/comprar",sAna,{slug:"hermes-1-ano"});
  assert.notEqual(compra.status,302,"sem Mercado Pago ligado, nenhuma cobrança começa");
  const carteira=await form("/loja/carteira",sAna,{slug:"hermes-1-ano"});
  assert.equal(carteira.status,302);
  assert.equal(carteira.headers.get("location"),"/loja?erro=saldo#destaque","sem saldo, a carteira recusa (a URL leva só a chave)");
  assert.equal(lic.myOrders(ana).filter(o=>/hermes/i.test(o.product_name||"")).length,0);
});

test("resgate de código não existe mais no site: API e formulário recusam",async()=>{
  const code=freshCode();
  const viaApi=await api("/api/me/redeem",sAna,{code});
  assert.equal(viaApi.status,404);
  const viaForm=await form("/resgatar",sAna,{code});
  assert.equal(viaForm.status,404);
});

test("painel: criar produto funciona; aba e rota de códigos não existem mais",async()=>{
  const create=await form("/admin/produto",sOrg,{name:"Otimizador Lite",slug:"otimizador-lite",price:"9.90",description:"Básico"});
  assert.equal(create.status,302);
  assert.ok(lic.product("otimizador-lite"),"produto criado");
  assert.equal((await form("/admin/codigo/revogar",sOrg,{id:"1"})).status,404);
  const painel=await (await get("/admin/loja?aba=codigos",sOrg)).text();
  assert.doesNotMatch(painel,/Códigos emitidos|aba=codigos/);
  // Membro não cria produto.
  assert.equal((await form("/admin/produto",sAna,{name:"X",slug:"x",price:"1"})).status,403);
});

test("cartão de produto: setas só aparecem quando há mais de uma foto",()=>{
  const {merchCard}=require("../web/components/shop");
  const one=merchCard(["kit-masc-branco-1","Camisa <b>","vestuario","Linha"]);
  assert.equal((one.match(/data-shop-shot/g)||[]).length,1);
  assert.doesNotMatch(one,/data-shop-step|data-shop-gallery|bh-shop-dots/);
  assert.doesNotMatch(one,/<b>/,"nome do produto escapado");
  const two=merchCard([["kit-casaco-masc-1","kit-casaco-masc-2"],"Kit","feminino","Linha"]);
  assert.equal((two.match(/data-shop-shot/g)||[]).length,2);
  assert.equal((two.match(/data-shop-shot hidden/g)||[]).length,1,"só a primeira foto começa visível");
  assert.match(two,/data-shop-step="-1"/);assert.match(two,/data-shop-step="1"/);
  assert.equal((two.match(/<i[ >]/g)||[]).length,2,"um pontinho por foto");
  assert.match(merchCard(["kit-masc-branco-1","Kit","feminino","Linha","retrato"]),/data-shop-shape="retrato"/,"foto em pé (modelo de corpo inteiro)");
  assert.doesNotMatch(two,/ style="/);
});

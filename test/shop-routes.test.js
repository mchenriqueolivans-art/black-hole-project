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
  assert.equal((await get("/resgatar")).status,302);
  assert.equal((await get("/loja",sAna)).status,200);
  const antigo=await get("/resgatar",sAna);
  assert.equal(antigo.status,302,"a tela de resgate foi aposentada");
  assert.equal(antigo.headers.get("location"),"/loja");
  assert.equal((await get("/admin/loja",sAna)).status,403);
  assert.equal((await get("/admin/loja",sOrg)).status,200);
});

test("o Hermes Optimizer é o cartão da categoria Aplicativos; sem NoPing nem P3ninha",async()=>{
  const html=await (await get("/loja",sAna)).text();
  assert.match(html,/data-shop-filter="aplicativos"/,"filtro Aplicativos na loja");
  assert.match(html,/class="bh-shop-prod bh-shop-prod--app bh-shop-app--hermes" data-shop-cat="aplicativos"/,"cartão em destaque do app");
  assert.match(html,/<h3>Hermes Optimizer<\/h3>/);
  assert.match(html,/<h3>Hidra AC<\/h3>/,"Hidra AC ao lado do Hermes");
  assert.ok(html.indexOf("<h3>Hidra AC</h3>")<html.indexOf("Kit Masculino Preto"),"aplicativos antes das roupas");
  assert.match(html,/bh-shop-window--card/,"janela de vidro animada no quadro");
  assert.doesNotMatch(html,/bh-shop-hero/,"o destaque grande saiu");
  assert.doesNotMatch(html,/P3ninha|NoPing|nopi\.ng/i,"parceiros antigos saíram");
  assert.doesNotMatch(html,/shop-afiliado/,"painel de afiliado do P3ninha saiu");
  assert.match(html,/cursor-fogo\.js/,"efeito do cursor (raio) continua na loja");
  assert.doesNotMatch(html,/\/resgatar/,"o site não oferece mais resgate de código");
  assert.doesNotMatch(html,/value="otimizador-pro"/,"produto avulso do otimizador não vira compra na vitrine");
  assert.doesNotMatch(html,/ style="/);
});

test("planos do Hermes: o link do app escolhe plano e pagamento; pagamento desligado não cobra",async()=>{
  const {HERMES_SLUGS}=require("../web/components/shop");
  for(const slug of HERMES_SLUGS)assert.ok(lic.product(slug),"produto "+slug+" cadastrado pela migração 35");
  assert.equal(lic.product("hermes-1-ano").price_cents,27990);
  assert.equal(lic.product("hermes-30-dias").price_cents,3458);

  // Oculto no site por enquanto (dono, 2026-12-03): nem a página nem o link do app mostram os planos.
  const shop=require("../web/components/shop");
  assert.equal(shop.HERMES_VISIBLE,false);
  const oculto=await (await get("/loja?produto=hermes-3-meses&pagamento=cartao",sAna)).text();
  assert.doesNotMatch(oculto,/id="hermes"|hermes-3-meses/,"Hermes oculto na loja");

  // A seção continua pronta para quando for ligada.
  const products=lic.products({activeOnly:true});
  const html=shop.hermesSection({csrf:"t"},products,{produto:"hermes-3-meses",pagamento:"cartao",visible:true});
  assert.match(html,/value="hermes-3-meses" checked/);
  assert.match(html,/value="cartao" checked/);
  assert.match(html,/Pagamento em breve/,"com o Mercado Pago desligado, o botão diz a verdade");
  assert.match(html,/Economize 33%/,"1 ano: R\$ 23,33/mês contra R\$ 34,58");
  assert.match(shop.hermesSection({csrf:"t"},products,{visible:true}),/value="hermes-1-ano" checked/,"sem link, o plano anual vem marcado");
  const visitante=shop.hermesSection(null,products,{produto:"hermes-15-dias",visible:true});
  assert.match(visitante,/href="\/entrar\?next=%2Floja%3Fproduto%3Dhermes-15-dias%26pagamento%3Dpix%23hermes"/,"visitante entra e volta ao plano");
  assert.doesNotMatch(visitante,/name="csrf"/);

  const compra=await form("/loja/comprar",sAna,{slug:"hermes-1-ano"});
  assert.notEqual(compra.status,302,"sem Mercado Pago ligado, nenhuma cobrança começa");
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
  const two=merchCard([["kit-masc-preto-1","kit-masc-preto-2"],"Kit","feminino","Linha"]);
  assert.equal((two.match(/data-shop-shot/g)||[]).length,2);
  assert.equal((two.match(/data-shop-shot hidden/g)||[]).length,1,"só a primeira foto começa visível");
  assert.match(two,/data-shop-step="-1"/);assert.match(two,/data-shop-step="1"/);
  assert.equal((two.match(/<i[ >]/g)||[]).length,2,"um pontinho por foto");
  assert.match(merchCard(["kit-masc-branco-1","Kit","feminino","Linha","retrato"]),/data-shop-shape="retrato"/,"foto em pé (modelo de corpo inteiro)");
  assert.doesNotMatch(two,/ style="/);
});

"use strict";
// Segurança do dinheiro (2026-12-06): pedido da loja pago duas vezes, estorno do pagamento certo,
// auditoria de produto, produto de graça na carteira e CPF mascarado em /admin/afiliados.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-loja-"));
process.env.DB_PATH=path.join(temp,"l.sqlite");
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
const wallet=require("../src/wallet");
const mp=require("../src/mercadopago");
const {createHttp}=require("../src/http");

const ana="2222222222222222222",org="5555555555555555555";
let server,base,sOrg;
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const form=(url,who,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:who.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...fields,csrf:who.csrf})});
const paid=(orderId,id,extra={})=>({id,external_reference:lic.ORDER_REF(orderId),status:"approved",transaction_amount:15,currency_id:"BRL",live_mode:false,...extra});

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  community.syncDiscordProfile({id:ana,username:"ana",global_name:"Ana",avatar:null});
  sOrg=signIn(org,"Org",true);
  lic.createProduct({slug:"otimizador-pro",name:"Otimizador PRO",priceCents:1500});
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("item 8: o link de pagamento da loja vence em 30 minutos",()=>{
  const before=Date.now();
  const p=mp.buildOrderPreference({slug:"otimizador-pro",name:"Otimizador PRO",price_cents:1500},{id:7});
  assert.equal(p.body.expires,true);
  const to=Date.parse(p.body.expiration_date_to);
  assert.ok(to>=before+29*60000&&to<=Date.now()+31*60000,"vence em ~30 min");
  assert.ok(Date.parse(p.body.expiration_date_from)<=Date.now());
});

test("item 8: segundo pagamento aprovado do mesmo pedido vai para revisão auditada",()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  assert.equal(lic.applyVerifiedOrderPayment(paid(o.id,"111")).kind,"code-issued");
  const second=lic.applyVerifiedOrderPayment(paid(o.id,"222"));
  assert.equal(second.kind,"review");
  assert.equal(second.reason,"second-payment");
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='order.payment.review' AND entity_id=? AND actor='222' AND metadata='second-payment'",o.id));
  assert.equal(lic.order(o.id).payment_id,"111","o pedido continua ligado ao primeiro pagamento");
  assert.equal(lic.applyVerifiedOrderPayment(paid(o.id,"111")).kind,"unchanged","webhook repetido do mesmo pagamento");
  assert.equal(store.row("SELECT COUNT(*) n FROM license_codes WHERE order_id=?",o.id).n,1);
});

test("item 8: estornar o pagamento em dobro não revoga a licença; estornar o que pagou revoga",()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  lic.applyVerifiedOrderPayment(paid(o.id,"333"));
  lic.applyVerifiedOrderPayment(paid(o.id,"444"));
  const other=lic.applyVerifiedOrderPayment(paid(o.id,"444",{status:"refunded"}));
  assert.equal(other.kind,"review");
  assert.equal(other.reason,"refund-of-other-payment");
  assert.equal(lic.order(o.id).status,"paid","pedido continua pago");
  assert.equal(lic.codeStatusByOrder(o.id).status,"active","licença continua");
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='order.payment.review' AND entity_id=? AND metadata='refund-of-other-payment:refunded'",o.id));
  assert.equal(lic.applyVerifiedOrderPayment(paid(o.id,"333",{status:"charged_back"})).kind,"revoked");
  assert.equal(lic.order(o.id).status,"refunded");
  // Pedido sem pagamento gravado (aprovação perdida): o estorno ainda revoga.
  const o2=lic.createOrder(ana,"otimizador-pro");
  lic.confirmOrderPayment(o2.id,null);
  assert.equal(lic.order(o2.id).payment_id,null);
  assert.equal(lic.applyVerifiedOrderPayment(paid(o2.id,"555",{status:"refunded"})).kind,"revoked");
});

test("item 30: criar produto e ligar/desligar produto ficam na auditoria com quem fez",async()=>{
  const r=await form("/admin/produto",sOrg,{name:"Produto Auditado",slug:"produto-auditado",price:"12,50",category:"item"});
  assert.equal(r.status,302);
  const p=lic.product("produto-auditado");
  const created=store.row("SELECT * FROM audit_logs WHERE event='product.created' AND entity_id=?",p.id);
  assert.equal(created.actor,org);
  assert.deepEqual(JSON.parse(created.metadata),{slug:"produto-auditado",price_cents:1250,category:"item"});
  assert.equal((await form("/admin/produto/ativar",sOrg,{id:String(p.id),active:"0"})).status,302);
  const toggled=store.row("SELECT * FROM audit_logs WHERE event='product.active' AND entity_id=? ORDER BY id DESC",p.id);
  assert.equal(toggled.actor,org);
  assert.deepEqual(JSON.parse(toggled.metadata),{slug:"produto-auditado",de:1,para:0});
  assert.equal(lic.product(p.id).active,0);
});

test("item 30: a carteira nunca compra produto de graça",()=>{
  const me="2444444444444444444";
  community.syncDiscordProfile({id:me,username:"gratis",global_name:"Grátis",avatar:null});
  store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at) VALUES(?,?,?,CURRENT_TIMESTAMP)",me,5000,"approved");
  lic.createProduct({slug:"hermes-gratis",name:"Hermes de graça",priceCents:0});
  assert.throws(()=>wallet.buyWithWallet(me,"hermes-gratis"),/indisponível/);
  assert.equal(store.row("SELECT COUNT(*) n FROM orders WHERE discord_id=?",me).n,0,"nenhum pedido criado");
});

test("item 29: /admin/afiliados mostra o CPF mascarado (CPF inteiro só no Cofre)",async()=>{
  store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key) VALUES(?,?,?)",ana,1500,"529.982.247-25");
  const r=await fetch(base+"/admin/afiliados",{redirect:"manual",headers:{Cookie:sOrg.cookie}});
  assert.equal(r.status,200);
  const html=await r.text();
  assert.doesNotMatch(html,/529\.982\.247-25/);
  assert.doesNotMatch(html,/52998224725/);
  assert.match(html,/529\.\*\*\*\.\*\*\*-25/);
});

test("compra direta: o Mercado Pago cobra o preço do PEDIDO (com desconto), não o da tabela",()=>{
  const p=mp.buildOrderPreference({slug:"otimizador-pro",name:"Otimizador PRO",price_cents:1500},{id:9,price_cents:1425});
  assert.equal(p.body.items[0].unit_price,14.25);
  const o=lic.createOrder(ana,"otimizador-pro",{discountCents:75});
  assert.equal(o.price_cents,1425);
  assert.equal(lic.applyVerifiedOrderPayment(paid(o.id,"9001425",{transaction_amount:14.25})).kind,"code-issued");
});

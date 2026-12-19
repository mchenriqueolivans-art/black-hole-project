"use strict";
// Fase 10: loja do Otimizador. O coração anti-burla — código gerado só na
// confirmação, uso único, idempotente, estorno revoga, só o hash no banco.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-lic-"));
process.env.DB_PATH=path.join(temp,"l.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="3333333333333333333";

const community=require("../src/community");
const store=require("../src/store");
const lic=require("../src/licensing");

const ana="2222222222222222222",bia="4444444444444444444";
let productId;
test.before(()=>{
  community.syncDiscordProfile({id:ana,username:"ana",global_name:"Ana",avatar:null});
  community.syncDiscordProfile({id:bia,username:"bia",global_name:"Bia",avatar:null});
  productId=lic.createProduct({slug:"otimizador-pro",name:"Otimizador PRO",description:"Turbo",priceCents:1500}).id;
});
test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("produto: validação de slug, nome e preço",()=>{
  assert.throws(()=>lic.createProduct({slug:"X X",name:"N",priceCents:10}),/Slug/);
  assert.throws(()=>lic.createProduct({slug:"ok",name:"A",priceCents:10}),/Nome/);
  assert.throws(()=>lic.createProduct({slug:"ok",name:"Nome",priceCents:-1}),/Preço/);
  assert.equal(lic.product("otimizador-pro").name,"Otimizador PRO");
  // Os planos hermes-* vêm da migração 35; aqui só conta o produto criado neste teste.
  assert.deepEqual(lic.products({activeOnly:true}).map(p=>p.slug).filter(s=>!s.startsWith("hermes-")),["otimizador-pro","campeonato-1-real","hidra-controle-vitalicio","hidra-controle-7-dias"]);
});

test("pedido exige conta e produto ativo",()=>{
  assert.throws(()=>lic.createOrder("7777777777777777777","otimizador-pro"),/Entre com Discord/);
  assert.throws(()=>lic.createOrder(ana,"nao-existe"),/indisponível/);
  const o=lic.createOrder(ana,"otimizador-pro");
  assert.equal(o.status,"pending");
  assert.equal(o.price_cents,1500);
});

test("o código só nasce na confirmação do pagamento; antes disso não existe",()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  assert.equal(lic.codeStatusByOrder(o.id),null,"pedido pendente não tem código");
  const res=lic.confirmOrderPayment(o.id,"mp-pay-1");
  assert.equal(res.generated,true);
  assert.match(res.code,/^VOID-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/,"formato VOID-XXXX-XXXX-XXXX sem ambíguos");
  assert.equal(lic.order(o.id).status,"paid");
  assert.equal(lic.codeStatusByOrder(o.id).status,"active");
  // O banco guarda só o HASH; o texto do código não aparece em lugar nenhum.
  const dump=store.all("SELECT * FROM license_codes").map(r=>JSON.stringify(r)).join(" ");
  assert.doesNotMatch(dump,new RegExp(lic.normalize(res.code)),"texto do código não é persistido");
  assert.match(dump,new RegExp(lic.hashCode(res.code)),"o hash é persistido");
});

test("webhook repetido NÃO gera segundo código (idempotência)",()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  const first=lic.confirmOrderPayment(o.id,"mp-pay-2");
  assert.equal(first.generated,true);
  const again=lic.confirmOrderPayment(o.id,"mp-pay-2");
  assert.equal(again.generated,false);
  assert.equal(again.code,null,"a confirmação repetida não devolve o código de novo");
  assert.equal(store.row("SELECT COUNT(*) n FROM license_codes WHERE order_id=?",o.id).n,1,"um código por pedido");
});

test("resgate: funciona uma vez, com normalização; segunda vez falha",()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  const {code}=lic.confirmOrderPayment(o.id,"mp-pay-3");
  // Aceita com letras minúsculas e sem hífens.
  const messy=code.toLowerCase().replace(/-/g,"");
  const redeemed=lic.redeemCode(messy,bia);
  assert.equal(redeemed.product.slug,"otimizador-pro");
  assert.equal(lic.codeStatusByOrder(o.id).status,"used");
  assert.equal(store.row("SELECT redeemed_by FROM license_codes WHERE order_id=?",o.id).redeemed_by,bia);
  assert.throws(()=>lic.redeemCode(code,ana),/já foi resgatado/);
});

test("resgate recusa código inválido, formato errado e sem conta",()=>{
  assert.throws(()=>lic.redeemCode("abc",ana),/formato/i);
  assert.throws(()=>lic.redeemCode("VOID-AAAA-AAAA-AAAA",ana),/inválido ou inexistente/);
  const o=lic.createOrder(ana,"otimizador-pro");
  const {code}=lic.confirmOrderPayment(o.id,"mp-pay-4");
  assert.throws(()=>lic.redeemCode(code,"7777777777777777777"),/Entre com Discord/);
  assert.equal(lic.codeStatusByOrder(o.id).status,"active","tentativa sem conta não consome o código");
});

test("estorno revoga o código e impede o resgate",()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  const {code}=lic.confirmOrderPayment(o.id,"mp-pay-5");
  assert.equal(lic.revokeForPayment("mp-pay-5","chargeback"),true);
  assert.equal(lic.order(o.id).status,"refunded");
  assert.equal(lic.codeStatusByOrder(o.id).status,"revoked");
  assert.throws(()=>lic.redeemCode(code,bia),/revogado/);
  // Pedido estornado não volta a emitir código.
  assert.throws(()=>lic.confirmOrderPayment(o.id,"mp-pay-5"),/não está apto/);
});

test("pedido inexistente e auditoria das ações",()=>{
  assert.throws(()=>lic.confirmOrderPayment(99999,"x"),/não encontrado/);
  const events=store.all("SELECT DISTINCT event FROM audit_logs WHERE event LIKE 'license.%' OR event LIKE 'order.%'").map(r=>r.event).sort();
  assert.ok(events.includes("order.created"));
  assert.ok(events.includes("license.issued"));
  assert.ok(events.includes("license.redeemed"));
  assert.ok(events.includes("license.revoked"));
});

test("códigos emitidos aparecem no inventário do admin sem o texto",()=>{
  const list=lic.issuedCodes({limit:10});
  assert.ok(list.length>=1);
  assert.ok(list.every(c=>c.product_name&&c.order_id&&c.status));
  assert.ok(list.every(c=>!("code_hash" in c)||typeof c.code_hash==="undefined"),"a listagem não expõe o hash");
});

"use strict";
// Rodada de segurança (2026-12-12): comissão e bônus de convite na carência, cupom só gasto por pedido pago ou aberto,
// Cofre não fecha à mão saque que está no Asaas, e disputa de cartão ganha não derruba a licença.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-aud-")),"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup.com.br";
delete process.env.WALLET_HOLD_DAYS;delete process.env.COFRE_IDS;delete process.env.COFRE_REDEFINIR_SENHA;
const store=require("../src/store");
const community=require("../src/community");
const referrals=require("../src/referrals");
const lic=require("../src/licensing");
const hh=require("../src/afiliados-hh");
const cofre=require("../src/cofre");
const asaas=require("../src/asaas");

const DONO="1005627760485597236",SENHA="Cofre-Seguro-2026!";
const bia="6500000000000000101",caio="6500000000000000102";
for(const [id,n] of [[bia,"bia"],[caio,"caio"]])community.syncDiscordProfile({id,username:n,global_name:n});
if(!lic.product("hermes-30-dias"))lic.createProduct({slug:"hermes-30-dias",name:"HIDRA Optimizer · 30 dias",priceCents:3458});
test.before(()=>{cofre.setPassword(DONO,SENHA,SENHA);});

test("comissão liberada fica na carência: entra no saldo, mas não dá para sacar na hora",()=>{
  store.run(`INSERT INTO affiliate_commissions(discord_id,buyer_discord_id,product,paid_cents,rate_pct,amount_cents,status,release_at)
    VALUES(?,?,'hermes',3000,20,600,'liberada',0)`,bia,caio);
  const b=referrals.balance(bia);
  assert.equal(b.available,600,"a comissão conta no saldo");
  assert.equal(b.withdrawable,0,"mas ainda não é sacável");
  store.run("UPDATE affiliate_commissions SET created_at=datetime('now','-200 days') WHERE discord_id=?",bia);
  assert.equal(referrals.balance(bia).withdrawable,600,"depois da carência libera");
});

test("cupom: pedido cancelado devolve o cupom; pedido aberto ou pago segura",()=>{
  const code=Object.keys(hh.CUPONS)[0];
  const o1=lic.createOrder(caio,"hermes-30-dias");
  hh.usarCupom(code,caio,o1.id);
  assert.match(hh.quote(caio,"hermes-30-dias",code).error,/já usou/,"pedido aberto segura o cupom");
  assert.throws(()=>hh.usarCupom(code,caio,o1.id),/já usou/);
  store.run("UPDATE orders SET status='cancelled' WHERE id=?",o1.id);
  assert.equal(hh.quote(caio,"hermes-30-dias",code).error,"","checkout que falhou devolve o cupom");
  const o3=lic.createOrder(caio,"hermes-30-dias");
  hh.usarCupom(code,caio,o3.id);
  store.run("UPDATE orders SET created_at=datetime('now','-2 hours') WHERE id=?",o3.id);
  const o2=lic.createOrder(caio,"hermes-30-dias");
  hh.usarCupom(code,caio,o2.id);
  assert.equal(lic.order(o3.id).status,"cancelled","o pedido velho do cupom não pode mais ser pago");
  store.run("UPDATE orders SET status='paid' WHERE id=?",o2.id);
  assert.match(hh.quote(caio,"hermes-30-dias",code).error,/já usou/,"pago gasta de vez");
});

test("Cofre não recusa nem marca pago um saque que já foi para o Asaas",()=>{
  const wid=Number(store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key,paying_at,paying_by) VALUES(?,?,?,CURRENT_TIMESTAMP,?)",
    bia,1000,"529.982.247-25",DONO).lastInsertRowid);
  store.run("INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,?,?)",
    "asaas:saque:"+wid,JSON.stringify({wid,cents:1000,state:"enviado",tid:"x"}),"teste",Date.now());
  for(const acao of ["recusar","pagar"])
    assert.throws(()=>cofre.decideWithdrawal(DONO,SENHA,wid,acao),e=>e.code==="asaas-em-andamento",acao);
  assert.equal(store.row("SELECT status FROM referral_withdrawals WHERE id=?",wid).status,"requested");
});

test("Asaas: qualquer estado de contestação revoga; volta a RECEIVED avisa o dono",()=>{
  const o=lic.createOrder(bia,"hermes-30-dias");
  lic.confirmOrderPayment(o.id,"asaas-pay_abc12345");
  const pay=status=>({id:"pay_abc12345",status,value:34.58,externalReference:"wc-order-"+o.id});
  asaas.applyVerifiedPayment(pay("CHARGEBACK_DISPUTE"));
  assert.equal(lic.order(o.id).status,"refunded","sem ter visto o CHARGEBACK_REQUESTED, ainda revoga");
  asaas.applyVerifiedPayment(pay("AWAITING_CHARGEBACK_REVERSAL"));
  assert.equal(lic.order(o.id).status,"refunded");
  const back=asaas.applyVerifiedPayment(pay("RECEIVED"));
  assert.equal(back.reason,"chargeback-revertido");
});

test("webhook do Asaas: falha ao processar libera o evento para o reenvio",()=>{
  assert.equal(asaas.firstTime("evt_1"),true);
  assert.equal(asaas.firstTime("evt_1"),false);
  asaas.forget("evt_1");
  assert.equal(asaas.firstTime("evt_1"),true);
});

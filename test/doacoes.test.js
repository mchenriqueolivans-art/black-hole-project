"use strict";
// Doar para um jogador (dono, 13 Dez 2026): saldo na hora, Pix vira doação ao cair, estorno desfaz.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-doar-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const wallet=require("../src/wallet");
const referrals=require("../src/referrals");
const doacoes=require("../src/doacoes");
const {SENHA,comSenha}=require("./apoio-senha");
const senha={senha:SENHA};

let n=0;
const user=()=>{const id="65000000000000"+(1000+(++n));community.syncDiscordProfile({id,username:"d"+n,global_name:"Doa "+n});return id;};
const fakeMp={checkoutDeposit:async dep=>({preferenceId:"pref-"+dep.id,url:"https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref-"+dep.id})};
const pay=(dep,cents,extra={})=>({id:9100+dep,external_reference:"wc-dep-"+dep,status:"approved",transaction_amount:cents/100,currency_id:"BRL",live_mode:false,...extra});

test("doar com saldo: sai de quem doa, entra em quem recebe e fica na carência para sacar",async()=>{
  const a=user(),b=user();
  const d=await wallet.startDeposit(a,"30",{mp:fakeMp});
  wallet.applyVerifiedDeposit(pay(d.id,3000));
  assert.throws(()=>doacoes.give(a,a,"5"),/você mesmo/);
  assert.throws(()=>doacoes.give(a,"65000000000009999","5"),/não encontrado/);
  assert.throws(()=>doacoes.give(a,b,"0,50"),/mínima/);
  assert.throws(()=>doacoes.give(a,b,"10"),/cadastre seu CPF e sua senha/);
  comSenha(a);
  assert.throws(()=>doacoes.give(a,b,"10",{senha:"739164"}),/Senha errada/);
  assert.equal(referrals.balance(a).available,3000,"sem a senha certa nada sai");
  assert.throws(()=>doacoes.give(a,b,"40",senha),/Saldo insuficiente/);
  doacoes.give(a,b,"10",senha);
  assert.equal(referrals.balance(a).available,2000);
  const rb=referrals.balance(b);
  assert.equal(rb.available,1000);
  assert.equal(rb.withdrawable,0,"doação recebida espera a carência");
});

test("doar por Pix: o depósito vira doação ao cair e o estorno desfaz",async()=>{
  const a=user(),b=user();
  await assert.rejects(doacoes.startPix(a,b,"2",{mp:fakeMp}),/mínima/);
  const r=await doacoes.startPix(a,b,"15",{mp:fakeMp});
  assert.match(r.url,/^https:\/\//);
  assert.equal(store.row("SELECT donate_to FROM wallet_deposits WHERE id=?",r.id).donate_to,b);
  assert.equal(wallet.applyVerifiedDeposit(pay(r.id,1500)).kind,"deposit-credited");
  assert.equal(referrals.balance(a).available,0,"o Pix passou direto para quem recebe");
  assert.equal(referrals.balance(b).available,1500);
  wallet.applyVerifiedDeposit(pay(r.id,1500,{status:"refunded"}));
  assert.equal(referrals.balance(a).available,0);
  assert.equal(referrals.balance(b).available,0,"estorno tira a doação de quem recebeu");
  assert.equal(store.row("SELECT status FROM wallet_donations WHERE deposit_id=?",r.id).status,"reversed");
});

test("segurança: doação recebida na carência não é doada adiante; estorno só trava saque de quem ficou sem saldo",async()=>{
  const a=user(),b=user(),c=user();
  const r=await doacoes.startPix(a,b,"20",{mp:fakeMp});
  wallet.applyVerifiedDeposit(pay(r.id,2000));
  comSenha(b);
  assert.throws(()=>doacoes.give(b,c,"5",senha),/Saldo insuficiente/,"b não repassa o que ainda está na carência");
  // b tem saldo próprio já liberado e um saque aberto; o estorno da doação não pode recusar esse saque.
  const own=await wallet.startDeposit(b,"50",{mp:fakeMp});
  wallet.applyVerifiedDeposit(pay(own.id,5000));
  store.run("UPDATE wallet_deposits SET approved_at=datetime('now','-30 days') WHERE id=?",own.id);
  store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key,status) VALUES(?,?,?,'requested')",b,1000,"12345678909");
  wallet.applyVerifiedDeposit(pay(r.id,2000,{status:"refunded"}));
  assert.equal(store.row("SELECT status FROM referral_withdrawals WHERE discord_id=?",b).status,"requested");
});

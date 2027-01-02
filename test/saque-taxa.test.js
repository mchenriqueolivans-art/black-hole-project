"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-saque-taxa-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
delete process.env.SAQUE_TAXA_PCT;delete process.env.WALLET_HOLD_DAYS;
process.chdir(temporary);
const community=require("../src/community");
const store=require("../src/store");
const referrals=require("../src/referrals");
const asaas=require("../src/asaas");
const {SENHA,comSenha}=require("./apoio-senha");
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

test("saque sem taxa por padrão (dono, 29 Dez 2026); com SAQUE_TAXA_PCT=5 o saldo perde o pedido e o Pix vai com o valor menos a taxa",()=>{
 const id="740000000000000001";community.syncDiscordProfile({id,username:"saq",global_name:"Saq"});
 store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at) VALUES(?,?,'approved',datetime('now','-30 days'))",id,20000);
 assert.equal(referrals.withdrawalFeePct(),0);assert.equal(referrals.withdrawalFee(10000),0);
 process.env.SAQUE_TAXA_PCT="5";assert.equal(referrals.withdrawalFeePct(),5);
 comSenha(id,"529.982.247-25");
 const wid=referrals.requestWithdrawal(id,{amount:"100",pixKey:"529.982.247-25",senha:SENHA});
 const w=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
 assert.equal(w.amount_cents,10000);assert.equal(w.fee_cents,500);assert.equal(referrals.payoutCents(w),9500);
 assert.equal(referrals.balance(id).available,10000,"sai do saldo o valor pedido");
 // Asaas reserva e valida o Pix com o valor líquido
 referrals.startPayout(wid,"dono");
 asaas.reservePayout(store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid),"dono");
 assert.equal(asaas.payoutState(wid).cents,9500,"Pix do Asaas com o valor líquido");
 // SAQUE_TAXA_PCT troca a taxa; fora de 0–20 volta para o padrão (sem taxa)
 process.env.SAQUE_TAXA_PCT="0";assert.equal(referrals.withdrawalFee(10000),0);
 process.env.SAQUE_TAXA_PCT="50";assert.equal(referrals.withdrawalFeePct(),0);
 delete process.env.SAQUE_TAXA_PCT;
});

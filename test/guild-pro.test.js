"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-pro-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.chdir(temporary);
const community=require("../src/community");
const store=require("../src/store");
const gt=require("../src/guild-teams");
const referrals=require("../src/referrals");
const wallet=require("../src/wallet");
const identity=require("../web/components/identity");
let counter=0;
function user(){const id=String(760000000000000000n+BigInt(++counter));community.syncDiscordProfile({id,username:"pro"+counter,global_name:"Pro "+counter});return id;}
function guild(){const owner=user();const {guild:g}=community.createGuild(owner,"Pro "+counter,"P"+counter,"x","valorant");return {g,owner};}
function deposit(id,cents){return Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at) VALUES(?,?,'approved',CURRENT_TIMESTAMP)",id,cents).lastInsertRowid);}
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

test("Pro pago (15 Dez): saldo, 30 dias, renovar soma, selo de verificado e o dobro de vagas",()=>{
 const {g,owner}=guild(),price=gt.proPriceCents();
 assert.equal(price,2990);
 assert.throws(()=>gt.payPro(g.id,owner),/Saldo insuficiente/);
 const other=user();deposit(other,10000);
 assert.throws(()=>gt.payPro(g.id,other),/líder/i);
 assert.equal(identity.verifiedBadge(community.account(owner)),"");
 assert.equal(community.guildMemberLimit("valorant",g.id),12);
 deposit(owner,10000);
 const a=gt.payPro(g.id,owner);
 assert.equal(a.plan.id,"pro");
 assert.equal(referrals.balance(owner).available,10000-price);
 const d1=new Date(a.renews_at).getTime();
 assert.ok(Math.abs(d1-Date.now()-30*864e5)<60000);
 const b=gt.payPro(g.id,owner);
 assert.ok(Math.abs(new Date(b.renews_at).getTime()-d1-30*864e5)<5000,"renovar soma 30 dias ao vencimento");
 assert.equal(referrals.balance(owner).available,10000-2*price);
 assert.match(identity.verifiedBadge(community.account(owner)),/líder de guilda Pro/);
 assert.equal(community.guildMemberLimit("valorant",g.id),24);
 assert.throws(()=>gt.subscribe(g.id,owner,"livre"),/vale até o vencimento/);
 // venceu: some o selo e as vagas extras
 store.run("UPDATE guild_plans SET renews_at=? WHERE guild_id=?",new Date(Date.now()-1000).toISOString(),g.id);
 assert.equal(gt.plan(g.id).id,"livre");
 assert.equal(identity.verifiedBadge(community.account(owner)),"");
 assert.equal(community.guildMemberLimit("valorant",g.id),12);
});

test("Pix do Pro: depósito cai e paga; estorno do Pix tira o pagamento e os dias",()=>{
 const {g,owner}=guild(),price=gt.proPriceCents();
 const dep=deposit(owner,price);
 const row=store.row("SELECT * FROM wallet_deposits WHERE id=?",dep);
 store.run("UPDATE wallet_deposits SET plan_guild_id=? WHERE id=?",g.id,dep);
 gt.payPro(g.id,owner,{depositId:dep});
 assert.equal(gt.plan(g.id).id,"pro");
 assert.equal(referrals.balance(owner).available,0);
 // estorno: o depósito sai e o saldo ficaria negativo
 store.run("UPDATE wallet_deposits SET status='reversed' WHERE id=?",dep);
 const revoked=gt.reverseProForChargeback(row,()=>referrals.balance(owner).available>=0);
 assert.equal(revoked.length,1);
 assert.equal(referrals.balance(owner).available,0);
 assert.equal(gt.plan(g.id).id,"livre","os 30 dias saem");
});

test("página do plano mostra preço, pagar com saldo e o selo nos benefícios",()=>{
 const {g,owner}=guild();deposit(owner,5000);
 const page=require("../web/components/guild-teams").planPage(community.guild(g.id),{userId:owner,csrf:"c".repeat(64)});
 const html=typeof page==="string"?page:JSON.stringify(page);
 assert.match(html,/R\$ 29,90/);
 assert.match(html,/action="\/guildas\/plano\/pagar"/);
 assert.match(html,/Selo de verificado no perfil do líder/);
 assert.doesNotMatch(html,/\[R\$ VALOR\]|\[X\]%/);
});

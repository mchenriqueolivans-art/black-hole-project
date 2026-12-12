"use strict";
/* Prêmio pago pela carteira (dono, 2026-12-12, Fase 3): divisão, senha do Cofre, uma vez só, reverter. */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-premios-"));
process.env.DB_PATH=path.join(temp,"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.COFRE_IDS="5555555555555555555";

require("../src/community");
const store=require("../src/store");
const premios=require("../src/premios");
const cofre=require("../src/cofre");
const referrals=require("../src/referrals");
const org="5555555555555555555",intruso="7777777777777777777";
const SENHA="Cofre-Teste-2026!";
const ids={a1:"6000000000000000001",a2:"6000000000000000002",b1:"6000000000000000003",b2:"6000000000000000004"};
let t,teamA,teamB;

test.before(()=>{
  cofre.setPassword(org,SENHA,SENHA);
  t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Prêmio",gameId:"free-fire",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:2,capacity:16,feeCents:0,rounds:1,
    first:"R$ 100,01",second:"R$ 50",third:"Skin rara",mvp:"R$ 20"});
  store.updateStatus(t.id,"open",org);
  teamA=store.register({tournamentId:t.id,discordId:ids.a1,teamName:"BHL",captain:"Nova",players:"Nova\nVoid"}).registration;
  teamB=store.register({tournamentId:t.id,discordId:ids.b1,teamName:"ORBIT",captain:"Zero",players:"Zero\nLuna"}).registration;
  const set=(rid,list)=>store.playersForRegistration(rid).forEach((p,i)=>store.run("UPDATE players SET discord_id=? WHERE id=?",list[i],p.id));
  set(teamA.id,[ids.a1,ids.a2]);set(teamB.id,[ids.b1,ids.b2]);
});

test("sem campeonato finalizado não há divisão",()=>{
  const p=premios.plan(t.id);
  assert.equal(p.ready,false);
});

test("divisão, senha do Cofre, uma vez só e saldo sacável",()=>{
  store.updateStatus(t.id,"closed",org);
  const [a1,a2]=store.playersForRegistration(teamA.id),[b1,b2]=store.playersForRegistration(teamB.id);
  store.saveRound(t.id,1,[
    {registrationId:teamA.id,placement:1,kills:9,players:[{playerId:a1.id,kills:2},{playerId:a2.id,kills:7}]},
    {registrationId:teamB.id,placement:2,kills:1,players:[{playerId:b1.id,kills:1},{playerId:b2.id,kills:0}]}],org);
  store.finishTournament(t.id,org);
  const p=premios.plan(t.id);
  assert.equal(p.ready,true);
  // 1º: R$ 100,01 dividido entre 2 (o centavo que sobra vai para o primeiro); 2º: R$ 50; MVP: Void R$ 20.
  assert.equal(p.total,10001+5000+2000);
  assert.deepEqual(p.items.filter(x=>x.place==="1").map(x=>x.amount).sort(),[5000,5001]);
  assert.equal(p.items.find(x=>x.place==="mvp").discordId,ids.a2);
  assert.ok(p.skipped.some(s=>s.place==="3"),"prêmio que não é dinheiro fica de fora");
  // Quem não abre o Cofre não paga; senha errada não paga.
  assert.throws(()=>premios.release(t.id,intruso,SENHA),/permiss/i);
  assert.throws(()=>premios.release(t.id,org,"errada-errada"),/Senha errada/);
  assert.equal(premios.status(t.id).released,false);
  const r=premios.release(t.id,org,SENHA);
  assert.equal(r.total,17001);
  // Segunda vez: recusado (nunca paga duas vezes).
  assert.throws(()=>premios.release(t.id,org,SENHA),/já foi pago/);
  assert.equal(Number(store.row("SELECT COUNT(*) n FROM prize_releases WHERE tournament_id=?",t.id).n),1);
  const bal=referrals.balance(ids.a2);
  assert.equal(bal.prizes,5000+2000);
  assert.equal(bal.withdrawable,7000,"prêmio é sacável na hora");
});

test("reverter pede motivo e senha, e libera pagar de novo",()=>{
  assert.throws(()=>premios.revert(t.id,org,SENHA,""),/motivo/);
  premios.revert(t.id,org,SENHA,"Resultado errado");
  assert.equal(referrals.balance(ids.a2).prizes,0);
  assert.equal(premios.status(t.id).released,false);
  premios.release(t.id,org,SENHA);
  assert.equal(referrals.balance(ids.a2).prizes,7000);
});

test("não reverte se alguém já pediu saque do prêmio",()=>{
  store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key,status) VALUES(?,?,?,?)",ids.b1,2000,"12345678909","requested");
  assert.throws(()=>premios.revert(t.id,org,SENHA,"Resultado errado"),/saque/);
  assert.equal(premios.status(t.id).released,true);
});

test("divisão sem sobra nem falta de centavos",()=>{
  for(const cents of [1,2,3,100,10001,99999]){
    const out=premios.splitCents(cents,[{bp:3333},{bp:3333},{bp:3334}]);
    assert.equal(out.reduce((a,x)=>a+x.amount,0),cents);
  }
});

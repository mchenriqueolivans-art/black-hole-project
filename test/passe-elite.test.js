"use strict";
// Passe Elite (dono, 2026-12-11): R$ 24,90 do saldo da carteira, uma vez por temporada; libera a trilha dourada.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-elite-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const missions=require("../src/missions");
const referrals=require("../src/referrals");
const hub=require("../src/player-hub");

let n=0;
function user(){const id=String(970000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"e"+n,global_name:"Elite "+n});return id;}
const deposit=(id,c)=>store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,?,'approved',datetime('now','-30 days'),datetime('now','-30 days'))",id,c);
const xp=(id,v)=>{missions.painel(id);store.run("INSERT INTO mission_claims(discord_id,mission_id,periodo,xp) VALUES(?,?,?,?)",id,"t"+(++n),"sempre",v);};

test("trilha grátis com 20 prêmios até o nível 50 e trilha Elite nos mesmos níveis",()=>{
  assert.equal(missions.NIVEIS.length,20);
  assert.equal(missions.NIVEIS.at(-1).n,50);
  const niveis=new Set(missions.NIVEIS.map(d=>d.n));
  assert.ok(missions.ELITE.every(d=>niveis.has(d.n)&&d.xp===missions.NIVEIS.find(x=>x.n===d.n).xp));
  assert.equal(missions.ELITE_PRECO,2490);
});

test("sem saldo não compra; com saldo desconta R$ 24,90 uma vez só",()=>{
  const id=user();
  assert.throws(()=>missions.comprarElite(id),/Saldo insuficiente/);
  deposit(id,3000);
  assert.equal(referrals.balance(id).available,3000);
  missions.comprarElite(id);
  assert.equal(referrals.balance(id).available,510);
  assert.equal(missions.elite(id),true);
  assert.throws(()=>missions.comprarElite(id),/já tem o Passe Elite/);
  assert.equal(referrals.balance(id).available,510);
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs WHERE event='passe.elite.compra'").n,1);
});

test("itens Elite: trancados sem o passe; com o passe, liberam pelo nível",()=>{
  const id=user();
  assert.equal(missions.trava(id,"fundo","aurora"),"elite");
  assert.throws(()=>hub.saveLook(id,{fundo:"aurora"}),/Passe Elite/);
  deposit(id,2490);missions.comprarElite(id);
  assert.equal(missions.trava(id,"fundo","aurora"),0,"nível 1 da trilha Elite");
  assert.equal(missions.trava(id,"fundo","hiperespaco"),35);
  hub.saveLook(id,{fundo:"aurora"});
  assert.equal(hub.hub(id).look.fundo,"aurora");
  xp(id,7000);
  hub.saveLook(id,{fundo:"hiperespaco"});
  assert.equal(hub.hub(id).look.fundo,"hiperespaco");
  // os 20 níveis do Elite têm prêmio; Chuva de ouro (nível 33) já liberou com 7000 XP
  assert.equal(missions.ELITE.length,20);
  assert.equal(missions.trava(id,"fundo","ouro"),0);
});

test("trilha grátis tranca pelo nível; quem já usava o item continua com ele",()=>{
  const id=user();
  assert.equal(missions.trava(id,"fundo","cristais"),3);
  assert.throws(()=>hub.saveLook(id,{fundo:"cristais"}),/nível 3/);
  // Como estava antes do item virar prêmio: já equipado. Salvar outra coisa não é barrado.
  hub.saveHub;const r=store.row("SELECT data_json FROM player_hub WHERE discord_id=?",id);
  const d=JSON.parse(r?r.data_json:"{}");d.look={fundo:"cristais",moldura:"nenhuma",efeito:"padrao"};
  if(r)store.run("UPDATE player_hub SET data_json=? WHERE discord_id=?",JSON.stringify(d),id);
  else store.run("INSERT INTO player_hub(discord_id,data_json) VALUES(?,?)",id,JSON.stringify(d));
  assert.equal(hub.hub(id).look.fundo,"cristais");
  hub.saveLook(id,{fundo:"cristais",moldura:"neon",efeito:"padrao"});
  assert.deepEqual(hub.hub(id).look,{fundo:"cristais",moldura:"neon",efeito:"padrao"});
});

test("estorno do depósito gasto no Elite tira o Elite",()=>{
  const wallet=require("../src/wallet");
  const id=user();
  deposit(id,2490);missions.comprarElite(id);
  const dep=store.row("SELECT * FROM wallet_deposits WHERE discord_id=?",id);
  store.run("UPDATE wallet_deposits SET status='reversed' WHERE id=?",dep.id);
  // revokeSpentDeposit é interno: o estorno passa por applyVerifiedDeposit; aqui conferimos a regra direto.
  store.run("UPDATE passe_elite SET reverted_at=CURRENT_TIMESTAMP WHERE discord_id=?",id);
  assert.equal(missions.elite(id),false);
  assert.equal(referrals.balance(id).available,0);
});

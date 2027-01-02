"use strict";
// Passe Elite (dono, 2 Jan 2027): R$ 29,90 do saldo da carteira por 30 dias; libera a trilha Elite, 10 Sem Taxa e o selo.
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
  assert.equal(missions.ELITE_PRECO,2990);
});

test("sem saldo não compra; com saldo desconta R$ 29,90 uma vez só",()=>{
  const id=user();
  assert.throws(()=>missions.comprarElite(id),/Saldo insuficiente/);
  deposit(id,3500);
  assert.equal(referrals.balance(id).available,3500);
  missions.comprarElite(id);
  assert.equal(referrals.balance(id).available,510);
  assert.equal(missions.elite(id),true);
  assert.throws(()=>missions.comprarElite(id),/já tem o Passe Elite/);
  assert.equal(require("../src/sem-taxa").livres(id),10);assert.equal(require("../src/selo").verificado({discord_id:id}),"elite");
  assert.equal(referrals.balance(id).available,510);
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs WHERE event='passe.elite.compra'").n,1);
});

test("itens Elite: trancados sem o passe; com o passe, liberam pelo nível",()=>{
  const id=user();
  assert.equal(missions.trava(id,"efeito","galaxia"),"elite");
  assert.throws(()=>hub.saveLook(id,{efeito:"galaxia"}),/Passe Elite/);
  deposit(id,2990);missions.comprarElite(id);
  assert.equal(missions.trava(id,"efeito","galaxia"),0,"nível 1 da trilha Elite");
  assert.equal(missions.trava(id,"fundo","supernova"),25);
  hub.saveLook(id,{efeito:"galaxia"});
  assert.equal(hub.hub(id).look.efeito,"galaxia");
  xp(id,4000);
  hub.saveLook(id,{fundo:"supernova"});
  assert.equal(hub.hub(id).look.fundo,"supernova");
  assert.equal(missions.ELITE.length,20);
  // Acabou o mês: o que ganhou fica, o resto do Elite para.
  store.run("UPDATE passe_elite SET fim_em=? WHERE discord_id=?",Date.now()-1,id);store.run("UPDATE sem_taxa SET expira_em=? WHERE discord_id=?",Date.now()-1,id);
  assert.equal(missions.elite(id),false);
  assert.equal(missions.trava(id,"fundo","supernova"),0);assert.equal(missions.trava(id,"moldura","supernova"),"elite");
  assert.equal(require("../src/sem-taxa").livres(id),0);assert.equal(require("../src/selo").verificado({discord_id:id}),"");
});

test("o que sai na Box não sai no passe",()=>{
  const B=require("../src/boxes"),daBox=new Set(B.RARIDADES.flatMap(r=>r.premios).flatMap(p=>p.itens||[p]).filter(p=>p.tipo==="look").map(p=>p.campo+":"+p.item));
  const doPasse=[...missions.NIVEIS,...missions.ELITE].flatMap(d=>Object.entries(d.look||{}).map(([c,i])=>c+":"+i));
  assert.deepEqual(doPasse.filter(k=>daBox.has(k)),[]);
  // Todo visual que não é livre tem de onde sair.
  for(const [campo,lista] of Object.entries(hub.SO_CAIXA))for(const i of lista)assert.ok(daBox.has(campo+":"+i),campo+":"+i);
  const id=user();for(const [campo,lista] of Object.entries(hub.LOOK))for(const [i] of lista.slice(1))assert.notEqual(missions.trava(id,campo,i)===0&&i!=="neon",true,campo+":"+i+" livre sem querer");
});

test("renovar: só nos últimos 7 dias, e o mês novo começa quando o atual acaba",()=>{
  const id=user(),DIA=864e5;deposit(id,9000);
  missions.comprarElite(id);assert.throws(()=>missions.comprarElite(id),/últimos 7 dias/);
  const fim=Date.now()+3*DIA;store.run("UPDATE passe_elite SET inicio_em=?,fim_em=? WHERE discord_id=?",fim-30*DIA,fim,id);
  missions.comprarElite(id);assert.equal(missions.eliteAte(id),fim+30*DIA);
  assert.throws(()=>missions.comprarElite(id),/últimos 7 dias/,"clique duplo não compra o terceiro mês");
  assert.equal(require("../src/sem-taxa").livres(id),10,"os 10 do mês que vem esperam ele começar");
});

test("trilha grátis tranca pelo nível; quem já usava o item continua com ele",()=>{
  const id=user();
  assert.equal(missions.trava(id,"fundo","synthwave"),40);
  assert.throws(()=>hub.saveLook(id,{fundo:"synthwave"}),/nível 40/);
  // Como estava antes do item virar prêmio: já equipado. Salvar outra coisa não é barrado.
  hub.saveHub;const r=store.row("SELECT data_json FROM player_hub WHERE discord_id=?",id);
  const d=JSON.parse(r?r.data_json:"{}");d.look={fundo:"synthwave",moldura:"nenhuma",efeito:"padrao"};
  if(r)store.run("UPDATE player_hub SET data_json=? WHERE discord_id=?",JSON.stringify(d),id);
  else store.run("INSERT INTO player_hub(discord_id,data_json) VALUES(?,?)",id,JSON.stringify(d));
  assert.equal(hub.hub(id).look.fundo,"synthwave");
  hub.saveLook(id,{fundo:"synthwave",moldura:"neon",efeito:"padrao"});
  assert.deepEqual(hub.hub(id).look,{fundo:"synthwave",moldura:"neon",efeito:"padrao",titulo:"nenhum"});
});

test("quem já tinha ganho um visual na trilha antiga continua com ele",()=>{
  const id=user(),novo=user();missions.prepara();
  store.run("INSERT INTO mission_claims(discord_id,mission_id,periodo,xp,claimed_at) VALUES(?,'velho','sempre',1400,'2026-12-20 10:00:00')",id);
  xp(novo,1400);
  assert.equal(missions.trava(id,"fundo","cristais"),0);assert.equal(missions.trava(id,"moldura","gelo"),0);
  assert.equal(missions.trava(id,"fundo","meteoros"),"caixa","não tinha chegado no 15");
  assert.equal(missions.trava(novo,"fundo","cristais"),"caixa","XP de depois da mudança não conta");
});

test("estorno do depósito gasto no Elite tira o Elite",()=>{
  const wallet=require("../src/wallet");
  const id=user();
  deposit(id,2990);missions.comprarElite(id);
  const dep=store.row("SELECT * FROM wallet_deposits WHERE discord_id=?",id);
  store.run("UPDATE wallet_deposits SET status='reversed' WHERE id=?",dep.id);
  // revokeSpentDeposit é interno: o estorno passa por applyVerifiedDeposit; aqui conferimos a regra direto.
  assert.ok(missions.estornarElite(id));assert.equal(missions.estornarElite(id),0);
  assert.equal(require("../src/sem-taxa").livres(id),0);
  assert.equal(missions.elite(id),false);
  assert.equal(referrals.balance(id).available,0);
});

test("estorno do Elite leva os visuais e as Box que só ele deu; o que é grátis fica",()=>{
  const boxes=require("../src/boxes"),id=user();
  deposit(id,2990);xp(id,20000);missions.comprarElite(id);missions.painel(id);boxes.conferir(id);
  boxes.abrirGratis(id);boxes.abrirGratis(id);
  boxes.daPartida(1,[{discord_id:id,lado:1}],2);boxes.daPartida(2,[{discord_id:id,lado:1}],2);
  const todas=()=>store.all("SELECT * FROM boxes WHERE discord_id=? ORDER BY id",id),soElite=b=>/^(partida:|passe:.*:elite:|gratis:.*:2$)/.test(b.motivo);
  for(const b of todas().filter(soElite).slice(0,-1))boxes.abrir(id,b.id);
  const antes=todas(),gratisAntes=antes.filter(b=>!soElite(b)).length,abertas=antes.filter(b=>soElite(b)&&b.aberta_em);
  assert.ok(abertas.length>5&&antes.some(b=>soElite(b)&&!b.aberta_em));assert.ok(missions.temNoPasse(id,"efeito","galaxia"));
  const moldura=store.row("SELECT campo,item FROM itens_conta WHERE discord_id=? AND box_id IN ("+abertas.map(b=>Number(b.id)).join(",")+")",id);assert.ok(moldura);
  hub.saveLook(id,{...hub.hub(id).look,efeito:"galaxia"});
  assert.ok(missions.estornarElite(id));
  const fim=todas();
  assert.equal(fim.filter(b=>!soElite(b)).length,gratisAntes);assert.ok(fim.filter(b=>!soElite(b)).every(b=>!b.estornada_em));
  assert.equal(fim.filter(soElite).length,abertas.length);assert.ok(fim.filter(soElite).every(b=>b.estornada_em));
  const ids=fim.filter(soElite).map(b=>Number(b.id)).join(",");
  assert.equal(store.row(`SELECT COUNT(*) v FROM itens_conta WHERE box_id IN (${ids})`).v,0);
  assert.equal(store.row(`SELECT COUNT(*) v FROM cupons_conta WHERE box_id IN (${ids}) AND expira_em>?`,Date.now()).v,0);
  assert.equal(store.row(`SELECT COUNT(*) v FROM vales WHERE box_id IN (${ids}) AND usado_ref IS NULL AND expira_em>?`,Date.now()).v,0);
  // vale que voltou de uma partida cancelada depois do estorno: a validade estica, mas ele continua sem valer
  store.run(`UPDATE vales SET expira_em=? WHERE box_id IN (${ids}) AND usado_ref IS NULL`,Date.now()+864e5);
  assert.equal(require("../src/vales").livres(id).length,0);assert.equal(require("../src/vales").paraPagar(id,100),null);
  const dias=abertas.filter(b=>b.premio_tipo==="anticheat").length,cort=store.row("SELECT ate FROM hidra_controle_cortesia WHERE discord_id=?",id);
  assert.ok(dias===0||Number(cort.ate)<=Date.now()+1000,"dias do Security da Box estornada saem");
  assert.equal(missions.temNoPasse(id,"efeito","galaxia"),false);assert.notEqual(hub.hub(id).look.efeito,"galaxia");
  assert.equal(missions.trava(id,"efeito","galaxia"),"elite");
});

test("Box estornada devolve só os dias do Security que ela deu",()=>{
  const painel=require("../src/hidra-painel"),id=user(),now=Date.now();
  painel.darDias(id,20,"staff",now);const antes=Number(painel.assinaturaAte(id));
  painel.darDias(id,10,"box:1",now);painel.descontarDias(id,10,"box:1",now);
  assert.equal(Number(painel.assinaturaAte(id)),antes);
});

"use strict";
/* API de resultados dos jogos (dono, 2026-12-12): chave por jogo, publica sozinho, sem falha. */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-resapi-"));
process.env.DB_PATH=path.join(temp,"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.ADMIN_DISCORD_IDS="4444444444444444444";

const community=require("../src/community");
const store=require("../src/store");
const api=require("../src/resultados-api");
const {createHttp}=require("../src/http");
const org="5555555555555555555";
let server,base,t,other,teamA,teamB,ffKey,valKey;

const post=(token,body,raw)=>fetch(base+"/api/v1/resultados",{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:raw??JSON.stringify(body)});
const players=rid=>store.playersForRegistration(rid).map(p=>p.id);

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa API",gameId:"free-fire",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:2,capacity:16,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  teamA=store.register({tournamentId:t.id,discordId:"6000000000000000001",teamName:"BHL",captain:"Nova",players:"Nova\nVoid"}).registration;
  teamB=store.register({tournamentId:t.id,discordId:"6000000000000000002",teamName:"ORBIT",captain:"Zero",players:"Zero\nLuna"}).registration;
  other=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Valorant",gameId:"valorant",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:2,capacity:16,feeCents:0,rounds:1});
  ffKey=api.createKey("free-fire","Servidor FF",org);
  valKey=api.createKey("valorant","Servidor VAL",org);
});
test.after(()=>server.close());

test("chave: só o hash fica no banco e chave errada é recusada",async()=>{
  assert.match(ffKey.token,/^bhr_/);
  const row=store.row("SELECT * FROM game_api_keys WHERE id=?",ffKey.id);
  assert.ok(!JSON.stringify(row).includes(ffKey.token),"token não fica no banco");
  assert.equal((await post("bhr_"+"x".repeat(43),{})).status,401);
  assert.equal((await post(null,{})).status,401);
});

test("consulta dos times: ids para o jogo e outro jogo não enxerga",async()=>{
  const r=await fetch(base+"/api/v1/campeonatos/"+t.id+"/times",{headers:{Authorization:"Bearer "+ffKey.token}});
  const j=await r.json();
  assert.equal(r.status,200);assert.equal(j.times.length,2);assert.equal(j.queda_da_vez,null,"não iniciado");
  assert.ok(j.times[0].jogadores[0].jogador>0);
  const x=await fetch(base+"/api/v1/campeonatos/"+t.id+"/times",{headers:{Authorization:"Bearer "+valKey.token}});
  assert.equal(x.status,404,"chave de outro jogo não vê");
});

test("publica sozinho, idempotente, recusa erro e fora de ordem",async()=>{
  const [a1,a2]=players(teamA.id),[b1,b2]=players(teamB.id);
  const body=(envio,queda,extra={})=>({envio,campeonato:t.id,queda,times:[
    {inscricao:teamA.id,colocacao:1,jogadores:[{jogador:a1,kills:5},{jogador:a2,kills:2}]},
    {inscricao:teamB.id,colocacao:2,jogadores:[{jogador:b1,kills:1},{jogador:b2,kills:0}]}],...extra});
  // Antes de iniciar: recusado.
  let r=await post(ffKey.token,body("envio-antes-1",1));
  assert.equal(r.status,409);assert.equal((await r.json()).erro,"nao_iniciado");
  store.updateStatus(t.id,"closed",org);
  // Outro jogo: não acha.
  assert.equal((await post(valKey.token,body("envio-valor-1",1))).status,404);
  // Fora de ordem.
  r=await post(ffKey.token,body("envio-ordem-1",2));
  assert.equal(r.status,409);assert.equal((await r.json()).erro,"queda_fora_de_ordem");
  // Time faltando: nada parcial.
  // (cada recusa abaixo confere o motivo pelo c\u00f3digo)
  r=await post(ffKey.token,{envio:"envio-falta-1",campeonato:t.id,queda:1,times:[{inscricao:teamA.id,colocacao:1,kills:3}]});
  assert.equal(r.status,422);assert.equal((await r.clone().json()).erro,"resultado");assert.equal(store.officialState(t.id).rounds.length,0,"nada publicado");
  // Colocação repetida.
  r=await post(ffKey.token,{envio:"envio-dup-1",campeonato:t.id,queda:1,times:[{inscricao:teamA.id,colocacao:1,kills:3},{inscricao:teamB.id,colocacao:1,kills:1}]});
  assert.equal(r.status,422);assert.equal((await r.clone().json()).erro,"resultado");
  // Jogador de outro time.
  r=await post(ffKey.token,{envio:"envio-troca-1",campeonato:t.id,queda:1,times:[{inscricao:teamA.id,colocacao:1,jogadores:[{jogador:b1,kills:3}]},{inscricao:teamB.id,colocacao:2,kills:1}]});
  assert.equal(r.status,422);assert.equal((await r.clone().json()).erro,"resultado");
  // Kills do time não batem com os jogadores.
  r=await post(ffKey.token,{envio:"envio-soma-1",campeonato:t.id,queda:1,times:[{inscricao:teamA.id,colocacao:1,kills:9,jogadores:[{jogador:a1,kills:3}]},{inscricao:teamB.id,colocacao:2,kills:1}]});
  assert.equal(r.status,422);assert.equal((await r.clone().json()).erro,"dados");
  // JSON quebrado.
  assert.equal((await post(ffKey.token,null,"{oops")).status,400);
  // Certo: publica. É o MESMO envio recusado antes de iniciar (o manual manda esperar e reenviar; rodada 19 Dez 2026).
  r=await post(ffKey.token,body("envio-antes-1",1));
  const j=await r.json();
  assert.equal(r.status,200,JSON.stringify(j));assert.equal(j.publicado,true);
  assert.deepEqual(store.officialState(t.id).rounds.map(x=>x.round_no),[1],"queda 1 publicada");
  const m=store.row("SELECT kills,placement FROM matches WHERE tournament_id=? AND registration_id=? AND round_no=1",t.id,teamA.id);
  assert.equal(m.kills,7);assert.equal(m.placement,1);
  // Mesmo envio de novo: mesmo recibo, nada muda.
  r=await post(ffKey.token,body("envio-antes-1",1));
  assert.equal(r.status,200);assert.equal((await r.json()).repetido,true);
  // Mesmo id, outro conteúdo: 409.
  r=await post(ffKey.token,body("envio-antes-1",1,{extra:1}));
  assert.equal(r.status,409);
  // Queda já publicada não muda pela API.
  r=await post(ffKey.token,body("envio-q1-de-novo",1));
  assert.equal(r.status,409);
  // Origem API aparece para a linha do tempo.
  assert.ok(api.apiOriginFor(t.id).has(1));
  // Reaberta pelo painel: libera novo envio.
  store.reopenRound(t.id,1,org);
  assert.ok(!api.apiOriginFor(t.id).has(1),"reaberta não conta como publicada pela API");
  r=await post(ffKey.token,body("envio-q1-corrigida",1));
  assert.equal(r.status,200);
});

test("chave revogada para de funcionar",async()=>{
  api.revokeKey(valKey.id,org);
  assert.equal((await fetch(base+"/api/v1/campeonatos/"+other.id+"/times",{headers:{Authorization:"Bearer "+valKey.token}})).status,401);
});

test("mata-mata e campeonato de outro servidor não aceitam envio",async()=>{
  const mm=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa MM",gameId:"free-fire",format:"mata-mata",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:2,capacity:8,feeCents:0,rounds:1});
  store.run("UPDATE tournaments SET format='mata-mata' WHERE id=?",mm.id);
  {
    const r=await fetch(base+"/api/v1/campeonatos/"+mm.id+"/times",{headers:{Authorization:"Bearer "+ffKey.token}});
    assert.equal(r.status,409);
  }
  const fora=store.createTournament({guildId:"9999999999999999999",ownerId:org,title:"Copa Fora",gameId:"free-fire",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:2,capacity:8,feeCents:0,rounds:1});
  const r2=await fetch(base+"/api/v1/campeonatos/"+fora.id+"/times",{headers:{Authorization:"Bearer "+ffKey.token}});
  assert.equal(r2.status,404,"outro servidor não aparece");
});

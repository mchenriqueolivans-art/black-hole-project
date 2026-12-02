"use strict";
// Regras do dono (2026-12-01):
//  - para colocar (capitanear) um time é obrigatório fazer parte de uma guilda do jogo;
//  - quando o campeonato começa, os jogadores não podem ser trocados (sala travada);
//  - o campeonato é finalizado manualmente, valendo só as quedas confirmadas.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-regras-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const squads=require("../src/squads");
const social=require("../src/social");

let n=0;
function user(){const id="61000000000000"+String(1000+(++n));community.syncDiscordProfile({id,username:"r"+n,global_name:"Jogador "+n});return id;}
function cup({size=2,cap=8,rounds=3}={}){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa "+(++n),startsAt:"2027-02-05T20:00",
    mode:size===1?"solo":"squad",teamSize:size,capacity:cap,feeCents:0,rounds});
  store.updateStatus(t.id,"open","1");
  return store.tournament(t.id);
}
const guildFor=id=>community.createGuild(id,"Guilda "+id.slice(-5),"G"+id.slice(-4),"","free-fire");

test("guilda não é obrigatória para montar time (dono, 2026-12-01 22:34)",()=>{
  const t=cup(),cap=user();
  const r=squads.createRoom(cap,t.id,"Sem Guilda");
  assert.ok(r.id,"abre a sala sem guilda");
});

test("campeonato iniciado: ninguém sai, é removido ou tem a escalação trocada",()=>{
  const t=cup(),cap=user(),mate=user();
  guildFor(cap);
  social.requestFriend(cap,"free-fire",mate);social.answerFriend(mate,"free-fire",cap,true);
  const r=squads.createRoom(cap,t.id,"Travado");
  const code=store.row("SELECT code FROM squad_rooms WHERE id=?",r.id).code;
  squads.joinByCode(mate,code);
  store.updateStatus(t.id,"closed","1");
  assert.throws(()=>squads.leave(mate,r.id),/travado/);
  assert.throws(()=>squads.kick(cap,r.id,mate),/travado/);
  assert.throws(()=>squads.joinByCode(user(),code),/não estão abertas/);
  assert.equal(squads.view(cap,r.id).room.status,"locked","a sala aparece travada");
});

test("código do Hidra AC na sala: só o próprio jogador, só com o campeonato começado (dono, 2026-12-02)",()=>{
  const t=cup(),cap=user(),mate=user(),outsider=user();
  social.requestFriend(cap,"free-fire",mate);social.answerFriend(mate,"free-fire",cap,true);
  const r=squads.createRoom(cap,t.id,"Com Hidra");
  squads.joinByCode(mate,store.row("SELECT code FROM squad_rooms WHERE id=?",r.id).code);
  assert.equal(squads.view(mate,r.id).me.hidra,true,"inscrições abertas: botão aparece travado");
  assert.equal(squads.view(mate,r.id).me.hidra_ready,false,"inscrições abertas: ainda não libera");
  assert.equal(squads.view(mate,r.id).slots[0].member.hidra_on,undefined,"inscrições abertas: sem selo do Hidra");
  assert.throws(()=>squads.hidraCode(mate,r.id),/libera quando o campeonato começar/);
  store.updateStatus(t.id,"closed","1");
  assert.equal(squads.view(mate,r.id).me.hidra,true,"campeonato começou: botão aparece para quem está no time");
  assert.equal(squads.view(mate,r.id).me.hidra_ready,true,"campeonato começou: botão libera");
  assert.equal(squads.view(mate,r.id).slots[0].member.hidra_on,false,"campeonato começou: selo mostra Hidra desligado");
  const a=squads.hidraCode(mate,r.id);
  assert.match(a.code,/^[A-Z0-9]{4}-[A-Z0-9]{4}$/,"código no mesmo formato do /hidra");
  assert.ok(a.expires_in>0&&a.expires_in<=10*60000,"vale 10 min");
  const row=store.row("SELECT discord_id FROM hidra_pair_codes WHERE used_at IS NULL ORDER BY created_at DESC LIMIT 1");
  assert.equal(row.discord_id,mate,"ligado à conta Discord de quem clicou");
  assert.throws(()=>squads.hidraCode(outsider,r.id),/Só quem está neste time/,"quem não é do time não pega");
  assert.ok(!JSON.stringify(squads.view(cap,r.id)).includes(a.code),"o código nunca vai na tela da sala");
});

test("finalizar manual: vale só o que foi confirmado e publica o resultado",()=>{
  const t=cup({size:1,cap:8,rounds:4});
  const regs=[user(),user(),user()].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Solo "+i,captain:"C"+i,players:"C"+i}).registration);
  store.updateStatus(t.id,"closed","1");
  assert.throws(()=>store.finishTournament(t.id,"1"),/pelo menos uma queda/);
  const rows=place=>regs.map((r,i)=>({registrationId:r.id,placement:place[i],kills:i}));
  store.saveRound(t.id,1,rows([1,2,3]),"1");
  assert.throws(()=>store.saveRound(t.id,3,rows([1,2,3]),"1"),/Lance primeiro a Queda 2/);
  store.saveRound(t.id,2,rows([2,1,3]),"1");
  assert.throws(()=>store.saveRound(t.id,1,rows([3,2,1]),"1"),/Lance primeiro a Queda 3/,"queda confirmada fica travada");
  const final=store.finishTournament(t.id,"1");
  assert.ok(final.publication,"resultado final publicado");
  assert.equal(store.tournament(t.id).rounds,2,"quedas não jogadas saem da conta");
  assert.throws(()=>store.finishTournament(t.id,"1"),/já foi finalizado/);
});

test("modo teste do painel: time de 1 jogador se inscreve e o campeonato inicia (dono, 2026-12-01)",()=>{
  const t=cup(),cap=user();
  const r=squads.createRoom(cap,t.id,"Solo Teste");
  squads.setPrize(cap,r.id,"equal");
  assert.throws(()=>squads.confirmFree(cap,r.id),/titular|time|jogador/i,"sem modo teste, falta gente");
  store.setTestMode(t.id,true,"1");
  const done=squads.confirmFree(cap,r.id);
  assert.equal(done.confirmed,true,"com modo teste, 1 jogador basta");
  store.updateStatus(t.id,"closed","1");
  assert.equal(store.tournament(t.id).status,"closed","inicia com 1 time");
});

test("dá para lançar as quedas e finalizar com 1 equipe só, com ou sem modo teste (dono, 2026-12-02)",()=>{
  const t=cup({size:1,cap:8,rounds:2});
  const reg=store.register({tournamentId:t.id,discordId:user(),teamName:"Solo Queda",captain:"Cap Solo",players:"Cap Solo"}).registration;
  store.updateStatus(t.id,"closed","1");
  const row=[{registrationId:reg.id,placement:1,kills:3}];
  store.saveRound(t.id,1,row,"1");
  assert.ok(store.finishTournament(t.id,"1").publication,"finaliza com 1 equipe");
});

test("painel: quedas com 1 time mesmo fora do modo teste; ADM confirma sala montando; excluir campeonato",()=>{
  const st=require("../src/store"),sq=require("../src/squads"),cm=require("../src/community");
  const {config:cfg}=require("../src/config");
  const id=()=>"7700000000000"+String(Math.floor(Math.random()*1e6)).padStart(6,"0");
  const owner=id(),cap=id();
  cm.syncDiscordProfile({id:owner,username:"dono"+owner.slice(-4),global_name:"Dono"});
  cm.syncDiscordProfile({id:cap,username:"cap"+cap.slice(-4),global_name:"Capitão Teste"});
  const t=st.createTournament({guildId:cfg.guildId,gameId:"free-fire",ownerId:owner,title:"Copa Excluir "+cap.slice(-4),startsAt:"2027-02-01T20:00",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:2,first:"R$ 10"});
  st.updateStatus(t.id,"open",owner);
  cm.createGuild(cap,"Guilda Ex "+cap.slice(-4),"E"+cap.slice(-4),"","free-fire");
  const room=sq.createRoom(cap,t.id,"Time Solo "+cap.slice(-4));
  st.updateStatus(t.id,"closed",owner);
  const out=sq.adminConfirm(room.id,owner);
  assert.ok(out.confirmed);
  assert.equal(st.tournament(t.id).status,"closed","volta a ficar fechado");
  assert.equal(st.registrations(t.id,true).length,1);
  st.saveRound(t.id,1,[{registrationId:out.registration_id,placement:1,kills:"3"}],owner);
  assert.ok(st.officialState(t.id).rounds.some(r=>r.round_no===1),"queda com 1 time homologada");
  st.deleteTournament(t.id,owner);
  assert.ok(!st.tournament(t.id),"campeonato apagado");
  assert.equal(st.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=?",t.id).n,0);
});

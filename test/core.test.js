"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const path=require("node:path");
const fs=require("node:fs");
const os=require("node:os");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"wc-tests-"));
process.env.DB_PATH=path.join(temp,"test.sqlite");
process.env.DISCORD_GUILD_ID="guild-test";
process.env.MP_CREDENTIAL_MODE="production";
// Os testes usam uma conta fictícia, independentemente das credenciais reais no .env.
process.env.MP_COLLECTOR_ID="123456789";
const {signatureValid,parseRoster,parseLocalDate,html}=require("../src/security");
const store=require("../src/store");
// Em produção as migrações rodam no boot (via community.js), ANTES de qualquer
// campeonato existir. Carregamos community aqui para reproduzir essa ordem: assim
// migrações de dados de uma-vez-só (ex.: v14) não afetam as fixtures criadas depois.
require("../src/community");
function newT(title,fee=0,capacity=3) {
  return store.createTournament({guildId:"guild-test",ownerId:"moderator",title,startsAt:"2027-01-01T18:30:00.000Z",mode:"squad",teamSize:4,capacity,feeCents:fee,rounds:3,vehicle:"Kuruma",first:"40",second:"Outro prêmio",mvp:"MVP"});
}
test("assinatura do webhook aceita apenas HMAC correto no prazo",()=>{
  const now=Date.now();const ts=String(now);const req="request-123";const id="55556666";const secret="chave-secreta";
  const signature=crypto.createHmac("sha256",secret).update(`id:${id};request-id:${req};ts:${ts};`).digest("hex");
  assert.equal(signatureValid({signature:`ts=${ts},v1=${signature}`,requestId:req,dataId:id,secret,now}),true);
  assert.equal(signatureValid({signature:`ts=${ts},v1=${signature}`,requestId:"spoof",dataId:id,secret,now}),false);
  assert.equal(signatureValid({signature:`ts=${ts},v1=${signature}`,requestId:req,dataId:id,secret,now:now+3600000}),false);
});
test("nomes e escalação rejeitam duplicação",()=>{
  assert.deepEqual(parseRoster("Derrota\nJogador B",4,"Derrota"),["Derrota","Jogador B"]);
  assert.throws(()=>parseRoster("Derrota\nderrota",4,"Derrota"),/repetidos/i);
  assert.match(html("<script>"),/&lt;script&gt;/);
});
test("datas válidas e inválidas",()=>{
  assert.equal(parseLocalDate("10/12/2027 15:30"),"2027-12-10T18:30:00.000Z");
  assert.throws(()=>parseLocalDate("31/02/2027 15:30"));
});
test("campeonatos, escalações, nomes de times e capacidade",()=>{
  const t=newT("Final de domingo",0,2);store.updateStatus(t.id,"open","moderator");
  const a=store.register({tournamentId:t.id,discordId:"user1",teamName:"ALFA",captain:"Derrota",players:"Derrota\nAAA\nBBB\nCCC"});
  assert.equal(a.registration.status,"confirmed");
  const again=store.register({tournamentId:t.id,discordId:"user1",teamName:"ALFA",captain:"Derrota",players:"Derrota"});
  assert.equal(again.registration.id,a.registration.id);
  assert.throws(()=>store.register({tournamentId:t.id,discordId:"user2",teamName:"alfa",captain:"Outro",players:"Outro"}),/existe.*nome/i);
  store.register({tournamentId:t.id,discordId:"user2",teamName:"BETA",captain:"Outro",players:"Outro"});
  assert.equal(store.counts(t.id).confirmed,2);
  assert.throws(()=>store.register({tournamentId:t.id,discordId:"user3",teamName:"GAMA",captain:"Terceiro",players:"Terceiro"}),/esgotadas/i);
  assert.equal(store.registrations(t.id,true)[0].players.length,4);
  assert.match(store.csvRows(t.id),/Derrota/);
});
test("pontuação rodada é recalculada sem duplicar",()=>{
  const t=newT("Pontos para campeonato");store.updateStatus(t.id,"open","moderator");
  const r=store.register({tournamentId:t.id,discordId:"user4",teamName:"DELTA",captain:"Capitao",players:"Capitao"}).registration;
  assert.equal(store.result(t.id,r.id,1,1,4,"moderator").score,16);
  assert.equal(store.result(t.id,r.id,1,2,4,"moderator").score,13);
  assert.equal(store.result(t.id,r.id,2,3,2,"moderator").score,9);
  assert.equal(store.standings(t.id)[0].points,22);
  assert.equal(store.standings(t.id)[0].rounds_played,2);
});
test("pagamento verificado, idempotência e recusa de valor incorreto",()=>{
  const t=newT("Final paga",500,2);store.run("UPDATE tournaments SET status=? WHERE id=?","open",t.id); // Dados sintéticos: exercício do reconciliador, não da abertura de inscrições.
  const rejected=store.register({tournamentId:t.id,discordId:"user5",teamName:"EQUIPE Z",captain:"Jogador Z",players:"Jogador Z"}).registration;
  assert.equal(rejected.status,"pending");
  const wrong=store.applyVerifiedPayment({id:10001,external_reference:`wc-reg-${rejected.id}`,status:"approved",currency_id:"BRL",transaction_amount:4,live_mode:true,collector_id:123456789});
  assert.equal(wrong.kind,"review");
  assert.equal(store.registration(rejected.id).status,"review");
  const r=store.register({tournamentId:t.id,discordId:"user6",teamName:"EQUIPE Y",captain:"Jogador Y",players:"Jogador Y"}).registration;
  const payment={id:10002,external_reference:`wc-reg-${r.id}`,status:"approved",currency_id:"BRL",transaction_amount:5,live_mode:true,collector_id:123456789};
  assert.equal(store.applyVerifiedPayment(payment).kind,"confirmed");
  assert.equal(store.applyVerifiedPayment(payment).kind,"unchanged");
  assert.equal(store.sales(t.id).revenue,500);
  assert.equal(store.applyVerifiedPayment({...payment,status:"refunded"}).kind,"reversed");
  assert.equal(store.registration(r.id).status,"refunded");
});
test("inscrição expirada não vira paga automaticamente",()=>{
  const t=newT("Tardios",500,2);store.run("UPDATE tournaments SET status=? WHERE id=?","open",t.id); // Cenário de pagamento histórico simulado.
  const r=store.register({tournamentId:t.id,discordId:"user7",teamName:"EQUIPE T",captain:"Jogador T",players:"Jogador T"}).registration;
  store.run("UPDATE registrations SET expires_at=? WHERE id=?",Date.now()-120000,r.id);
  store.expirePending();
  assert.equal(store.registration(r.id).status,"expired");
  const outcome=store.applyVerifiedPayment({id:10003,external_reference:`wc-reg-${r.id}`,status:"approved",currency_id:"BRL",transaction_amount:5,live_mode:true,collector_id:123456789});
  assert.equal(outcome.kind,"review");
  assert.equal(store.registration(r.id).status,"review");
});
test("edição administrativa preserva valores e registra escalação",()=>{
  const t=newT("Torneio editável");store.updateStatus(t.id,"open","moderator");
  const edit={title:"Torneio editado",startsAt:"2027-02-01T21:30:00.000Z",mode:"squad",teamSize:4,capacity:3,
    feeCents:0,rounds:4,vehicle:"Kuruma",first:"R$ 50",second:"Bônus",mvp:"Gift",banner:null};
  assert.equal(store.editTournament(t.id,edit,"moderator").title,"Torneio editado");
  const reg=store.register({tournamentId:t.id,discordId:"user8",teamName:"OUTRO TIME",captain:"Nova",players:"Nova\nVega"}).registration;
  store.editRoster(reg.id,"Nova\nVega\nAstra\nTiko","moderator");
  assert.equal(store.registrations(t.id,true)[0].players.length,4);
  assert.throws(()=>store.editTournament(t.id,{...edit,feeCents:500},"moderator"),/Não é possível alterar valor/i);
});
test("painéis públicos e administrativos são renderizados",()=>{
  const views=require("../web/views");
  const publicHtml=views.home();
  assert.match(publicHtml,/Campeonatos/);
  assert.match(publicHtml,/Fate Trigger/);
  assert.match(views.gameHub("legacy"),/Torneio editado/);
  assert.match(views.admin({username:"Equipe",csrf:"test".padEnd(64,"a")}),/Central de operações/);
  const t=store.tournaments()[0];
  assert.match(views.eventDetails(t),/Classificação geral/);
  assert.match(views.manageEvent(t,{username:"Equipe",csrf:"test".padEnd(64,"a")}),/Editar jogadores de uma equipe/);
});
test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

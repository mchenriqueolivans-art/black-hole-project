"use strict";
// Reabrir campeonato (dono, 2026-12-02): "refazer uma partida ou voltar pra inscrições caso o campeonato
// seja reiniciado por uso de xiter".
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-reabrir-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");

let n=0;
function user(){const id="62000000000000"+String(1000+(++n));community.syncDiscordProfile({id,username:"x"+n,global_name:"Jogador "+n});return id;}
function finished({rounds=4,played=2}={}){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa Reabrir "+(++n),startsAt:"2027-02-05T20:00",
    mode:"solo",teamSize:1,capacity:8,feeCents:0,rounds});
  store.updateStatus(t.id,"open","1");
  const regs=[user(),user(),user()].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Solo "+i,captain:"C"+i,players:"C"+i}).registration);
  store.updateStatus(t.id,"closed","1");
  const rows=place=>regs.map((r,i)=>({registrationId:r.id,placement:place[i],kills:i+1}));
  for(let q=1;q<=played;q++)store.saveRound(t.id,q,rows(q%2?[1,2,3]:[2,1,3]),"1");
  store.finishTournament(t.id,"1");
  return {t:store.tournament(t.id),regs};
}
const count=(sql,...a)=>Number(store.row(sql,...a).n);

test("voltar para Em andamento: desfaz a finalização e mantém as quedas",()=>{
  const {t}=finished();
  assert.ok(store.row("SELECT 1 x FROM official_tournaments WHERE tournament_id=?",t.id));
  store.reopenTournament(t.id,"andamento","1");
  assert.equal(store.row("SELECT 1 x FROM official_tournaments WHERE tournament_id=?",t.id),undefined,"resultado oficial saiu do ar");
  assert.equal(store.tournament(t.id).status,"closed","continua em andamento");
  assert.equal(count("SELECT COUNT(*) n FROM official_rounds WHERE tournament_id=?",t.id),2,"quedas confirmadas mantidas");
  // Agora dá para reabrir uma queda, relançar e finalizar de novo.
  store.reopenRound(t.id,2,"1");
  assert.throws(()=>store.finishTournament(t.id,"1"),/Queda 2 tem resultado lançado e não confirmado/,"queda reaberta para relançar");
  store.publishRound(t.id,2,"1");
  assert.ok(store.finishTournament(t.id,"1").publication,"finaliza de novo");
  assert.throws(()=>store.reopenTournament(store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Nunca finalizada",startsAt:"2027-02-05T20:00",mode:"solo",teamSize:1,capacity:8,feeCents:0,rounds:2}).id,"andamento","1"),/não está finalizado/);
});

test("reiniciar do zero: apaga resultados, reabre inscrições e devolve as quedas previstas",()=>{
  const {t,regs}=finished({rounds:4,played:2});
  assert.equal(t.rounds,2,"finalizar cortou as quedas não jogadas");
  store.reopenTournament(t.id,"inscricoes","1");
  const after=store.tournament(t.id);
  assert.equal(after.status,"open","inscrições abertas de novo");
  assert.equal(after.rounds,4,"volta ao número de quedas previsto");
  assert.equal(count("SELECT COUNT(*) n FROM matches WHERE tournament_id=?",t.id),0,"resultados apagados");
  assert.equal(count("SELECT COUNT(*) n FROM official_rounds WHERE tournament_id=?",t.id),0);
  assert.equal(count("SELECT COUNT(*) n FROM official_tournaments WHERE tournament_id=?",t.id),0);
  assert.equal(count("SELECT COUNT(*) n FROM registrations WHERE tournament_id=? AND status='confirmed'",t.id),regs.length,"times continuam inscritos");
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='tournament.reopened' AND entity_id=?",t.id),"fica no histórico");
  // E o campeonato roda de novo normalmente.
  store.updateStatus(t.id,"closed","1");
  store.saveRound(t.id,1,regs.map((r,i)=>({registrationId:r.id,placement:i+1,kills:0})),"1");
  assert.ok(store.finishTournament(t.id,"1").publication);
});

test("reiniciar no meio (antes de finalizar) e modo inválido",()=>{
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa Meio",startsAt:"2027-02-05T20:00",mode:"solo",teamSize:1,capacity:8,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open","1");
  const reg=store.register({tournamentId:t.id,discordId:user(),teamName:"Solo Xis",captain:"Xis",players:"Xis"}).registration;
  store.updateStatus(t.id,"closed","1");
  store.saveRound(t.id,1,[{registrationId:reg.id,placement:1,kills:5}],"1");
  store.reopenTournament(t.id,"inscricoes","1");
  assert.equal(store.tournament(t.id).status,"open");
  assert.equal(count("SELECT COUNT(*) n FROM matches WHERE tournament_id=?",t.id),0);
  assert.throws(()=>store.reopenTournament(t.id,"qualquer","1"),/Escolha como reabrir/);
});

test("horário marcado já passou e as inscrições foram reabertas: o campeonato não conta como começado",()=>{
  const squads=require("../src/squads");
  const past=new Date(Date.now()-3600000).toISOString();
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa Horário",startsAt:"2027-02-05T20:00",mode:"solo",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open","1");
  store.run("UPDATE tournaments SET starts_at=? WHERE id=?",past,t.id);
  store.run("UPDATE audit_logs SET created_at=datetime('now','-2 hours') WHERE entity_id=?",t.id); // abriu antes do horário
  assert.equal(squads.cupStarted(store.tournament(t.id)),true,"chegou a hora: conta como começado");
  store.updateStatus(t.id,"closed","1");
  store.reopenTournament(t.id,"inscricoes","1");
  assert.equal(squads.cupStarted(store.tournament(t.id)),false,"reiniciado depois do horário: espera o painel iniciar de novo");
  store.updateStatus(t.id,"closed","1");
  assert.equal(squads.cupStarted(store.tournament(t.id)),true,"iniciou de novo pelo painel");
});

test("time confirmado incompleto no modo teste: desligou o modo teste, o código de convite volta a funcionar",()=>{
  const squads=require("../src/squads");
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa Convite",startsAt:"2027-02-05T20:00",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open","1");
  store.setTestMode(t.id,true,"1");
  const cap=user(),mate=user();
  const r=squads.createRoom(cap,t.id,"Time Convite");
  squads.setPrize(cap,r.id,"equal");
  squads.confirmFree(cap,r.id);
  assert.equal(squads.room(r.id).status,"confirmed","modo teste: 1 jogador confirma");
  assert.throws(()=>squads.joinByCode(mate,r.code),/não encontrado ou sala fechada/,"com o modo teste ligado a sala segue fechada");
  store.setTestMode(t.id,false,"1");
  const joined=squads.joinByCode(mate,r.code);
  assert.equal(joined.id,r.id,"entrou pelo código");
  assert.equal(squads.room(r.id).status,"open","sala voltou a montar o time");
  assert.equal(store.row("SELECT status FROM registrations WHERE tournament_id=? ORDER BY id DESC LIMIT 1",t.id).status,"cancelled","inscrição antiga cancelada");
  // Time confirmado pelo ADM no painel (incompleto de propósito) não é mexido.
  const cap2=user();
  const r2=squads.createRoom(cap2,t.id,"Time do ADM");
  squads.adminConfirm(r2.id,"1");
  assert.equal(squads.view(cap2,r2.id).room.status,"confirmed","confirmação do ADM fica");
  // Reabriu as inscrições depois da confirmação do ADM: o time incompleto volta a montar e o código funciona.
  store.updateStatus(t.id,"closed","1");
  store.reopenTournament(t.id,"inscricoes","1");
  const mate2=user();
  assert.equal(squads.joinByCode(mate2,squads.room(r2.id).code).id,r2.id,"entrou pelo código depois de reabrir");
  assert.equal(squads.room(r2.id).status,"open");
});

test("líder cancela a inscrição ou exclui o time em até 30 min; depois não dá mais",()=>{
  const squads=require("../src/squads");
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa Cancelar",startsAt:"2027-02-05T20:00",mode:"solo",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open","1");
  const mk=name=>{const cap=user();const r=squads.createRoom(cap,t.id,name);squads.setPrize(cap,r.id,"equal");squads.confirmFree(cap,r.id);return {cap,r:squads.room(r.id)};};
  const now=Date.now();
  // cancelar: volta a montar com os mesmos jogadores
  const a=mk("Time Cancela");
  assert.throws(()=>squads.cancelRegistration(user(),a.r.id,{},now),/Só o líder/);
  assert.ok(squads.view(a.cap,a.r.id).cancel_ms>0,"botão aparece para o líder");
  assert.equal(squads.cancelRegistration(a.cap,a.r.id,{},now).status,"open");
  assert.equal(squads.room(a.r.id).status,"open");
  assert.equal(store.row("SELECT status FROM registrations WHERE id=?",a.r.registration_id).status,"cancelled");
  // e pode se inscrever de novo
  assert.equal(squads.confirmFree(a.cap,a.r.id).confirmed,true);
  // excluir: a sala some
  const b=mk("Time Exclui");
  assert.equal(squads.cancelRegistration(b.cap,b.r.id,{remove:true},now).status,"deleted");
  assert.equal(squads.room(b.r.id).status,"cancelled");
  // depois de 30 min, não dá mais
  const c=mk("Time Atrasado");
  assert.throws(()=>squads.cancelRegistration(c.cap,c.r.id,{},now+squads.CANCEL_MS+60000),/30 minutos/);
  assert.equal(squads.view(c.cap,c.r.id,null,now+squads.CANCEL_MS+60000).cancel_ms,0,"botão some");
  // campeonato começou: também não
  store.updateStatus(t.id,"closed","1");
  assert.throws(()=>squads.cancelRegistration(c.cap,c.r.id,{},now),/já começou/);
});

test("organização confere os times antes de iniciar: recusa inscrito ou sala montando",()=>{
  const squads=require("../src/squads");
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa Conferir",startsAt:"2027-02-05T20:00",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open","1");
  // time inscrito (confirmado pelo ADM) é recusado: inscrição cancelada e sala fechada
  const capA=user();const a=squads.createRoom(capA,t.id,"Time Recusado");
  const regId=squads.adminConfirm(a.id,"1").registration_id;
  squads.adminRefuse({registrationId:regId},"1");
  assert.equal(store.row("SELECT status FROM registrations WHERE id=?",regId).status,"cancelled");
  assert.equal(squads.room(a.id).status,"cancelled");
  assert.throws(()=>squads.adminRefuse({registrationId:regId},"1"),/já está fora/);
  // sala ainda montando é recusada direto
  const b=squads.createRoom(user(),t.id,"Sala Montando");
  squads.adminRefuse({roomId:b.id},"1");
  assert.equal(squads.room(b.id).status,"cancelled");
  // depois de iniciar, não dá mais para recusar
  const c=squads.createRoom(user(),t.id,"Sala Tarde");
  store.updateStatus(t.id,"closed","1");
  assert.throws(()=>squads.adminRefuse({roomId:c.id},"1"),/já começou/);
});

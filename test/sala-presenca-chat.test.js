"use strict";
// Sala do time (dono, 2026-12-10): confirmar presença de 30 a 5 min antes (todos os titulares) e chat do time.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-presenca-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.BH_PAGAMENTO_SIMULADO="1";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const squads=require("../src/squads");

let n=0;
function user(){const id=String(950000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"p"+n,global_name:"Jogador "+n});return id;}
const MIN=60*1000;
// Campeonato que começa em `inMin` minutos; time de 2 (+1 reserva) já confirmado.
function team({inMin=60,fee=0}={}){
  const start=new Date(Date.now()+inMin*MIN).toISOString();
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa "+(++n),startsAt:start,
    mode:"squad",teamSize:2,capacity:12,feeCents:fee,rounds:3,first:"R$ 48,00"});
  store.run("UPDATE tournaments SET status='open',starts_at=? WHERE id=?",start,t.id);
  const cap=user(),mate=user();
  community.createGuild(cap,"Guilda "+n,"G"+n,"","free-fire");
  const r=squads.createRoom(cap,t.id,"Time "+n);
  squads.joinByCode(mate,store.row("SELECT code FROM squad_rooms WHERE id=?",r.id).code);
  squads.setPrize(cap,r.id,"equal");
  if(fee){squads.pay(cap,r.id);squads.pay(mate,r.id);}else squads.confirmFree(cap,r.id);
  assert.equal(store.row("SELECT status FROM squad_rooms WHERE id=?",r.id).status,"confirmed");
  return {t:store.tournament(t.id),r,cap,mate,start:Date.parse(start)};
}

test("a confirmação abre 30 min antes e fecha 5 min antes; só titulares",()=>{
  const {r,cap,start}=team({inMin:60});
  assert.equal(squads.view(cap,r.id).checkin.phase,"soon");
  assert.throws(()=>squads.checkIn(cap,r.id),/abre 30 minutos antes/);
  const st=squads.checkIn(cap,r.id,start-20*MIN);
  assert.equal(st.phase,"open");
  assert.deepEqual(st.players.map(p=>p.ok),[true,false]);
  assert.throws(()=>squads.checkIn(cap,r.id,start-4*MIN),/fechou/);
});

test("todos os titulares confirmaram: o time continua na chave",()=>{
  const {r,cap,mate,start}=team({inMin:60});
  squads.checkIn(cap,r.id,start-25*MIN);
  const st=squads.checkIn(mate,r.id,start-24*MIN);
  assert.equal(st.phase,"done");
  assert.ok(!squads.sweepNoShows(start-4*MIN).includes(r.id));
  assert.equal(store.row("SELECT status FROM squad_rooms WHERE id=?",r.id).status,"confirmed");
});

test("faltou alguém: às 5 min o time sai da chave e o pago volta",()=>{
  const {r,cap,start}=team({inMin:60,fee:500});
  squads.checkIn(cap,r.id,start-10*MIN);
  assert.ok(!squads.sweepNoShows(start-6*MIN).includes(r.id),"antes de fechar não mexe");
  assert.ok(squads.sweepNoShows(start-5*MIN).includes(r.id));
  const room=store.row("SELECT * FROM squad_rooms WHERE id=?",r.id);
  assert.equal(room.status,"cancelled");assert.ok(room.no_show_at);
  assert.equal(store.row("SELECT COUNT(*) n FROM squad_members WHERE room_id=? AND paid_at IS NOT NULL",r.id).n,0);
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs WHERE event='squad.noshow_refund' AND entity_id=?",r.id).n,2);
  const v=squads.view(cap,r.id);
  assert.equal(v.no_show,true);
});

test("campeonato antigo (checkin=0) não pede confirmação",()=>{
  const {t,r,cap,start}=team({inMin:60});
  store.run("UPDATE tournaments SET checkin=0 WHERE id=?",t.id);
  assert.equal(squads.view(cap,r.id).checkin,null);
  assert.ok(!squads.sweepNoShows(start).includes(r.id));
});

test("chat do time: só quem está na sala escreve e lê",()=>{
  const {r,cap,mate}=team({inMin:600});
  const stranger=user();
  squads.sendChat(cap,r.id,"  bora  ",1000);
  assert.throws(()=>squads.sendChat(cap,r.id,"de novo",1200),/espere/);
  squads.sendChat(mate,r.id,"fechou‮",5000);
  assert.throws(()=>squads.sendChat(stranger,r.id,"oi"),/Só quem está no time/);
  assert.throws(()=>squads.sendChat(cap,r.id,"   "),/Escreva/);
  assert.throws(()=>squads.sendChat(cap,r.id,"x".repeat(301)),/longa/);
  const c=squads.view(mate,r.id).chat;
  assert.deepEqual(c.map(m=>[m.text,m.mine]),[["bora",false],["fechou",true]]);
});

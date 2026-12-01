"use strict";
// Sala do time, amigos por jogo, bloqueio, chat e chave de mata-mata (dono, 2026-12-01).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-sala-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.BH_PAGAMENTO_SIMULADO="1";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const social=require("../src/social");
const squads=require("../src/squads");
const brackets=require("../src/brackets");

let n=0;
// Regra do dono (2026-12-01): só quem é de uma guilda do jogo monta um time.
function room(captain,tid,name){
  const game=store.tournament(tid).game_id;
  if(!community.inGuildOfGame(String(captain),game))community.createGuild(String(captain),"Guilda "+String(captain).slice(-7),"G"+String(captain).slice(-4),"",game);
  return squads.createRoom(captain,tid,name);
}
function user(name="Jogador"){
  const id=String(940000000000000000n+BigInt(++n));
  community.syncDiscordProfile({id,username:"sala"+n,global_name:name+" "+n});
  return id;
}
function cup({fee=500,size=4,cap=12,format="quedas",game="free-fire"}={}){
  const t=store.createTournament({guildId:config.guildId,gameId:game,ownerId:"1",title:"Copa "+(++n),startsAt:"2026-12-05T20:00",
    mode:size===1?"solo":"squad",teamSize:size,capacity:cap,feeCents:fee,rounds:3,first:"R$ 48,00"});
  store.run("UPDATE tournaments SET status='open',format=? WHERE id=?",format,t.id);
  return store.tournament(t.id);
}
const befriend=(g,a,b)=>{social.requestFriend(a,g,b);social.answerFriend(b,g,a,true);};
const ok=(fn,re)=>assert.throws(fn,re);

test("amizade é separada por jogo e precisa ser aceita",()=>{
  const a=user(),b=user();
  social.requestFriend(a,"free-fire",b);
  assert.equal(social.areFriends("free-fire",a,b),false);
  assert.equal(social.friends(b,"free-fire").received.length,1);
  social.answerFriend(b,"free-fire",a,true);
  assert.equal(social.areFriends("free-fire",a,b),true);
  assert.equal(social.areFriends("valorant",a,b),false,"não vale em outro jogo");
  assert.equal(social.friends(a,"valorant").friends.length,0);
});

test("busca por nick do jogo e pedido cruzado vira amizade",()=>{
  const a=user(),b=user();
  store.run("INSERT INTO player_profiles(discord_id,game_id,nickname,ingame_id) VALUES(?,?,?,?)",b,"free-fire","RaioFF","8812001");
  assert.equal(social.searchPlayers(a,"free-fire","raio")[0].id,b);
  social.requestFriend(a,"free-fire","8812001");
  social.requestFriend(b,"free-fire",a);
  assert.equal(social.areFriends("free-fire",a,b),true);
});

test("chat entre amigos e da guilda; bloqueio corta conversa e amizade",()=>{
  const a=user(),b=user(),c=user();
  befriend("free-fire",a,b);
  social.send(a,"free-fire",b,"bora copa?");
  assert.equal(social.summary(b,"free-fire").unread,1);
  const msgs=social.messages(b,"free-fire",a);
  assert.equal(msgs[0].body,"bora copa?");
  assert.equal(social.summary(b,"free-fire").unread,0,"ler zera");
  ok(()=>social.send(a,"free-fire",c,"oi"),/não são amigos/);
  social.block(b,a);
  assert.equal(social.areFriends("free-fire",a,b),false);
  ok(()=>social.requestFriend(a,"free-fire",b),/Não foi possível/);
});

test("sala: convite de 15 s, quem aceita entra na próxima vaga, 30 s para chamar de novo",()=>{
  const t=cup();
  const cap=user("Cap"),x=user(),y=user(),z=user(),stranger=user();
  for(const p of [x,y,z])befriend("free-fire",cap,p);
  const r=room(cap,t.id,"Void Squad");
  const now=Date.now();
  const res=squads.invite(cap,r.id,[x,y,z,stranger],now);
  assert.equal(res.sent.length,3);
  assert.match(res.skipped[0].reason,/não é seu amigo/);
  const inv=squads.pendingInvites(y,now)[0];
  assert.equal(inv.you_pay,125,"R$ 5 dividido em 4");
  squads.respond(y,inv.id,"accept",now+1000);
  assert.equal(squads.view(cap,r.id).slots[1].member.id,y,"primeiro a aceitar vira titular 2");
  // convite de x vence em 15 s
  ok(()=>squads.respond(x,squads.pendingInvites(x,now)[0].id,"accept",now+16000),/tempo do convite/);
  // chamar x de novo antes de 30 s é ignorado; depois de 30 s volta a valer
  assert.equal(squads.invite(cap,r.id,[x],now+20000).sent.length,0);
  assert.equal(squads.invite(cap,r.id,[x],now+31000).sent.length,1);
});

test("sala completa: prêmio, pagamento simulado dividido e confirmação na chave",()=>{
  const t=cup();
  const cap=user(),a=user(),b=user(),c=user(),extra=user(),late=user();
  for(const p of [a,b,c,extra,late])befriend("free-fire",cap,p);
  const r=room(cap,t.id,"Time Pago");
  const now=Date.now();
  squads.invite(cap,r.id,[a,b,c,extra,late],now);
  for(const p of [a,b,c,extra])squads.respond(p,squads.pendingInvites(p,now)[0].id,"accept",now+500);
  const v=squads.view(cap,r.id);
  assert.equal(v.filled,4);
  assert.equal(v.slots[4].member.id,extra,"o quinto vira reserva");
  assert.equal(squads.pendingInvites(late,now+600).length,0,"convite que sobrou é cancelado");
  ok(()=>squads.pay(a,r.id),/divisão do prêmio/);
  squads.setPrize(cap,r.id,"advanced",20);
  assert.equal(squads.view(cap,r.id).slots[0].member.prize,Math.round(4800*0.4),"dono 20% + 20% de titular");
  ok(()=>squads.pay(extra,r.id),/titulares/);
  for(const p of [cap,a,b])squads.pay(p,r.id);
  assert.equal(squads.view(cap,r.id).room.status,"open");
  const last=squads.pay(c,r.id);
  assert.equal(last.confirmed,true);
  const reg=store.registration(last.registration_id);
  assert.equal(reg.status,"confirmed");
  assert.equal(reg.team_name,"Time Pago");
  ok(()=>room(a,t.id,"Outro"),/já está/);
});

test("popup: bloquear pelo convite recusa e impede novos convites",()=>{
  const t=cup({fee:0});
  const cap=user(),p=user();
  befriend("free-fire",cap,p);
  const r=room(cap,t.id,"Livre");
  squads.invite(cap,r.id,[p]);
  squads.respond(p,squads.pendingInvites(p)[0].id,"block");
  assert.equal(social.isBlocked(cap,p),true);
  assert.equal(squads.invite(cap,r.id,[p],Date.now()+60000).sent.length,0);
});

test("chave espelhada: BYE passa direto e vencedor avança",()=>{
  const t=cup({fee:0,size:1,cap:8,format:"mata-mata"});
  const caps=[user(),user(),user(),user(),user()];
  for(const c of caps){const r=room(c,t.id,"T"+c.slice(-3));squads.setPrize(c,r.id,"equal");squads.confirmFree(c,r.id);}
  const b=brackets.build(t.id);
  assert.equal(b.size,8);
  assert.equal(b.rounds.map(r=>r.name).join(","),"Quartas,Semifinal,Final");
  const byes=b.rounds[0].matches.filter(m=>m.bye).length;
  assert.equal(byes,3);
  const real=b.rounds[0].matches.find(m=>m.a&&m.b);
  const after=brackets.setWinner(t.id,1,real.slot,real.a.reg,"admin");
  assert.equal(after.rounds[0].matches[real.slot].winner,real.a.reg);
  assert.ok(after.rounds[1].matches.some(m=>(m.a&&m.a.reg===real.a.reg)||(m.b&&m.b.reg===real.a.reg)));
});

"use strict";
// Proteção do chat e convite de guilda pela conversa privada (dono, 2026-12-01).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-chatp-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const social=require("../src/social");

const G="valorant";
let n=0;
function user(){const id="62000000000000"+String(1000+(++n));community.syncDiscordProfile({id,username:"c"+n,global_name:"Pessoa "+n});return id;}
function friends(a,b){social.requestFriend(a,G,b);social.answerFriend(b,G,a,true);}
const T0=Date.UTC(2027,0,10,12,0,0);

test("links: só sites conhecidos; palavrões viram asteriscos",()=>{
  const a=user(),b=user();friends(a,b);
  assert.throws(()=>social.send(a,G,b,"ganhe skin em www.golpe.xyz/premio",T0),/só aceita links/);
  assert.throws(()=>social.send(a,G,b,"entra no discord.gg/abc",T0+1000),/só aceita links/);
  social.send(a,G,b,"live: https://twitch.tv/blackhole",T0+2000);
  social.send(a,G,b,"que jogada, porra!",T0+3000);
  const msgs=social.messages(b,G,a);
  assert.ok(msgs.some(m=>m.body==="live: https://twitch.tv/blackhole"));
  assert.ok(msgs.some(m=>m.body==="que jogada, *****!"),"palavrão mascarado");
});

test("anti-flood por 5 s e por minuto; repetição bloqueada",()=>{
  const a=user(),b=user();friends(a,b);
  for(let i=0;i<5;i++)social.send(a,G,b,"oi "+i,T0+i*100);
  assert.throws(()=>social.send(a,G,b,"mais uma",T0+600),/Calma/);
  social.send(a,G,b,"repete",T0+10000);social.send(a,G,b,"repete",T0+11000);
  assert.throws(()=>social.send(a,G,b,"repete",T0+12000),/já mandou essa mensagem/);
  const c=user(),d=user();friends(c,d);
  for(let i=0;i<30;i++)social.send(c,G,d,"m"+i,T0+i*1100);
  assert.throws(()=>social.send(c,G,d,"31",T0+34000),/Calma/,"teto de 30 por minuto");
});

test("denúncia vai para o Painel; silenciar remove a mensagem e bloqueia o envio",()=>{
  const a=user(),b=user();friends(a,b);
  const {id}=social.send(a,G,b,"mensagem ofensiva qualquer",T0);
  assert.throws(()=>social.report(a,id,"",T0),/própria mensagem/);
  const outsider=user();
  assert.throws(()=>social.report(outsider,id,"",T0),/não encontrada/,"quem não está na conversa não denuncia");
  social.report(b,id,"me xingou",T0);
  assert.throws(()=>social.report(b,id,"",T0),/já denunciou/);
  const open=social.openReports();
  const rep=open.find(r=>r.message_id===id);
  assert.ok(rep&&rep.body==="mensagem ofensiva qualquer"&&rep.reason==="me xingou");
  social.decideReport("1",rep.id,"mute24",T0+1000);
  assert.equal(social.messages(b,G,a).find(m=>m.id===id).kind,"removed");
  assert.throws(()=>social.send(a,G,b,"voltei",T0+2000),/silenciado/);
  assert.ok(social.mutedUntil(a,T0+2000)>T0);
  social.unmute("1",a);
  social.send(a,G,b,"voltei de verdade",T0+3000);
  assert.equal(social.countOpenReports(),0);
});

test("convite de guilda pela conversa: líder convida, amigo aceita e entra",()=>{
  const lead=user(),friend=user(),stranger=user();friends(lead,friend);
  const gid=community.createGuild(lead,"Void Squad","VDS","",G).guild.id;
  assert.ok(social.inviteInfo(lead,G,friend).guild);
  assert.equal(social.inviteInfo(friend,G,lead),null,"quem não é líder/staff não convida");
  assert.throws(()=>social.inviteToGuild(lead,G,stranger),/não são amigos/);
  const sent=social.inviteToGuild(lead,G,friend,T0);
  assert.throws(()=>social.inviteToGuild(lead,G,friend,T0+1000),/já mandou um convite/);
  const card=social.messages(friend,G,lead).find(m=>m.kind==="guild_invite");
  assert.ok(card.invite.canAnswer&&card.invite.guild.tag==="VDS");
  assert.equal(social.messages(lead,G,friend).find(m=>m.kind==="guild_invite").invite.canAnswer,false,"quem mandou não responde");
  assert.throws(()=>social.answerGuildInvite(lead,sent.invite,true),/não encontrado/);
  social.answerGuildInvite(friend,sent.invite,true);
  assert.ok(community.member(gid,friend),"entrou na guilda");
  assert.throws(()=>social.answerGuildInvite(friend,sent.invite,true),/já foi respondido/);
  assert.throws(()=>social.inviteToGuild(lead,G,friend,T0+2000),/já participa de uma guilda/);
});

test("limpeza: mensagens com mais de 90 dias somem",()=>{
  const a=user(),b=user();friends(a,b);
  social.send(a,G,b,"bem antiga",T0);
  const removed=social.purgeOld(T0+91*24*3600*1000);
  assert.ok(removed>=1);
  assert.ok(!social.messages(b,G,a).some(m=>m.body==="bem antiga"));
});

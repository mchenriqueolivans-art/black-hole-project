"use strict";
// Tickets do servidor de suporte HIDRA (dono, 2026-12-12): menu com 6 motivos, canal privado, 1 aberto por pessoa.
const test=require("node:test");
const assert=require("node:assert/strict");
const {PermissionFlagsBits}=require("discord.js");
const tickets=require("../src/bot/tickets");
const {owner,channelName,abrir,fechar}=tickets._test;
const CFG={ticketStaffRole:"1581181497107419226"};
const USER="5555555555555555555";

test("o painel tem um menu com os 6 motivos pedidos",()=>{
  const p=tickets.panel();
  const menu=p.components[0].toJSON().components[0];
  assert.equal(menu.custom_id,"ticket:abrir");
  assert.deepEqual(menu.options.map(o=>o.value),["suporte","feedback","bug","reembolso","duvidas","parceria"]);
  assert.deepEqual(p.allowedMentions,{parse:[]});
  const com=tickets.panel("https://exemplo.test").embeds[0].toJSON();
  assert.equal(com.image.url,"https://exemplo.test/images/suporte-banner.webp");
  assert.ok(com.description.length<120,"painel enxuto");
});

test("nome do canal sem acento nem símbolo, e dono lido do tópico",()=>{
  assert.equal(channelName("duvidas","João_Silva!!"),"duvidas-joao-silva");
  assert.equal(channelName("bug","***"),"bug-membro");
  assert.equal(owner(`ticket:${USER}:bug`),USER);
  assert.equal(owner("canal qualquer"),"");
});

function fakeGuild(existing=[]){
  const created=[];
  const cache=[...existing];
  return {created,guild:{
    roles:{everyone:{id:"g"},cache:new Map([[CFG.ticketStaffRole,{}]])},
    channels:{cache:{find:f=>cache.find(f)},create:async o=>{const ch={id:"999",...o,sent:[],send:async m=>{ch.sent.push(m);}};created.push(ch);cache.push(ch);return ch;}}
  }};
}
function fakeSelect(guild,value="bug"){
  const calls=[];
  return {calls,values:[value],guild,user:{id:USER,username:"Ana"},client:{user:{id:"bot"}},channel:{parentId:"cat1"},
    message:{edit:async()=>{}},deferReply:async o=>calls.push({defer:o}),editReply:async o=>calls.push(o),reply:async o=>calls.push(o)};
}

test("escolher abre um canal privado na categoria do painel, marca a pessoa e o suporte",async()=>{
  const {guild,created}=fakeGuild();
  const i=fakeSelect(guild,"reembolso");
  await abrir(i,CFG);
  assert.equal(created.length,1);
  const ch=created[0];
  assert.equal(ch.parent,"cat1");
  assert.equal(ch.topic,`ticket:${USER}:reembolso`);
  const everyone=ch.permissionOverwrites.find(o=>o.id==="g");
  assert.ok(everyone.deny.includes(PermissionFlagsBits.ViewChannel),"ninguém mais vê");
  assert.ok(ch.permissionOverwrites.some(o=>o.id===USER),"quem abriu vê");
  assert.ok(ch.permissionOverwrites.some(o=>o.id===CFG.ticketStaffRole),"o suporte vê");
  assert.deepEqual(ch.sent[0].allowedMentions,{users:[USER],roles:[CFG.ticketStaffRole]});
  assert.match(i.calls.at(-1).content,/<#999>/);
});

test("quem já tem ticket aberto não abre outro",async()=>{
  const {guild,created}=fakeGuild([{id:"777",topic:`ticket:${USER}:bug`}]);
  const i=fakeSelect(guild,"suporte");
  await abrir(i,CFG);
  assert.equal(created.length,0);
  assert.match(i.calls.at(-1).content,/<#777>/);
});

test("dois cliques ao mesmo tempo abrem só 1 canal",async()=>{
  const {guild,created}=fakeGuild();
  const a=fakeSelect(guild,"bug"),b=fakeSelect(guild,"suporte");
  await Promise.all([abrir(a,CFG),abrir(b,CFG)]);
  assert.equal(created.length,1);
  assert.match(b.calls.at(-1).content,/sendo aberto/);
});

function fakeClose(userId,{role=false,manage=false}={}){
  const calls=[];let deleted=false;
  return {calls,get deleted(){return deleted;},user:{id:userId,username:"x"},
    member:{roles:{cache:{has:r=>role&&r===CFG.ticketStaffRole}},permissions:{has:()=>manage}},
    channel:{topic:`ticket:${USER}:bug`,delete:async()=>{deleted=true;}},reply:async o=>calls.push(o)};
}

test("fechar: só quem abriu ou o suporte",async()=>{
  const estranho=fakeClose("1111111111111111111");
  await fechar(estranho,CFG);
  assert.match(estranho.calls[0].content,/Só quem abriu/);
  const dono=fakeClose(USER);
  await fechar(dono,CFG);
  assert.match(dono.calls[0].content,/fechado/);
  const staff=fakeClose("2222222222222222222",{role:true});
  await fechar(staff,CFG);
  assert.match(staff.calls[0].content,/fechado/);
});

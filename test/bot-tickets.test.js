"use strict";
// Tickets do servidor de suporte HIDRA (dono, 2026-12-12; "Denunciar jogador" em 30 Dez 2026): menu com 7 motivos, TÓPICO PRIVADO, 1 aberto por pessoa.
const test=require("node:test");
const assert=require("node:assert/strict");
const {ChannelType}=require("discord.js");
const tickets=require("../src/bot/tickets");
const {owner,channelName,abrir,fechar}=tickets._test;
const CFG={ticketStaffRole:"1581181497107419226"};
const USER="5555555555555555555";

// Store de mentira só com a tabela hidra_settings (chave/valor).
function fakeStore(){
  const m=new Map();
  return {m,
    run:(sql,key,value)=>{m.set(key,value);},
    row:(sql,key)=>m.has(key)?{value:m.get(key)}:undefined,
    all:()=>[...m].filter(([k])=>k.startsWith("ticket:")).map(([key,value])=>({key,value}))};
}

test("o painel tem um menu com os 7 motivos pedidos e o banner",()=>{
  const p=tickets.panel();
  const menu=p.components[0].toJSON().components[0];
  assert.equal(menu.custom_id,"ticket:abrir");
  assert.deepEqual(menu.options.map(o=>o.value),["suporte","denuncia","feedback","bug","reembolso","duvidas","parceria"]);
  assert.deepEqual(p.allowedMentions,{parse:[]});
  const com=tickets.panel("https://exemplo.test").embeds[0].toJSON();
  assert.equal(com.image.url,"https://exemplo.test/images/suporte-banner.webp?v=2");
  assert.ok(com.description.length<120,"painel enxuto");
  assert.equal(com.title,"SUPORTE BLACK HOLE");
  // O banner precisa estar na lista pública do site, senão o link cai no login e o Discord não mostra a imagem.
  assert.match(require("node:fs").readFileSync(require.resolve("../src/static-assets"),"utf8"),/"images\/suporte-banner.webp":"image\/webp"/);
});

test("nome do tópico sem acento nem símbolo",()=>{
  assert.equal(channelName("duvidas","João_Silva!!"),"duvidas-joao-silva");
  assert.equal(channelName("bug","***"),"bug-membro");
  assert.equal(owner("canal qualquer"),"");
});

function fakeGuild(){
  const created=[],threads=new Map();
  const guild={roles:{everyone:{id:"g"},cache:new Map([[CFG.ticketStaffRole,{}]])},
    channels:{cache:threads,fetch:async id=>threads.get(id)||null}};
  const parent={threads:{create:async o=>{
    const th={id:String(900+created.length),...o,archived:false,locked:false,sent:[],added:[],
      send:async m=>{th.sent.push(m);},members:{add:async u=>{th.added.push(u);}},
      setLocked:async v=>{th.locked=v;},setArchived:async v=>{th.archived=v;}};
    created.push(th);threads.set(th.id,th);return th;}}};
  return {guild,parent,created};
}
function fakeSelect(g,value="bug"){
  const calls=[];
  return {calls,values:[value],guild:g.guild,channel:g.parent,user:{id:USER,username:"Ana"},
    message:{edit:async()=>{}},deferReply:async o=>calls.push({defer:o}),editReply:async o=>calls.push(o),reply:async o=>calls.push(o)};
}

test("escolher abre um tópico privado, adiciona a pessoa e marca o suporte",async()=>{
  const g=fakeGuild(),store=fakeStore();
  const i=fakeSelect(g,"reembolso");
  await abrir(i,CFG,store);
  assert.equal(g.created.length,1);
  const th=g.created[0];
  assert.equal(th.type,ChannelType.PrivateThread);
  assert.equal(th.invitable,false,"só a equipe convida");
  assert.deepEqual(th.added,[USER]);
  assert.deepEqual(th.sent[0].allowedMentions,{users:[USER],roles:[CFG.ticketStaffRole]});
  assert.deepEqual(JSON.parse(store.m.get("ticket:"+th.id)),{uid:USER,tipo:"reembolso",open:true,botao:true});
  // "Resolver situação" (dono, 30 Dez 2026): o ticket já nasce com o botão que faz o bot parar.
  assert.deepEqual(th.sent[0].components[0].toJSON().components.map(b=>b.custom_id),["ticket:resolver","ticket:fechar"]);
  assert.match(i.calls.at(-1).content,new RegExp(`<#${th.id}>`));
});

test("quem já tem ticket aberto não abre outro; arquivado libera",async()=>{
  const g=fakeGuild(),store=fakeStore();
  await abrir(fakeSelect(g,"bug"),CFG,store);
  const segundo=fakeSelect(g,"suporte");
  await abrir(segundo,CFG,store);
  assert.equal(g.created.length,1);
  assert.match(segundo.calls.at(-1).content,/já tem um ticket aberto/);
  g.created[0].archived=true;
  await abrir(fakeSelect(g,"suporte"),CFG,store);
  assert.equal(g.created.length,2);
});

test("dois cliques ao mesmo tempo abrem só 1 tópico",async()=>{
  const g=fakeGuild(),store=fakeStore();
  const a=fakeSelect(g,"bug"),b=fakeSelect(g,"suporte");
  await Promise.all([abrir(a,CFG,store),abrir(b,CFG,store)]);
  assert.equal(g.created.length,1);
  assert.match(b.calls.at(-1).content,/sendo aberto/);
});

function fakeClose(th,userId,{role=false,manage=false}={}){
  const calls=[];
  return {calls,user:{id:userId,username:"x"},channel:th,
    member:{roles:{cache:{has:r=>role&&r===CFG.ticketStaffRole}},permissions:{has:()=>manage}},reply:async o=>calls.push(o)};
}

test("fechar: só quem abriu ou o suporte; arquiva e tranca (conversa guardada)",async()=>{
  const g=fakeGuild(),store=fakeStore();
  await abrir(fakeSelect(g,"bug"),CFG,store);
  const th=g.created[0];
  const estranho=fakeClose(th,"1111111111111111111");
  await fechar(estranho,CFG,store);
  assert.match(estranho.calls[0].content,/Só quem abriu/);
  assert.equal(th.archived,false);
  const staff=fakeClose(th,"2222222222222222222",{role:true});
  await fechar(staff,CFG,store);
  assert.match(staff.calls[0].content,/fechado/);
  assert.equal(th.locked,true);
  assert.equal(th.archived,true);
  assert.equal(JSON.parse(store.m.get("ticket:"+th.id)).open,false);
  const fora=fakeClose({id:"x1"},USER);
  await fechar(fora,CFG,store);
  assert.match(fora.calls[0].content,/não é um ticket/);
});

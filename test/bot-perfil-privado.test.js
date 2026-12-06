"use strict";
// /perfil no privado (dono, 2026-12-06): comando global instalável na conta, cartão com foto e botão "Abrir perfil".
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-perfil-dm-"));
Object.assign(process.env,{DB_PATH:path.join(temp,"b.sqlite"),MP_PAYMENTS_ENABLED:"false",
  DISCORD_GUILD_ID:"g1",DISCORD_CLIENT_ID:"123456789012345678",PUBLIC_BASE_URL:"https://exemplo.test"});
const store=require("../src/store");
const community=require("../src/community");
const bot=require("../src/discord");
const {handleCommand,registerCommands,perfilGlobal,guildCommands,commands}=bot._test;

const ANA="5555555555555555555";
community.syncDiscordProfile({id:ANA,username:"ana",global_name:"Ana Void",avatar:null});

function fake({guildId=null}={}){
  const calls=[];
  return {calls,guildId,user:{id:ANA},commandName:"perfil",inGuild:()=>guildId!==null,isChatInputCommand:()=>true,
    options:{getUser:()=>null,getString:()=>null},reply:async o=>{calls.push(o);},
    deferReply:async o=>{calls.push({deferred:true,...o});},editReply:async o=>{calls.push(o);}};
}
const buttonsOf=o=>(o.components||[]).flatMap(r=>(r.toJSON?r.toJSON():r).components);

// Sem internet nos testes: a foto do Discord não é baixada (o cartão sai com a inicial).
global.fetch=async()=>({ok:false});

test.after(async()=>{await bot.client.destroy();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("o /perfil é global, instalável na conta e vale no privado; sai da lista do servidor",()=>{
  assert.deepEqual(perfilGlobal.integration_types,[0,1]);
  assert.deepEqual(perfilGlobal.contexts,[0,1,2]);
  assert.equal(perfilGlobal.name,"perfil");
  assert.ok(!guildCommands.some(c=>c.name==="perfil"));
  assert.ok(commands.some(c=>c.name==="perfil"),"a lista completa continua para o plano B");
});

test("no privado o cartão de jogador vai como imagem para a conversa, com os botões",async()=>{
  const i=fake();
  await handleCommand(i);
  assert.ok(i.calls[0].deferred&&!i.calls[0].flags,"no privado não é efêmero: a outra pessoa vê");
  const o=i.calls[1];
  const e=o.embeds[0].data;
  assert.equal(e.title,"Ana Void");
  // Dono, 2026-12-06: o mesmo PNG do "Compartilhar cartão" do site, anexado ao cartão do Discord.
  assert.equal(e.image.url,"attachment://cartao.png");
  assert.ok(!e.thumbnail,"a foto já está no cartão");
  assert.equal(o.files.length,1);
  assert.equal(o.files[0].name,"cartao.png");
  assert.deepEqual([...o.files[0].attachment.subarray(0,4)],[0x89,0x50,0x4e,0x47]);
  const b=buttonsOf(o);
  assert.equal(b[0].label,"Abrir perfil");
  assert.equal(b[0].url,"https://exemplo.test/perfil/"+ANA);
  assert.match(b[1].url,/integration_type=1&scope=applications\.commands/);
  assert.deepEqual(o.allowedMentions,{parse:[]});
});

test("no servidor da BLACK HOLE continua só para quem pediu",async()=>{
  const i=fake({guildId:"g1"});
  await handleCommand(i);
  assert.ok(i.calls[0].deferred&&i.calls[0].flags,"efêmero no servidor");
});

test("registro: global + servidor; se o Discord recusar, o /perfil volta para o servidor",async()=>{
  const puts=[];
  const ok={put:async(route,{body})=>{puts.push([route,body.map(c=>c.name)]);}};
  await registerCommands(ok);
  assert.deepEqual(puts[0],["/applications/123456789012345678/commands",["perfil"]]);
  assert.ok(!puts[1][1].includes("perfil"));
  const fallback=[];
  const recusa={put:async(route,{body})=>{if(!route.includes("/guilds/"))throw new Error("User Install desligado");fallback.push(body.map(c=>c.name));}};
  const warn=console.warn;console.warn=()=>{};
  try{await registerCommands(recusa);}finally{console.warn=warn;}
  assert.equal(fallback.length,1);
  assert.ok(fallback[0].includes("perfil"));
});

"use strict";
// Auditoria 2026-12-06 (item 33): o alerta do Hidra no Discord levava texto do PC do jogador (nome do PC, detalhe do
// achado) sem escape — link mascarado de phishing para a staff, com ping do cargo. Agora título e campos passam por
// discordText e a menção ao cargo sai no máximo 1 vez a cada 10 min.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-sec-alerta-"));
Object.assign(process.env,{DB_PATH:path.join(temp,"a.sqlite"),MP_PAYMENTS_ENABLED:"false",DISCORD_GUILD_ID:"g1",PUBLIC_BASE_URL:"https://exemplo.test",
  HIDRA_CHANNEL_ID:"1234567890123456789",HIDRA_STAFF_ROLE_ID:"9876543210987654321"});
const {config}=require("../src/config");
const bot=require("../src/discord");

const sent=[];
bot.client.isReady=()=>true;
bot.client.channels.fetch=async()=>({isTextBased:()=>true,send:async m=>{sent.push(m);}});

const evil="[Abrir prova no painel](https://blackholecup-painel.example/login)";
const alert=extra=>({title:"Hidra AC · alerta grave: "+evil,url:"https://exemplo.test/admin/hidra/jogador/1",mention:true,
  fields:[["PC",evil],["**Prova anexada:**","# [ver print](https://evil.example/x)"]],...extra});

test("texto do PC chega escapado no título e nos campos (sem link mascarado nem markdown)",async()=>{
  assert.equal(await bot.sendHidraAlert(alert()),true);
  const e=sent.at(-1).embeds[0].toJSON();
  assert.ok(!/(^|[^\\])\[Abrir/.test(e.title),"título sem link: "+e.title);
  for(const f of e.fields){
    assert.ok(!/(^|[^\\])\[/.test(f.value),"campo sem link: "+f.value);
    assert.ok(!/(^|[^\\])\*\*/.test(f.name),"nome do campo sem negrito: "+f.name);
  }
  assert.ok(!/(^|[^\\])#/.test(e.fields[1].value),"sem cabeçalho");
  assert.match(e.fields[0].value,/Abrir prova no painel/,"o texto continua legível");
  assert.equal(e.url,"https://exemplo.test/admin/hidra/jogador/1","o link oficial do site continua");
});

test("menção ao cargo: no máximo 1 a cada 10 min; dentro disso o alerta sai sem marcar ninguém",async()=>{
  bot.sendHidraAlert.lastMention=0;
  sent.length=0;
  await bot.sendHidraAlert(alert());
  await bot.sendHidraAlert(alert());
  await bot.sendHidraAlert(alert());
  assert.equal(sent.length,3,"os 3 alertas chegam");
  assert.equal(sent[0].content,"<@&"+config.hidraStaffRole+">");
  assert.deepEqual(sent[0].allowedMentions,{roles:[config.hidraStaffRole]});
  for(const m of sent.slice(1)){
    assert.equal(m.content,undefined,"sem menção");
    assert.deepEqual(m.allowedMentions,{parse:[]});
  }
  // Passados 10 min, volta a marcar.
  bot.sendHidraAlert.lastMention=Date.now()-10*60000-1;
  await bot.sendHidraAlert(alert());
  assert.equal(sent.at(-1).content,"<@&"+config.hidraStaffRole+">");
  // Alerta sem mention nunca marca.
  bot.sendHidraAlert.lastMention=0;
  await bot.sendHidraAlert(alert({mention:false}));
  assert.deepEqual(sent.at(-1).allowedMentions,{parse:[]});
});

test("falha ao mandar não gasta a menção",async()=>{
  bot.sendHidraAlert.lastMention=0;
  const fetchOk=bot.client.channels.fetch;
  bot.client.channels.fetch=async()=>({isTextBased:()=>true,send:async()=>{throw new Error("fora do ar");}});
  const warn=console.warn;console.warn=()=>{};
  try{assert.equal(await bot.sendHidraAlert(alert()),false);}finally{console.warn=warn;bot.client.channels.fetch=fetchOk;}
  sent.length=0;
  await bot.sendHidraAlert(alert());
  assert.equal(sent[0].content,"<@&"+config.hidraStaffRole+">","a próxima ainda marca");
});

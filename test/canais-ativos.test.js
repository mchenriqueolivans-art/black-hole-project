"use strict";
// Canais sempre ativos: o bot só dá o ponto em canal parado há 5 dias (dono, 2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const {SnowflakeUtil}=require("discord.js");
const {precisaPing,PARADO_MS}=require("../src/bot/canais-ativos");

const agora=Date.UTC(2026,11,2,12);
const id=ms=>String(SnowflakeUtil.generate({timestamp:ms}));
const dia=24*60*60*1000;

test("canal com mensagem recente não recebe ponto",()=>{
  assert.equal(precisaPing({lastMessageId:id(agora-2*dia)},agora),false);
});
test("canal parado há 5 dias recebe ponto",()=>{
  assert.equal(precisaPing({lastMessageId:id(agora-PARADO_MS-1000)},agora),true);
});
test("ponto dado há pouco segura o próximo, mesmo se o Discord esquecer a mensagem apagada",()=>{
  assert.equal(precisaPing({lastMessageId:id(agora-30*dia)},agora,agora-dia),false);
});
test("canal novo sem mensagem conta a partir da criação",()=>{
  assert.equal(precisaPing({lastMessageId:null,createdTimestamp:agora-dia},agora),false);
  assert.equal(precisaPing({lastMessageId:null,createdTimestamp:agora-6*dia},agora),true);
});

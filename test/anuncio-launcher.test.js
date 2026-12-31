"use strict";
// Anúncio do launcher no Discord: posta uma vez, edita se mudar, não volta se apagarem, só no servidor oficial.
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-an-")),"t.sqlite");process.env.MP_PAYMENTS_ENABLED="false";
const store=require("../src/store");require("../src/community");
const an=require("../src/bot/anuncio-launcher");
const fake=(guild="1543646911444291637")=>{const l={posts:0,edits:0,msg:null,corpo:null};
  const c={id:"1588022333459923004",guildId:guild,isTextBased:()=>true,send:async b=>{l.posts++;l.corpo=b;l.msg={id:"9",edit:async()=>{l.edits++;return l.msg;}};return l.msg;},messages:{fetch:async()=>{if(!l.msg)throw Object.assign(new Error("x"),{code:10008});return l.msg;}}};
  return {l,isReady:()=>true,channels:{fetch:async()=>c}};};
test("anúncio: outro servidor não recebe; posta uma vez, sem marcar ninguém, com os prêmios certos",async()=>{
  const fora=fake("1");assert.equal(await an.sincronizar(fora),false);assert.equal(fora.l.posts,0);
  const d=fake();assert.equal(await an.sincronizar(d),true);assert.equal(await an.sincronizar(d),false,"reiniciar não repete");assert.equal(d.l.posts,1);
  const arq=d.l.corpo.files[0];assert.equal(d.l.corpo.embeds[0].toJSON().image.url,"attachment://"+arq.name);assert.equal(arq.attachment.subarray(0,3).toString(),"GIF","banner animado");assert.ok(arq.attachment.length<9*1024*1024,"cabe no Discord");
  assert.deepEqual(d.l.corpo.allowedMentions,{parse:[]});const e=JSON.stringify(d.l.corpo.embeds[0]);
  assert.match(e,/Diário: entrada grátis/);assert.match(e,/vitória vale \*\*R\$ 20\*\*/);assert.match(e,/banca é de \*\*R\$ 400\*\*/);
  assert.match(e,/R\$ 9,30/);assert.match(e,/R\$ 18,60/);assert.match(e,/R\$ 93\*/);assert.match(JSON.stringify(d.l.corpo.components),/\/launcher"/);
  const muda=()=>store.run("UPDATE hidra_settings SET value=json_set(value,'$.ass','velha') WHERE key='anuncio_launcher'");
  muda();assert.equal(await an.sincronizar(d),true);assert.deepEqual([d.l.posts,d.l.edits],[1,1],"mudou: edita a mesma");
  // Com os emojis do servidor carregados, os botões usam os dele; a troca de emoji sozinha não conta como mudança.
  const {client}=require("../src/discord"),{Collection}=require("discord.js"),nomes=require("../src/bot/emojis").NOMES,ems=new Collection();
  [nomes.galaxia[0],nomes.jogo[0]].forEach((name,i)=>ems.set(String(i),{id:"10000000000000000"+i,name,animated:i===1,available:true,roles:{cache:new Collection()}}));
  client.guilds.cache.set("1543646911444291637",{emojis:{cache:ems}});
  assert.deepEqual(an.mensagem().components[0].toJSON().components.map(b=>b.emoji.name),[nomes.galaxia[0],nomes.jogo[0]]);
  assert.equal(await an.sincronizar(d),false);client.guilds.cache.clear();
  muda();d.l.msg=null;assert.equal(await an.sincronizar(d),false);assert.equal(d.l.posts,1,"apagaram: não posta de novo");
});

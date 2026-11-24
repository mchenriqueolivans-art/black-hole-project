"use strict";
// Leitura: todas as guildas agrupadas por game_id (community.guildsGroupedByGame).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-guilds-grouped-"));
process.env.DB_PATH=path.join(temp,"guilds-grouped.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";

const community=require("../src/community");
const owner="4444444444444444444";
const other="5555555555555555555";
// Um jogador, uma guilda: cada guilda do cenário tem seu próprio líder.
const owner2="6666666666666666666",owner3="7777777777777777777",joiner="8888888888888888888";
const FIELDS=["description","game_id","id","logo_url","member_count","name","tag"];

test.before(()=>{
  community.syncDiscordProfile({id:owner,username:"lider"});
  community.syncDiscordProfile({id:other,username:"membro"});
  for(const [id,username] of [[owner2,"lider2"],[owner3,"lider3"],[joiner,"entrante"]])community.syncDiscordProfile({id,username});
});

test("sem guildas: devolve uma lista vazia para cada jogo e omite legacy",()=>{
  assert.deepEqual(community.guildsGroupedByGame(),{"fate-trigger":[],valorant:[],superhero:[],"gta-vi":[],"free-fire":[],fortnite:[],"capa-hero":[]});
});

test("agrupa por game_id com os campos publicos e a contagem de membros",()=>{
  const ft=community.createGuild(owner,"Orbita","ORB","Time de Fate Trigger","fate-trigger");
  const vlr=community.createGuild(owner2,"Pulsar","PUL","","valorant");
  const old=community.createGuild(owner3,"Arquivo","ARQ","","legacy");
  const ft2=community.createGuild(other,"Quasar","QSR","","fate-trigger");
  community.joinGuild(joiner,ft.invite);

  const grouped=community.guildsGroupedByGame();
  assert.deepEqual(Object.keys(grouped),["fate-trigger","valorant","superhero","gta-vi","free-fire","fortnite","capa-hero"]);
  // Mais membros primeiro; cada guilda aparece so no proprio jogo.
  assert.deepEqual(grouped["fate-trigger"].map(g=>g.id),[ft.guild.id,ft2.guild.id]);
  assert.deepEqual(grouped.valorant.map(g=>g.id),[vlr.guild.id]);
  assert.deepEqual(grouped.superhero,[]);
  assert.deepEqual({...grouped["fate-trigger"][0]},{id:ft.guild.id,name:"Orbita",tag:"ORB",
    game_id:"fate-trigger",description:"Time de Fate Trigger",logo_url:"",member_count:2});
  for(const list of Object.values(grouped))
    for(const g of list) assert.deepEqual(Object.keys(g).sort(),FIELDS);

  const all=community.guildsGroupedByGame({includeLegacy:true});
  assert.deepEqual(Object.keys(all),["fate-trigger","valorant","superhero","gta-vi","free-fire","fortnite","capa-hero","legacy"]);
  assert.deepEqual(all.legacy.map(g=>g.id),[old.guild.id]);
  assert.equal(all.legacy[0].member_count,1);
});

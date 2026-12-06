"use strict";
// Revisão (2026-12-06): nome de guilda e de time entram no chat ("Convite para a guilda [TAG] nome",
// "Convite para o time nome") sem passar pelo filtro de links. Agora passam pela mesma conferência
// do chat, com a mesma mensagem. Nomes comuns de guilda com ponto continuam aceitos.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-nomes-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const squads=require("../src/squads");
test.after(()=>store.db.close());

const BARRA=/^Error: Por segurança, o chat só aceita links do site da BLACK HOLE, YouTube, Twitch, TikTok, Instagram, X e Kick\.$/;
let n=0;
function user(){
  const id=String(8800000000000000000n+BigInt(++n));
  community.syncDiscordProfile({id,username:"nome"+n,global_name:"Nome "+n});
  return id;
}
const tag=()=>"N"+String(++n).padStart(4,"0");
function cup(){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa "+(++n),startsAt:"2027-01-10T20:00",
    mode:"squad",teamSize:4,capacity:12,feeCents:0,rounds:3,first:"R$ 48,00"});
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
  return store.tournament(t.id);
}
const LINKS=["free-nitro.gift","Ganhe em golpe.com","steamcommunity.de/x","https://discord.gg/abc","Pix em premio.xyz",
  "discord.gg/convite","bit.do","evil\u3002com x"];
const NOMES_OK=["Void Arena","Team.Liquid BR","Os.Brabos","Bonde.Do Mal","Time.De Elite","Squad.GG","LOUD.gg","Liga.Pro BR",
  "Os Crias.Lol","Família.Eu","paiN.Gaming","Fúria.Top","Clã.Me Chama","G3X.Esports"];

test("guilda: nome com link é recusado ao criar; nomes comuns com ponto passam",()=>{
  for(const name of LINKS)
    assert.throws(()=>community.createGuild(user(),name,tag(),"","free-fire"),BARRA,JSON.stringify(name));
  assert.equal(store.row("SELECT COUNT(*) n FROM esports_guilds").n,0,"nenhuma guilda com link foi criada");
  for(const name of NOMES_OK){
    const created=community.createGuild(user(),name,tag(),"","free-fire");
    assert.equal(created.guild.name,name);
  }
});

test("guilda: trocar o nome para um link é recusado; mexer só no resto de uma guilda antiga continua",()=>{
  const owner=user();
  const {guild}=community.createGuild(owner,"Os.Brabos","BRB","","free-fire");
  for(const name of LINKS)
    assert.throws(()=>community.editGuild(guild.id,owner,{name,tag:"BRB",description:"",gameId:"free-fire"}),BARRA,JSON.stringify(name));
  assert.equal(community.guild(guild.id).name,"Os.Brabos");
  assert.equal(community.editGuild(guild.id,owner,{name:"Team.Liquid BR",tag:"TLB",description:"",gameId:"free-fire"}).name,"Team.Liquid BR");
  // Guilda antiga, criada antes do filtro: trocar a descrição (ou a logo) sem mexer no nome não trava.
  store.run("UPDATE esports_guilds SET name=? WHERE id=?","golpe.com",guild.id);
  assert.equal(community.editGuild(guild.id,owner,{name:"golpe.com",tag:"TLB",description:"Nova descrição",gameId:"free-fire"}).description,"Nova descrição");
  assert.throws(()=>community.editGuild(guild.id,owner,{name:"golpe.xyz",tag:"TLB",description:"",gameId:"free-fire"}),BARRA);
});

test("time: nome com link é recusado ao criar a sala e ao renomear; nomes comuns passam",()=>{
  const t=cup();
  const captain=user();
  for(const name of LINKS)assert.throws(()=>squads.createRoom(captain,t.id,name),BARRA,JSON.stringify(name));
  const r=squads.createRoom(captain,t.id,"Team.Liquid BR");
  assert.equal(r.name,"Team.Liquid BR");
  for(const name of LINKS)assert.throws(()=>squads.rename(captain,r.id,name),BARRA,JSON.stringify(name));
  for(const name of NOMES_OK)assert.equal(squads.rename(captain,r.id,name).name,name);
});

test("time salvo com nome antigo que tem link: a sala nova nasce com o nome padrão",()=>{
  const t1=cup(),t2=cup();
  const captain=user(),mate=user();
  const old=squads.createRoom(captain,t1.id,"Antigo");
  store.run("INSERT INTO squad_members(room_id,discord_id,slot,reserve) VALUES(?,?,2,0)",old.id,mate);
  store.run("UPDATE squad_rooms SET name=? WHERE id=?","free-nitro.gift",old.id);
  const {room}=squads.createFromSaved(captain,t2.id);
  assert.match(room.name,/^Time de /);
});

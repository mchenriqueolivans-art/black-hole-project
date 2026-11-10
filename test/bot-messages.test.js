"use strict";
// Fase 9: construtores de mensagem do bot (funções puras, sem Discord).
// A camada do bot só embrulha isto num embed; a lógica vem de store/community/profiles.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-botmsg-"));
process.env.DB_PATH=path.join(temp,"b.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="3333333333333333333";

const community=require("../src/community");
const store=require("../src/store");
const profiles=require("../src/profiles");
const m=require("../src/bot/messages");
const BASE="https://blackholecup-bot.squareweb.app";

const ana="2222222222222222222",org="5555555555555555555";
let guildId;
test.before(()=>{
  community.syncDiscordProfile({id:ana,username:"ana",global_name:"Ana Void",avatar:null});
  profiles.saveProfile(ana,"valorant",{nickname:"AnaVLR",ingameId:"Ana#BR1",platform:"pc",region:"BR"});
  profiles.saveProfile(ana,"fate-trigger",{nickname:"AnaFT"});
  community.syncDiscordProfile({id:org,username:"org",global_name:"Org",avatar:null});
  guildId=community.createGuild(org,"Nebulosa","NBL","Equipe de teste","valorant").guild.id;
});
test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("voidWelcome traz título, texto e link do site",()=>{
  const d=m.voidWelcome(BASE);
  assert.match(d.title,/VOID/);
  assert.ok(d.lines.length>=1);
  assert.equal(d.url,BASE+"/");
  // Sem base configurada, não inventa URL.
  assert.equal(m.voidWelcome("").url,null);
});

test("playerCard mostra perfis por jogo e estatísticas, com link do perfil",()=>{
  const d=m.playerCard(ana,{publicBaseUrl:BASE});
  assert.equal(d.found,true);
  assert.equal(d.title,"Ana Void");
  const body=d.lines.join("\n");
  assert.match(body,/AnaVLR/);
  assert.match(body,/AnaFT/);
  assert.match(body,/abates/i);
  assert.equal(d.url,BASE+"/perfil/"+ana);
});

test("playerCard com jogo foca só naquele jogo",()=>{
  const d=m.playerCard(ana,{gameId:"valorant",publicBaseUrl:BASE});
  const body=d.lines.join("\n");
  assert.match(body,/AnaVLR/);
  assert.doesNotMatch(body,/AnaFT/);
});

test("playerCard de conta sem perfil avisa e não quebra",()=>{
  const d=m.playerCard("7777777777777777777",{publicBaseUrl:BASE});
  assert.equal(d.found,false);
  assert.match(d.lines.join(" "),/ainda não entrou|Crie o seu/i);
});

test("playerCard escapa marcação do Discord no nome",()=>{
  community.syncDiscordProfile({id:"6666666666666666666",username:"x",global_name:"**Hack** @everyone",avatar:null});
  const d=m.playerCard("6666666666666666666",{});
  assert.doesNotMatch(d.title,/\*\*|@/);
});

test("guildInfo e guildList trazem os dados certos",()=>{
  const info=m.guildInfo(guildId,{publicBaseUrl:BASE});
  assert.equal(info.found,true);
  assert.match(info.lines.join("\n"),/\[NBL\] Nebulosa/);
  assert.equal(info.url,BASE+"/guilda/"+guildId);
  assert.equal(m.guildInfo(99999,{}).found,false);

  const list=m.guildList("valorant",{publicBaseUrl:BASE});
  assert.match(list.title,/VALORANT/);
  assert.match(list.lines.join("\n"),/Nebulosa/);
  assert.equal(list.url,BASE+"/guildas?game=valorant");
  assert.match(m.guildList("fate-trigger",{}).lines.join(" "),/Nenhuma guilda/);
  assert.equal(m.guildList("xadrez",{}).found,false);
});

test("tournamentSummary resume vagas e situação com link",()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Bot",gameId:"valorant",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open",org);
  const d=m.tournamentSummary(store.tournament(t.id),{publicBaseUrl:BASE});
  assert.match(d.title,/Copa Bot/);
  assert.match(d.lines.join("\n"),/Inscrições abertas/);
  assert.match(d.lines.join("\n"),/\/ 16/);
  assert.equal(d.url,BASE+"/torneio/"+t.id);
});

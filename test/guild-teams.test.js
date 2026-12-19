"use strict";
// Guildas: times, sublíderes, taxa da guilda, plano Livre/Pro e campeonatos exclusivos (dono, 2026-12-05).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-teams-"));
process.env.DB_PATH=path.join(temporary,"gt.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="950000000000000000";
process.chdir(temporary);
const community=require("../src/community");
const store=require("../src/store");
const {config}=require("../src/config");
const gt=require("../src/guild-teams");
const squads=require("../src/squads");
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

let counter=0;
function user(){const id=String(750000000000000000n+BigInt(++counter));community.syncDiscordProfile({id,username:"gt"+counter,global_name:"Jogador "+counter});return id;}
function guildWith(n,game="free-fire"){
  const owner=user();const g=community.createGuild(owner,"Guilda GT "+(++counter),"GT"+counter,"Equipe",game).guild;
  const ids=[owner];for(let i=1;i<n;i++){const id=user();store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",g.id,id);ids.push(id);}
  return {g,owner,ids};
}

test("times seguem o formato do jogo e cada jogador fica em um time só",()=>{
  const {g,owner,ids}=guildWith(9);
  assert.equal(gt.formatLabel("free-fire"),"4 titulares + 2 reservas");
  assert.equal(gt.formatLabel("valorant"),"5 titulares + 2 reservas");
  const t=gt.saveTeam(g.id,owner,{name:"Alpha",captainId:owner,starters:ids.slice(0,4),reserves:[ids[4]]});
  assert.equal(t.complete,true);
  assert.throws(()=>gt.saveTeam(g.id,owner,{name:"Beta",starters:[ids[1]]}),/já está no time Alpha/);
  assert.throws(()=>gt.saveTeam(g.id,owner,{name:"Beta",starters:ids.slice(5,9).concat([ids[4]])}),/4 titulares/);
  const beta=gt.saveTeam(g.id,owner,{name:"Beta",captainId:ids[5],starters:ids.slice(5,8)});
  assert.equal(beta.complete,false);
  assert.throws(()=>gt.saveTeam(g.id,owner,{name:"alpha",starters:[ids[8]]}),/já tem um time com esse nome/);
});

test("só líder e sublíderes montam times; até 2 sublíderes",()=>{
  const {g,owner,ids}=guildWith(5);
  assert.throws(()=>gt.saveTeam(g.id,ids[1],{name:"X",starters:[ids[1]]}),/líder e os sublíderes/);
  gt.setVice(g.id,owner,ids[1],true);gt.setVice(g.id,owner,ids[2],true);
  assert.throws(()=>gt.setVice(g.id,owner,ids[3],true),/2 sublíderes/);
  assert.throws(()=>gt.setVice(g.id,ids[1],ids[3],true),/Só o líder/);
  assert.equal(gt.saveTeam(g.id,ids[1],{name:"Do sub",starters:[ids[1]]}).name,"Do sub");
  community.removeMember(g.id,owner,ids[1]);
  assert.equal(gt.isVice(g.id,ids[1]),false);
  assert.equal(gt.teamOf(g.id,ids[1]),null);
});

test("taxa da guilda: 0% a 30%, divisão fecha na taxa e a simulação bate",()=>{
  const {g,owner,ids}=guildWith(4);
  assert.throws(()=>gt.setFee(g.id,owner,31),/0% a 30%/);
  assert.throws(()=>gt.setFee(g.id,owner,20,[{id:owner,pct:15}]),/soma 15%/);
  assert.throws(()=>gt.setFee(g.id,ids[1],10),/Só o líder/);
  gt.setFee(g.id,owner,20,[{id:owner,pct:15},{id:ids[1],pct:5}]);
  const sim=gt.simulate(g.id,100000,4);
  assert.equal(sim.feeCents,20000);assert.equal(sim.players,80000);assert.equal(sim.each,20000);
  assert.deepEqual(sim.split.map(s=>s.cents).sort((a,b)=>b-a),[15000,5000]);
  // Quem sai da guilda devolve a parte dele para o líder.
  community.removeMember(g.id,owner,ids[1]);
  assert.equal(gt.fee(g.id).split.find(s=>s.discord_id===owner).pct,20);
});

test("planos: só Livre e Pro; assinar fica bloqueado sem pagamento simulado",()=>{
  const {g,owner}=guildWith(2);
  assert.deepEqual(gt.PLANS.map(p=>p.id),["livre","pro"]);
  assert.equal(gt.plan(g.id).id,"livre");
  assert.throws(()=>gt.subscribe(g.id,owner,"pro"),/pagamento for ligado/);
  assert.throws(()=>gt.subscribe(g.id,owner,"elite"),/Plano inválido/);
  // Plano ligado (como faria o pagamento): lido como Pro; um 'elite' antigo também conta como Pro.
  store.run("INSERT INTO guild_plans(guild_id,plan,renews_at) VALUES(?,?,?)",g.id,"elite",new Date(Date.now()+864e5).toISOString());
  assert.equal(gt.plan(g.id).id,"pro");
  store.run("UPDATE guild_plans SET renews_at=? WHERE guild_id=?",new Date(Date.now()-1000).toISOString(),g.id);
  assert.equal(gt.plan(g.id).id,"livre");
});

test("campeonato exclusivo Pro só aceita sala de quem está numa guilda Pro do jogo",()=>{
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"org",title:"Copa Pro GT",startsAt:new Date(Date.now()+7*864e5).toISOString(),
    mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:1,vehicle:"Livre",first:"A",second:"B",mvp:"C",banner:null,exclusiveTier:"pro"});
  assert.throws(()=>store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"org",title:"Copa Elite GT",startsAt:new Date(Date.now()+7*864e5).toISOString(),
    mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:1,exclusiveTier:"elite"}),/Não ou Pro/);
  store.updateStatus(t.id,"open","org");
  const sem=user();
  assert.throws(()=>squads.createRoom(sem,t.id,"Sem guilda"),/plano Pro/);
  const {g,owner}=guildWith(1);
  assert.throws(()=>squads.createRoom(owner,t.id,"Livre"),/plano Pro/);
  store.run("INSERT INTO guild_plans(guild_id,plan,renews_at) VALUES(?,?,?)",g.id,"pro",new Date(Date.now()+864e5).toISOString());
  assert.ok(squads.createRoom(owner,t.id,"Pro").id);
});

test("time por jogo (15 Dez): escolhe o jogo, vagas do jogo, 1 time por jogo e nome do jogo ao lado do time",()=>{
 const community=require("../src/community"),gt=require("../src/guild-teams"),gtUi=require("../web/components/guild-teams");
 const n=String(750000000000000000n+BigInt(Math.floor(Math.random()*1e6)));
 const mk=i=>{const id=String(BigInt(n)+BigInt(i));community.syncDiscordProfile({id,username:"tj"+i,global_name:"TJ "+i});return id;};
 const owner=mk(1),ana=mk(2),bia=mk(3);
 const {guild:g,invite}=community.createGuild(owner,"Multi "+n.slice(-4),"M"+n.slice(-4),"x","valorant");
 community.joinGuild(ana,invite);community.joinGuild(bia,community.createInvite(g.id,owner,{}).code);
 community.setGuildGames(g.id,owner,["valorant","fortnite"]);
 community.setGuildMemberGames(g.id,owner,ana,["valorant","fortnite"]);
 assert.deepEqual(gt.teamGames(community.guild(g.id)),["valorant","fortnite"]);
 // Fortnite: 4 titulares; Bia não joga Fortnite pela guilda
 assert.throws(()=>gt.saveTeam(g.id,owner,{name:"FN",starters:[ana,bia],gameId:"fortnite"}),/não joga Fortnite/);
 assert.throws(()=>gt.saveTeam(g.id,owner,{name:"X",starters:[ana],gameId:"free-fire"}),/jogos da guilda/);
 const fn=gt.saveTeam(g.id,owner,{name:"FN Squad",starters:[ana],gameId:"fortnite"});
 assert.equal(fn.game_id,"fortnite");assert.equal(fn.format.starters,4);
 // Ana pode estar também num time de VALORANT, mas não em 2 de Fortnite
 const va=gt.saveTeam(g.id,owner,{name:"VAL",starters:[ana,bia]});
 assert.equal(va.game_id,"valorant");
 assert.throws(()=>gt.saveTeam(g.id,owner,{name:"FN 2",starters:[ana],gameId:"fortnite"}),/já está no time FN Squad/);
 // formulário lê o jogo
 const form=new URLSearchParams({name:"Z",game:"fortnite",starter_1:owner,starter_5:ana});
 const parsed=gtUi.teamFromForm(form,"valorant");
 assert.equal(parsed.gameId,"fortnite");assert.deepEqual(parsed.starters,[owner],"Fortnite só lê 4 titulares");
 // tela: campo Jogo e nome do jogo ao lado do time
 const sess={userId:owner,csrf:"c".repeat(64)};
 const page=require("../web/components/guilds").guildPage(community.guild(g.id),sess,{tab:"times"});
 assert.match(page,/name="game" data-team-game/);assert.match(page,/Fortnite/);
 assert.match(page,/class="bh-gl-tabgame">Fortnite</);
});

test("inscrição com time da guilda: lista só os times da pessoa, abre a sala com o nome e convida o resto",()=>{
  const {g,owner,ids}=guildWith(5);
  for(const id of ids)store.run("INSERT OR IGNORE INTO guild_member_games(guild_id,game_id,discord_id) VALUES(?,?,?)",g.id,"free-fire",id);
  gt.saveTeam(g.id,owner,{name:"Alpha GT",captainId:owner,starters:ids.slice(0,4),reserves:[ids[4]]});
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"org",title:"Copa Guilda GT",startsAt:new Date(Date.now()+7*864e5).toISOString(),
    mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:1,vehicle:"Livre",first:"A",second:"B",mvp:"C",banner:null});
  store.updateStatus(t.id,"open","org");
  const lista=squads.guildTeamsFor(owner,"free-fire");
  assert.deepEqual(lista.map(x=>x.name),["Alpha GT"]);
  assert.equal(squads.guildTeamsFor(user(),"free-fire").length,0);
  assert.throws(()=>squads.createFromGuildTeam(user(),t.id,lista[0].id),/não é de uma guilda sua/);
  const r=squads.createFromGuildTeam(owner,t.id,lista[0].id);
  assert.equal(r.room.name,"Alpha GT");
  const enviados=Array.isArray(r.invites)?r.invites:r.invites.sent;
  assert.equal(enviados.length,4); // 3 titulares + 1 reserva
});

test("time da guilda de outro jogo e incompleto (dono, 18 Dez 2026): aparece e abre a sala, o resto entra por convite",()=>{
  const {g,owner,ids}=guildWith(3);
  for(const id of ids)store.run("INSERT OR IGNORE INTO guild_member_games(guild_id,game_id,discord_id) VALUES(?,?,?)",g.id,"free-fire",id);
  gt.saveTeam(g.id,owner,{name:"Solo GT",captainId:owner,starters:[ids[0]],reserves:[]});
  const t=store.createTournament({guildId:config.guildId,gameId:"fortnite",ownerId:"org",title:"Copa Outro Jogo",startsAt:new Date(Date.now()+7*864e5).toISOString(),
    mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:1,vehicle:"Livre",first:"A",second:"B",mvp:"C",banner:null});
  store.updateStatus(t.id,"open","org");
  const lista=squads.guildTeamsFor(owner,"fortnite");
  const solo=lista.find(x=>x.name==="Solo GT");
  assert.ok(solo,"time de Free Fire aparece no campeonato de Fortnite");
  assert.equal(solo.sameGame,false);
  const r=squads.createFromGuildTeam(owner,t.id,solo.id);
  assert.equal(r.room.name,"Solo GT");
  const sent=squads.invite(owner,r.room.id,[ids[1]]);
  assert.equal(sent.sent.length,1,"colega da guilda de outro jogo pode ser chamado");
});

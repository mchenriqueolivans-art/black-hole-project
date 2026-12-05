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

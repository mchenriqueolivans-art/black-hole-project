"use strict";
// Central do campeonato por quedas (dono, 2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-cc-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const center=require("../src/cup-center");
const {cupCenter}=require("../web/components/cup-center");

let n=0;
const user=()=>{const id="63000000000000"+(1000+(++n));community.syncDiscordProfile({id,username:"c"+n,global_name:"Jog "+n});return id;};
function cup(){
  const owner=user();
  const t=store.createTournament({guildId:config.guildId,gameId:"superhero",ownerId:owner,title:"Copa Central",startsAt:"2027-01-20T22:00",mode:"squad",teamSize:2,capacity:8,feeCents:0,rounds:3,vehicle:"Livre",first:"R$ 10",second:"R$ 5",mvp:"-",banner:null});
  store.updateStatus(t.id,"open",owner);
  const g=community.createGuild(owner,"Guilda Central "+n,"GC"+n,"","superhero").guild;
  const team=(name,guild)=>{const ids=[user(),user()];
    const rid=Number(store.run("INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status,esports_guild_id) VALUES(?,?,?,?,'confirmed',?)",t.id,ids[0],"Cap "+name,name,guild).lastInsertRowid);
    const pids=ids.map((d,k)=>Number(store.run("INSERT INTO players(registration_id,game_name,role,discord_id) VALUES(?,?,?,?)",rid,name+" P"+k,"jogador",d).lastInsertRowid));
    return {rid,pids};};
  const a=team("Alfa",g.id),b=team("Beta",null);
  store.updateStatus(t.id,"closed",owner);
  return {t,owner,a,b,g};
}

test("queda com kills por jogador: total do time é a soma e a central mostra o histórico",()=>{
  const {t,owner,a,b}=cup();
  store.saveRound(t.id,1,[
    {registrationId:a.rid,placement:1,kills:"",players:[{playerId:a.pids[0],kills:4},{playerId:a.pids[1],kills:2}]},
    {registrationId:b.rid,placement:2,kills:"3",players:[]}],owner);
  const d=center.build(t.id);
  assert.equal(d.summary.roundsDone,1);
  assert.equal(d.teams[0].name,"Alfa","líder é quem fez mais pontos");
  assert.equal(d.teams[0].kills,6,"kills do time = soma dos jogadores");
  assert.equal(d.teams[0].players[0].byRound[1].kills,4,"histórico do jogador na queda 1");
  assert.equal(d.rounds[0].mvp.kills,4,"MVP da queda");
  assert.equal(d.rounds[0].booyah,"Alfa");
  assert.equal(d.rounds[1].status,"scheduled","queda não jogada");
  assert.equal(d.killers[0].kills,4,"ranking de kills");
  const guild=d.guilds.find(x=>x.guild);
  assert.equal(guild.points,d.teams[0].points,"guilda soma os pontos dos seus times");
  assert.ok(d.guilds.some(x=>!x.guild),"time sem guilda entra como 'Sem guilda'");
  const html=cupCenter(t.id,{myReg:a.rid,gameName:"SuperHero"});
  for(const part of ["Todas as quedas","Queda 1","Premiação total","R$ 15","1º lugar","3º lugar","Seu time","MVP","4 kills","👑"])
    assert.ok(html.includes(part),"mostra: "+part);
  assert.match(html,/data-cc-mvp="all"><span class="bh-cc-mvp-tag">MVP<\/span><b class="bh-cc-mvp-name">Alfa P0<\/b><span class="bh-cc-mvp-team">Alfa<\/span>/,"MVP de todas as quedas com o time sem destaque");
  assert.match(html,/name="cc-all"/,"um time aberto por vez");
  assert.doesNotMatch(html,/Times inscritos|Ranking de kills/,"sem abas de times e jogadores");
  assert.doesNotMatch(html,/ style="/,"sem style inline (CSP)");
});

test("jogador de outro time não entra na queda",()=>{
  const {t,owner,a,b}=cup();
  assert.throws(()=>store.saveRound(t.id,1,[
    {registrationId:a.rid,placement:1,kills:"",players:[{playerId:b.pids[0],kills:4}]},
    {registrationId:b.rid,placement:2,kills:"1"}],owner),/não pertence/);
});

test("sem quedas homologadas, a central abre vazia e sem erro",()=>{
  const {t}=cup();
  const d=center.build(t.id);
  assert.equal(d.summary.roundsDone,0);
  assert.equal(d.summary.leader,null);
  assert.ok(cupCenter(t.id).includes("Queda ainda não jogada"));
});

test("time ainda montando a sala aparece como inscrito, e o status mostra a data antes de começar",()=>{
  const {t}=cup();
  const cap=user(),mate=user();
  const room=Number(store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code) VALUES(?,?,?,?)",t.id,cap,"Black Pomba","CODE"+n).lastInsertRowid);
  store.run("INSERT INTO squad_members(room_id,discord_id,slot) VALUES(?,?,1),(?,?,2)",room,cap,room,mate);
  const d=center.build(t.id);
  const forming=d.teams.find(tm=>tm.name==="Black Pomba");
  assert.ok(forming&&forming.forming,"sala aberta entra na lista");
  assert.equal(forming.filled,2);assert.equal(d.summary.forming,1);
  const html=cupCenter(t.id,{me:cap});
  assert.match(html,/Montando 2\/\d/);
  assert.match(html,/bh-cc-row is-me is-forming/,"o capitão vê o próprio time destacado");
  assert.match(html,/Começa 20 Jan/);assert.doesNotMatch(html,/Em andamento/);
});

test("premiação: soma o total e entende R$ com ponto e vírgula",()=>{
  const {money,brl}=require("../web/components/cup-center");
  assert.equal(money("R$ 1.500,50"),1500.5);
  assert.equal(money("A definir"),null);
  assert.equal(money("-"),null);
  assert.equal(brl(1500.5),"R$ 1.500,50");
  assert.equal(brl(850),"R$ 850");
});

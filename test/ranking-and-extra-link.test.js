"use strict";
// 2026-11-20: rede "Extra" (nome + link escolhidos pelo jogador) e ranking de jogadores.
const test=require("node:test");
const assert=require("node:assert/strict");
const os=require("node:os"),path=require("node:path"),fs=require("node:fs");

const dir=fs.mkdtempSync(path.join(os.tmpdir(),"bh-rank-"));
process.env.DB_PATH=path.join(dir,"rank.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";

const community=require("../src/community");
const store=require("../src/store");
const identity=require("../web/components/identity");

const ana="920000000000000001",bia="920000000000000002";
for(const [id,name] of [[ana,"ana"],[bia,"bia"]])community.syncDiscordProfile({id,username:name+"_r",global_name:name.toUpperCase(),avatar:null});
const profileOf=id=>JSON.parse(store.row("SELECT profile_json FROM user_accounts WHERE discord_id=?",id).profile_json||"{}");

test("rede Extra: salva nome e link https, recusa link inseguro e some quando fica em branco",()=>{
  community.updateFicha(ana,{socialExtra:{name:"  Kick <b>  ",url:"https://kick.com/ana"}});
  assert.deepEqual(profileOf(ana).socialExtra,{name:"Kick b",url:"https://kick.com/ana"});
  const extras=identity.extrasOf({profile:profileOf(ana)});
  const item=extras.socials.find(s=>s.key==="extra");
  assert.equal(item.label,"Kick b");
  assert.equal(item.url,"https://kick.com/ana");
  assert.doesNotMatch(identity.socialsModal(extras),/<b>/,"o nome escolhido sai escapado");
  assert.throws(()=>community.updateFicha(ana,{socialExtra:{name:"X",url:"javascript:alert(1)"}}),/https/);
  assert.throws(()=>community.updateFicha(ana,{socialExtra:{name:"X",url:"http://inseguro.example"}}),/https/);
  assert.throws(()=>community.updateFicha(ana,{socialExtra:{name:"",url:"https://kick.com/ana"}}),/nome/i);
  community.updateFicha(ana,{socialExtra:{name:"",url:""}});
  assert.equal(profileOf(ana).socialExtra,undefined);
  assert.equal(identity.extrasOf({profile:profileOf(ana)}).socials.some(s=>s.key==="extra"),false);
});

test("ranking: lista quem tem conta, ordena por abates homologados e abre para visitante sem formulário",async()=>{
  const info=store.run("INSERT INTO tournament_archive(tournament_id,game_id,title,starts_at,finished_at,total_teams,champion_team) VALUES(?,?,?,?,?,?,?)",
    9001,"valorant","Copa Ranking",new Date().toISOString(),new Date().toISOString(),2,"Time Bia");
  const archiveId=Number(info.lastInsertRowid);
  store.run("INSERT INTO tournament_archive_players(archive_id,position,discord_id,game_name,team_name,team_position,kills,deaths,games) VALUES(?,?,?,?,?,?,?,?,?)",archiveId,1,bia,"bia","Time Bia",1,9,2,3);
  store.run("INSERT INTO tournament_archive_players(archive_id,position,discord_id,game_name,team_name,team_position,kills,deaths,games) VALUES(?,?,?,?,?,?,?,?,?)",archiveId,2,ana,"ana","Time Ana",2,4,5,3);
  const all=community.playerRanking();
  assert.deepEqual(all.slice(0,2).map(p=>[p.discord_id,p.rank,p.kills,p.titles,p.tournaments]),[[bia,1,9,1,1],[ana,2,4,0,1]]);
  assert.equal(community.playerRanking({game:"fate-trigger"}).every(p=>p.kills===0),true,"filtro por jogo não soma outro jogo");
  assert.equal(community.playerRanking({game:"' OR 1=1 --"}).length,all.length,"jogo inválido vira ranking geral");

  const {ranked}=require("../src/game-popularity"),jogoDe=h=>(h.match(/class="bh-rk-faixa" data-game="([^"]+)"/)||[])[1];
  const server=require("../src/http").createHttp();
  await new Promise(r=>server.listening?r():server.once("listening",r));
  const base="http://127.0.0.1:"+server.address().port;
  try {
    const r=await fetch(base+"/ranking?tipo=jogadores&jogo=valorant",{redirect:"manual",signal:AbortSignal.timeout(5000)});
    assert.equal(r.status,200);
    const html=await r.text();
    assert.match(html,/<h1 id="ranking-titulo">Top 100 <span>jogadores<\/span><\/h1>/);
    assert.ok(html.indexOf("BIA")<html.indexOf("ANA"),"quem tem mais abates vem primeiro");
    assert.doesNotMatch(html,/name="csrf"| style="/);
    assert.equal((await fetch(base+"/ranking?jogo=%3Cscript%3E",{signal:AbortSignal.timeout(5000)})).status,200);
    // O site lembra o último jogo escolhido: voltar sem ?jogo= abre nele de novo.
    const pick=await fetch(base+"/ranking?jogo=valorant",{signal:AbortSignal.timeout(5000)});
    const set=pick.headers.get("set-cookie")||"";
    assert.match(set,/^bh_rk_jogo=valorant;.*HttpOnly/);
    // Um jogo que não é o primeiro da fila, para não confundir a lembrança com o padrão.
    const outro=ranked().at(-1).id;
    const back=await (await fetch(base+"/ranking",{headers:{cookie:"bh_rk_jogo="+outro},signal:AbortSignal.timeout(5000)})).text();
    assert.equal(jogoDe(back),outro);
    const junk=await (await fetch(base+"/ranking",{headers:{cookie:"bh_rk_jogo=%3Cx%3E"},signal:AbortSignal.timeout(5000)})).text();
    assert.equal(jogoDe(junk),ranked()[0].id,"cookie inválido é ignorado: abre no mais jogado");
  } finally {server.close();}
});

test("guilda: uma por jogo — pode criar em outro jogo, não no mesmo",()=>{
  const lider="920000000000000009";
  community.syncDiscordProfile({id:lider,username:"lider_r",global_name:"LIDER",avatar:null});
  const primeira=community.createGuild(lider,"Guilda Valorant","GVA","","valorant");
  assert.throws(()=>community.createGuild(lider,"Outra Valorant","OVA","","valorant"),/já lidera uma guilda deste jogo/);
  const segunda=community.createGuild(lider,"Guilda Fate","GFT","","fate-trigger");
  assert.notEqual(primeira.guild.id,segunda.guild.id);
  assert.equal(community.guildsFor(lider).length,2);
  // 1 sua + 1 em que participa: o líder pode entrar em UMA outra do mesmo jogo.
  const outro="920000000000000010";
  community.syncDiscordProfile({id:outro,username:"outro_r",global_name:"OUTRO",avatar:null});
  const terceira=community.createGuild(outro,"Rival Valorant","RVA","","valorant");
  assert.equal(community.joinGuild(lider,terceira.invite).guild.id,terceira.guild.id);
  const mais="920000000000000011";
  community.syncDiscordProfile({id:mais,username:"mais_r",global_name:"MAIS",avatar:null});
  const quarta=community.createGuild(mais,"Quarta Valorant","QVA","","valorant");
  assert.throws(()=>community.joinGuild(lider,quarta.invite),/já participa de uma guilda deste jogo/);
});

test("ranking: abre direto nos jogadores com troca para guildas; o de guildas ordena por vitórias",async()=>{
  const a=store.row("SELECT id FROM esports_guilds WHERE tag='GVA'").id,b=store.row("SELECT id FROM esports_guilds WHERE tag='RVA'").id;
  const info=store.run("INSERT INTO tournament_archive(tournament_id,game_id,title,starts_at,finished_at,total_teams,champion_team) VALUES(?,?,?,?,?,?,?)",
    9002,"valorant","Copa Guildas",new Date().toISOString(),new Date().toISOString(),2,"Rival Valorant");
  const archiveId=Number(info.lastInsertRowid);
  store.run("INSERT INTO tournament_archive_teams(archive_id,position,team_name,guild_id,kills,deaths,wins,rounds_played,points) VALUES(?,?,?,?,?,?,?,?,?)",archiveId,1,"Rival Valorant",b,20,5,3,4,60);
  store.run("INSERT INTO tournament_archive_teams(archive_id,position,team_name,guild_id,kills,deaths,wins,rounds_played,points) VALUES(?,?,?,?,?,?,?,?,?)",archiveId,2,"Guilda Valorant",a,12,9,1,4,30);
  const top=community.guildRanking({game:"valorant"});
  assert.deepEqual(top.slice(0,2).map(g=>[g.tag,g.rank,g.wins,g.titles]),[["RVA",1,3,1],["GVA",2,1,0]]);
  assert.equal(community.guildRanking({game:"fate-trigger"}).every(g=>g.wins===0),true);

  const {ranked}=require("../src/game-popularity"),jogoDe=h=>(h.match(/class="bh-rk-faixa" data-game="([^"]+)"/)||[])[1];
  const server=require("../src/http").createHttp();
  await new Promise(r=>server.listening?r():server.once("listening",r));
  const base="http://127.0.0.1:"+server.address().port;
  const get=async url=>{const r=await fetch(base+url,{signal:AbortSignal.timeout(5000)});return {status:r.status,html:await r.text()};};
  try {
    const entrada=await get("/ranking");
    assert.equal(entrada.status,200);
    assert.match(entrada.html,/Top 100 <span>jogadores<\/span>/,"sem tela de escolha: abre direto nos jogadores");
    const aberto=jogoDe(entrada.html);
    assert.equal(aberto,ranked()[0].id);
    assert.ok(entrada.html.includes(`href="/ranking?tipo=jogadores&amp;jogo=${aberto}" aria-current="page"`));
    assert.ok(entrada.html.includes(`href="/ranking?tipo=guildas&amp;jogo=${aberto}"`));
    const guildas=await get("/ranking?tipo=guildas&jogo=valorant");
    assert.match(guildas.html,/Top 100 <span>guildas<\/span>/);
    assert.ok(guildas.html.indexOf("Rival Valorant")<guildas.html.indexOf("Guilda Valorant"),"mais vitórias vem primeiro");
    assert.doesNotMatch(guildas.html,/name="csrf"| style="/);
    assert.equal((await get("/ranking?tipo=%3Cscript%3E")).html.includes("<script>alert"),false);
  } finally {server.close();}
});

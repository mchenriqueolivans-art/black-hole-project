"use strict";
// Render real SSR pages against a disposable SQLite database. Changing cwd before
// any application require also prevents dotenv from reading the workspace .env.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const appRoot=path.resolve(__dirname,"..");
const originalCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-player-layout-"));
process.chdir(temporary);
process.env.DB_PATH=path.join(temporary,"player-layout.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.PUBLIC_BASE_URL="";
const community=require(path.join(appRoot,"src/community"));
const profiles=require(path.join(appRoot,"src/profiles"));
const store=require(path.join(appRoot,"src/store"));
const context=require(path.join(appRoot,"src/request-context"));
const {myAccount:onlyAccount,settingsPage}=require(path.join(appRoot,"web/components/account"));const myAccount=(s,o)=>onlyAccount(s,o)+settingsPage(s,o);
const {playerProfile}=require(path.join(appRoot,"web/components/profile"));
const {competitiveBlock}=require(path.join(appRoot,"web/components/player-competitive"));
let sequence=0;

test.after(()=>{
  store.db.close();
  process.chdir(originalCwd);
  fs.rmSync(temporary,{recursive:true,force:true});
});

function player(gameIds=["valorant"]){
  const id=String(900000000000000000n+BigInt(++sequence));
  community.syncDiscordProfile({id,username:"fixture-"+sequence,global_name:"Jogador de teste"});
  community.updateFicha(id,{birthdate:"2000-01-01",device:"PC",country:"Brasil",state:"Bahia",creator:true,pro:true,bio:"Bio preservada"});
  for(const gameId of gameIds)profiles.saveProfile(id,gameId,{nickname:"Nick "+gameId,ingameId:"ID-"+gameId,platform:"pc",region:"BR"});
  return {id,session:{userId:id,csrf:"fixture-csrf-token"}};
}
const pages=p=>[myAccount(p.session),playerProfile(p.id)];
const competitive=html=>html.slice(html.indexOf('id="competitivo"'),html.indexOf('id="historico"'));
const labels=html=>[...html.matchAll(/<label class="game-tab"[^>]*>([^<]+)<\/label>/g)].map(m=>m[1]);

function addTournament(p,{title,official=false,round=1,gameId="valorant",win=true}={}){
  const inserted=store.run(`INSERT INTO tournaments(guild_id,owner_id,title,starts_at,mode,players_per_team,capacity,fee_cents,rounds,game_id,status)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`,"fixture-guild",p.id,title,"2026-11-01T12:00:00Z","solo",1,16,0,3,gameId,"closed");
  const tournament=Number(inserted.lastInsertRowid);
  const registration=Number(store.run(`INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status)
    VALUES(?,?,?,?,?)`,tournament,p.id,"Capitão","Equipe de teste","confirmed").lastInsertRowid);
  store.run("INSERT INTO matches(tournament_id,registration_id,round_no,placement,kills,score) VALUES(?,?,?,?,?,?)",tournament,registration,round,win?1:2,4,win?20:10);
  if(!win){
    const rivalId=String(800000000000000000n+BigInt(++sequence));
    const rival=Number(store.run(`INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status)
      VALUES(?,?,?,?,?)`,tournament,rivalId,"Rival","Equipe rival "+sequence,"confirmed").lastInsertRowid);
    store.run("INSERT INTO matches(tournament_id,registration_id,round_no,placement,kills,score) VALUES(?,?,?,?,?,?)",tournament,rival,round,1,8,20);
  }
  if(official){
    store.run("INSERT INTO official_rounds(tournament_id,round_no,published_by) VALUES(?,?,?)",tournament,round,"fixture-admin");
    store.run("INSERT INTO official_tournaments(tournament_id,published_by) VALUES(?,?)",tournament,"fixture-admin");
  }
  return tournament;
}

test("official final records unlock Lenda only with a positive balance in each game",()=>{
  const p=player(["valorant","fate-trigger"]);
  assert.deepEqual(community.competitiveRecordsFor(p.id),{});

  addTournament(p,{title:"Vitória VALORANT",official:true,gameId:"valorant",win:true});
  assert.deepEqual(community.competitiveRecordsFor(p.id).valorant,{wins:1,losses:0,total:1,legendUnlocked:true});

  addTournament(p,{title:"Derrota VALORANT",official:true,gameId:"valorant",win:false});
  assert.deepEqual(community.competitiveRecordsFor(p.id).valorant,{wins:1,losses:1,total:2,legendUnlocked:false});

  addTournament(p,{title:"Virada VALORANT",official:true,gameId:"valorant",win:true});
  addTournament(p,{title:"Derrota Fate",official:true,gameId:"fate-trigger",win:false});
  addTournament(p,{title:"Resultado privado",official:false,gameId:"valorant",win:false});
  assert.deepEqual(community.competitiveRecordsFor(p.id),{
    "fate-trigger":{wins:0,losses:1,total:1,legendUnlocked:false},
    valorant:{wins:2,losses:1,total:3,legendUnlocked:true},
  });
});

test("one registered game produces one usable radio choice in both pages",()=>{
  const p=player();
  for(const html of pages(p)){
    assert.deepEqual(labels(html),["VALORANT"]);
    assert.match(competitive(html),/type="radio"[^>]+name="bh-cp"[^>]+checked/);
    assert.match(competitive(html),/<fieldset[^>]*>/);
    assert.match(competitive(html),/<legend[^>]*>[^<]*Jogo/);
    assert.match(competitive(html),/Nick valorant/);
    assert.match(competitive(html),/ID-valorant/);
    assert.doesNotMatch(competitive(html),/role="tablist"|role="tabpanel"/);
    // Owner's add-profile select must still offer games not yet registered.
    assert.doesNotMatch(competitive(html).split("</fieldset>")[0],/Fate Trigger|Super Hero/);
  }
});

test("three registered games render exactly their three profiles without duplicated award catalog",()=>{
  const p=player(["fate-trigger","valorant","superhero"]);
  for(const html of pages(p)){
    assert.deepEqual(labels(html),["Fate Trigger","Super Hero","VALORANT"]);
    assert.equal((competitive(html).match(/class="game-panel"/g)||[]).length,3);
    assert.equal((competitive(html).match(/class="award /g)||[]).length,6);
    assert.match(competitive(html),/Nick fate-trigger/);
    assert.match(competitive(html),/Nick superhero/);
  }
});

test("zero games has a truthful empty state and owner can create the first profile",()=>{
  const p=player([]);
  for(const html of pages(p)){
    assert.deepEqual(labels(html),[]);
    assert.match(competitive(html),/Nenhum perfil de jogo ainda/);
    assert.doesNotMatch(competitive(html),/class="game-panel"|type="radio"/);
    assert.equal((competitive(html).match(/class="award /g)||[]).length,6);
  }
  const own=myAccount(p.session);
  assert.match(own,/action="\/perfil\/jogo"/);
  assert.match(own,/Criar perfil/);
  assert.doesNotMatch(playerProfile(p.id),/action="\/perfil\/jogo"/);
  community.adminSetTitles(p.id,[{title:"Campeão VOID CUP"}]);
  assert.equal((competitive(playerProfile(p.id)).match(/class="award is-unlocked"/g)||[]).length,1);
});

test("six distinct awards keep manual control except for the automatic Lenda",()=>{
  const p=player();
  const expected=["Campeão VOID CUP","Destaque da temporada","Championship America 2027","SUP","MVP","Lenda do Void"];
  for(const html of pages(p)){
    const area=competitive(html);
    assert.deepEqual([...area.matchAll(/class="award-title">([^<]+)<\/span>/g)].map(m=>m[1]),expected);
    assert.equal((area.match(/class="award is-locked"/g)||[]).length,6);
    assert.equal((area.match(/Não obtido/g)||[]).length,6);
    assert.equal((area.match(/class="award is-unlocked"/g)||[]).length,0);
    assert.match(area,/player-award-mvp\.png/);
    assert.match(area,/player-award-sup\.png/);
    assert.match(area,/player-award-america-2027\.png/);
    assert.match(area,/player-award-legend\.png/);
  }
  // Neither self-selected pro/creator roles nor an arbitrary title unlocks awards.
  community.adminSetTitles(p.id,[{title:"Jogador profissional"},{title:"MVP juvenil"}]);
  assert.equal((competitive(playerProfile(p.id)).match(/class="award is-unlocked"/g)||[]).length,0);
  community.adminSetTitles(p.id,[{title:"MVP",year:2026},{title:"Lenda BLACK HOLE"}]);
  for(const html of pages(p)){
    const area=competitive(html);
    assert.equal((area.match(/class="award is-unlocked"/g)||[]).length,1);
    assert.equal((area.match(/Não obtido/g)||[]).length,5);
    const states=Object.fromEntries([...area.matchAll(/<div class="award ([^"]+)"[^>]*>[\s\S]*?<span class="award-title">([^<]+)<\/span>/g)].map(m=>[m[2],m[1]]));
    assert.equal(states.MVP,"is-unlocked");
    assert.equal(states["Lenda do Void"],"is-locked");
    assert.equal(states["Campeão VOID CUP"],"is-locked");
    assert.equal(states.SUP,"is-locked");
    assert.doesNotMatch(html,/bh-fp-titles/);
  }
});

test("result graph and automatic Lenda follow the selected game's official balance",()=>{
  const p=player(["valorant","fate-trigger"]);
  addTournament(p,{title:"Vitória oficial",official:true,gameId:"valorant",win:true});
  addTournament(p,{title:"Derrota oficial",official:true,gameId:"fate-trigger",win:false});
  community.adminSetTitles(p.id,[{title:"Lenda BLACK HOLE"},{title:"SUP"}]);

  for(const html of pages(p)){
    const area=competitive(html);
    assert.equal((area.match(/class="game-result-chart"/g)||[]).length,2);
    assert.match(area,/Desempenho oficial/);
    assert.match(area,/Vitórias <b>1<\/b>/);
    assert.match(area,/Derrotas <b>0<\/b>/);
    assert.match(area,/Vitórias <b>0<\/b>/);
    assert.match(area,/Derrotas <b>1<\/b>/);
    assert.match(area,/class="game-result-head"><span>Desempenho oficial<\/span><strong>100%<\/strong>/);
    assert.match(area,/class="game-result-head"><span>Desempenho oficial<\/span><strong>0%<\/strong>/);
    assert.match(area,/data-auto-award="lenda-do-void"/);
    assert.match(area,/data-game-states="0,1"/);
    const states=Object.fromEntries([...area.matchAll(/<div class="award ([^"]+)"[^>]*>[\s\S]*?<span class="award-title">([^<]+)<\/span>/g)].map(m=>[m[2],m[1]]));
    assert.equal(states.SUP,"is-unlocked");
    assert.equal(states["Lenda do Void"],"is-locked");
  }
  assert.match(playerProfile(p.id),/src="\/ui\/player\.js/);
});

test("result graph summarizes a tied official record as fifty percent",()=>{
  const html=competitiveBlock({
    gameProfiles:[{game_id:"valorant",nickname:"Defeat",ingame_id:"DEF#BR1",platform:"pc",region:"BR",photo_url:""}],
    records:{valorant:{wins:1,losses:1,total:2,legendUnlocked:false}},
  });
  assert.match(html,/class="game-result-head"><span>Desempenho oficial<\/span><strong>50%<\/strong>/);
  assert.doesNotMatch(html,/<strong>1 <span aria-hidden="true">×<\/span> 1<\/strong>/);
});

test("identity and professional facts precede competition, with one full-width history last",()=>{
  const p=player();
  for(const html of pages(p)){
    const hero=html.indexOf('class="bh-hx-card');// perfil remasterizado (2026-12-05): faixa do perfil no topo
    const ficha=html.indexOf('id="ficha"');
    const area=html.indexOf('id="competitivo"');
    const history=html.indexOf('id="historico"');
    assert.ok(hero>0&&hero<ficha&&ficha<area&&area<history);
    assert.equal((html.match(/id="historico"/g)||[]).length,1);
    const facts=html.slice(ficha,area);
    assert.match(facts,/>Idade</);
    assert.match(facts,/>Aparelho</);
    assert.match(facts,/>PC</);
    assert.match(facts,/>Brasil</);
    assert.match(facts,/>Bahia</);
    // Selos Criador/Pro saíram da ficha e ficam no perfil do topo (dono, 2026-12-05).
    const top=html.slice(hero,ficha);
    assert.match(top,/data-role="creator"/);
    assert.match(top,/data-role="pro"/);
    assert.doesNotMatch(facts,/data-role=/);
    assert.doesNotMatch(html,/class="bh-pg-stats"|class="performance-strip"|class="bh-gp-stats"/);
    assert.doesNotMatch(competitive(html),/<dt>Guilda|<dt>Idade|<dt>Aparelho|<dt>País/);
    assert.match(html,/data-blackhole data-bh-mode="dashboard"|data-void-hole|bh-dash-scene/);
    assert.match(html,/Bio preservada/);
  }
});

test("public history includes only homologated rounds once while account retains championships source",()=>{
  const p=player();
  addTournament(p,{title:"Final pública",official:true});
  addTournament(p,{title:"Resultado privado"});
  const publicHtml=playerProfile(p.id);
  assert.equal((publicHtml.match(/Final pública/g)||[]).length,1);
  assert.doesNotMatch(publicHtml,/Resultado privado/);
  const privateHtml=myAccount(p.session);
  assert.equal((privateHtml.match(/Final pública/g)||[]).length,1);
  assert.equal((privateHtml.match(/Resultado privado/g)||[]).length,1);
  assert.match(privateHtml,/Aguardando resultado/);
});

test("owner keeps create edit remove forms with CSRF only inside the career dialog",()=>{
  const p=player();
  const html=myAccount(p.session);
  assert.match(html,/action="\/perfil\/jogo"/);
  assert.match(html,/action="\/perfil\/jogo\/remover"/);
  assert.match(html,/name="csrf" value="fixture-csrf-token"/);
  assert.match(html,/action="\/perfil\/ficha"/);
  assert.match(html,/data-fp="device"/);
  assert.match(html,/data-fp-roles/);
  assert.doesNotMatch(playerProfile(p.id),/href="\/minha-conta#perfil-valorant"/);
  const owner=context.run({session:p.session},()=>playerProfile(p.id));
  assert.doesNotMatch(owner,/href="\/minha-conta#perfil-valorant"/);
  const visitor=context.run({session:{userId:"999999999999999999",csrf:"other"}},()=>playerProfile(p.id));
  assert.doesNotMatch(visitor,/href="\/minha-conta#perfil-valorant"/);
});

test("a competitive profile refuses external player photo links",()=>{
  const p=player([]);
  assert.throws(()=>profiles.saveProfile(p.id,"valorant",{nickname:"Defeat",ingameId:"DEF#1",platform:"pc",region:"BR",photoUrl:"https://cdn.example.test/defeat.png"}),/foto/i);
  assert.equal(profiles.profile(p.id,"valorant"),null);
  profiles.saveProfile(p.id,"valorant",{nickname:"Defeat",ingameId:"DEF#1",platform:"pc",region:"BR"});
  assert.throws(()=>profiles.saveProfile(p.id,"valorant",{nickname:"Defeat",ingameId:"DEF#1",platform:"pc",region:"BR",photoUrl:"data:image/png;base64,abc"}),/foto/i);
  assert.equal(profiles.profile(p.id,"valorant").photo_url,"");
});

test("player identity card uses the game photo and never falls back to Discord avatar",()=>{
  const avatar="https://cdn.example.test/discord-avatar.png";
  const noPhoto=competitiveBlock({gameProfiles:[{game_id:"valorant",nickname:"Defeat",ingame_id:"DEF#BR1",platform:"pc",region:"BR",photo_url:""}],extras:{},avatar});
  assert.match(noPhoto,/class="game-player-card"/);
  assert.doesNotMatch(noPhoto,/Perfil no VALORANT/);
  assert.match(noPhoto,/class="game-player-placeholder"/);
  assert.doesNotMatch(noPhoto,/discord-avatar\.png/);
  assert.match(noPhoto,/>Plataforma</);
  assert.match(noPhoto,/>Região</);
  const photoUrl="/uploads/jogadores/800000000000000009-"+"ab".repeat(16)+".png";
  const uploaded=competitiveBlock({gameProfiles:[{game_id:"valorant",nickname:"Defeat",ingame_id:"DEF#BR1",platform:"pc",region:"BR",photo_url:photoUrl}],extras:{},avatar});
  assert.match(uploaded,new RegExp(`class="game-player-photo" src="${photoUrl.replace(/[.]/g,"\\.")}"`));
  assert.doesNotMatch(uploaded,/game-player-placeholder/);
  assert.equal((uploaded.match(/class="award /g)||[]).length,6);
  // Valor externo antigo no banco: mostra o marcador, nunca busca a imagem de fora.
  const external=competitiveBlock({gameProfiles:[{game_id:"valorant",nickname:"Defeat",ingame_id:"DEF#BR1",platform:"pc",region:"BR",photo_url:"https://cdn.example.test/player-upload.png"}],extras:{},avatar});
  assert.match(external,/class="game-player-placeholder"/);
  assert.doesNotMatch(external,/cdn\.example\.test/);
});

test("career dialog owns profile controls while competitive cards stay read-only",()=>{
  const p=player();
  const account=myAccount(p.session),area=competitive(account),publicHtml=playerProfile(p.id);
  assert.match(account,/data-bh-open="carreira-perfil"/);
  assert.match(account,/id="carreira-perfil"/);
  assert.match(account,/Painel de carreira/);
  assert.match(account,/name="photo"/);
  assert.doesNotMatch(account,/name="photo_url"/);
  assert.match(account,/Enviar imagem/);
  assert.match(account,/action="\/perfil\/jogo"/);
  assert.match(account,/action="\/perfil\/jogo\/remover"/);
  assert.doesNotMatch(area,/Editar perfil|Adicionar perfil|action="\/perfil\/jogo/);
  assert.doesNotMatch(publicHtml,/carreira-perfil|Painel de carreira|data-bh-open="carreira-perfil"/);
});

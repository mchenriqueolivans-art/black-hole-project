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
const {jogos,conquistas}=require(path.join(appRoot,"web/components/player-competitive"));
// Perfil em abas (dono, 2 Jan 2027): os jogos (Resumo) e as conquistas (aba própria) são blocos separados.
const competitiveBlock=o=>jogos(o)+conquistas(o);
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
// Apelido comprido quebra com <wbr>; o texto é o mesmo.
const competitive=html=>html.slice(html.indexOf('id="competitivo"'),html.indexOf('id="historico"')).replace(/<wbr>/g,"");
// Uma carta por jogo ("Cartas com nome", dono, 2 Jan 2027); o nome do jogo abre o title da carta.
const labels=html=>[...html.matchAll(/<li class="bh-carta"[^>]* title="([^"·]+?)(?: · [^"]*)?">/g)].map(m=>m[1]);
const carta=(html,gameId)=>(html.match(new RegExp(`<li class="bh-carta" id="perfil-${gameId}"[\\s\\S]*?</li>`))||[""])[0].replace(/<wbr>/g,"");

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

test("one registered game produces one card in both pages",()=>{
  const p=player();
  for(const html of pages(p)){
    assert.deepEqual(labels(html),["VALORANT"]);
    // A carta já mostra tudo: não há mais escolha por rádio. O bloco continua com título e a arte com o nome do jogo.
    assert.match(html,/id="competitivo" aria-labelledby="competitivo-title"/);
    assert.match(competitive(html),/<h2 id="competitivo-title">(?:Meus jogos|Jogos)<\/h2>/);
    assert.match(carta(html,"valorant"),/<img src="\/images\/[^"]+" alt="VALORANT"/);
    assert.doesNotMatch(competitive(html),/type="radio"|data-cartas-ir/,"com um jogo só não há escolha nem setas");
    assert.match(competitive(html),/Nick valorant/);
    assert.match(competitive(html),/ID-valorant/);
    assert.doesNotMatch(competitive(html),/role="tablist"|role="tabpanel"/);
    // Jogos sem perfil só aparecem no formulário de Configurações, nunca nas cartas.
    assert.doesNotMatch(competitive(html),/Fate Trigger|Super Hero/);
  }
});

test("three registered games render exactly their three profiles without duplicated award catalog",()=>{
  const p=player(["fate-trigger","valorant","superhero"]);
  for(const html of pages(p)){
    assert.deepEqual(labels(html),["Fate Trigger","Super Hero","VALORANT"]);
    assert.equal((competitive(html).match(/class="bh-carta"/g)||[]).length,3);
    assert.equal((competitive(html).match(/class="award /g)||[]).length,6);
    assert.match(competitive(html),/Nick fate-trigger/);
    assert.match(competitive(html),/Nick superhero/);
    for(const g of ["fate-trigger","valorant","superhero"])assert.match(carta(html,g),new RegExp(`Nick ${g}[\\s\\S]*ID-${g}`));
  }
});

test("zero games has a truthful empty state and owner can create the first profile",()=>{
  const p=player([]);
  for(const html of pages(p)){
    assert.deepEqual(labels(html),[]);
    assert.match(competitive(html),/Nenhum jogo ainda/);
    assert.doesNotMatch(competitive(html),/class="bh-carta"/);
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
    assert.match(area,/player-award-mvp\.webp/);
    assert.match(area,/player-award-sup\.webp/);
    assert.match(area,/player-award-america-2027\.webp/);
    assert.match(area,/player-award-legend\.webp/);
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

test("each game card shows its own official balance and Lenda unlocks with a positive balance in any game",()=>{
  const p=player(["valorant","fate-trigger"]);
  addTournament(p,{title:"Vitória oficial",official:true,gameId:"valorant",win:true});
  addTournament(p,{title:"Derrota oficial",official:true,gameId:"fate-trigger",win:false});
  community.adminSetTitles(p.id,[{title:"Lenda BLACK HOLE"},{title:"SUP"}]);

  for(const html of pages(p)){
    const area=competitive(html);
    assert.equal((area.match(/class="bh-carta-res"/g)||[]).length,2);
    assert.match(carta(html,"valorant"),/aria-label="Desempenho oficial: 1 vitória e 0 derrotas"><b>100%<\/b> 1V 0D</);
    assert.match(carta(html,"fate-trigger"),/aria-label="Desempenho oficial: 0 vitórias e 1 derrota"><b>0%<\/b> 0V 1D</);
    const states=Object.fromEntries([...area.matchAll(/<div class="award ([^"]+)"[^>]*>[\s\S]*?<span class="award-title">([^<]+)<\/span>/g)].map(m=>[m[2],m[1]]));
    assert.equal(states.SUP,"is-unlocked");
    // Sem seletor de jogo, a Lenda vale pelo saldo positivo em qualquer um dos jogos (2 Jan 2027).
    assert.equal(states["Lenda do Void"],"is-unlocked");
  }
  // Só derrota oficial, mesmo com o título dado à mão: continua trancada, no Resumo e na aba Conquistas.
  const semSaldo=player(["fate-trigger"]);
  addTournament(semSaldo,{title:"Só derrota",official:true,gameId:"fate-trigger",win:false});
  community.adminSetTitles(semSaldo.id,[{title:"Lenda do Void"}]);
  for(const html of pages(semSaldo)){
    assert.match(html,/<div class="award is-locked">(?:(?!<div class="award )[\s\S])*Lenda do Void/);
    assert.match(html,/<li class="is-locked"><img[^>]*><span>Lenda do Void<\/span>/);
  }
  assert.match(playerProfile(p.id),/src="\/ui\/player\.js/);
});

test("result graph summarizes a tied official record as fifty percent",()=>{
  const html=competitiveBlock({
    gameProfiles:[{game_id:"valorant",nickname:"Defeat",ingame_id:"DEF#BR1",platform:"pc",region:"BR",photo_url:""}],
    records:{valorant:{wins:1,losses:1,total:2,legendUnlocked:false}},
  });
  assert.match(html,/aria-label="Desempenho oficial: 1 vitória e 1 derrota"><b>50%<\/b> 1V 1D</);
  // Sem partida oficial não inventa porcentagem.
  const vazio=competitiveBlock({gameProfiles:[{game_id:"valorant",nickname:"Defeat",ingame_id:"DEF#BR1",platform:"pc",region:"BR",photo_url:""}],records:{}});
  assert.match(vazio,/Sem partidas</);
  assert.doesNotMatch(vazio,/\d%|\dV \dD/);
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
    assert.match(html,/<div class="bh-pf-ceu" aria-hidden="true"><\/div>/);
    assert.match(html,/Bio preservada/);
  }
});

test("public history includes only homologated rounds once while account retains championships source",()=>{
  const p=player();
  addTournament(p,{title:"Final pública",official:true});
  addTournament(p,{title:"Resultado privado"});
  const publicHtml=playerProfile(p.id);
  // Perfil em abas: uma vez em "Últimos campeonatos" (Resumo) e uma vez no histórico (Carreira), sem repetir em nenhum.
  const vezes=(html,texto)=>{const i=html.indexOf('id="historico"'),n=x=>x.split(">"+texto+"<").length-1,corpo=html.slice(html.indexOf('id="resumo"'));
    assert.ok(i>0);return [n(corpo.slice(0,corpo.indexOf('id="historico"'))),n(html.slice(i).split("<dialog")[0])];};
  assert.deepEqual(vezes(publicHtml,"Final pública"),[1,1]);
  assert.match(publicHtml,/<small>1 no total<\/small>/);
  assert.doesNotMatch(publicHtml,/Resultado privado/);
  const privateHtml=myAccount(p.session);
  assert.deepEqual(vezes(privateHtml,"Final pública"),[1,1]);
  assert.deepEqual(vezes(privateHtml,"Resultado privado"),[1,1]);
  assert.match(privateHtml,/<small>2 no total<\/small>/);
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
  assert.match(noPhoto,/class="bh-carta"/);
  assert.doesNotMatch(noPhoto,/Perfil no VALORANT/);
  // Sem foto enviada, a carta usa a arte do jogo.
  assert.match(noPhoto,/<div class="bh-carta-arte"><img src="\/images\/[^"]+" alt="VALORANT"/);
  assert.doesNotMatch(noPhoto,/game-player-photo|discord-avatar\.png/);
  assert.match(noPhoto,/class="game-player-meta">PC · BR</);
  const photoUrl="/uploads/jogadores/800000000000000009-"+"ab".repeat(16)+".png";
  const uploaded=competitiveBlock({gameProfiles:[{game_id:"valorant",nickname:"Defeat",ingame_id:"DEF#BR1",platform:"pc",region:"BR",photo_url:photoUrl}],extras:{},avatar});
  assert.match(uploaded,new RegExp(`class="game-player-photo" src="${photoUrl.replace(/[.]/g,"\\.")}"`));
  assert.match(uploaded,/class="game-player-photo"[^>]*alt="Foto de Defeat"/);
  assert.match(uploaded,/<span class="game-name">VALORANT<\/span>/,"com foto, o nome do jogo vai numa placa");
  assert.doesNotMatch(uploaded,/<div class="bh-carta-arte"><img src="\/images\//);
  assert.equal((uploaded.match(/class="award /g)||[]).length,6);
  // Valor externo antigo no banco: mostra a arte do jogo, nunca busca a imagem de fora.
  const external=competitiveBlock({gameProfiles:[{game_id:"valorant",nickname:"Defeat",ingame_id:"DEF#BR1",platform:"pc",region:"BR",photo_url:"https://cdn.example.test/player-upload.png"}],extras:{},avatar});
  assert.match(external,/<div class="bh-carta-arte"><img src="\/images\/[^"]+" alt="VALORANT"/);
  assert.doesNotMatch(external,/cdn\.example\.test/);
});

test("career dialog owns profile controls while competitive cards stay read-only",()=>{
  const p=player();
  const account=myAccount(p.session),area=competitive(account),publicHtml=playerProfile(p.id);
  assert.match(account,/id="carreira"/);
  assert.match(account,/name="photo"/);
  assert.doesNotMatch(account,/name="photo_url"/);
  assert.match(account,/Enviar imagem/);
  assert.match(account,/action="\/perfil\/jogo"/);
  assert.match(account,/action="\/perfil\/jogo\/remover"/);
  assert.doesNotMatch(area,/Editar perfil|Adicionar perfil|action="\/perfil\/jogo/);
  assert.doesNotMatch(publicHtml,/carreira-perfil|Painel de carreira|data-bh-open="carreira-perfil"/);
});

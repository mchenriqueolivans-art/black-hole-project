"use strict";
// Fase 7 (protótipo): área de jogo e perfil de jogador em /admin/preview/*.
// Só organização, dados reais, isolamento por jogo, só resultado homologado,
// e sem inline (CSP).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-gp-"));
process.env.DB_PATH=path.join(temp,"gp.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const profiles=require("../src/profiles");
const {createHttp}=require("../src/http");

const ana="2222222222222222222",org="5555555555555555555";
let server,base,sOrg,sMember,tourId;
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});return {cookie:"winnerscup_session="+community.newSession(id,admin).token};}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org",true);sMember=signIn(ana,"Ana",false);
  profiles.saveProfile(ana,"valorant",{nickname:"AnaVLR",ingameId:"Ana#BR1",platform:"pc",region:"br"});
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa VLR",gameId:"valorant",
    startsAt:"2027-01-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  tourId=t.id;store.updateStatus(t.id,"open",org);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("os protótipos /admin/preview/* foram apagados (dono, 2026-12-05)",async()=>{
  for(const url of ["/admin/preview/jogo/valorant","/admin/preview/perfil/"+ana])
    assert.equal((await get(url,sOrg)).status,404,url+" não existe mais");
});

test("área de jogo mostra o jogo certo, com campeonato real e sem lista de jogadores",async()=>{
  const html=await (await get("/jogo/valorant/campeonatos",sOrg)).text();
  assert.match(html,/VALORANT/);
  assert.match(html,/Copa VLR/,"campeonato publicado do jogo aparece");
  assert.doesNotMatch(html,/AnaVLR|id="jogadores"/,"a página de jogo não lista jogadores: só campeonato e guildas");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  // Isolamento: a área de Fate Trigger não traz o campeonato nem o jogador de Valorant.
  const ft=await (await get("/jogo/fate-trigger/campeonatos",sOrg)).text();
  assert.doesNotMatch(ft,/Copa VLR/);
  assert.doesNotMatch(ft,/AnaVLR/);
  assert.match(ft,/Ainda não tem campeonato de Fate Trigger/);
  // Jogo inexistente degrada com elegância.
  assert.equal((await get("/jogo/xadrez",sOrg)).status,404);
});

test("card do campeonato usa o banner cadastrado e mantém a arte padrão como reserva",async()=>{
  const before=await (await get("/jogo/valorant/campeonatos")).text();
  assert.match(before,/images\/tipo-valorant-/);
  store.run("UPDATE tournaments SET banner_url=? WHERE id=?","https://images.example.com/vct-banner.webp",tourId);
  try{
    const html=await (await get("/jogo/valorant/campeonatos")).text();
    assert.match(html,/class="bh-gt-card-art"><img src="https:\/\/images\.example\.com\/vct-banner\.webp"/);
  }finally{store.run("UPDATE tournaments SET banner_url=NULL WHERE id=?",tourId);}
});

test("cada jogo oferece módulos de campeonatos e guildas, com diretório isolado",async()=>{
  const guild=community.createGuild(ana,"Órbita VLR","ORB","Equipe de Valorant","valorant").guild;
  const chooser=await (await get("/jogo/valorant",sMember)).text();
  assert.match(chooser,/<header class="bh-game-choose-head"><h1 class="bh-visually-hidden">Escolha um módulo<\/h1><p>Escolha o que você quer abrir\.<\/p>/);
  assert.doesNotMatch(chooser,/<h1>VALORANT<\/h1>|<h1>Jogos<\/h1>/,"nenhum título grande aparece sobre os módulos");
  assert.equal((chooser.match(/class="bh-game-module"/g)||[]).length,2,"a entrada apresenta somente dois módulos");
  assert.match(chooser,/class="bh-game-module" href="\/jogo\/valorant\/campeonatos"/);
  assert.match(chooser,/class="bh-game-module" href="\/jogo\/valorant\/guildas"/);
  assert.doesNotMatch(chooser,/Copa VLR|Órbita VLR/,"conteúdo só abre após escolher um módulo");
  const cups=await (await get("/jogo/valorant/campeonatos",sMember)).text();
  assert.match(cups,/Copa VLR/);
  const list=await (await get("/jogo/valorant/guildas",sMember)).text();
  assert.match(list,/Guildas de VALORANT/);
  assert.match(list,/Sua guilda em VALORANT/);
  assert.match(list,new RegExp(`href="/guilda/${guild.id}"`));
  assert.match(list,/Órbita VLR/);
  const search=await (await get("/jogo/valorant/guildas?guilda=ORB",sMember)).text();
  assert.match(search,/Órbita VLR/);
  const other=await (await get("/jogo/superhero/guildas",sMember)).text();
  assert.doesNotMatch(other,/Órbita VLR/);
  assert.match(other,/Guildas de Super Hero/);
});

test("perfil mostra identidade, perfis por jogo e só histórico homologado",async()=>{
  const html=await (await get("/perfil/"+ana,sOrg)).text();
  assert.match(html,/Ana/);
  assert.match(html,/AnaVLR/,"perfil por jogo listado");
  assert.match(html,/Ana#BR1/);
  assert.match(html,/Histórico/);
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  // Conta sem perfil nenhum não quebra.
  assert.match(await (await get("/perfil/7777777777777777777",sOrg)).text(),/Jogador não encontrado/);
});

test("jogo e perfil respeitam a CSP (sem inline)",async()=>{
  for(const url of ["/jogo/valorant","/perfil/"+ana]){
    const res=await get(url,sOrg);const html=await res.text();
    assert.doesNotMatch(html,/ style="/,url);
    assert.doesNotMatch(html,/ on[a-z]+="/,url);
    assert.doesNotMatch(res.headers.get("content-security-policy"),/unsafe-inline/);
  }
});

test("ADM iniciou (inscrições fechadas): some a contagem e aparece Em andamento no jogo e no campeonato (2026-12-01)",async()=>{
  const before=await (await get("/jogo/valorant/campeonatos")).text();
  assert.match(before,/Inscrever meu time|Abrir minha sala|Entrar para inscrever|Vagas esgotadas/,"aberto: dá para se inscrever");
  store.updateStatus(tourId,"closed",org);
  const game=await (await get("/jogo/valorant/campeonatos")).text();
  // Página refeita (dono, 19 Dez 2026): filtros em chips, abre em Todos; o ao vivo tem chip próprio.
  assert.match(game,/class="bh-gn-chip is-on" href="\/jogo\/valorant\/campeonatos\?tipo=todos"/,"abre em Todos");
  const aoVivo=await (await get("/jogo/valorant/campeonatos?tipo=ao-vivo")).text();
  assert.match(aoVivo,/class="bh-gn-chip is-live is-on" href="[^"]*tipo=ao-vivo"/,"chip ao vivo");
  assert.match(game,/● Em andamento/);
  // Ao vivo: a categoria "Ao vivo" e o botão levam para a chave espelhada (dono, 2026-12-02).
  assert.match(game,new RegExp(`href="/torneio/${tourId}/chave">Acompanhar ao vivo`));
  const live=await get("/torneio/"+tourId);
  assert.equal(live.status,302);assert.match(live.headers.get("location"),/\/chave$/);
  const cup=await (await get("/torneio/"+tourId+"?aba=guildas")).text();
  assert.match(cup,/Campeonato em andamento/);
  assert.match(cup,/Iniciado pela organização/,"antes da hora marcada, diz que a organização iniciou");
  assert.doesNotMatch(cup,/data-countdown=/);
});

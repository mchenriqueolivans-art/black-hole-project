"use strict";
// Fase 6 do Plano Mestre: PROTÓTIPO da nova home em /admin/preview/home.
// Garante que é só da organização, que NÃO substitui a home atual, que usa
// dados reais (sem vazar rascunho/outro jogo) e que respeita a CSP (sem inline).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-home-"));
process.env.DB_PATH=path.join(temp,"home.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");

let server,base,sOrg,sMember;
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});return {cookie:"winnerscup_session="+community.newSession(id,admin).token};}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn("5555555555555555555","Org",true);
  sMember=signIn("2222222222222222222","Ana",false);
  const base2={guildId:"3333333333333333333",ownerId:"5555555555555555555",startsAt:"2027-01-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3};
  const open=store.createTournament({...base2,title:"Copa Publicada VLR",gameId:"valorant"});
  store.updateStatus(open.id,"open","5555555555555555555");
  store.createTournament({...base2,title:"Copa Rascunho Secreta",gameId:"valorant"}); // fica como draft
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("o protótipo /admin/preview/home foi apagado (dono, 2026-12-05); a home pública usa o visual novo",async()=>{
  assert.equal((await get("/admin/preview/home",sOrg)).status,404,"rota de protótipo não existe mais");
  // Após a troca da Fase 7, a home pública ("/") tem o buraco negro, mas SEM a tarja de preview.
  const real=await (await get("/inicio",sMember)).text();
  assert.match(real,/data-void-hole/,"a home publicada agora é a nova");
  assert.doesNotMatch(real,/ainda não publicada/,"sem a tarja de preview na home pública");
});

test("a home mostra os jogos e a cena 3D",async()=>{
  const html=await (await get("/inicio",sOrg)).text();
  assert.match(html,/Boas-Vindas/);
  assert.match(html,/data-void-hole[^>]*data-home-hole/,"buraco negro VOID conduzido pela rolagem");
  assert.match(html,/type="module"[^>]*void-hole/);
  assert.match(html,/ui\/home-scroll\.js/,"motor de scroll da home");
  // Os três jogos saíram da home e têm página própria.
  assert.match(html,/href="\/campeonatos"/,"a home leva à página de jogos");
  const jogos=await (await get("/campeonatos",sOrg)).text();
  for(const name of ["Fate Trigger","VALORANT","Super Hero"])assert.match(jogos,new RegExp(name),name);
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1,"um único h1");
});

test("usa dados reais: publica o que está aberto, esconde rascunho, isola por jogo",async()=>{
  // Os cartões de /jogos com arte de capa não mostram mais contadores; os dados
  // reais ficam na página de cada jogo.
  const cards=await (await get("/campeonatos",sOrg)).text();
  assert.match(cards,/data-game="fate-trigger"/);
  assert.match(cards,/data-game="free-fire"/);
  assert.match(cards,/data-game="fortnite"/);
  assert.doesNotMatch(cards,/bh-game-counts|bh-gc-stats/,"cartões com capa ficam só com nome e frase");
  const valorant=await (await get("/jogo/valorant/campeonatos",sOrg)).text();
  assert.match(valorant,/Copa Publicada VLR/,"o campeonato publicado aparece no jogo dele");
  assert.doesNotMatch(valorant,/Rascunho Secreta/,"rascunho nunca aparece");
  // A página de Fate Trigger não deve trazer o campeonato de Valorant.
  const ft=await (await get("/jogo/fate-trigger/campeonatos",sOrg)).text();
  assert.doesNotMatch(ft,/Copa Publicada VLR|Rascunho Secreta/,"Fate Trigger não mistura jogos");
});

test("a home respeita a CSP: sem estilo nem script inline",async()=>{
  const res=await get("/",sOrg);
  const html=await res.text();
  assert.doesNotMatch(html,/ style="/,"sem estilo inline");
  assert.doesNotMatch(html,/ on[a-z]+="/,"sem manipulador inline");
  assert.doesNotMatch(res.headers.get("content-security-policy"),/unsafe-inline/);
});

test("início estático (dono, 20 Dez 2026; baralho de 30 Dez): / leve, sem cena nem bibliotecas; Conhecer o site abre /inicio",async()=>{
  const res=await get("/");
  assert.equal(res.status,200,"visitante vê o início");
  const html=await res.text();
  assert.match(html,/<html lang="pt-BR" class="bh-lite">/,"modo economia sempre");
  // Dono, 30 Dez 2026: "Conhecer o site" abre a página completa na mesma guia.
  assert.match(html,/<a class="bh-placa is-conhecer" href="\/inicio"><b>Conhecer o site<\/b>/);
  assert.equal((html.match(/fetchpriority="high"/g)||[]).length,1,"só a carta da frente tem prioridade");
  assert.doesNotMatch(html,/data-void-hole|home-scroll|void-hole\.js|gsap|lenis|type="module"/,"nada de cena, rolagem animada ou bibliotecas");
  assert.doesNotMatch(html,/ style="/,"CSP: sem estilo inline");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  assert.equal((await get("/inicio")).status,200,"a página completa também é aberta ao visitante");
  // Cartas dos jogos (dono, 30 Dez 2026, layout "Baralho"): uma por jogo, cada uma abre a página do jogo mesmo sem JavaScript.
  const {GAMES}=require("../src/games");
  assert.equal((html.match(/class="bh-car-capa /g)||[]).length,GAMES.length,"uma carta por jogo");
  for(const g of GAMES)assert.match(html,new RegExp('class="bh-car-capa [^"]+" href="/jogo/'+g.id+'"[^>]* aria-label="'+g.name+'"'),g.id);
  assert.match(html,/data-car-volta aria-label="Jogo anterior"/);assert.match(html,/data-car-vai aria-label="Próximo jogo"/);
  assert.match(html,/<a class="bh-placa is-jogar" href="\/jogo\/[a-z-]+(?:\/valendo)?" data-car-jogar/);
  assert.match(html,/<a class="bh-placa is-camp" href="\/jogo\/[a-z-]+\/campeonatos" data-car-camp/);
  assert.match(html,/<nav class="bh-barra"[\s\S]*?href="\/campeonatos"/,"todos os jogos continuam a um toque");
  assert.match(html,/srcset="\/images\/jogo-free-fire-thumb\.webp\?v=[^"]+ 400w, \/images\/jogo-free-fire-600\.webp\?v=[^"]+ 600w"/,"capas leves");
});

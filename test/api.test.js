"use strict";
// Fase 2 do Plano Mestre: API JSON, permissões por rota, validação de entrada,
// limite de requisições e garantia de que as rotas antigas não mudaram.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-api-"));
process.env.DB_PATH=path.join(temp,"api.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.RATE_LIMIT_WRITE_PER_MINUTE="10";
process.env.RATE_LIMIT_LOGIN_PER_MINUTE="4";

const community=require("../src/community");
const store=require("../src/store");
const profiles=require("../src/profiles");
const {createHttp}=require("../src/http");
const {createLimiter}=require("../src/rate-limit");
const v=require("../src/validate");

const ana="2222222222222222222",bia="4444444444444444444",org="5555555555555555555",spam="6666666666666666666";
let server,base,sAna,sBia,sOrg,sSpam,guildId,openId,draftId;

function signIn(id,name,admin=false){
  community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});
  const s=community.newSession(id,admin);
  return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};
}
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function write(method,url,who,body,extra={}){
  const headers={Cookie:who.cookie,"X-CSRF-Token":who.csrf,...extra};
  if(body!==undefined&&!("Content-Type" in extra))headers["Content-Type"]="application/json";
  return fetch(base+url,{method,redirect:"manual",headers,body:body===undefined?undefined:typeof body==="string"?body:JSON.stringify(body)});
}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sAna=signIn(ana,"Ana");sBia=signIn(bia,"Bia");sOrg=signIn(org,"Organizacao",true);sSpam=signIn(spam,"Spam");
  guildId=community.createGuild(ana,"Void Valorant","VVL","Time de teste","valorant").guild.id;
  community.createGuild(bia,"Void Hero","VSH","","superhero");
  const data={guildId:process.env.DISCORD_GUILD_ID,ownerId:org,startsAt:"2027-01-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3};
  openId=store.createTournament({...data,title:"Copa Aberta",gameId:"valorant"}).id;
  store.updateStatus(openId,"open",org);
  draftId=store.createTournament({...data,title:"Copa Rascunho",gameId:"valorant"}).id;
  profiles.saveProfile(bia,"superhero",{nickname:"BiaHero"});
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

// Portal fechado: tanto a leitura quanto a escrita exigem sessão.
test("visitante recebe JSON 401 nas APIs de leitura, conta e escrita",async()=>{
  for(const url of ["/api/games","/api/games/valorant","/api/guilds","/api/guilds/"+guildId,"/api/tournaments",
    "/api/tournaments/"+openId,"/api/players/"+ana,"/api/public/tournaments"]){
    const response=await get(url);
    assert.equal(response.status,401,url);
    assert.equal((await response.json()).error,"authentication_required");
  }
  assert.deepEqual((await (await get("/api/games/valorant",sAna)).json()).tournaments.map(t=>t.title),["Copa Aberta"]);
  assert.equal((await get("/api/tournaments/"+draftId,sAna)).status,404,"rascunho também não vaza para membro");
  const me=await get("/api/me");
  assert.equal(me.status,401);
  assert.equal((await me.json()).error,"authentication_required");
  for(const method of ["PUT","DELETE"]){
    const r=await fetch(base+"/api/me/profiles/valorant",{method,headers:{"Content-Type":"application/json","X-CSRF-Token":"0".repeat(64)},
      body:method==="PUT"?'{"nickname":"Intruso"}':undefined});
    assert.equal(r.status,401,method+" sem sessão");
  }
  assert.equal(profiles.profile(ana,"valorant"),null);
});

test("visitante lê a vitrine, mas é levado ao login nas áreas de conta e não executa ações",async()=>{
  assert.equal((await get("/torneio/"+draftId,sAna)).status,404,"rascunho continua indisponível a membro");
  assert.equal((await get("/guilda/99999",sAna)).status,404);
  // Campeonato antes de começar vive no card da página do jogo (dono, 2026-12-01).
  const pre=await get("/torneio/"+openId);
  assert.equal(pre.status,302);assert.match(pre.headers.get("location"),/^\/jogo\/[a-z-]+\/campeonatos\?tipo=[a-z-]+#campeonatos$/);
  for(const url of ["/","/jogo/valorant","/guilda/"+guildId,"/perfil/"+ana,"/guildas?game=valorant","/loja"]){
    const r=await get(url);
    assert.equal(r.status,200,url+" é vitrine aberta");
    assert.doesNotMatch(await r.text(),/name="csrf"/,url+" não entrega formulário de ação ao visitante");
  }
  assert.equal((await get("/torneio/"+draftId)).status,404,"rascunho não aparece para visitante");
  for(const [url,login] of [["/torneio/"+openId+"/pontuacao","/entrar"],
    ["/minha-conta","/entrar"],["/inscricao/"+openId,"/entrar"],
    ["/admin","/admin/login"],["/admin/torneio/"+openId,"/admin/login"],["/admin/export-financeiro/"+openId,"/admin/login"]]){
    const r=await get(url);
    assert.equal(r.status,302,url);
    assert.equal(r.headers.get("location"),login+"?next="+encodeURIComponent(url),url);
  }
  // Visitante não executa nenhuma ação: formulários sem sessão só mandam para o login.
  for(const url of ["/guildas/criar","/perfil/editar","/inscricao/confirmar","/admin/criar","/admin/status"]){
    const r=await fetch(base+url,{method:"POST",redirect:"manual",headers:{"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({name:"Invasora",tag:"INV",game:"valorant",id:String(openId),status:"closed",csrf:"0".repeat(64)})});
    assert.equal(r.status,302,url);
    assert.match(r.headers.get("location"),/^\/(entrar|admin\/login)$/,url);
  }
  assert.equal(store.tournament(openId).status,"open");
  assert.equal(store.row("SELECT COUNT(*) n FROM esports_guilds WHERE tag='INV'").n,0);
});

test("visitante recebe menu com Entrar; membro e organização mantêm navegação apropriada",async()=>{
  const header=async who=>/<header class="bh-header">[\s\S]*?<\/header>/.exec(await (await get("/",who)).text())[0];
  const visitor=await header();
  assert.match(visitor,/href="\/entrar"/,"visitante vê o botão Entrar");
  assert.doesNotMatch(visitor,/\/sair|href="\/admin"|href="\/minha-conta"/,"visitante não vê sair, painel nem minha conta");
  const member=await header(sAna);
  assert.match(member,/action="\/sair"/,"membro sai por formulário POST");
  assert.doesNotMatch(member,/href="\/admin"/,"membro comum não vê link do painel");
  assert.match(await header(sOrg),/href="\/admin"/);
});

test("jogos, guildas e campeonatos saem filtrados por jogo e sem rascunhos",async()=>{
  const games=(await (await get("/api/games",sAna)).json()).games;
  assert.deepEqual(games.map(g=>g.id),["fate-trigger","valorant","superhero","gta-vi","free-fire","fortnite","capa-hero"]);
  assert.deepEqual(games.map(g=>[g.tournaments,g.guilds]),[[0,0],[1,1],[0,1],[0,0],[0,0],[0,0],[0,0]]);

  const valorant=await (await get("/api/games/valorant",sAna)).json();
  assert.equal(valorant.game.name,"VALORANT");
  assert.deepEqual(valorant.tournaments.map(t=>t.title),["Copa Aberta"],"rascunho não aparece");
  assert.deepEqual(valorant.guilds.map(g=>g.tag),["VVL"]);
  assert.equal((await get("/api/games/counter-strike",sAna)).status,404);
  assert.equal((await get("/api/games/legacy",sAna)).status,404,"legacy não é um jogo navegável");

  assert.deepEqual((await (await get("/api/guilds",sAna)).json()).guilds.map(g=>g.tag).sort(),["VSH","VVL"]);
  assert.deepEqual((await (await get("/api/guilds?game=superhero",sAna)).json()).guilds.map(g=>g.tag),["VSH"]);
  assert.deepEqual((await (await get("/api/tournaments?game=fate-trigger",sAna)).json()).tournaments,[]);
  const bad=await get("/api/guilds?game=xadrez",sAna);
  assert.equal(bad.status,400);
  assert.equal((await bad.json()).error,"invalid_game");
});

test("detalhes expõem só campos públicos e 404 para o que não existe ou é rascunho",async()=>{
  const guildResponse=await get("/api/guilds/"+guildId,sBia);
  const raw=await guildResponse.text();
  assert.doesNotMatch(raw,/invite|token|csrf|session/i,"nenhum segredo de convite ou sessão na resposta");
  const {guild}=JSON.parse(raw);
  assert.equal(guild.name,"Void Valorant");
  assert.equal(guild.member_count,1);
  assert.deepEqual(guild.members.map(m=>[m.discord_id,m.role]),[[ana,"owner"]]);
  assert.equal((await get("/api/guilds/99999",sBia)).status,404);

  const t=(await (await get("/api/tournaments/"+openId,sBia)).json()).tournament;
  assert.deepEqual([t.title,t.status,t.game_id,t.confirmed,t.official],["Copa Aberta","open","valorant",0,false]);
  assert.deepEqual(t.standings,[]);
  const draft=await get("/api/tournaments/"+draftId,sBia);
  assert.equal(draft.status,404,"rascunho não vaza nem para quem está logado");
  assert.equal((await draft.json()).error,"not_found");
  const asOrg=await get("/api/tournaments/"+draftId,sOrg);
  assert.equal(asOrg.status,404,"a API pública não mostra rascunho nem para a organização");

  const player=(await (await get("/api/players/"+bia,sAna)).json()).player;
  assert.equal(player.display_name,"Bia");
  assert.deepEqual(player.profiles.map(p=>[p.game_id,p.nickname]),[["superhero","BiaHero"]]);
  assert.deepEqual(player.guilds.map(g=>[g.tag,g.role]),[["VSH","owner"]]);
  assert.equal((await get("/api/players/7777777777777777777",sAna)).status,404);
  assert.equal((await get("/api/players/abc",sAna)).status,404);
});

test("/api/me devolve a própria conta, com papel correto",async()=>{
  const me=await (await get("/api/me",sAna)).json();
  assert.deepEqual([me.user.discord_id,me.user.is_admin,me.csrf],[ana,false,sAna.csrf]);
  assert.deepEqual(me.guilds.map(g=>g.tag),["VVL"]);
  assert.equal((await (await get("/api/me",sOrg)).json()).user.is_admin,true);
});

test("escrita de perfil exige CSRF, JSON válido e dados válidos; só altera a própria conta",async()=>{
  const url="/api/me/profiles/valorant";
  const noCsrf=await fetch(base+url,{method:"PUT",headers:{Cookie:sAna.cookie,"Content-Type":"application/json"},body:"{}"});
  assert.equal(noCsrf.status,403);
  assert.equal((await noCsrf.json()).error,"invalid_csrf");
  const foreign=await write("PUT",url,{cookie:sAna.cookie,csrf:sBia.csrf},{nickname:"Roubo"});
  assert.equal(foreign.status,403,"token CSRF de outra sessão não vale");
  const cross=await write("PUT",url,sAna,{nickname:"Ana"},{"Sec-Fetch-Site":"cross-site","Content-Type":"application/json"});
  assert.equal((await cross.json()).error,"cross_site");
  assert.equal((await write("PUT",url,sAna,"nickname=Ana",{"Content-Type":"application/x-www-form-urlencoded"})).status,415);
  assert.equal((await (await write("PUT",url,sAna,"{quebrado")).json()).error,"invalid_json");
  assert.equal((await (await write("PUT",url,sAna,"[1,2]")).json()).error,"invalid_json");
  const invalid=await write("PUT",url,sAna,{nickname:"A"});
  assert.equal(invalid.status,400);
  assert.equal((await invalid.json()).error,"invalid_profile");
  assert.equal((await (await write("PUT","/api/me/profiles/legacy",sAna,{nickname:"Ana"})).json()).error,"invalid_game");
  assert.equal(profiles.profile(ana,"valorant"),null,"nenhuma tentativa inválida gravou");

  const ok=await write("PUT",url,sAna,{nickname:"AnaVLR",ingame_id:"Ana#BR1",platform:"pc",region:"br"});
  assert.equal(ok.status,200);
  assert.deepEqual((await ok.json()).profile,{game_id:"valorant",nickname:"AnaVLR",ingame_id:"Ana#BR1",platform:"pc",region:"BR",
    updated_at:profiles.profile(ana,"valorant").updated_at});
  assert.equal(profiles.profile(bia,"valorant"),null,"a escrita não alcança outra conta");

  assert.equal((await write("DELETE",url,sAna)).status,200);
  assert.equal((await write("DELETE",url,sAna)).status,404);
  assert.equal(profiles.profile(bia,"superhero").nickname,"BiaHero");
});

test("método errado devolve 405 com Allow; rota inexistente devolve 404 em JSON",async()=>{
  const post=await write("POST","/api/games",sAna,{});
  assert.equal(post.status,405);
  assert.equal(post.headers.get("allow"),"GET");
  assert.equal((await get("/api/me/profiles/valorant",sAna)).headers.get("allow"),"PUT, DELETE");
  const missing=await get("/api/nao-existe",sAna);
  assert.equal(missing.status,404);
  assert.match(missing.headers.get("content-type"),/application\/json/);
  assert.equal((await missing.json()).error,"not_found");
});

test("respostas da API carregam os cabeçalhos de segurança",async()=>{
  const r=await get("/api/games",sAna);
  assert.equal(r.headers.get("cache-control"),"no-store");
  assert.equal(r.headers.get("x-content-type-options"),"nosniff");
  assert.equal(r.headers.get("x-frame-options"),"DENY");
  assert.match(r.headers.get("content-security-policy"),/default-src 'none'/);
});

test("rotas antigas continuam iguais após a divisão do servidor",async()=>{
  assert.deepEqual(await (await get("/health")).json(),{status:"ok"});
  assert.equal((await get("/",sAna)).status,200);
  const old=await (await get("/api/public/tournaments?game=valorant",sAna)).json();
  assert.deepEqual(old.tournaments.map(t=>[t.id,t.title,t.confirmed]),[[openId,"Copa Aberta",0]]);
  assert.equal((await (await get("/api/public/tournaments?game=xadrez",sAna)).json()).error,"invalid_game");
  assert.equal((await (await get(`/api/public/tournaments/${openId}/results`,sAna)).json()).error,"result_not_published");
  assert.equal((await get("/torneio/"+openId,sAna)).status,302,"antes de começar, vai para o card do jogo");
  assert.equal((await get("/torneio/"+openId+"?aba=guildas",sAna)).status,200,"as abas internas continuam");
  assert.equal((await get("/torneio/"+draftId,sAna)).status,404);
  assert.equal((await get("/jogo/valorant",sAna)).status,200);
  assert.equal((await get("/guilda/"+guildId,sAna)).status,200);
  assert.equal((await get("/minha-conta",sAna)).status,200);
  assert.equal((await get("/pagina-que-nao-existe",sAna)).status,404);
});

test("painel: membro é barrado, organização entra, ação sem CSRF é recusada",async()=>{
  for(const url of ["/admin","/admin/torneio/"+openId,"/admin/export/"+openId,"/admin/export-financeiro/"+openId])
    assert.equal((await get(url,sAna)).status,403,url+" para membro");
  const form=(who,csrf)=>fetch(base+"/admin/status",{method:"POST",redirect:"manual",
    headers:{Cookie:who.cookie,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({id:String(openId),status:"closed",csrf})});
  assert.equal((await form(sAna,sAna.csrf)).status,403,"membro não executa ação do painel");
  assert.equal(store.tournament(openId).status,"open");

  assert.equal((await get("/admin",sOrg)).status,200);
  assert.equal((await get("/admin/torneio/"+draftId,sOrg)).status,200);
  assert.equal((await get("/admin/torneio/99999",sOrg)).status,404);
  assert.equal((await get("/admin/rota-inexistente",sOrg)).status,404);
  const csv=await get("/admin/export/"+openId,sOrg);
  assert.equal(csv.status,200);
  assert.match(csv.headers.get("content-disposition"),/inscritos-\d+\.csv/);
  assert.equal((await form(sOrg,"0".repeat(64))).status,403,"CSRF errado é recusado");
  assert.equal(store.tournament(openId).status,"open");
  const done=await form(sOrg,sOrg.csrf);
  assert.equal(done.status,302);
  assert.equal(store.tournament(openId).status,"closed");
  store.updateStatus(openId,"open",org);
});

test("limite de escritas é por conta: quem abusa recebe 429, os demais seguem",async()=>{
  const url="/api/me/profiles/fate-trigger";
  for(let i=1;i<=10;i++)assert.equal((await write("PUT",url,sSpam,{nickname:"Spam"+i})).status,200,"escrita "+i);
  const blocked=await write("PUT",url,sSpam,{nickname:"Demais"});
  assert.equal(blocked.status,429);
  assert.equal((await blocked.json()).error,"rate_limited");
  assert.ok(Number(blocked.headers.get("retry-after"))>=1);
  assert.equal(profiles.profile(spam,"fate-trigger").nickname,"Spam10","a escrita bloqueada não foi aplicada");
  // O mesmo limite cobre os formulários do site.
  const formBlocked=await fetch(base+"/perfil/editar",{method:"POST",redirect:"manual",
    headers:{Cookie:sSpam.cookie,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({game_name:"x",bio:"",csrf:sSpam.csrf})});
  assert.equal(formBlocked.status,429);
  assert.equal((await get("/api/me",sSpam)).status,200,"leituras não são bloqueadas");
  assert.equal((await write("PUT","/api/me/profiles/superhero",sBia,{nickname:"BiaHero"})).status,200,"outra conta não é afetada");
});

test("limite de tentativas de login por IP devolve 429",async()=>{
  for(let i=1;i<=4;i++){
    const r=await get("/entrar/discord");
    assert.equal(r.status,302,"tentativa "+i);
    assert.equal(new URL(r.headers.get("location")).hostname,"discord.com");
  }
  const blocked=await get("/entrar/discord");
  assert.equal(blocked.status,429);
  assert.ok(Number(blocked.headers.get("retry-after"))>=1);
});

test("limitador: janela reinicia com o tempo e a memória tem teto",()=>{
  let now=1000;
  const limiter=createLimiter({limit:2,windowMs:1000,maxKeys:3,now:()=>now});
  assert.deepEqual([limiter.hit("a").ok,limiter.hit("a").ok,limiter.hit("a").ok],[true,true,false]);
  assert.equal(limiter.hit("b").ok,true,"chaves são independentes");
  now+=1000;
  assert.equal(limiter.hit("a").ok,true,"nova janela libera de novo");
  for(const key of ["c","d","e","f","g"])limiter.hit(key);
  assert.ok(limiter.size()<=3,"não cresce além de maxKeys");
  assert.throws(()=>createLimiter({limit:0}));
});

test("validação de entrada recusa formatos perigosos ou fora do padrão",()=>{
  assert.equal(v.positiveId("42"),42);
  for(const bad of ["0","-1","1.5","1e3","abc",""," 7","9".repeat(16),null,undefined])
    assert.throws(()=>v.positiveId(bad),e=>e.status===400&&e.code==="invalid_id",String(bad));
  assert.equal(v.discordId(ana),ana);
  assert.throws(()=>v.discordId("123"),e=>e.code==="invalid_discord_id");
  assert.equal(v.gameId("VALORANT"),"valorant");
  assert.throws(()=>v.gameId("legacy"),e=>e.code==="invalid_game");
  assert.equal(v.gameId("legacy",{allowLegacy:true}),"legacy");
  assert.equal(v.optionalGame(null),null);
  assert.deepEqual(v.jsonObject('{"a":1}'),{a:1});
  for(const bad of ["","null","[]","7",'"texto"'])assert.throws(()=>v.jsonObject(bad),e=>e.code==="invalid_json",bad);
});

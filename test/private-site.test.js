"use strict";
// Portão solicitado pelo dono: conteúdo e dados só depois do login Discord.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-private-site-"));
Object.assign(process.env,{
  DB_PATH:path.join(temp,"private.sqlite"),MP_PAYMENTS_ENABLED:"false",BACKUP_INTERVAL_HOURS:"0",
  DISCORD_CLIENT_ID:"1111111111111111111",DISCORD_CLIENT_SECRET:"discord-fake-secret-for-testing",
  DISCORD_GUILD_ID:"3333333333333333333",BIND_HOST:"127.0.0.1",PORT:"0",
  PUBLIC_BASE_URL:"https://blackholecup-bot.squareweb.app"
});
const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");
const {assetUrl}=require("../src/static-assets");
let server,base,member;
const get=(url,session,method="GET")=>fetch(base+url,{method,redirect:"manual",headers:session?{Cookie:"winnerscup_session="+session.token}:{}});
test.before(async()=>{
  community.syncDiscordProfile({id:"2222222222222222222",username:"membro",global_name:"Membro",avatar:null});
  member=community.newSession("2222222222222222222",false);
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("visitante lê a vitrine; conta e caminhos desconhecidos pedem login com retorno preservado",async()=>{
  const old=await get("/jogos");
  assert.equal(old.headers.get("location"),"/campeonatos","o endereço antigo /jogos leva para /campeonatos");
  for(const url of ["/","/campeonatos","/jogo/valorant","/guildas?game=valorant","/loja"]){
    const response=await get(url);
    assert.equal(response.status,200,url+" é vitrine aberta");
    const html=await response.text();
    assert.doesNotMatch(html,/name="csrf"|action="\/sair"/,url+" não entrega ação nem menu de conta");
  }
  for(const url of ["/minha-conta","/inscricao/1","/torneio/1/pontuacao","/torneio/1/resultado-final","/resgatar",
    "/pagamento/sucesso","/api-interna","/caminho-inexistente?aba=times"]){
    const response=await get(url);
    assert.equal(response.status,302,url);
    assert.equal(response.headers.get("location"),"/entrar?next="+encodeURIComponent(url),url);
    assert.equal(await response.text(),"","não entrega conteúdo antes da autenticação");
    assert.equal(response.headers.get("cache-control"),"no-store");
  }
  const admin=await get("/admin/torneio/1?aba=equipes");
  assert.equal(admin.status,302);
  assert.equal(admin.headers.get("location"),"/admin/login?next=%2Fadmin%2Ftorneio%2F1%3Faba%3Dequipes");
  assert.equal((await get("/recuperar-conta")).headers.get("location"),"/entrar","rotas de sessão não viram retorno circular");
});

test("HEAD em área de conta exige sessão; destino malformado não vira retorno externo",async()=>{
  for(const url of ["/minha-conta","/inscricao/1","/admin"]){
    const response=await get(url,null,"HEAD");
    assert.equal(response.status,302,url);
    const location=new URL(response.headers.get("location"),base);
    assert.equal(location.origin,base);
    assert.equal(location.searchParams.get("next"),url);
  }
  // Caminho malformado normaliza para a home do próprio site: nada de redirecionar para fora.
  const response=await get("/..//evil.example");
  assert.equal(response.status,200);
  assert.equal(response.headers.get("location"),null);
});

test("APIs de leitura antigas e novas exigem sessão e respondem JSON 401",async()=>{
  for(const url of ["/api/games","/api/games/valorant","/api/guilds","/api/guilds/1","/api/tournaments",
    "/api/tournaments/1","/api/players/2222222222222222222","/api/me","/api/public/tournaments",
    "/api/public/tournaments/1/results","/api/internal/inexistente"]){
    const response=await get(url);
    assert.equal(response.status,401,url);
    assert.match(response.headers.get("content-type"),/application\/json/);
    assert.equal((await response.json()).error,"authentication_required");
    assert.equal(response.headers.get("location"),null,"não transforma API em página HTML");
  }
});

test("escrita sem sessão não executa nem é repetida após entrar",async()=>{
  for(const url of ["/","/perfil/jogo","/guildas/criar","/admin/status"]){
    const response=await fetch(base+url,{method:"POST",redirect:"manual",body:"nickname=Intruso"});
    assert.equal(response.status,302,url);
    assert.equal(response.headers.get("location"),url.startsWith("/admin")?"/admin/login":"/entrar");
  }
  const response=await fetch(base+"/api/me/profiles/valorant",{method:"PUT",redirect:"manual",
    headers:{"content-type":"application/json"},body:'{"nickname":"Intruso"}'});
  assert.equal(response.status,401);
  assert.equal(store.row("SELECT COUNT(*) n FROM player_profiles").n,0);
});

test("sessão válida abre a conta, mas não concede organização; sessão vencida volta ao login",async()=>{
  assert.equal((await get("/",member)).status,200);
  assert.equal((await get("/api/games",member)).status,200);
  assert.equal((await get("/admin",member)).status,403);
  assert.equal((await get("/minha-conta",{token:"f".repeat(64)})).status,302);
  store.run("UPDATE account_sessions SET expires_at=? WHERE discord_id=?",Date.now()-1000,"2222222222222222222");
  assert.equal((await get("/minha-conta",member)).headers.get("location"),"/entrar?next=%2Fminha-conta");
});

test("tela, aliases, OAuth e assets continuam acessíveis antes da sessão",async()=>{
  const states=store.row("SELECT COUNT(*) n FROM oauth_login_states").n;
  for(const url of ["/entrar","/login","/cadastrar","/admin/login"]){
    const response=await get(url);
    assert.equal(response.status,200,url);
    assert.equal(response.headers.get("set-cookie"),null,"só o botão cria state");
  }
  assert.equal(store.row("SELECT COUNT(*) n FROM oauth_login_states").n,states);
  assert.equal((await get(assetUrl("tokens.css"))).status,200);
  assert.equal((await get(assetUrl("ui/interactions.js"))).status,200);
  const oauth=await get("/entrar/discord?next=%2Floja");
  assert.equal(oauth.status,302);
  assert.equal(new URL(oauth.headers.get("location")).origin,"https://discord.com");
  assert.equal((await get("/admin/callback?code=fake")).status,403,"callback sem state continua recusado");
});

test("saúde e webhook técnico não dependem de cookie do navegador",async()=>{
  assert.deepEqual(await (await get("/health")).json(),{status:"ok"});
  const response=await fetch(base+"/webhooks/mercadopago",{method:"POST",redirect:"manual",body:"{}"});
  assert.equal(response.status,503,"pagamentos continuam desligados, sem redirecionar ao login");
  assert.equal(response.headers.get("location"),null);
});

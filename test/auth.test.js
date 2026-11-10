"use strict";
// Fase 3 do Plano Mestre: login Discord contextual. Depois de entrar, a pessoa
// volta para a página de origem — e só para páginas do próprio site.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-auth-"));
process.env.DB_PATH=path.join(temp,"auth.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.RATE_LIMIT_LOGIN_PER_MINUTE="1000";

const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");
const {safeReturnPath}=require("../src/validate");

const playerId="2222222222222222222",staffId="4444444444444444444";
let identity=playerId,manageServer=false,server,base;
const realFetch=global.fetch;
// Discord de mentira: devolve a identidade escolhida pelo teste.
global.fetch=(url,options)=>{
  const u=String(url);
  if(u==="https://discord.com/api/v10/oauth2/token")
    return Promise.resolve(new Response(JSON.stringify({access_token:"fake-shortlived-oauth-token"}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me")
    return Promise.resolve(new Response(JSON.stringify({id:identity,username:"user_"+identity.slice(-3),global_name:"Pessoa "+identity.slice(-3),avatar:null}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me/guilds")
    return Promise.resolve(new Response(JSON.stringify([{id:process.env.DISCORD_GUILD_ID,owner:false,permissions:manageServer?"32":"0"}]),{status:200}));
  return realFetch(url,options);
};
const get=(url,cookie)=>realFetch(base+url,{redirect:"manual",headers:cookie?{Cookie:cookie}:{}});

/** Inicia o login em `start` e devolve o state emitido para o Discord. */
async function begin(start){
  const r=await get(start);
  assert.equal(r.status,302,start);
  const target=new URL(r.headers.get("location"));
  assert.equal(target.origin,"https://discord.com",start);
  assert.equal(target.searchParams.get("redirect_uri"),process.env.PUBLIC_BASE_URL+"/admin/callback");
  return {state:target.searchParams.get("state"),setCookie:r.headers.getSetCookie().join("; ")};
}
const finish=state=>get("/admin/callback?code=ok&state="+state,"winnerscup_oauth="+state);
/** Login completo. Devolve para onde o site mandou a pessoa e o cookie de sessão. */
async function signIn(start,{who=playerId,staff=false}={}){
  identity=who;manageServer=staff;
  const {state}=await begin(start);
  const done=await finish(state);
  assert.equal(done.status,302);
  const cookies=done.headers.getSetCookie();
  const token=/winnerscup_session=([a-f0-9]{64})/.exec(cookies.join("; "))?.[1];
  assert.ok(token,"sessão emitida");
  return {landed:done.headers.get("location"),cookie:"winnerscup_session="+token,token,cookies};
}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{global.fetch=realFetch;server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("destino de retorno só aceita caminho interno do site",()=>{
  for(const ok of ["/minha-conta","/inscricao/5","/guildas?game=valorant","/admin/torneio/3/pontuacao?queda=2","/perfil/2222222222222222222"])
    assert.equal(safeReturnPath(ok),ok,ok);
  for(const evil of ["https://evil.example","http://evil.example/x","//evil.example","/\\evil.example","\\\\evil.example",
    "/..//evil.example","/.//evil.example","/x/..//evil.example","javascript:alert(1)","evil.example","minha-conta",
    "/a b","/a\tb","/a\r\nLocation: https://evil.example","",null,undefined,42,{},"/"+"a".repeat(300)])
    assert.equal(safeReturnPath(evil),null,JSON.stringify(evil));
  // Voltar para rotas de login/logout criaria laço; a API não é página.
  for(const loop of ["/entrar","/login","/cadastrar","/sair","/admin/login","/admin/callback?code=x","/admin/logout","/api/me","/recuperar-conta"])
    assert.equal(safeReturnPath(loop),null,loop);
});

test("quem abre uma área de conta sem sessão entra pelo Discord e volta para a mesma página",async()=>{
  const first=await get("/guildas?game=valorant");
  assert.equal(first.status,302);
  const loginUrl=first.headers.get("location");
  assert.equal(loginUrl,"/entrar?next="+encodeURIComponent("/guildas?game=valorant"));
  const session=await signIn(loginUrl);
  assert.equal(session.landed,"/guildas?game=valorant");
  assert.equal((await get(session.landed,session.cookie)).status,200);
  assert.equal((await signIn("/entrar")).landed,"/","sem origem, cai na home como antes");
});

test("login nunca redireciona para fora do site",async()=>{
  for(const evil of ["https://evil.example/roubo","//evil.example","/\\evil.example","/..//evil.example","javascript:alert(1)"]){
    const session=await signIn("/entrar?next="+encodeURIComponent(evil));
    assert.equal(session.landed,"/",evil);
  }
  // Mesmo que o banco seja adulterado depois do início, a leitura revalida o destino.
  identity=playerId;manageServer=false;
  const {state}=await begin("/entrar?next=/minha-conta");
  assert.equal(store.run("UPDATE oauth_login_states SET return_to='https://evil.example'").changes,1);
  assert.equal((await finish(state)).headers.get("location"),"/");
});

test("jogador comum nunca é devolvido para dentro do painel; organização volta para a tela pedida",async()=>{
  const blocked=await get("/admin/torneio/7");
  assert.equal(blocked.headers.get("location"),"/admin/login?next="+encodeURIComponent("/admin/torneio/7"));
  const player=await signIn(blocked.headers.get("location"));
  assert.equal(player.landed,"/","sem permissão: vai para a home, não para o painel");
  assert.equal((await get("/admin",player.cookie)).status,403);
  assert.equal((await signIn("/entrar?next=/admin")).landed,"/");

  const staff=await signIn(blocked.headers.get("location"),{who:staffId,staff:true});
  assert.equal(staff.landed,"/admin/torneio/7");
  assert.equal((await signIn("/admin/login",{who:staffId,staff:true})).landed,"/admin");
  assert.equal((await signIn("/entrar",{who:staffId,staff:true})).landed,"/","login comum da organização continua indo para a home");
  assert.equal((await signIn("/entrar?next=/minha-conta",{who:staffId,staff:true})).landed,"/minha-conta");
});

test("state do OAuth é de uso único e preso ao navegador que iniciou o login",async()=>{
  identity=playerId;manageServer=false;
  const {state,setCookie}=await begin("/entrar?next=/minha-conta");
  assert.match(state,/^[a-f0-9]{64}$/);
  assert.match(setCookie,/winnerscup_oauth=[a-f0-9]{64}; Max-Age=300; Path=\/; HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await get("/admin/callback?code=ok&state="+state)).status,403,"sem o cookie do navegador");
  assert.equal((await get("/admin/callback?code=ok&state="+state,"winnerscup_oauth="+"a".repeat(64))).status,403,"cookie de outro login");
  const other=await begin("/entrar");
  assert.equal((await get("/admin/callback?code=ok&state="+state,"winnerscup_oauth="+other.state)).status,403,"state de um login com cookie de outro");
  assert.equal((await get("/admin/callback?state="+state,"winnerscup_oauth="+state)).status,403,"sem code");
  assert.equal((await finish(state)).status,403,"o state foi consumido na tentativa anterior");
  const fresh=await begin("/entrar");
  assert.equal((await finish(fresh.state)).status,302);
  assert.equal((await finish(fresh.state)).status,403,"repetir o mesmo state não cria outra sessão");
});

test("cookie de sessão é protegido e o logout invalida a sessão no servidor",async()=>{
  const session=await signIn("/entrar");
  assert.ok(session.cookies.some(c=>/^winnerscup_session=[a-f0-9]{64}; Max-Age=\d+; Path=\/; HttpOnly; Secure; SameSite=Lax$/.test(c)));
  assert.equal(store.row("SELECT COUNT(*) n FROM account_sessions WHERE token_hash=?",session.token).n,0,"o banco guarda só o hash do token");
  assert.equal((await get("/api/me",session.cookie)).status,200);
  const out=await get("/sair",session.cookie);
  assert.equal(out.status,302);
  assert.ok(out.headers.getSetCookie().some(c=>c.startsWith("winnerscup_session=; Max-Age=0")));
  assert.equal((await get("/api/me",session.cookie)).status,401,"cookie antigo não vale mais");
  assert.equal(community.getSession(session.token),null);
});

test("sessão expirada ou inventada é tratada como visitante",async()=>{
  const session=await signIn("/entrar");
  store.run("UPDATE account_sessions SET expires_at=? WHERE discord_id=?",Date.now()-1000,playerId);
  assert.equal((await get("/api/me",session.cookie)).status,401);
  const account=await get("/minha-conta",session.cookie);
  assert.equal(account.headers.get("location"),"/entrar?next=%2Fminha-conta");
  assert.equal((await get("/api/me","winnerscup_session="+"f".repeat(64))).status,401);
  assert.equal((await get("/",session.cookie)).status,200,"páginas públicas seguem abertas");
});

test("quem já está logado e abre /entrar vai direto ao destino interno",async()=>{
  const session=await signIn("/entrar");
  assert.equal((await get("/entrar?next=/minha-conta",session.cookie)).headers.get("location"),"/minha-conta");
  assert.equal((await get("/entrar?next=https://evil.example",session.cookie)).headers.get("location"),"/");
  assert.equal((await get("/entrar",session.cookie)).headers.get("location"),"/");
});

test("privilégio de organização na sessão expira sozinho",async()=>{
  const staff=await signIn("/admin/login",{who:staffId,staff:true});
  assert.equal((await get("/admin",staff.cookie)).status,200);
  store.run("UPDATE account_sessions SET admin_expires_at=? WHERE discord_id=?",Date.now()-1000,staffId);
  assert.equal((await get("/admin",staff.cookie)).status,403,"após 1h o painel exige novo login");
  assert.equal((await get("/minha-conta",staff.cookie)).status,200,"a conta comum continua valendo");
});

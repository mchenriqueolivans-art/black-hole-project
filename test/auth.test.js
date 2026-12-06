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
let identity=playerId,manageServer=false,mfa=false,server,base;
const realFetch=global.fetch;
// Discord de mentira: devolve a identidade escolhida pelo teste.
global.fetch=(url,options)=>{
  const u=String(url);
  if(u==="https://discord.com/api/v10/oauth2/token")
    return Promise.resolve(new Response(JSON.stringify({access_token:"fake-shortlived-oauth-token"}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me")
    return Promise.resolve(new Response(JSON.stringify({id:identity,username:"user_"+identity.slice(-3),global_name:"Pessoa "+identity.slice(-3),avatar:null,mfa_enabled:mfa}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me/guilds")
    return Promise.resolve(new Response(JSON.stringify([{id:process.env.DISCORD_GUILD_ID,owner:manageServer,permissions:"32"}]),{status:200}));
  return realFetch(url,options);
};
const get=(url,cookie)=>realFetch(base+url,{redirect:"manual",headers:cookie?{Cookie:cookie}:{}});
const postForm=(url,cookie,fields={},extra={})=>realFetch(base+url,{method:"POST",redirect:"manual",
  headers:{Cookie:cookie,"Content-Type":"application/x-www-form-urlencoded",...extra},
  body:new URLSearchParams(fields)});

/** Abre a tela sem iniciar OAuth e segue o botão real renderizado pelo site. */
async function loginButton(start,cookie){
  const states=store.row("SELECT COUNT(*) n FROM oauth_login_states").n;
  const page=await get(start,cookie);
  assert.equal(page.status,200,start);
  assert.equal(page.headers.get("location"),null,"a tela não redireciona ao Discord");
  assert.ok(!page.headers.getSetCookie().some(c=>c.startsWith("winnerscup_oauth=")),"a tela não emite state");
  assert.equal(store.row("SELECT COUNT(*) n FROM oauth_login_states").n,states,"a tela não cria state no banco");
  const html=await page.text();
  const href=/<a\b(?=[^>]*\bdata-login-discord\b)[^>]*\bhref="([^"]+)"[^>]*>/.exec(html)?.[1];
  assert.ok(href,"a tela tem o botão do Discord");
  const target=new URL(href.replace(/&amp;/g,"&"),base);
  assert.equal(target.origin,base,"o botão continua no próprio site");
  assert.equal(target.pathname,"/entrar/discord");
  return target.pathname+target.search;
}
/** Inicia pelo botão da tela (ou pelo iniciador direto) e devolve o state. */
async function begin(start,cookie){
  const path=new URL(start,base).pathname==="/entrar/discord"?start:await loginButton(start,cookie);
  const r=await get(path,cookie);
  assert.equal(r.status,302,start);
  const target=new URL(r.headers.get("location"));
  assert.equal(target.origin,"https://discord.com",start);
  assert.equal(target.searchParams.get("redirect_uri"),process.env.PUBLIC_BASE_URL+"/admin/callback");
  return {state:target.searchParams.get("state"),setCookie:r.headers.getSetCookie().join("; ")};
}
const finish=state=>get("/admin/callback?code=ok&state="+state,"winnerscup_oauth="+state);
/** Login completo. Devolve para onde o site mandou a pessoa e o cookie de sessão. */
// staff = dono do servidor; twoFactor = 2FA ligada no Discord (o painel exige, então segue staff por padrão).
async function signIn(start,{who=playerId,staff=false,twoFactor=staff}={}){
  identity=who;manageServer=staff;mfa=twoFactor;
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
  for(const loop of ["/entrar","/login","/cadastrar","/entrar/discord","/entrar/discord?next=/minha-conta","/sair","/admin/login","/admin/callback?code=x","/admin/logout","/api/me","/recuperar-conta"])
    assert.equal(safeReturnPath(loop),null,loop);
});

test("aliases mostram a tela e preservam next no botão sem iniciar OAuth",async()=>{
  for(const alias of ["/entrar","/login","/cadastrar","/admin/login"]){
    const button=new URL(await loginButton(alias+"?next=%2Fguildas%3Fgame%3Dvalorant",null),base);
    assert.equal(button.searchParams.get("next"),"/guildas?game=valorant",alias);
    assert.equal(button.searchParams.get("destination"),alias==="/admin/login"?"admin":null,alias);
  }
});

test("quem abre uma área de conta sem sessão entra pelo Discord e volta para a mesma página",async()=>{
  const first=await get("/minha-conta?aba=perfil");
  assert.equal(first.status,302);
  const loginUrl=first.headers.get("location");
  assert.equal(loginUrl,"/entrar?next="+encodeURIComponent("/minha-conta?aba=perfil"));
  const session=await signIn(loginUrl);
  assert.equal(session.landed,"/minha-conta?aba=perfil");
  assert.equal((await get(session.landed,session.cookie)).status,200);
  assert.equal((await signIn("/entrar")).landed,"/minha-conta","sem origem, cai no próprio perfil");
});

test("login nunca redireciona para fora do site",async()=>{
  for(const evil of ["https://evil.example/roubo","//evil.example","/\\evil.example","/..//evil.example","javascript:alert(1)"]){
    const session=await signIn("/entrar?next="+encodeURIComponent(evil));
    assert.equal(session.landed,"/minha-conta",evil);
  }
  // Mesmo que o banco seja adulterado depois do início, a leitura revalida o destino.
  identity=playerId;manageServer=false;
  const {state}=await begin("/entrar?next=/minha-conta");
  assert.equal(store.run("UPDATE oauth_login_states SET return_to='https://evil.example'").changes,1);
  assert.equal((await finish(state)).headers.get("location"),"/minha-conta");
});

test("retorno ao iniciador OAuth é descartado na tela e no acesso direto",async()=>{
  for(const next of ["/entrar/discord","/entrar/discord?next=/minha-conta"]){
    const query="?next="+encodeURIComponent(next);
    assert.equal((await signIn("/entrar"+query)).landed,"/minha-conta",next);
    assert.equal((await signIn("/entrar/discord"+query)).landed,"/minha-conta","iniciador direto: "+next);
  }
});

test("jogador comum nunca é devolvido para dentro do painel; organização volta para a tela pedida",async()=>{
  const blocked=await get("/admin/torneio/7");
  assert.equal(blocked.headers.get("location"),"/admin/login?next="+encodeURIComponent("/admin/torneio/7"));
  const player=await signIn(blocked.headers.get("location"));
  assert.equal(player.landed,"/minha-conta","sem permissão: vai para o perfil, não para o painel");
  assert.equal((await get("/admin",player.cookie)).status,403);
  assert.equal((await signIn("/entrar?next=/admin")).landed,"/minha-conta");

  const staff=await signIn(blocked.headers.get("location"),{who:staffId,staff:true});
  assert.equal(staff.landed,"/admin/torneio/7");
  assert.equal((await signIn("/admin/login",{who:staffId,staff:true})).landed,"/admin");
  assert.equal((await signIn("/admin/login")).landed,"/minha-conta","indicador admin não concede permissão");
  assert.equal((await signIn("/admin/login?next=/minha-conta",{who:staffId,staff:true})).landed,"/admin","destino admin preservado com next público");
  assert.equal((await signIn("/admin/login?next=/minha-conta")).landed,"/minha-conta","membro pode voltar à própria conta");
  assert.equal((await signIn("/entrar",{who:staffId,staff:true})).landed,"/minha-conta","login comum da organização vai para o perfil, não para o painel");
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

test("cookie de sessão é protegido e o logout POST invalida a sessão no servidor",async()=>{
  const session=await signIn("/entrar");
  assert.ok(session.cookies.some(c=>/^winnerscup_session=[a-f0-9]{64}; Max-Age=\d+; Path=\/; HttpOnly; Secure; SameSite=Lax$/.test(c)));
  assert.equal(store.row("SELECT COUNT(*) n FROM account_sessions WHERE token_hash=?",session.token).n,0,"o banco guarda só o hash do token");
  assert.equal((await get("/api/me",session.cookie)).status,200);
  const out=await postForm("/sair",session.cookie,{csrf:community.getSession(session.token).csrf});
  assert.equal(out.status,302);
  assert.equal(out.headers.get("location"),"/");
  assert.ok(out.headers.getSetCookie().some(c=>c.startsWith("winnerscup_session=; Max-Age=0")));
  assert.ok(out.headers.getSetCookie().some(c=>c.startsWith("winnerscup_oauth=; Max-Age=0")));
  assert.equal((await get("/api/me",session.cookie)).status,401,"cookie antigo não vale mais");
  assert.equal(community.getSession(session.token),null);
});

test("GET dos aliases de saída só mostra confirmação e mantém a sessão",async()=>{
  for(const url of ["/sair","/admin/logout"]){
    const session=await signIn("/entrar");
    const csrf=community.getSession(session.token).csrf;
    const response=await get(url,session.cookie);
    assert.equal(response.status,200,url);
    assert.equal(response.headers.get("set-cookie"),null,"ler a confirmação não limpa cookies");
    const html=await response.text();
    const form=Array.from(html.matchAll(/<form\b(?=[^>]*\bmethod="post")(?=[^>]*\baction="\/sair")[^>]*>[\s\S]*?<\/form>/g),match=>match[0])
      .find(candidate=>/>Confirmar saída<\/button>/.test(candidate));
    assert.ok(form,url+" oferece POST para confirmar a saída");
    assert.ok(form.includes('name="csrf" value="'+csrf+'"'),"usa o token da própria sessão");
    assert.match(form,/>Confirmar saída<\/button>/);
    assert.ok(community.getSession(session.token),"GET não revoga a sessão");
    assert.equal((await get("/api/me",session.cookie)).status,200);
  }
});

test("logout POST recusa CSRF ausente, incorreto ou externo sem revogar a sessão",async()=>{
  const session=await signIn("/entrar");
  const csrf=community.getSession(session.token).csrf;
  for(const url of ["/sair","/admin/logout"]){
    for(const [fields,headers] of [[{},{}],[{csrf:"f".repeat(64)},{}],[{csrf},{"Sec-Fetch-Site":"cross-site"}]]){
      const response=await postForm(url,session.cookie,fields,headers);
      assert.equal(response.status,403,url+" recusa envio sem proteção válida");
      assert.equal(response.headers.get("set-cookie"),null,"recusa não altera cookies");
      assert.ok(community.getSession(session.token),"recusa preserva sessão existente");
      assert.equal((await get("/api/me",session.cookie)).status,200);
    }
  }
});

test("logout só aceita formulário urlencoded",async()=>{
  const session=await signIn("/entrar");
  for(const url of ["/sair","/admin/logout"]){
    const response=await postForm(url,session.cookie,{csrf:community.getSession(session.token).csrf},
      {"Content-Type":"application/json"});
    assert.equal(response.status,415,url);
    assert.ok(community.getSession(session.token),"tipo inválido não encerra sessão");
  }
});

test("POST do alias administrativo revoga só a sessão atual e limpa os dois cookies",async()=>{
  const current=await signIn("/entrar");
  const other=await signIn("/entrar");
  const response=await postForm("/admin/logout",current.cookie,{csrf:community.getSession(current.token).csrf});
  assert.equal(response.status,302);
  assert.equal(response.headers.get("location"),"/");
  for(const name of ["winnerscup_session","winnerscup_oauth"])
    assert.ok(response.headers.getSetCookie().some(value=>value.startsWith(name+"=; Max-Age=0")),name);
  assert.equal(community.getSession(current.token),null);
  assert.equal((await get("/api/me",current.cookie)).status,401);
  assert.ok(community.getSession(other.token),"outra sessão do mesmo usuário permanece válida");
  assert.equal((await get("/api/me",other.cookie)).status,200);
});

test("sessão expirada ou inventada é tratada como visitante",async()=>{
  const session=await signIn("/entrar");
  store.run("UPDATE account_sessions SET expires_at=? WHERE discord_id=?",Date.now()-1000,playerId);
  assert.equal((await get("/api/me",session.cookie)).status,401);
  const account=await get("/minha-conta",session.cookie);
  assert.equal(account.headers.get("location"),"/entrar?next=%2Fminha-conta");
  assert.equal((await get("/api/me","winnerscup_session="+"f".repeat(64))).status,401);
  const home=await get("/",session.cookie);
  assert.equal(home.status,200,"sessão expirada vê a home como visitante");
  assert.doesNotMatch(await home.text(),/action="\/sair"/,"sem menu de quem está logado");
});

test("quem já está logado e abre /entrar vai direto ao destino interno",async()=>{
  const session=await signIn("/entrar");
  assert.equal((await get("/entrar?next=/minha-conta",session.cookie)).headers.get("location"),"/minha-conta");
  assert.equal((await get("/entrar?next=https://evil.example",session.cookie)).headers.get("location"),"/minha-conta");
  assert.equal((await get("/entrar",session.cookie)).headers.get("location"),"/minha-conta");
});

test("iniciador de conta reutiliza sessão sem state e destino admin permite reautenticar",async()=>{
  const session=await signIn("/entrar");
  const states=store.row("SELECT COUNT(*) n FROM oauth_login_states").n;
  for(const [start,want] of [["/entrar/discord?next=/minha-conta","/minha-conta"],
    ["/entrar/discord?next=https://evil.example","/minha-conta"],["/entrar/discord?next=%2Fentrar%2Fdiscord","/minha-conta"],["/entrar/discord","/minha-conta"]]){
    const r=await get(start,session.cookie);
    assert.equal(r.status,302,start);
    assert.equal(r.headers.get("location"),want,start);
    assert.ok(!r.headers.getSetCookie().some(c=>c.startsWith("winnerscup_oauth=")),start);
    assert.equal(store.row("SELECT COUNT(*) n FROM oauth_login_states").n,states,"sessão existente não cria outro state");
  }
  const button=new URL(await loginButton("/admin/login",session.cookie),base);
  assert.equal(button.searchParams.get("destination"),"admin");
  const reauth=await begin(button.pathname+button.search,session.cookie);
  assert.match(reauth.state,/^[a-f0-9]{64}$/,"conta logada ainda pode reautenticar no Discord para o painel");
  assert.match(reauth.setCookie,/winnerscup_oauth=[a-f0-9]{64}/);
  assert.equal((await finish(reauth.state)).headers.get("location"),"/minha-conta","reautenticar não promove membro a organização");
});

test("privilégio de organização na sessão expira sozinho",async()=>{
  const staff=await signIn("/admin/login",{who:staffId,staff:true});
  assert.equal((await get("/admin",staff.cookie)).status,200);
  store.run("UPDATE account_sessions SET admin_expires_at=? WHERE discord_id=?",Date.now()-1000,staffId);
  const expired=await get("/admin",staff.cookie);
  assert.equal(expired.status,302,"após 1h o painel exige novo login");
  assert.equal(expired.headers.get("location"),"/admin/login?next=%2Fadmin","e leva direto ao login, de volta para a mesma tela");
  assert.match(await (await get("/minha-conta",staff.cookie)).text(),/<a href="\/admin"[^>]*>Painel de controle<\/a>/,"o link do painel continua no menu");
  assert.equal((await get("/minha-conta",staff.cookie)).status,200,"a conta comum continua valendo");
});

test("admin por ID só abre o painel com 2FA ligada no Discord (ninguém se passa pelo dono)",async()=>{
  const ownerId="1005627760485597236";
  const {config}=require("../src/config");
  assert.ok(config.adminIds.has(ownerId),"ID do dono está na lista fixa");
  // Sem 2FA: o painel é recusado com instrução, e nenhuma sessão de admin é criada.
  identity=ownerId;manageServer=false;mfa=false;
  const {state}=await begin("/admin/login");
  const denied=await finish(state);
  assert.equal(denied.status,403);
  assert.match(await denied.text(),/verificação em duas etapas/);
  assert.ok(!denied.headers.getSetCookie().some(c=>/winnerscup_session=[a-f0-9]{64}/.test(c)));
  // Com 2FA: entra no painel.
  const ok=await signIn("/admin/login",{who:ownerId,twoFactor:true});
  assert.equal(ok.landed,"/admin");
  // Outra conta com o mesmo nome, mas outro ID, nunca vira admin.
  const fake=await signIn("/admin/login",{who:"5555555555555555555",twoFactor:true});
  assert.notEqual(fake.landed,"/admin");
  mfa=false;
});

test("2FA vale para todo caminho do painel: dono do servidor e admin por ID sem 2FA entram como conta comum",async()=>{
  const ownerId="1005627760485597236",guildOwner="6666666666666666666";
  const {config}=require("../src/config");
  assert.ok(!config.adminIds.has(guildOwner),"dono do servidor fora da lista de admins");
  // Login comum (/entrar e /entrar/discord, sem destino de painel): sessão nasce SEM painel.
  for(const [who,staff] of [[ownerId,true],[ownerId,false],[guildOwner,true]]){
    for(const start of ["/entrar","/entrar/discord","/cadastrar"]){
      const s=await signIn(start,{who,staff,twoFactor:false});
      assert.equal(s.landed,"/minha-conta",who+" "+start);
      assert.equal(community.getSession(s.token).isAdmin,false,"sem 2FA não vira organização: "+who+" "+start);
      assert.notEqual((await get("/admin",s.cookie)).status,200,"sem 2FA o painel não abre: "+who+" "+start);
    }
  }
  // Dono do servidor (fora da lista) pedindo o painel sem 2FA: recebe a instrução, sem sessão.
  identity=guildOwner;manageServer=true;mfa=false;
  for(const start of ["/admin/login","/entrar/discord?destination=admin","/entrar?next=%2Fadmin"]){
    const {state}=await begin(start);
    const denied=await finish(state);
    assert.equal(denied.status,403,start);
    assert.match(await denied.text(),/verificação em duas etapas/,start);
    assert.ok(!denied.headers.getSetCookie().some(c=>/winnerscup_session=[a-f0-9]{64}/.test(c)),start);
  }
  // Com 2FA ligada, o dono do servidor abre o painel normalmente.
  const ok=await signIn("/admin/login",{who:guildOwner,staff:true,twoFactor:true});
  assert.equal(ok.landed,"/admin");
  assert.equal(community.getSession(ok.token).isAdmin,true);
  mfa=false;
});

test("next=/admin?x não devolve conta comum para dentro do painel",async()=>{
  for(const next of ["/admin?x","/admin#x","/admin/?x=1","/admin/torneio/7?y"]){
    const s=await signIn("/entrar/discord?next="+encodeURIComponent(next));
    assert.equal(s.landed,"/minha-conta",next);
  }
  const staff=await signIn("/entrar/discord?next="+encodeURIComponent("/admin?aba=x"),{who:staffId,staff:true});
  assert.equal(staff.landed,"/admin?aba=x","organização volta para a tela pedida, com a consulta");
});

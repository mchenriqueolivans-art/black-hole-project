"use strict";
// Passo 2 do PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md: tela de login (estrutura).
// Garante: é só preview da organização; o botão leva à rota do OAuth preservando
// SÓ um ?next= interno; o fluxo real de /entrar NÃO mudou; a home continua igual.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-login-"));
process.env.DB_PATH=path.join(temp,"login.sqlite");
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
const {loginScreen,safeNext,loginUrl}=require("../web/components/login");

let server,base,sOrg,sMember;
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});return {cookie:"winnerscup_session="+community.newSession(id,admin).token};}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn("5555555555555555555","Org",true);
  sMember=signIn("2222222222222222222","Ana",false);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("só caminho interno passa no ?next= da tela de login",()=>{
  assert.equal(safeNext("/loja"),"/loja");
  assert.equal(safeNext("/torneio/3?aba=times"),"/torneio/3?aba=times");
  for(const bad of ["https://evil.example","//evil.example","javascript:alert(1)","/com espaço","",null,undefined,"loja"])
    assert.equal(safeNext(bad),null,String(bad));
  assert.equal(loginUrl("/loja"),"/entrar?next=%2Floja");
  assert.equal(loginUrl("https://evil.example"),"/entrar");
  assert.equal(loginUrl(null),"/entrar");
});

test("a tela tem o palco no modo login, texto já sobre o buraco negro e o botão Continuar com Discord",()=>{
  const html=loginScreen({next:"/loja"});
  assert.match(html,/data-blackhole data-bh-mode="login"/,"cena no modo login");
  assert.match(html,/data-bh-stage data-bh-overlay/,"palco fixo com o texto já sobre o buraco negro");
  assert.match(html,/href="\/entrar\?next=%2Floja"[^>]*>Continuar com Discord</,"botão leva ao OAuth preservando o next");
  assert.match(html,/type="module"[^>]*blackhole/,"carrega a cena 3D");
  assert.match(html,/Entrar<br>no VOID/);
  assert.doesNotMatch(html,/<script>|<script[^>]*>[^<]|\sstyle="/,"CSP: nada inline");
  assert.doesNotMatch(html,/ainda não publicada/,"sem tarja fora do preview");
});

test("/admin/preview/login é só da organização e mostra a tarja de preview",async()=>{
  assert.equal((await get("/admin/preview/login")).status,302,"visitante vai ao login");
  assert.equal((await get("/admin/preview/login",sMember)).status,403,"membro comum não entra");
  const page=await get("/admin/preview/login?next=/loja",sOrg);
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/ainda não publicada/,"tarja de pré-visualização");
  assert.match(html,/data-bh-mode="login"/);
  assert.match(html,/href="\/entrar\?next=%2Floja"/,"next interno preservado");
  const evil=await (await get("/admin/preview/login?next=https://evil.example",sOrg)).text();
  assert.match(evil,/href="\/entrar"[^>]*>Continuar com Discord</,"next externo é descartado");
});

test("o fluxo real de /entrar NÃO mudou (ainda vai direto ao Discord) e a home continua igual",async()=>{
  const entrar=await get("/entrar");
  assert.equal(entrar.status,302);
  assert.match(entrar.headers.get("location")||"",/^https:\/\/discord\.com\/oauth2\/authorize\?/);
  const home=await (await get("/")).text();
  assert.match(home,/<div class="bh-bh" data-blackhole aria-hidden="true"><\/div>/,"home sem data-bh-mode (= modo home)");
  assert.doesNotMatch(home,/data-bh-overlay/,"home sem overlay");
});

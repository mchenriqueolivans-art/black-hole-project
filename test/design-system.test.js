"use strict";
// Fase 4 do Plano Mestre: design system. Confere a entrega de assets
// (versão fixa, compressão, cache), a segurança dos componentes (escape,
// nada inline) e o acesso à galeria /admin/ui.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-ds-"));
process.env.DB_PATH=path.join(temp,"ds.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const {assetUrl}=require("../src/static-assets");
const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");
const c=require("../web/components");
const requestContext=require("../src/request-context");
const WEB=path.join(__dirname,"..","web");

let server,base,sOrg,sMember;
const get=(url,who,headers={})=>fetch(base+url,{redirect:"manual",headers:{...(who?{Cookie:who.cookie}:{}),...headers}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token};}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn("5555555555555555555","Org",true);
  sMember=signIn("2222222222222222222","Ana",false);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

const VENDOR=["vendor/gsap.min.js","vendor/ScrollTrigger.min.js","vendor/lenis.min.js","vendor/three.module.min.js","vendor/three.core.min.js"];
const DS_ASSETS=["tokens.css","ui.css","motion/core.js","ui/code-input.js","ui/interactions.js","fonts/archivo-latin.woff2",...VENDOR];

test("assets do design system existem, têm URL com hash do conteúdo e servem com cache imutável",async()=>{
  for(const name of DS_ASSETS){
    const url=assetUrl(name);
    const version=/\?v=([a-f0-9]{16})$/.exec(url);
    assert.ok(version&&url.startsWith("/"+name+"?v="),name);
    const r=await get(url,null,{"Accept-Encoding":"identity"});
    assert.equal(r.status,200,name);
    assert.match(r.headers.get("cache-control"),/immutable/,name);
    assert.equal(r.headers.get("etag"),'"'+version[1]+'"',name);
    assert.equal(r.headers.get("x-content-type-options"),"nosniff",name);
    // O hash na URL é o hash do CONTEÚDO SERVIDO (CSS já reescrito com a versão da fonte).
    const served=Buffer.from(await r.arrayBuffer());
    assert.equal(crypto.createHash("sha256").update(served).digest("hex").slice(0,16),version[1],name);
  }
  assert.throws(()=>assetUrl("../../.env"),/não autorizado/);
  assert.throws(()=>assetUrl("vendor/../../src/config.js"),/não autorizado/);
});

test("tipos corretos: CSS, JavaScript e woff2 de fonte",async()=>{
  assert.match((await get(assetUrl("tokens.css"))).headers.get("content-type"),/text\/css/);
  assert.match((await get(assetUrl("motion/core.js"))).headers.get("content-type"),/javascript/);
  const font=await get(assetUrl("fonts/archivo-latin.woff2"));
  assert.match(font.headers.get("content-type"),/font\/woff2/);
  assert.equal(font.headers.get("content-encoding"),null,"woff2 não é recomprimido");
});

test("texto sai comprimido conforme o Accept-Encoding e some para quem não aceita",async()=>{
  const br=await get(assetUrl("vendor/three.module.min.js"),null,{"Accept-Encoding":"br"});
  assert.equal(br.headers.get("content-encoding"),"br");
  assert.equal(br.headers.get("vary"),"Accept-Encoding");
  const gzip=await get(assetUrl("ui.css"),null,{"Accept-Encoding":"gzip"});
  assert.equal(gzip.headers.get("content-encoding"),"gzip");
  // Sem compressão, o corpo servido tem exatamente o tamanho do arquivo servido (em bytes).
  const identity=await get(assetUrl("ui.css"),null,{"Accept-Encoding":"identity"});
  assert.equal(identity.headers.get("content-encoding"),null);
  assert.ok(Buffer.from(await identity.arrayBuffer()).length>1024);
  // q=0 recusa o formato.
  assert.equal((await get(assetUrl("ui.css"),null,{"Accept-Encoding":"br;q=0, gzip;q=0"})).headers.get("content-encoding"),null);
});

test("módulo sem ?v responde 304 quando o navegador já tem a versão",async()=>{
  const first=await get("/vendor/three.core.min.js");
  assert.equal(first.status,200);
  const etag=first.headers.get("etag");
  const second=await get("/vendor/three.core.min.js",null,{"If-None-Match":etag});
  assert.equal(second.status,304);
  assert.equal((await second.text()).length,0);
});

test("CSS versiona a URL da fonte para que ela também tenha cache longo",async()=>{
  // No arquivo em disco a URL da fonte é simples; no conteúdo SERVIDO ela ganha ?v=<hash>.
  assert.match(fs.readFileSync(path.join(WEB,"tokens.css"),"utf8"),/url\("\/fonts\/archivo-latin\.woff2"\)/);
  const served=await (await get(assetUrl("tokens.css"),null,{"Accept-Encoding":"identity"})).text();
  const fontVersion=assetUrl("fonts/archivo-latin.woff2");
  assert.match(served,new RegExp('url\\("'+fontVersion.replace(/[.?]/g,"\\$&")+'"\\)'),"a fonte servida leva a versão");
  assert.doesNotMatch(served,/url\("\/fonts\/archivo-latin\.woff2"\)/,"sem a URL sem versão");
});

test("componentes escapam texto de fora e não emitem estilo nem script inline",()=>{
  const evil='<script>alert(1)</script>"';
  const htmls=[
    c.button({label:evil,href:evil}),
    c.guildCard({id:1,name:evil,tag:evil,game_id:"valorant",description:evil,member_count:3}),
    c.tournamentCard({id:1,title:evil,game_id:"valorant",starts_at:"2027-01-01T00:00:00.000Z",mode:"squad",capacity:16,fee_cents:0,status:"open"},{confirmed:1,pending:0}),
    c.rankingTable([{team_name:evil,rounds_played:1,wins:1,kills:1,deaths:0,points:9}]),
    c.emptyState({title:evil,text:evil}),
    c.codeInput({name:"x",label:evil,hint:evil}),
    c.modal({id:"m",title:evil,body:"<p>ok</p>"})
  ];
  for(const html of htmls){
    assert.doesNotMatch(html,/<script>alert/,"texto de fora não vira tag");
    assert.match(html,/&lt;script&gt;/);
    assert.doesNotMatch(html,/ style="/,"sem estilo inline (CSP)");
    assert.doesNotMatch(html,/ on[a-z]+="/,"sem manipulador inline (CSP)");
  }
});

test("campo de código: células conferem com o tamanho e guardam o mesmo name",()=>{
  const html=c.codeInput({name:"codigo",label:"Código",groups:[4,4,4]});
  assert.equal((html.match(/class="bh-code-cell"/g)||[]).length,12);
  assert.match(html,/name="codigo"/);
  assert.match(html,/minlength="12"/);
  assert.match(html,/data-bh-code/);
  // Sem JS, as células ficam escondidas e o input de texto é o que vale.
  assert.match(html,/class="bh-code-cells"[^>]*hidden/);
});

test("campo numérico anuncia oito dígitos e abre teclado de números",()=>{
  const html=c.codeInput({name:"invite",label:"Código da guilda",groups:[4,4],mode:"numeric"});
  assert.equal((html.match(/class="bh-code-cell"/g)||[]).length,8);
  assert.match(html,/data-mode="numeric"/);
  assert.match(html,/inputmode="numeric"/);
  assert.match(html,/pattern="\[0-9\]\*"/);
  assert.match(html,/aria-label="Código da guilda, 8 dígitos"/);
});

test("página montada por page() tem só um h1, idioma, viewport e carrega tokens antes de ui",()=>{
  const html=requestContext.run({session:null},()=>c.page({title:"Teste",body:"<h1>Único</h1><p>corpo</p>"}));
  assert.match(html,/<html lang="pt-BR" class="bh-lite">/,"modo economia sempre (dono, 20 Dez 2026)");
  assert.match(html,/name="viewport"/);
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  assert.ok(html.indexOf("tokens.css")<html.indexOf("ui.css"));
  assert.match(html,/rel="preload"[^>]*archivo-latin\.woff2[^>]*crossorigin/);
  assert.match(html,/class="bh-skip" href="#conteudo"/);
});

test("menu da interface nova acompanha visitante, membro e organização",()=>{
  const header=viewer=>requestContext.run(viewer,()=>c.header());
  const visitor=header({session:null});
  assert.doesNotMatch(visitor,/\/sair|href="\/admin"|href="\/minha-conta"/);
  assert.match(visitor,/href="\/entrar"/,"visitante vê Entrar");
  const member=header({session:{isAdmin:false,csrf:"a".repeat(64)}});
  assert.match(member,/action="\/sair"/,"sair é um formulário POST, não um link");
  assert.doesNotMatch(member,/href="\/admin"/);
  assert.match(header({session:{isAdmin:true,csrf:"a".repeat(64)}}),/href="\/admin"/);
});

test("galeria /admin/ui é só da organização e inclui CSP compatível com o 3D da Fase 5",async()=>{
  assert.equal((await get("/admin/ui")).status,302,"visitante vai ao login");
  assert.equal((await get("/admin/ui",sMember)).status,403,"membro comum não entra");
  const page=await get("/admin/ui",sOrg);
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/Componentes BLACK HOLE/);
  assert.match(html,/bh-code-cell/);
  const csp=page.headers.get("content-security-policy");
  assert.match(csp,/worker-src 'self' blob:/,"Three.js usa blob: para workers");
  assert.match(csp,/font-src 'self'/);
  assert.doesNotMatch(csp,/unsafe-inline/,"a CSP não foi afrouxada");
});

"use strict";
// Passo 5: a cena decorativa da conta mantém os dados e os formulários reais.
// SQLite isolado e sessões fictícias; nenhum Discord ou pagamento é chamado.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-dashboard-"));
process.env.DB_PATH=path.join(temp,"dashboard.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const profiles=require("../src/profiles");
const store=require("../src/store");
const {createHttp}=require("../src/http");
const memberId="2222222222222222222",orgId="5555555555555555555";
let server,base,member,org,guildId,tournamentId;
const get=(url,session)=>fetch(base+url,{redirect:"manual",headers:session?{Cookie:session.cookie}:{}});

function signIn(id,name,isAdmin){
  community.syncDiscordProfile({id,username:"fixture_"+id.slice(-3),global_name:name,avatar:null});
  const session=community.newSession(id,isAdmin);
  return {cookie:"winnerscup_session="+session.token,csrf:session.csrf};
}
function dashboard(html){
  const main=/<main id="conteudo">([\s\S]*?)<\/main>/.exec(html)?.[1];
  assert.ok(main,"a conta usa a região principal de conteúdo");
  // A tarja administrativa permanece antes do palco; o conteúdo da conta fica dentro.
  const account=main.replace(/^\s*<div class="bh-preview-flag">[^<]*<\/div>/,"");
  assert.match(account,/^\s*<div\b[^>]*class="bh-account-stage"[^>]*data-bh-stage(?:\s|>)/,"o palco envolve a conta");
  const scene=/<div\b[^>]*data-blackhole\b[^>]*>/.exec(account);
  assert.ok(scene,"há uma cena na conta autenticada");
  assert.match(scene[0],/class="bh-bh"/,"o fallback visual existe sem WebGL");
  assert.match(scene[0],/data-bh-mode="dashboard"/,"a conta seleciona o modo dashboard");
  assert.match(scene[0],/aria-hidden="true"/,"a cena é decorativa");
  const content=/<div\b[^>]*class="bh-account-content"[^>]*>/.exec(account);
  assert.ok(content,"os controles continuam numa camada de conteúdo própria");
  assert.ok(content.index>scene.index,"a camada de conteúdo vem depois da cena decorativa");
  assert.match(account.slice(scene.index,content.index),/^<div\b[^>]*><\/div>\s*$/,"a cena vazia e decorativa precede o conteúdo como irmã");
  assert.match(account,/<\/div>\s*<\/div>\s*$/,"conteúdo e palco encerram juntos a conta");
  assert.equal((main.match(/data-blackhole\b/g)||[]).length,1,"não duplica a cena");
  assert.equal((main.match(/<h1[ >]/g)||[]).length,1,"mantém um título principal");
  return account.slice(content.index);
}
function profileForms(html){
  return [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(match=>match[0])
    .filter(form=>/action="\/perfil\/jogo(?:\/remover)?"/.test(form));
}
function submitRendered(form,session,fields,withCsrf=true){
  const action=/action="([^"]+)"/.exec(form)?.[1];
  const csrf=/name="csrf" value="([^"]+)"/.exec(form)?.[1];
  assert.ok(action,"formulário mantém action");
  assert.match(form,/method="post"/);
  assert.equal(csrf,session.csrf,"o token renderizado pertence à sessão atual");
  return fetch(base+action,{method:"POST",redirect:"manual",
    headers:{Cookie:session.cookie,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({...fields,...(withCsrf?{csrf}:{})})});
}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  member=signIn(memberId,'Henrique <VOID> & "Capitão"',false);
  org=signIn(orgId,"Organização Órbita",true);
  profiles.saveProfile(memberId,"valorant",{nickname:'Hénrique & "VOID"',ingameId:"Henrique#BR1",platform:"pc",region:"BR"});
  profiles.saveProfile(orgId,"valorant",{nickname:"Órbita Admin",platform:"pc",region:"LATAM"});
  guildId=community.createGuild(memberId,"Nebulosa & Órbita","NBO","Equipe competitiva","valorant").guild.id;
  const tournament=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId:orgId,
    title:"COPA <VOID> & Órbita",gameId:"valorant",startsAt:"2027-02-01T00:00:00.000Z",
    mode:"solo",teamSize:1,capacity:16,feeCents:0,rounds:3});
  tournamentId=tournament.id;
  store.updateStatus(tournament.id,"open",orgId);
  store.register({tournamentId,discordId:memberId,captain:"Henrique",teamName:"Equipe <Órbita> & Sul",
    players:"Henrique",esportsGuildId:guildId});
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("a conta autenticada recebe cena dashboard junto de seus perfis, guildas e inscrições escapados",async()=>{
  const response=await get("/minha-conta",member);
  assert.equal(response.status,200);
  const html=await response.text();
  const content=dashboard(html);
  assert.match(content,/<h1>Henrique &lt;VOID&gt; &amp; &quot;Capitão&quot;<\/h1>/);
  assert.match(content,/Hénrique &amp; &quot;VOID&quot;/);
  assert.match(content,/Nebulosa &amp; Órbita/);
  assert.match(content,new RegExp('href="/guilda/'+guildId+'"'));
  assert.match(content,/COPA &lt;VOID&gt; &amp; Órbita/);
  assert.match(content,/Equipe &lt;Órbita&gt; &amp; Sul/);
  assert.match(content,new RegExp('href="/torneio/'+tournamentId+'"'));
  assert.doesNotMatch(html,/<VOID>|<Órbita>/,"nomes externos não viram marcação");
  assert.doesNotMatch(html,/Pré-visualização de Minha conta/,"a conta real não recebe o aviso de preview");
  assert.doesNotMatch(content,/Órbita Admin/,"perfis de outra conta não vazam para o membro");
});

test("a conta entrega o módulo externo da cena e mantém a CSP sem código inline",async()=>{
  const response=await get("/minha-conta",member);
  const html=await response.text();
  const modules=[...html.matchAll(/<script\b[^>]*type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g)]
    .map(match=>match[1]).filter(url=>url.startsWith("/motion/blackhole.js?"));
  assert.equal(modules.length,1,"a conta carrega uma única instância do módulo da cena");
  assert.match(modules[0],/^\/motion\/blackhole\.js\?v=[a-f0-9]{16}$/);
  const asset=await get(modules[0]);
  assert.equal(asset.status,200);
  assert.match(asset.headers.get("content-type"),/javascript/);
  assert.match(asset.headers.get("cache-control"),/immutable/);
  assert.match(response.headers.get("content-security-policy"),/script-src 'self'/);
  assert.doesNotMatch(response.headers.get("content-security-policy"),/unsafe-inline|unsafe-eval/);
  assert.doesNotMatch(html,/\s(?:style|on[a-z]+)\s*=/i);
  assert.doesNotMatch(html,/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/i);
});

test("os formulários preservam criação, edição e remoção com o CSRF da conta",async()=>{
  const html=await (await get("/minha-conta",member)).text();
  const forms=profileForms(html);
  assert.equal(forms.length,3,"um perfil existente mantém editar/remover e permite adicionar outro jogo");
  const edit=forms.find(form=>/action="\/perfil\/jogo"/.test(form)&&/name="game" value="valorant"/.test(form));
  const remove=forms.find(form=>/action="\/perfil\/jogo\/remover"/.test(form));
  const create=forms.find(form=>/name="game" required/.test(form));
  assert.ok(edit,"o perfil existente continua editável");
  assert.ok(remove,"o perfil existente continua removível");
  assert.ok(create,"a criação de perfil continua disponível");
  for(const form of forms){
    assert.match(form,/method="post"/);
    assert.ok(form.includes('name="csrf" value="'+member.csrf+'"'));
    assert.ok(!form.includes(org.csrf),"token de outra sessão não aparece");
  }
  assert.match(edit,/name="nickname"[^>]*value="Hénrique &amp; &quot;VOID&quot;"/);
  assert.match(edit,/name="ingame_id"[^>]*value="Henrique#BR1"/);
  assert.match(edit,/<option value="pc" selected>/);
  assert.match(edit,/<option value="BR" selected>/);
  assert.doesNotMatch(create,/<option value="valorant"/,"não oferece duplicar um perfil existente");
  assert.match(html,/<summary[^>]*>Editar<\/summary>/);
  assert.match(remove,/>Remover perfil<\/button>/);
  const created=await submitRendered(create,member,{game:"fate-trigger",nickname:"Henrique FT",platform:"pc",region:"BR"});
  assert.equal(created.status,302);
  assert.equal(created.headers.get("location"),"/minha-conta");
  assert.equal(profiles.profile(memberId,"fate-trigger").nickname,"Henrique FT");
  assert.equal(profiles.profile(orgId,"fate-trigger"),null,"a criação permanece na conta autenticada");
  const blocked=await submitRendered(remove,member,{game:"valorant"},false);
  assert.equal(blocked.status,403,"remover sem CSRF continua bloqueado");
  assert.equal(profiles.profile(memberId,"valorant").nickname,'Hénrique & "VOID"');
  const updated=await submitRendered(edit,member,{game:"valorant",nickname:"Henrique Atualizado",ingame_id:"Novo#BR1",platform:"pc",region:"BR"});
  assert.equal(updated.status,302);
  assert.equal(updated.headers.get("location"),"/minha-conta");
  assert.equal(profiles.profile(memberId,"valorant").nickname,"Henrique Atualizado");
  assert.equal(profiles.profile(orgId,"valorant").nickname,"Órbita Admin");
  const removed=await submitRendered(remove,member,{game:"valorant"});
  assert.equal(removed.status,302);
  assert.equal(removed.headers.get("location"),"/minha-conta");
  assert.equal(profiles.profile(memberId,"valorant"),null);
  assert.ok(profiles.profile(orgId,"valorant"),"remover o próprio perfil preserva o da organização");
});

test("visitante recebe login contextual e membro comum não abre o preview da conta",async()=>{
  for(const [url,login] of [["/minha-conta","/entrar?next=%2Fminha-conta"],
    ["/admin/preview/conta","/admin/login?next=%2Fadmin%2Fpreview%2Fconta"]]){
    const response=await get(url);
    assert.equal(response.status,302,url);
    assert.equal(response.headers.get("location"),login,url);
  }
  const denied=await get("/admin/preview/conta",member);
  assert.equal(denied.status,403);
  assert.doesNotMatch(await denied.text(),/data-blackhole|Órbita Admin/,"a negativa não renderiza a conta da organização");
});

test("a organização abre preview restrito com cena e dados da própria sessão",async()=>{
  const response=await get("/admin/preview/conta",org);
  assert.equal(response.status,200);
  const html=await response.text();
  const content=dashboard(html);
  assert.match(content,/<h1>Organização Órbita<\/h1>/);
  assert.match(content,/Órbita Admin/);
  assert.match(html,/Pré-visualização de Minha conta/);
  assert.doesNotMatch(content,/Nebulosa &amp; Órbita|COPA &lt;VOID&gt;/,"o preview não usa fixture de outra conta");
  const forms=profileForms(content);
  assert.equal(forms.length,3,"o preview mantém os formulários reais da organização");
  assert.ok(forms.every(form=>form.includes('name="csrf" value="'+org.csrf+'"')));
  assert.match(html,/<script type="module" src="\/motion\/blackhole\.js\?v=[a-f0-9]{16}"><\/script>/);
  assert.doesNotMatch(html,/\s(?:style|on[a-z]+)\s*=/i);
});

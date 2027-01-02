"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-community-"));
process.env.DB_PATH=path.join(temp,"community.sqlite");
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
const realFetch=global.fetch;
const memberId="2222222222222222222";
const ownerId="4444444444444444444";
const thirdId="5555555555555555555";
let identity=memberId,grantAdmin=false;
global.fetch=(url,options)=>{
  const u=String(url);
  if(u==="https://discord.com/api/v10/oauth2/token")
    return Promise.resolve(new Response(JSON.stringify({access_token:"fake-shortlived-oauth-token"}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me")
    return Promise.resolve(new Response(JSON.stringify({id:identity,username:"player_"+identity.slice(-3),
      global_name:"Competidor "+identity.slice(-3),avatar:"a".repeat(32),bot:false,mfa_enabled:grantAdmin}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me/guilds")
    return Promise.resolve(new Response(JSON.stringify([{id:process.env.DISCORD_GUILD_ID,owner:grantAdmin,
      permissions:"32"}]),{status:200}));
  return realFetch(url,options);
};

let server,base;
async function boot() {
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
}
async function login(discordId,admin=false,destination="/entrar") {
  identity=discordId;grantAdmin=admin;
  const page=await realFetch(base+destination,{redirect:"manual"});
  assert.equal(page.status,200,"login começa pela tela visual");
  assert.ok(!page.headers.getSetCookie().some(c=>c.startsWith("winnerscup_oauth=")),"a tela não inicia OAuth");
  const html=await page.text();
  const href=/<a\b(?=[^>]*\bdata-login-discord\b)[^>]*\bhref="([^"]+)"[^>]*>/.exec(html)?.[1];
  assert.ok(href,"botão de login renderizado");
  const button=new URL(href.replace(/&amp;/g,"&"),base);
  assert.equal(button.origin,base);
  assert.equal(button.pathname,"/entrar/discord");
  const before=await realFetch(button,{redirect:"manual"});
  assert.equal(before.status,302);
  const u=new URL(before.headers.get("location"));
  assert.equal(u.hostname,"discord.com");
  const state=u.searchParams.get("state");
  assert.match(state,/^[a-f0-9]{64}$/);
  const result=await realFetch(base+"/admin/callback?code=test-authorized&state="+state,{
    redirect:"manual",headers:{Cookie:"winnerscup_oauth="+state}
  });
  assert.equal(result.status,302);
  const cookieHeader=result.headers.getSetCookie().join("; ");
  const token=/winnerscup_session=([a-f0-9]{64})/.exec(cookieHeader)?.[1];
  assert.ok(token,"Discord OAuth emitiu cookie persistente");
  const session=community.getSession(token);
  assert.equal(session.userId,discordId);
  return {cookie:"winnerscup_session="+token,session,redirect:result.headers.get("location"),token};
}
function post(url,loginResult,fields={}) {
  return realFetch(base+url,{method:"POST",redirect:"manual",
    headers:{"Content-Type":"application/x-www-form-urlencoded",Cookie:loginResult.cookie},
    body:new URLSearchParams({...fields,csrf:loginResult.session.csrf})});
}
test.before(boot);
test("assets usam hash do conteúdo e respeitam CSP e cache",async()=>{
  const {assetUrl}=require("../src/static-assets");
  const crypto=require("node:crypto");
  for(const name of ["style.css","landing.css","login.css","final.css","home-motion.js","scoreboard-client.js"]){
    // CSS sai sem comentários (2026-12-14): o hash é do conteúdo SERVIDO, que no JS é o próprio arquivo.
    const raw=fs.readFileSync(path.join(__dirname,"..","web",name));
    const route=assetUrl(name);
    // Sem compressão: logo após o boot a 1ª resposta comprimida é a rápida, que sai com no-store de propósito.
    const good=await realFetch(base+route,{redirect:"manual",headers:{"Accept-Encoding":"identity"}});
    const served=Buffer.from(await good.clone().arrayBuffer());
    if(name.endsWith(".js"))assert.ok(served.equals(raw),name);
    else assert.equal(served.toString("utf8").replace(/\s+/g,""),raw.toString("utf8").replace(/\/\*[\s\S]*?\*\//g,"").replace(/\s+/g,""),name);
    const expected=crypto.createHash("sha256").update(served).digest("hex").slice(0,16);
    assert.equal(route,"/"+name+"?v="+expected);
    assert.equal(good.status,200,name);
    assert.match(good.headers.get("cache-control"),/immutable/);
    assert.equal(good.headers.get("etag"),'"'+expected+'"');
  }
  const unversioned=await realFetch(base+"/style.css",{headers:{"Accept-Encoding":"identity"}});
  assert.equal(unversioned.status,200);
  assert.match(unversioned.headers.get("cache-control"),/must-revalidate/);
  assert.throws(()=>assetUrl("../../.env"),/não autorizado/);
  // A home é vitrine aberta; a autenticada mantém seus assets e visual.
  const visitorHome=await realFetch(base+"/",{redirect:"manual"});
  assert.equal(visitorHome.status,200);
  const authenticated=await login(memberId,false);
  const homepage=await realFetch(base+"/inicio",{headers:{Cookie:authenticated.cookie}});
  const html=await homepage.text();
  assert.ok(html.includes(assetUrl("tokens.css")));
  assert.ok(html.includes(assetUrl("ui.css")));
  assert.ok(html.includes(assetUrl("motion/core.js")));
  assert.doesNotMatch(html,/ style="/,"a CSP bloqueia estilos inline");
  const pageStyles=fs.readFileSync(path.join(__dirname,"..","web","landing.css"),"utf8");
  assert.match(pageStyles,/\.bh-game-grid \.bh-game-card:nth-child/);
});

test("menu responsivo mostra apenas a navegação apropriada à tela",()=>{
  const page=require("../web/views").layout("Header","<p>Teste de navegação</p>");
  assert.match(page,/href="\/style\.css\?v=[a-f0-9]{16}"/);
  assert.match(page,/<nav class="desktop-nav">/);
  assert.match(page,/<details class="bh-mobile-nav">/);
  const sheet=fs.readFileSync(path.join(__dirname,"..","web","style.css"),"utf8");
  assert.match(sheet,/\.topbar>details\.bh-mobile-nav\{display:none!important\}/);
  assert.match(sheet,/@media\(max-width:1120px\)/);
  assert.match(sheet,/\.topbar>nav\.desktop-nav\{display:none!important\}/);
  assert.match(sheet,/\.topbar>a\.brand strong\{white-space:nowrap/);
});

// Novo pedido do dono: a entrada Discord agora precede todo o conteúdo do site.
test("vitrine aberta: visitante lê as páginas públicas; conta, inscrição e painel exigem login",async()=>{
  const guest=await realFetch(base+"/",{redirect:"manual"});
  assert.equal(guest.status,200);
  assert.doesNotMatch(await guest.text(),/name="csrf"/,"a home do visitante não traz formulário de ação");
  const styles=await realFetch(base+"/login.css");
  assert.equal(styles.status,200);
  assert.match(await styles.text(),/prefers-reduced-motion/);
  for(const target of ["/guildas","/jogo/valorant","/perfil/"+memberId])
    assert.equal((await realFetch(base+target,{redirect:"manual"})).status,200,target+" é vitrine aberta");
  for(const target of ["/torneio/123","/guilda/123"])
    assert.equal((await realFetch(base+target,{redirect:"manual"})).status,404,target+" inexistente responde 404");
  // Áreas de conta continuam exigindo login, inclusive caminhos inexistentes sem expor dados.
  for(const target of ["/minha-conta","/inscricao/123","/torneio/123/pontuacao","/caminho-que-nao-existe"]){
    const blocked=await realFetch(base+target,{redirect:"manual"});
    assert.equal(blocked.status,302,target+" deve exigir conta");
    assert.equal(blocked.headers.get("location"),"/entrar?next="+encodeURIComponent(target),target);
  }
  for(const target of ["/admin","/admin/export/123"]){
    const blocked=await realFetch(base+target,{redirect:"manual"});
    assert.equal(blocked.status,302,target+" deve exigir organizacao");
    assert.equal(blocked.headers.get("location"),"/admin/login?next="+encodeURIComponent(target),target);
  }
  const api=await realFetch(base+"/api/public/tournaments",{redirect:"manual"});
  assert.equal(api.status,401,"a API antiga também exige sessão");
  assert.equal((await api.json()).error,"authentication_required");
  assert.equal((await realFetch(base+"/health")).status,200,"saude continua aberta");
  const signup=await realFetch(base+"/cadastrar",{redirect:"manual"});
  assert.equal(signup.status,200);
  assert.ok(!signup.headers.getSetCookie().some(c=>c.startsWith("winnerscup_oauth=")));
  assert.match(await signup.text(),/<a\b(?=[^>]*\bdata-login-discord\b)(?=[^>]*\bhref="\/entrar\/discord")[^>]*>/);
  assert.equal((await realFetch(base+"/admin/callback?code=fake",{redirect:"manual"})).status,403,
    "OAuth sem state valido e rejeitado");
});

test("primeiro login Discord cria conta e rejeita acesso admin para jogador comum",async()=>{
  const me=await login(memberId,false);
  assert.equal(me.redirect,"/minha-conta");
  assert.equal(me.session.isAdmin,false);
  assert.equal(community.account(memberId).discord_id,memberId);
  const self=await realFetch(base+"/minha-conta",{headers:{Cookie:me.cookie}});
  assert.equal(self.status,200);
  const page=await self.text();
  assert.match(page,/Ficha Profissional|Histórico/,"minha conta no visual novo");
  assert.match(page,/avatars\/2222222222222222222/);
  const admin=await realFetch(base+"/admin",{redirect:"manual",headers:{Cookie:me.cookie}});
  assert.equal(admin.status,403,"jogador sem permissao nao ve financeiro/organizacao");
  assert.equal((await realFetch(base+"/minha-conta",{redirect:"manual"})).status,302);
  const forged=await realFetch(base+"/perfil/editar",{method:"POST",headers:{
    "Content-Type":"application/x-www-form-urlencoded",Cookie:me.cookie},
    body:new URLSearchParams({game_name:"INTRUSO",csrf:"a".repeat(64)})});
  assert.equal(forged.status,403);
  const correct=await post("/perfil/editar",me,{game_name:"Jogador Void",bio:"Competidor da BLACK HOLE"});
  assert.equal(correct.status,302);
  assert.equal(community.account(memberId).game_name,"Jogador Void");
  assert.equal(community.account(memberId).bio,"Competidor da BLACK HOLE");
  const second=await login(memberId,false);
  assert.equal(store.row("SELECT COUNT(*) n FROM user_accounts WHERE discord_id=?",memberId).n,1);
  assert.equal(community.account(memberId).game_name,"Jogador Void","re-login recupera a mesma conta e dados");
  assert.ok(community.getSession(me.token),"sessao anterior continua no banco");
  const logoff=await post("/sair",second);
  assert.equal(logoff.status,302);
  assert.equal(logoff.headers.get("location"),"/");
  assert.equal(community.getSession(second.token),null,"logout revoga sessao no banco");
  assert.ok(community.getSession(me.token),"logout preserva outra sessão do mesmo usuário");
});
test("lider cria guilda, convite privado funciona e autorizacao e verificada",async()=>{
  const leader=await login(ownerId,false);
  const member=await login(memberId,false);
  const created=await post("/guildas/criar",leader,{
    name:"BLACK HOLE ESPORTS",tag:"BHL",description:"Time competitivo da comunidade",game:"valorant"
  });
  assert.equal(created.status,302,"reforma das guildas: criar leva direto à página da guilda");
  const guild=store.row("SELECT * FROM esports_guilds WHERE tag='BHL'");
  assert.ok(guild);
  assert.equal(created.headers.get("location"),"/guilda/"+guild.id);
  const code=community.rotateInvite(guild.id,ownerId);
  assert.ok(code);
  assert.equal(guild.owner_discord_id,ownerId);
  assert.equal(community.guildMembers(guild.id).length,1);
  const joined=await post("/guildas/entrar",member,{invite:code});
  assert.equal(joined.status,302);
  assert.equal(joined.headers.get("location"),"/guilda/"+guild.id);
  assert.equal(community.guildMembers(guild.id).length,2);
  assert.equal((await post("/guildas/remover",member,{id:guild.id,user:ownerId})).status,403,"só o líder remove");
  assert.equal(community.guildMembers(guild.id).length,2);
  const changed=await post("/guildas/convite",leader,{id:guild.id});
  assert.equal(changed.status,200);
  await changed.text();
  const latestCode=community.rotateInvite(guild.id,ownerId);
  assert.ok(latestCode);
  assert.notEqual(latestCode,code);
  assert.equal((await post("/guildas/entrar",member,{invite:code})).status,400);
  const user=await login(thirdId,false);
  assert.equal((await post("/guildas/entrar",user,{invite:latestCode})).status,302);
  assert.equal(community.guildMembers(guild.id).length,3);
  assert.equal((await post("/guildas/remover",leader,{id:guild.id,user:thirdId})).status,302);
  assert.equal(community.guildMembers(guild.id).length,2);
  assert.equal((await post("/guildas/sair",member,{id:guild.id})).status,302);
  assert.equal(community.guildMembers(guild.id).length,1);
  assert.equal((await post("/guildas/sair",leader,{id:guild.id})).status,400);
  const page=await realFetch(base+"/guilda/"+guild.id,{headers:{Cookie:user.cookie}});
  assert.equal(page.status,200,"página da guilda continua disponível a membro autenticado");
});
test("lider edita, transfere lideranca e encerra guilda com confirmacao",async()=>{
  const originalLeader=await login(ownerId,false),newLeader=await login(thirdId,false);
  store.run("DELETE FROM esports_guild_members WHERE discord_id=?",ownerId); // um jogador, uma guilda: sai da anterior antes de criar outra
  const created=community.createGuild(ownerId,"Guilda de Transicao","TRF","Em homologacao","legacy");
  const gid=created.guild.id;
  assert.equal((await post("/guildas/editar",newLeader,{id:gid,name:"Invasao",tag:"EVIL",description:""})).status,403);
  assert.equal((await post("/guildas/editar",originalLeader,{id:gid,name:"Guilda de Suporte",tag:"GDS",description:"Equipe oficial de testes",game:"superhero"})).status,302);
  assert.equal(community.guild(gid).tag,"GDS");
  assert.equal((await post("/guildas/entrar",newLeader,{invite:created.invite})).status,302);
  assert.equal((await post("/guildas/excluir",originalLeader,{id:gid,confirm_tag:"GDS"})).status,400,
    "guilda com mais de um membro nao pode ser excluida");
  assert.equal((await post("/guildas/transferir",originalLeader,{id:gid,target:thirdId})).status,302);
  assert.equal(community.guild(gid).owner_discord_id,thirdId);
  assert.equal(community.member(gid,ownerId).role,"member");
  assert.equal(community.member(gid,thirdId).role,"owner");
  assert.equal((await post("/guildas/editar",originalLeader,{id:gid,name:"Invasao",tag:"INV"})).status,403);
  assert.equal((await post("/guildas/sair",originalLeader,{id:gid})).status,302);
  assert.equal((await post("/guildas/excluir",newLeader,{id:gid,confirm_tag:"WRONG"})).status,400);
  assert.equal((await post("/guildas/excluir",newLeader,{id:gid,confirm_tag:"GDS"})).status,302);
  assert.equal(community.guild(gid),undefined);
});
test("historico de partidas distingue resultados privados e oficiais",async()=>{
  const user=await login(memberId,false);
  const t=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId:ownerId,
    title:"Torneio de testes do historico",startsAt:"2027-06-01T20:00:00.000Z",
    mode:"squad",teamSize:4,capacity:4,feeCents:0,rounds:1,vehicle:"Livre",
    first:"Trofeu",second:"Medalha",mvp:"MVP"});
  store.updateStatus(t.id,"open",ownerId);
  const r=store.register({tournamentId:t.id,discordId:memberId,
    teamName:"VOID BRAVO",captain:"Jogador Void",players:"Jogador Void\nOutro Jogador"}).registration;
  const other=store.register({tournamentId:t.id,discordId:thirdId,
    teamName:"TIME TERCEIRO",captain:"Lider T",players:"Lider T"}).registration;
  store.result(t.id,r.id,1,1,4,ownerId);
  store.result(t.id,other.id,1,2,1,ownerId);
  assert.equal(community.history(memberId).length,1);
  assert.equal(community.history(memberId,{publicOnly:true}).length,0);
  // O perfil é vitrine aberta, mas o visitante só enxerga o histórico homologado.
  const visitorProfile=await realFetch(base+"/perfil/"+memberId,{redirect:"manual"});
  assert.equal(visitorProfile.status,200);
  assert.doesNotMatch(await visitorProfile.text(),/name="csrf"/);
  const viewer=await login(ownerId,false);
  const otherMemberProfile=await realFetch(base+"/perfil/"+memberId,{headers:{Cookie:viewer.cookie}});
  assert.equal(otherMemberProfile.status,200);
  assert.doesNotMatch(await otherMemberProfile.text(),/VOID BRAVO/,"resultado ainda não homologado não aparece para outro membro");
  assert.equal((await post("/perfil/editar",user,{game_name:"Derrota"})).status,302);
  store.updateStatus(t.id,"closed",ownerId);
  store.editRound(t.id,1,{label:"Queda 1",mapName:"Arena",status:"finished"},ownerId);
  store.publishRound(t.id,1,ownerId);
  const official=community.history(memberId,{publicOnly:true});
  assert.equal(official.length,1);
  assert.equal(official[0].team_kills,4);
  assert.equal(official[0].official,1);
  const page=await realFetch(base+"/perfil/"+memberId,{headers:{Cookie:user.cookie}});
  assert.match(await page.text(),/oficial/i,"perfil mostra o histórico oficial");
});
test("jogador da escalação vincula Discord somente com aprovação do capitão",async()=>{
  const captain=await login(ownerId,false);
  const applicant=await login(thirdId,false);
  const stranger=await login(memberId,false);
  const t=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId,
    title:"Vínculo seguro de jogadores",startsAt:"2027-07-01T20:00:00.000Z",
    mode:"squad",teamSize:4,capacity:4,feeCents:0,rounds:1,vehicle:"Livre",
    first:"Trofeu",second:"Medalha",mvp:"MVP"});
  store.updateStatus(t.id,"open",ownerId);
  const r=store.register({tournamentId:t.id,discordId:ownerId,
    teamName:"VOID VINCULACAO",captain:"Lider Original",players:"Lider Original\nJogador para vincular"}).registration;
  const competitor=store.register({tournamentId:t.id,discordId:memberId,
    teamName:"OUTRA EQUIPE VINCULO",captain:"Rival",players:"Rival"}).registration;
  store.result(t.id,r.id,1,1,3,ownerId);
  store.result(t.id,competitor.id,1,2,1,ownerId);
  const baseline=community.history(thirdId).length;
  assert.equal(community.history(thirdId).length,baseline);
  assert.equal((await post("/jogador/solicitar",applicant,{registration_id:r.id,game_name:"Jogador para vincular"})).status,302);
  const claim=community.captainPendingClaims(ownerId)[0];
  assert.ok(claim);
  assert.equal(claim.discord_id,thirdId);
  assert.equal(community.history(thirdId).length,baseline,"pedido sem aprovacao nao concede estatisticas");
  assert.equal((await post("/jogador/aprovar",stranger,{id:claim.id})).status,400);
  assert.equal(community.history(thirdId).length,baseline);
  assert.equal((await post("/jogador/aprovar",captain,{id:claim.id})).status,302);
  assert.equal(community.myPlayerClaims(thirdId)[0].status,"approved");
  const stats=community.history(thirdId);
  assert.equal(stats.length,baseline+1);
  assert.equal(stats.find(x=>x.tournament_id===t.id).team_kills,3);
  const player=store.row("SELECT id FROM players WHERE registration_id=? AND discord_id=?",r.id,thirdId);
  assert.ok(player);
  store.setPlayerResult(t.id,r.id,1,player.id,2,1,ownerId,true);
  assert.equal(community.history(thirdId).find(x=>x.tournament_id===t.id).player_kills,2);
  // Outro membro autenticado vê os abates do jogador aprovado, mas só do que já foi homologado.
  const applicantProfile=await realFetch(base+"/perfil/"+thirdId,{headers:{Cookie:stranger.cookie}});
  assert.equal(applicantProfile.status,200);
  const applicantHtml=await applicantProfile.text();
  assert.match(applicantHtml,/<div class="bh-pf-nums">[\s\S]*?<b>\d+<\/b><span>abates?<\/span>/);
  assert.match(applicantHtml,/class="bh-hist-meta">Queda \d+ · \d+ abates? · /);
  assert.doesNotMatch(applicantHtml,/Vínculo seguro de jogadores/,"campeonato ainda sem homologação não aparece no perfil público");
  assert.equal((await realFetch(base+"/minha-conta",{headers:{Cookie:applicant.cookie}})).status,200);
});
test("organizador legitimamente autorizado usa painel; pagamentos seguem bloqueados",async()=>{
  const auth=await login(ownerId,true,"/admin/login");
  assert.equal(auth.redirect,"/admin");
  assert.equal(auth.session.isAdmin,true);
  const page=await realFetch(base+"/admin",{headers:{Cookie:auth.cookie}});
  assert.equal(page.status,200);
  assert.match(await page.text(),/Central de operações/);
  const payment=await realFetch(base+"/webhooks/mercadopago",{method:"POST",
    headers:{"content-type":"application/json"},body:JSON.stringify({type:"payment",data:{id:"999999"}})});
  assert.equal(payment.status,503);
});
test("painel web cria e publica campeonato gratuito apenas para organizador",async()=>{
  const admin=await login(ownerId,true,"/admin/login");
  const member=await login(memberId,false);
  const form={title:"CUP - Campeonato Gratuito Web",starts_at:"10/12/2027 16:30",
    game:"valorant",mode:"squad",team_size:"4",capacity:"8",fee:"0",rounds:"2",vehicle:"Livre",
    first:"Trofeu",second:"Medalha",mvp:"MVP"};
  const denied=await post("/admin/criar",member,form);
  assert.equal(denied.status,403,"usuario normal nao pode criar campeonato");
  const created=await post("/admin/criar",admin,form);
  assert.equal(created.status,302);
  const target=created.headers.get("location");
  assert.match(target,/^\/admin\/torneio\/\d+(\?ok=criado)?$/);
  const tournamentId=Number(new URL(target,"http://x").pathname.split("/").pop());
  const t=store.tournament(tournamentId);
  assert.equal(t.fee_cents,0);
  assert.equal(t.status,"draft");
  const published=await post("/admin/status",admin,{id:tournamentId,status:"open"});
  assert.equal(published.status,302);
  const publicPage=await realFetch(base+"/torneio/"+tournamentId,{headers:{Cookie:admin.cookie}});
  assert.equal(publicPage.status,200);
  assert.match(await publicPage.text(),/CUP - Campeonato Gratuito Web/);
  const api=await realFetch(base+"/api/public/tournaments",{headers:{Cookie:admin.cookie}});
  const json=await api.json();
  assert.ok(json.tournaments.some(e=>e.id===tournamentId),"campeonato aparece na API publica");
});
test("inscrição grátis pelo site: Discord vinculado, guilda válida, confirmação e cancelamento seguro",async()=>{
  const captain=await login(memberId,false);
  const outsider=await login(thirdId,false);
  const clan=community.createGuild(memberId,"Equipe Site Inscricao","WEB1","Teste da inscrição online","legacy");
  const event=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId,
    title:"CUP - Inscrições Gratuitas pelo Site",startsAt:"2028-07-01T20:00:00.000Z",
    mode:"squad",teamSize:4,capacity:2,feeCents:0,rounds:2,vehicle:"Livre",
    first:"Troféu",second:"Medalha",mvp:"MVP"});
  store.updateStatus(event.id,"open",ownerId);
  const unauth=await realFetch(base+"/inscricao/"+event.id,{redirect:"manual"});
  assert.equal(unauth.status,302);
  assert.equal(unauth.headers.get("location"),"/entrar?next="+encodeURIComponent("/inscricao/"+event.id),
    "sem conta: vai ao login e volta para a inscrição");
  // Sala do time (2026-12-01): /inscricao/:id agora leva para escolher como entrar na sala.
  const form=await realFetch(base+"/inscricao/"+event.id,{headers:{Cookie:captain.cookie},redirect:"manual"});
  assert.equal(form.status,302);
  assert.equal(form.headers.get("location"),"/sala/nova/"+event.id);
  const fields={tournament_id:event.id,team_name:"VOID SITE INSCRITO",
    teammates:"Soldado A\nSoldado B",guild_id:clan.guild.id};
  const created=await post("/inscricao/confirmar",captain,fields);
  assert.equal(created.status,302);
  assert.equal(created.headers.get("location"),"/torneio/"+event.id+"#minha-vaga","inscrito vai direto para o campeonato");
  const first=store.activeRegistration(event.id,memberId);
  assert.ok(first);
  assert.equal(first.status,"confirmed");
  assert.equal(first.esports_guild_id,clan.guild.id);
  assert.equal(store.registrations(event.id)[0].players.length,1); // nomes digitados (jogador de fora) não entram mais: só o líder e membros da guilda
  assert.equal(store.row("SELECT discord_id FROM players WHERE registration_id=? AND role='capitão'",first.id).discord_id,memberId);
  assert.equal(store.counts(event.id).confirmed,1);
  // Sem tela de "vaga registrada": quem já está inscrito cai na página do campeonato, que mostra a vaga.
  const again=await realFetch(base+"/inscricao/"+event.id,{headers:{Cookie:captain.cookie},redirect:"manual"});
  assert.equal(again.status,302);assert.equal(again.headers.get("location"),"/torneio/"+event.id+"#minha-vaga");
  const receipt=await (await realFetch(base+"/torneio/"+event.id,{headers:{Cookie:captain.cookie}})).text();
  assert.match(receipt,/Sua equipe está inscrita/);assert.match(receipt,/VOID SITE INSCRITO/);assert.doesNotMatch(receipt,/Soldado A/,"jogador de fora da guilda não é escalado");
  assert.ok(receipt.includes('action="/inscricao/cancelar"'),"cancelar fica na página do campeonato");
  const visitor=await (await realFetch(base+"/torneio/"+event.id,{headers:{Cookie:outsider.cookie}})).text();
  assert.doesNotMatch(visitor,/Sua equipe está inscrita/,"quem não está inscrito não vê a vaga");
  const duplicate=await post("/inscricao/confirmar",captain,fields);
  assert.equal(duplicate.status,302);
  assert.equal(store.registrations(event.id).length,1,"reenvio não deve duplicar a inscrição");
  const unauthorizedCancel=await post("/inscricao/cancelar",outsider,{registration_id:first.id});
  assert.equal(unauthorizedCancel.status,400);
  assert.equal(store.registration(first.id).status,"confirmed");
  const canceled=await post("/inscricao/cancelar",captain,{registration_id:first.id});
  assert.equal(canceled.status,302);
  assert.equal(store.registration(first.id).status,"cancelled");
  assert.equal(store.counts(event.id).confirmed,0);
  const retry=await post("/inscricao/confirmar",captain,{...fields,team_name:"VOID SITE REINSCRITO"});
  assert.equal(retry.status,302);
  assert.equal(store.counts(event.id).confirmed,1);
  assert.equal(store.registrations(event.id).length,2,"cancelamento mantém histórico");
});
test("inscrição web rejeita pagamento, guilda alheia, CSRF inválido, campeonato encerrado e time completo",async()=>{
  const member=await login(memberId,false);
  const owner=await login(ownerId,false);
  const outsider=await login(thirdId,false);
  store.run("DELETE FROM esports_guild_members WHERE discord_id=?",ownerId);
  const clan=community.createGuild(ownerId,"Guilda Restrita de Teste","PRIV1","","legacy");
  const make=(title,fee,starts="2028-07-01T20:00:00.000Z")=>{
    const t=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId,
      title,startsAt:starts,mode:"duo",teamSize:2,capacity:2,feeCents:fee,
      rounds:1,vehicle:"Livre",first:"Trofeu",second:"Medalha",mvp:"MVP"});
    if(fee>0) store.run("UPDATE tournaments SET status=? WHERE id=?","open",t.id); // Fixture paga sintética.
    else store.updateStatus(t.id,"open",ownerId);return t;
  };
  const paid=make("CUP - Pagamento ainda fechado",1500);
  const paidPage=await realFetch(base+"/inscricao/"+paid.id,{headers:{Cookie:member.cookie}});
  assert.match(await paidPage.text(),/ainda não foram liberadas/);
  const data=(t,title,guild_id="")=>({tournament_id:t.id,team_name:title,teammates:"Outro Jogador",guild_id});
  assert.equal((await post("/inscricao/confirmar",member,data(paid,"PAGO NEGADO"))).status,400);
  assert.equal(store.registrations(paid.id).length,0);
  const free=make("CUP - Testes de Proteção Site",0);
  assert.equal((await post("/inscricao/confirmar",member,data(free,"GUILDA FORJADA",clan.guild.id))).status,400);
  assert.equal(store.registrations(free.id).length,0);
  assert.equal(store.registrations(free.id).length,0);
  const wrongCsrf=await realFetch(base+"/inscricao/confirmar",{method:"POST",redirect:"manual",
    headers:{"Content-Type":"application/x-www-form-urlencoded",Cookie:member.cookie},
    body:new URLSearchParams({...data(free,"CSRF FORJADO"),csrf:"f".repeat(64)})});
  assert.equal(wrongCsrf.status,403);
  assert.equal((await post("/inscricao/confirmar",member,data(free,"PRIMEIRA VAGA"))).status,302);
  assert.equal((await post("/inscricao/confirmar",owner,data(free,"SEGUNDA VAGA",clan.guild.id))).status,302);
  assert.equal((await post("/inscricao/confirmar",outsider,data(free,"SEM VAGAS"))).status,400);
  assert.equal(store.counts(free.id).confirmed,2);
  store.updateStatus(free.id,"closed",ownerId);
  assert.equal((await post("/inscricao/cancelar",member,{registration_id:store.activeRegistration(free.id,memberId).id})).status,400);
  const started=make("CUP - Campeonato Já Iniciado",0,"2020-04-01T12:00:00.000Z");
  assert.equal((await post("/inscricao/confirmar",outsider,data(started,"FORA DE PRAZO"))).status,400);
  assert.equal(store.counts(started.id).confirmed,0);
});
test("resultado de partida impede cancelamento de inscrição gratuita",async()=>{
  const owner=await login(ownerId,false),member=await login(memberId,false);
  const t=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId,
    title:"CUP - Inscricao com Resultado",startsAt:"2028-09-01T20:00:00.000Z",
    mode:"solo",teamSize:1,capacity:2,feeCents:0,rounds:1,vehicle:"Livre",
    first:"Trofeu",second:"Medalha",mvp:"MVP"});
  store.updateStatus(t.id,"open",ownerId);
  const data=(title)=>({tournament_id:t.id,team_name:title,teammates:""});
  assert.equal((await post("/inscricao/confirmar",member,data("SOLO MEMBRO"))).status,302);
  assert.equal((await post("/inscricao/confirmar",owner,data("SOLO LIDER"))).status,302);
  const reg=store.activeRegistration(t.id,memberId);
  store.result(t.id,reg.id,1,1,2,ownerId);
  assert.equal((await post("/inscricao/cancelar",member,{registration_id:reg.id})).status,400);
  assert.equal(store.registration(reg.id).status,"confirmed");
});
test("campeonato pago pode ser salvo como rascunho, mas não abre sem Mercado Pago homologado",async()=>{
  const admin=await login(ownerId,true,"/admin/login");
  const form={title:"CUP - Rascunho Pago Seguro",starts_at:"10/12/2027 16:30",
    game:"fate-trigger",mode:"squad",team_size:"4",capacity:"8",fee:"25.00",rounds:"3",vehicle:"Livre",
    first:"Troféu",second:"Medalha",mvp:"MVP"};
  const created=await post("/admin/criar",admin,form);
  assert.equal(created.status,302);
  assert.match(created.headers.get("location"),/^\/admin\/torneio\/\d+(\?ok=criado)?$/);
  const id=Number(new URL(created.headers.get("location"),"http://x").pathname.split("/").pop());
  const event=store.tournament(id);
  assert.equal(event.status,"draft");
  assert.equal(event.fee_cents,2500);
  const edit=await post("/admin/editar",admin,{...form,id,fee:"35.00"});
  assert.equal(edit.status,302,"rascunhos pagos podem ser editados sem cobrar");
  assert.equal(store.tournament(id).fee_cents,3500);
  const attempted=await post("/admin/status",admin,{id,status:"open"});
  assert.equal(attempted.status,400);
  const response=await attempted.text();
  assert.match(response,/homologar e ativar o Mercado Pago/);
  assert.equal(store.tournament(id).status,"draft","abertura deve falhar sem mudar o status");
  assert.throws(()=>store.setAnnouncement(id,"canal-ficticio","mensagem-ficticia"),/homologar e ativar/i);
  assert.equal(store.tournament(id).announcement_message,null);
  const closed=await post("/admin/status",admin,{id,status:"closed"});
  assert.equal(closed.status,302);
  const retry=await post("/admin/status",admin,{id,status:"open"});
  assert.equal(retry.status,400);
  const openFree=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId,
    title:"Evento Gratis Sem Cobranca",startsAt:"2027-12-01T20:00:00.000Z",
    mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:3,vehicle:"Livre",
    first:"Troféu",second:"Medalha",mvp:"MVP"});
  store.updateStatus(openFree.id,"open",ownerId);
  assert.equal(store.tournament(openFree.id).status,"open");
  const toPaid=await post("/admin/editar",admin,{...form,id:openFree.id,fee:"15.00"});
  assert.equal(toPaid.status,400,"campeonato aberto não pode virar pago sem homologação");
  assert.equal(store.tournament(openFree.id).fee_cents,0);
});
test("universos filtram campeonatos e guildas sem misturar jogos",async()=>{
  const a=await login("6666666666666666666",false);
  const b=await login("7777777777777777777",false);
  const bad=await post("/guildas/criar",a,{name:"TAG Invalida Game",tag:"XG1",game:"jogo-inventado",description:"Teste"});
  assert.equal(bad.status,400);
  const ga=await post("/guildas/criar",a,{name:"Equipe Valorant de Teste",tag:"VV1",game:"valorant",description:"Time Valorant"});
  const gb=await post("/guildas/criar",b,{name:"Equipe Fate Trigger de Teste",tag:"FTT",game:"fate-trigger",description:"Time Fate Trigger"});
  assert.equal(ga.status,302);
  assert.equal(gb.status,302);
  const vg=store.row("SELECT * FROM esports_guilds WHERE tag='VV1'");
  const fg=store.row("SELECT * FROM esports_guilds WHERE tag='FTT'");
  assert.equal(vg.game_id,"valorant");
  assert.equal(fg.game_id,"fate-trigger");
  const ft=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId:ownerId,gameId:"fate-trigger",
    title:"Fate Trigger Exclusivo",startsAt:"2028-08-21T20:00:00.000Z",mode:"squad",
    teamSize:4,capacity:8,feeCents:0,rounds:3,vehicle:"Livre"});
  const vl=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId:ownerId,gameId:"valorant",
    title:"Valorant Exclusivo",startsAt:"2028-08-22T20:00:00.000Z",mode:"squad",
    teamSize:4,capacity:8,feeCents:0,rounds:3,vehicle:"Livre"});
  store.updateStatus(ft.id,"open",ownerId);
  store.updateStatus(vl.id,"open",ownerId);
  const filteredApi=await realFetch(base+"/api/public/tournaments?game=valorant",{headers:{Cookie:a.cookie}});
  assert.equal(filteredApi.status,200);
  const filteredEvents=(await filteredApi.json()).tournaments;
  assert.ok(filteredEvents.some(e=>e.id===vl.id));
  assert.ok(filteredEvents.every(e=>e.game_id==="valorant"),"API não pode misturar jogos");
  assert.ok(!filteredEvents.some(e=>e.id===ft.id));
  const badGameApi=await realFetch(base+"/api/public/tournaments?game=counter-strike",{headers:{Cookie:a.cookie}});
  assert.equal(badGameApi.status,400);
  assert.equal((await badGameApi.json()).error,"invalid_game");
  const invalidMix=await post("/inscricao/confirmar",a,{
    tournament_id:ft.id,team_name:"Equipe Mista Bloqueada",teammates:"Parceiro A",guild_id:vg.id
  });
  assert.equal(invalidMix.status,400,"guilda Valorant nao deve entrar em evento Fate Trigger");
  const correctGame=await post("/inscricao/confirmar",b,{
    tournament_id:ft.id,team_name:"Equipe Fate Válida",teammates:"Parceiro B",guild_id:fg.id
  });
  assert.equal(correctGame.status,302);
  assert.equal(store.activeRegistration(ft.id,b.session.userId).esports_guild_id,fg.id);
  const changed=await post("/guildas/editar",b,{
    id:fg.id,name:fg.name,tag:fg.tag,description:"Mudança proibida",game:"valorant"
  });
  assert.equal(changed.status,400,"guilda vinculada a campeonato nao muda de jogo");
  const valorant=await realFetch(base+"/jogo/valorant/campeonatos",{headers:{Cookie:a.cookie}});
  const valorantHtml=await valorant.text();
  assert.equal(valorant.status,200);
  assert.match(valorantHtml,/Valorant Exclusivo/);
  // Guildas em página própria (dono, 2026-12-01): a página do jogo não lista guildas.
  assert.doesNotMatch(valorantHtml,/Equipe Valorant de Teste/);
  assert.match(valorantHtml,/>Ver guilda</,"botão Ver guilda leva à guilda do jogador");
  const vGuilds=await (await realFetch(base+"/jogo/valorant/guildas",{headers:{Cookie:a.cookie}})).text();
  assert.match(vGuilds,/Equipe Valorant de Teste/);assert.doesNotMatch(vGuilds,/Equipe Fate Trigger de Teste/);
  assert.doesNotMatch(valorantHtml,/Fate Trigger Exclusivo/);
  assert.doesNotMatch(valorantHtml,/Equipe Fate Trigger de Teste/);
  const fate=await realFetch(base+"/jogo/fate-trigger/campeonatos",{headers:{Cookie:a.cookie}});
  const fateHtml=await fate.text();
  assert.equal(fate.status,200);
  assert.match(fateHtml,/Fate Trigger Exclusivo/);
  const fGuilds=await (await realFetch(base+"/jogo/fate-trigger/guildas",{headers:{Cookie:a.cookie}})).text();
  assert.match(fGuilds,/Equipe Fate Trigger de Teste/);assert.doesNotMatch(fGuilds,/Equipe Valorant de Teste/);
  const visitorGuilds=await realFetch(base+"/jogo/valorant/guildas",{redirect:"manual"});
  assert.equal(visitorGuilds.status,200,"visitante lê a página de guildas");
  const oldSearch=await realFetch(base+"/jogo/valorant?guilda=Equipe",{redirect:"manual"});
  assert.equal(oldSearch.status,302);assert.match(oldSearch.headers.get("location"),/\/jogo\/valorant\/guildas\?guilda=Equipe$/);
  assert.doesNotMatch(fateHtml,/Valorant Exclusivo/);
  assert.doesNotMatch(fateHtml,/Equipe Valorant de Teste/);
  const sh=await realFetch(base+"/jogo/superhero",{headers:{Cookie:b.cookie}});
  assert.equal(sh.status,200);
  assert.doesNotMatch(await sh.text(),/Valorant Exclusivo|Fate Trigger Exclusivo/);
  // A página de início completa fica em /inicio; "/" é a tela estática (dono, 20 Dez 2026).
  const home=await realFetch(base+"/inicio",{headers:{Cookie:a.cookie}});
  const page=await home.text();
  // Os cards dos jogos saíram da home e ficam na página /jogos.
  const jogos=await (await realFetch(base+"/campeonatos",{headers:{Cookie:a.cookie}})).text();
  for(const game of ["fate-trigger","valorant","superhero"])
    assert.match(jogos,new RegExp('href="/jogo/'+game+'"'));
  assert.match(page,/Não é apenas/,"seção quem somos");
  assert.match(page,/Pessoas reais/,"seção comunidade");
  assert.match(page,/ui\.css/);
  assert.match(page,/motion\/core\.js/);
  assert.ok(store.tournamentsByGame("valorant").some(t=>t.id===vl.id));
  assert.ok(store.tournamentsByGame("fate-trigger").some(t=>t.id===ft.id));
  assert.throws(()=>store.createTournament({gameId:"counter-strike",title:"Evento inválido"}),/jogo válido/i);
});
test.after(async()=>{
  global.fetch=realFetch;
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  store.db.close();
  fs.rmSync(temp,{recursive:true,force:true});
});

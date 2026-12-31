"use strict";
// Rodada de segurança G4: regras de guilda na inscrição (só o líder, uma equipe por guilda,
// um jogador por equipe), troca de jogo da guilda, logo só por upload, pedido de vínculo
// sem vazar dados e sessão de painel vencida/antiga sem poder de organização.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-g4-"));
process.env.DB_PATH=path.join(temporary,"g4.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="930000000000000000";
process.chdir(temporary); // dotenv nunca lê o .env real.
const community=require("../src/community");
const store=require("../src/store");
const {config}=require("../src/config");
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

let counter=0;
function user(name){const id=String(740000000000000000n+BigInt(++counter));community.syncDiscordProfile({id,username:"g4user"+counter,global_name:name||"Jogador "+counter});return id;}
function guildOf(owner,game="valorant"){const n=++counter;return community.createGuild(owner,"Guilda G4 "+n,"G4"+n,"Equipe",game).guild;}
function addMember(guildId,id){store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",guildId,id);}
function openTournament(game="valorant",teamSize=3){
  const t=store.createTournament({guildId:config.guildId,gameId:game,ownerId:"org",title:"Copa G4 "+(++counter),
    startsAt:new Date(Date.now()+7*86400000).toISOString(),mode:"squad",teamSize,capacity:16,feeCents:0,rounds:1,vehicle:"Livre",first:"A",second:"B",mvp:"C",banner:null});
  store.updateStatus(t.id,"open","org");
  return store.tournament(t.id);
}
const enter=(t,captainId,extra={})=>store.register({tournamentId:t.id,discordId:captainId,captain:"Cap "+captainId.slice(-4),
  teamName:"Time "+(++counter),players:"Cap "+captainId.slice(-4),...extra});
const session=id=>({userId:id,csrf:"c".repeat(64)});

test("(a) liderança não muda com inscrição ativa; a mesma guilda não entra duas vezes",()=>{
  const lider=user(),vice=user();
  const g=guildOf(lider);addMember(g.id,vice);
  const t=openTournament();
  const reg=enter(t,lider,{esportsGuildId:g.id}).registration;
  assert.throws(()=>community.transferGuild(g.id,lider,vice),/inscrição em campeonato em andamento/);
  assert.equal(community.guild(g.id).owner_discord_id,lider,"líder continua o mesmo");
  store.cancelFreeRegistration(reg.id,lider);
  assert.equal(community.transferGuild(g.id,lider,vice).owner_discord_id,vice,"sem inscrição ativa a transferência passa");
  // Novo líder inscreve; o antigo, agora membro, não inscreve a guilda.
  enter(t,vice,{esportsGuildId:g.id});
  assert.throws(()=>enter(t,lider,{esportsGuildId:g.id}),/líder/);
  // Estado antigo (liderança trocada antes desta regra): a guilda já inscrita não ganha segunda equipe.
  const t2=openTournament();
  enter(t2,vice,{esportsGuildId:g.id});
  store.run("UPDATE esports_guilds SET owner_discord_id=? WHERE id=?",lider,g.id);
  assert.throws(()=>enter(t2,lider,{esportsGuildId:g.id}),/já tem uma equipe inscrita/);
  assert.equal(store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=? AND esports_guild_id=? AND status IN ('pending','confirmed')",t2.id,g.id).n,1);
});

test("(b) membro comum não inscreve a guilda",()=>{
  const lider=user(),membro=user();
  const g=guildOf(lider);addMember(g.id,membro);
  const t=openTournament();
  assert.throws(()=>enter(t,membro,{esportsGuildId:g.id}),/líder/);
  assert.equal(store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=?",t.id).n,0);
});

test("(c) jogador escalado não joga por outra equipe do mesmo campeonato",async()=>{
  const siteRegistration=require("../src/site-registration");
  const l1=user("Líder Um"),l2=user("Líder Dois"),m=user("Meio");
  const g1=guildOf(l1),g2=guildOf(l2);addMember(g1.id,m);
  const t=openTournament();
  const form=(gid,members)=>{const f=new URLSearchParams({tournament_id:String(t.id),team_name:"Equipe "+(++counter),guild_id:String(gid)});for(const id of members)f.append("members",id);return f;};
  const first=await siteRegistration.enroll(session(l1),form(g1.id,[m]));
  const linked=store.all("SELECT discord_id FROM players WHERE registration_id=? ORDER BY id",first.registration.id).map(p=>p.discord_id);
  assert.deepEqual(linked,[l1,m],"o membro escolhido fica ligado à conta já na inscrição");
  // O membro sai da guilda 1 (não é capitão) e entra na guilda 2: não pode ser escalado de novo.
  community.leaveGuild(g1.id,m);addMember(g2.id,m);
  await assert.rejects(siteRegistration.enroll(session(l2),form(g2.id,[m])),/jogadores escolhidos já está em outra equipe/);
  assert.throws(()=>store.register({tournamentId:t.id,discordId:l2,captain:"Dois",teamName:"Direto "+(++counter),players:"Dois\nMeio",esportsGuildId:g2.id,memberIds:[m]}),/já está em outra equipe/);
  // Nem por conta própria, sem guilda, no mesmo campeonato.
  assert.throws(()=>enter(t,m),/Você já está escalado em outra equipe/);
  // Em outro campeonato, tudo normal.
  const t2=openTournament();
  assert.equal((await siteRegistration.enroll(session(l2),new URLSearchParams([["tournament_id",String(t2.id)],["team_name","Livre "+(++counter)],["guild_id",String(g2.id)],["members",m]]))).already,false);
});

test("(d) ex-capitão não sai e guilda inscrita não é excluída",()=>{
  const capitao=user(),novo=user();
  const g=guildOf(capitao);addMember(g.id,novo);
  const t=openTournament();
  enter(t,capitao,{esportsGuildId:g.id});
  // Liderança trocada direto no banco (dado antigo): o capitão da inscrição agora é membro comum.
  store.run("UPDATE esports_guilds SET owner_discord_id=? WHERE id=?",novo,g.id);
  store.run("UPDATE esports_guild_members SET role=CASE WHEN discord_id=? THEN 'owner' ELSE 'member' END WHERE guild_id=?",novo,g.id);
  assert.throws(()=>community.leaveGuild(g.id,capitao),/capitão de uma inscrição/);
  assert.ok(community.member(g.id,capitao),"continua na guilda");
  const solo=user();const h=guildOf(solo);
  enter(t,solo,{esportsGuildId:h.id});
  assert.throws(()=>community.disbandGuild(h.id,solo,h.tag),/não pode ser excluída/);
  assert.ok(community.guild(h.id),"guilda continua existindo");
});

test("(e) troca de jogo da guilda respeita uma guilda por jogo, limite e 'em breve'",()=>{
  const edit=(g,owner,gameId)=>community.editGuild(g.id,owner,{name:g.name,tag:g.tag,description:g.description,gameId});
  // Líder que já tem guilda no Fate Trigger não leva a de VALORANT para lá.
  const lider=user();const gv=guildOf(lider,"valorant");guildOf(lider,"fate-trigger");
  assert.throws(()=>edit(gv,lider,"fate-trigger"),/uma guilda por jogo/);
  assert.equal(community.guild(gv.id).game_id,"valorant");
  // Membro comum em conflito.
  const l2=user(),x=user(),l3=user();
  const gv2=guildOf(l2,"valorant");addMember(gv2.id,x);
  const gf=guildOf(l3,"fate-trigger");addMember(gf.id,x);
  assert.throws(()=>edit(gv2,l2,"fate-trigger"),/uma guilda por jogo/);
  assert.equal(community.guild(gv2.id).game_id,"valorant");
  // Guilda antiga acima do limite (12 em todos os jogos desde 2026-12-05) não troca de jogo.
  const l4=user();const big=guildOf(l4,"valorant");
  for(let i=0;i<12;i++)addMember(big.id,user());
  assert.throws(()=>edit(big,l4,"fate-trigger"),/limite de 12/);
  assert.equal(community.guild(big.id).game_id,"valorant");
  // Jogo ainda sem guildas.
  const l5=user();const gs=guildOf(l5,"valorant");
  assert.throws(()=>edit(gs,l5,"gta-vi"),/em breve/);
  assert.equal(community.guild(gs.id).game_id,"valorant");
  // Sem conflito: troca e cancela os pedidos pendentes feitos para o jogo antigo.
  const l6=user(),y=user();const ok=guildOf(l6,"valorant");
  community.requestJoin(y,ok.id,{nickname:"Ypsilon"});
  assert.equal(edit(ok,l6,"fate-trigger").game_id,"fate-trigger");
  assert.equal(store.row("SELECT status FROM esports_guild_join_requests WHERE guild_id=? AND discord_id=?",ok.id,y).status,"cancelled");
});

test("(f) pedido de vínculo responde igual para qualquer nome e só o válido grava",()=>{
  const cap=user(),quem=user(),dono=user();
  const t=openTournament("valorant",3);
  const reg=store.register({tournamentId:t.id,discordId:cap,captain:"Capitao F",teamName:"Time F "+(++counter),players:"Capitao F\nFulano Real\nJa Ligado"}).registration;
  store.run("UPDATE players SET discord_id=? WHERE registration_id=? AND game_name='Ja Ligado'",dono,reg.id);
  const claims=()=>store.row("SELECT COUNT(*) n FROM player_claims WHERE discord_id=?",quem).n;
  assert.deepEqual(community.requestPlayerClaim(quem,reg.id,"Nome Inventado"),{pending:true});
  assert.deepEqual(community.requestPlayerClaim(quem,999999,"Fulano Real"),{pending:true});
  assert.deepEqual(community.requestPlayerClaim(quem,reg.id,"Ja Ligado"),{pending:true});
  assert.equal(claims(),0,"nada gravado para pedido inválido");
  assert.deepEqual(community.requestPlayerClaim(quem,reg.id,"Fulano Real"),{pending:true});
  assert.equal(claims(),1,"o pedido válido cria a linha");
  assert.deepEqual(community.requestPlayerClaim(quem,reg.id,"Fulano Real"),{pending:true});
  assert.equal(claims(),1,"repetir não duplica");
  // Campeonato em rascunho também não revela nada.
  const draft=openTournament("valorant",2);
  const dreg=store.register({tournamentId:draft.id,discordId:user(),captain:"Cap D",teamName:"Time D "+(++counter),players:"Cap D\nOculto"}).registration;
  store.run("UPDATE tournaments SET status='draft' WHERE id=?",draft.id);
  assert.deepEqual(community.requestPlayerClaim(quem,dreg.id,"Oculto"),{pending:true});
  assert.equal(claims(),1);
  // Formato inválido continua com erro claro.
  assert.throws(()=>community.requestPlayerClaim(quem,"abc","Fulano Real"),/inscricao/i);
});

test("(g) hora de painel vencida não dá poder de organização e o início derruba sessões de painel",()=>{
  const {canWatch}=require("../web/components/tournament");
  const fora=user(),org=user();
  const t=openTournament();
  assert.equal(canWatch(t,{userId:fora,isAdmin:false,adminExpired:true}),false);
  assert.equal(canWatch(t,{userId:fora,isAdmin:true}),true);
  const s=community.newSession(org,true);
  assert.equal(community.getSession(s.token).isAdmin,true);
  community.revokeAdminSessions();
  const after=community.getSession(s.token);
  assert.ok(after,"a sessão comum continua valendo");
  assert.equal(after.isAdmin,false);
  assert.equal(after.adminExpired,false);
  assert.equal(store.row("SELECT is_admin FROM account_sessions WHERE discord_id=?",org).is_admin,0);
  // 2026-12-02: quem continua em ADMIN_DISCORD_IDS segue logado depois de reiniciar; quem saiu, cai.
  const fica=user(),sai=user();
  const sf=community.newSession(fica,true),ss=community.newSession(sai,true);
  community.revokeAdminSessions(new Set([fica]));
  assert.equal(community.getSession(sf.token).isAdmin,true,"admin da lista continua");
  assert.equal(community.getSession(ss.token).isAdmin,false,"fora da lista perde o painel");
});

test("painel: 30 minutos desde o último uso, renovando enquanto mexe (2026-12-02)",()=>{
  const org=user();
  const s=community.newSession(org,true);
  const exp=()=>store.row("SELECT admin_expires_at e FROM account_sessions WHERE discord_id=?",org).e;
  assert.ok(Math.abs(exp()-(Date.now()+30*60000))<5000,"começa com 30 minutos");
  // 20 minutos depois (simulado): ao usar, volta a ter 30 minutos.
  store.run("UPDATE account_sessions SET admin_expires_at=? WHERE discord_id=?",Date.now()+10*60000,org);
  assert.equal(community.getSession(s.token).isAdmin,true);
  assert.ok(exp()>Date.now()+29*60000,"uso renova a janela");
  // Passou da janela sem uso: cai.
  store.run("UPDATE account_sessions SET admin_expires_at=? WHERE discord_id=?",Date.now()-1000,org);
  const late=community.getSession(s.token);
  assert.equal(late.isAdmin,false);assert.equal(late.adminExpired,true);
});

test("painel: só envio ou abrir página conta como uso; o que a página faz sozinha não (30 Dez 2026)",()=>{
  const org=user(),s=community.newSession(org,true);
  const {createAccountRoutes}=require("../src/account-http");
  const rotas=createAccountRoutes({send(){},redirect(){},errorPage(){},readBody(){},cookie(){},cookies:r=>({winnerscup_session:s.token,...(r.auto?{bh_auto:"1"}:{})})});
  const exp=()=>store.row("SELECT admin_expires_at e FROM account_sessions WHERE discord_id=?",org).e;
  const renova=req=>{store.run("UPDATE account_sessions SET admin_expires_at=? WHERE discord_id=?",Date.now()+10*60000,org);
    assert.equal(rotas.getSession({headers:{},...req}).isAdmin,true);return exp()>Date.now()+29*60000;};
  const abre={"sec-fetch-mode":"navigate","sec-fetch-dest":"document"},busca={"sec-fetch-mode":"cors","sec-fetch-dest":"empty"};
  for(const url of ["/api/social/resumo","/api/convites","/api/salas/1","/jogo/el-rush/mediador/estado","/conta/avisos.json","/admin/hidra"])
    assert.equal(renova({method:"GET",url,headers:busca}),false,"busca sozinha: "+url);
  assert.equal(renova({method:"GET",url:"/conta/avisos.json"}),false,"launcher, sem cabeçalho de navegador");
  assert.equal(renova({method:"GET",url:"/admin",headers:abre,auto:true}),false,"recarga automática");
  assert.equal(renova({method:"GET",url:"/x",headers:{"sec-fetch-mode":"navigate","sec-fetch-dest":"iframe"}}),false,"quadro dentro da página");
  assert.equal(renova({method:"GET",url:"/admin",headers:abre}),true,"abrir página");
  assert.equal(renova({method:"GET",url:"/admin",headers:{accept:"text/html,*/*"}}),true,"navegador antigo");
  assert.equal(renova({method:"POST",url:"/api/social/mensagens/1",headers:busca,auto:true}),true,"envio");
});
test("painel: toda recarga por tempo avisa que é automática",()=>{
  const fs=require("node:fs"),path=require("node:path"),web=path.join(__dirname,"..","web");
  for(const f of ["ui/diario.js","ui/sala-org.js","ui/hidra-controle-vivo.js","ui/hidra-painel.js","ui/valendo.js","tournament-countdown.js"])
    assert.match(fs.readFileSync(path.join(web,f),"utf8"),/bh_auto=1;path=\/;max-age=2/,f);
});

test("(h) vínculo aprovado não põe a mesma conta em duas equipes do campeonato; guilda não vai para jogo legado",()=>{
  const capA=user(),capB=user(),x=user();
  const t=openTournament("valorant",3);
  const a=store.register({tournamentId:t.id,discordId:capA,captain:"Cap HA",teamName:"Time HA "+(++counter),players:"Cap HA\nJogador X"}).registration;
  const b=store.register({tournamentId:t.id,discordId:capB,captain:"Cap HB",teamName:"Time HB "+(++counter),players:"Cap HB\nOutro X"}).registration;
  store.run("UPDATE players SET discord_id=? WHERE registration_id=? AND game_name=?",x,a.id,"Jogador X");
  community.requestPlayerClaim(x,b.id,"Outro X");
  const claim=community.captainPendingClaims(capB).find(c=>c.discord_id===x);
  assert.ok(claim,"o pedido chega ao capitão");
  assert.throws(()=>community.decidePlayerClaim(capB,claim.id,true),/outra equipe deste campeonato/);
  assert.equal(store.row("SELECT discord_id FROM players WHERE registration_id=? AND game_name=?",b.id,"Outro X").discord_id,null);
  // O capitão de outra equipe também não vira jogador ligado desta.
  community.requestPlayerClaim(capA,b.id,"Outro X");
  const c2=community.captainPendingClaims(capB).find(c=>c.discord_id===capA);
  assert.throws(()=>community.decidePlayerClaim(capB,c2.id,true),/outra equipe deste campeonato/);
  // Jogo legado: a guilda não é levada para ele.
  const l=user();const g=guildOf(l,"valorant");
  assert.throws(()=>community.editGuild(g.id,l,{name:g.name,tag:g.tag,description:g.description,gameId:"legacy"}),/jogo válido/);
  assert.equal(community.guild(g.id).game_id,"valorant");
});

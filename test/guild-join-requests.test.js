"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-join-requests-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.chdir(temporary); // dotenv must never read the app's real environment.
const community=require("../src/community");
const store=require("../src/store");
const {guildPage}=require("../web/components/guilds");
let counter=0;
function user(name){const id=String(720000000000000000n+BigInt(++counter));community.syncDiscordProfile({id,username:"jogador"+counter,global_name:name||"Jogador "+counter});return id;}
function fixture(){const owner=user("Líder "+(counter+1));const created=community.createGuild(owner,"Guilda "+counter,"G"+counter,"Equipe","valorant");return {...created,owner};}
const session=id=>({userId:id,csrf:"c".repeat(64)});
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

test("visitante pede entrada, líder vê o formulário e aceita",()=>{
 const {guild,owner}=fixture(),ana=user("Ana <Sniper>");
 assert.match(guildPage(guild,session(ana),{tab:"recrutamento"}),/name="whatsapp"/);
 assert.match(guildPage(guild,null,{tab:"recrutamento"}),/href="\/entrar\?next=%2Fguilda%2F\d+%3Faba%3Drecrutamento">Desejo entrar</);
 community.requestJoin(ana,guild.id,{nickname:"  Ana#BR1 ",playRole:"Sniper",schedule:"Noites",whatsapp:"+55 (11) 99999-9999",message:"Quero <jogar> com vocês"});
 const mine=guildPage(guild,session(ana),{tab:"recrutamento"});
 assert.match(mine,/Pedido enviado/);assert.match(mine,/action="\/guildas\/pedido\/cancelar"/);
 assert.doesNotMatch(mine,/name="whatsapp"/);
 const leader=guildPage(guild,session(owner),{tab:"notificacoes"});
 assert.match(leader,/<h2>Pedidos de entrada<\/h2><span class="bh-gu-count">1<\/span>/);
 assert.match(leader,/class="bh-guild-layout"/);
 assert.match(leader,/Ana &lt;Sniper&gt;/);assert.match(leader,/Ana#BR1/);assert.match(leader,/Quero &lt;jogar&gt; com vocês/);
 assert.doesNotMatch(leader,/<jogar>/);
 assert.match(leader,/name="decision" value="accept"/);assert.match(leader,/name="decision" value="reject"/);
 assert.match(leader,/https:\/\/wa\.me\/5511999999999/);
 assert.doesNotMatch(leader,/<style|\sstyle=|\sonclick=/i);
 // Visitante comum não enxerga pedidos de ninguém.
 assert.doesNotMatch(guildPage(guild,session(user()),{tab:"notificacoes"}),/Pedidos de entrada|Ana#BR1/);
 const id=community.pendingJoinRequests(guild.id,owner)[0].id;
 assert.equal(community.decideJoinRequest(guild.id,owner,id,true).accepted,true);
 assert.ok(community.member(guild.id,ana));
 assert.equal(community.pendingJoinRequests(guild.id,owner).length,0);
 assert.throws(()=>community.decideJoinRequest(guild.id,owner,id,true),/não está mais disponível/);
});
test("recusa mantém fora, impõe espera e só o líder decide",()=>{
 const {guild,owner}=fixture(),bia=user(),intruso=user();
 const {id}=community.requestJoin(bia,guild.id,{nickname:"Bia"});
 assert.throws(()=>community.requestJoin(bia,guild.id,{nickname:"Bia"}),/já enviou um pedido/);
 assert.throws(()=>community.decideJoinRequest(guild.id,intruso,id,true),/Somente o líder/);
 assert.throws(()=>community.pendingJoinRequests(guild.id,bia),/Somente o líder/);
 const outra=fixture();
 assert.throws(()=>community.decideJoinRequest(outra.guild.id,outra.owner,id,true),/não está mais disponível/);
 assert.equal(community.decideJoinRequest(guild.id,owner,id,false).accepted,false);
 assert.equal(community.member(guild.id,bia),undefined);
 assert.throws(()=>community.requestJoin(bia,guild.id,{nickname:"Bia"}),/24 horas/);
});
test("integrante vê notificações de candidaturas sem acessar o WhatsApp; líder vê o contato",()=>{
 const {guild,owner}=fixture(),member=user("Integrante"),visitor=user("Candidato");
 store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",guild.id,member);
 community.requestJoin(visitor,guild.id,{nickname:"Candidato",whatsapp:"5511999998888",message:"Quero jogar"});
 const notice=guildPage(guild,session(member),{tab:"notificacoes"});
 assert.match(notice,/Quero jogar/);
 assert.match(notice,/>Notificação</);
 assert.doesNotMatch(notice,/5511999998888|name="decision"/);
 assert.doesNotMatch(guildPage(guild,session(member),{tab:"recrutamento"}),/Quero jogar/);
 assert.match(guildPage(guild,session(owner),{tab:"notificacoes"}),/5511999998888/);
 assert.throws(()=>community.guildJoinNotifications(guild.id,visitor),/Apenas integrantes/);
});
test("regras: uma guilda por jogador, apelido obrigatório, limite de pedidos e cancelamento",()=>{
 const a=fixture(),b=fixture(),c=fixture(),d=fixture(),caio=user();
 assert.throws(()=>community.requestJoin(caio,a.guild.id,{nickname:" "}),/apelido/i);
 // O líder de uma guilda pode pedir para participar de outra do mesmo jogo (1 sua + 1 que participa).
 community.requestJoin(a.owner,b.guild.id,{nickname:"Lider"});community.cancelJoinRequest(b.guild.id,a.owner);
 assert.throws(()=>community.requestJoin(caio,999999,{nickname:"Caio"}),/inexistente/);
 for(const g of [a,b,c])community.requestJoin(caio,g.guild.id,{nickname:"Caio"});
 assert.throws(()=>community.requestJoin(caio,d.guild.id,{nickname:"Caio"}),/3 pedidos/);
 community.cancelJoinRequest(c.guild.id,caio);
 assert.throws(()=>community.cancelJoinRequest(c.guild.id,caio),/não tem pedido/);
 community.requestJoin(caio,d.guild.id,{nickname:"Caio"});
 // Entrou numa guilda por convite: os outros pedidos deixam de valer.
 community.joinGuild(caio,a.invite);
 for(const g of [b,d])assert.equal(community.pendingJoinRequests(g.guild.id,g.owner).length,0);
 assert.equal(community.pendingJoinRequests(a.guild.id,a.owner).length,0);
});
test("aceitar quem já entrou em outra guilda encerra o pedido sem duplicar",()=>{
 const a=fixture(),b=fixture(),duda=user();
 const {id}=community.requestJoin(duda,a.guild.id,{nickname:"Duda"});
 store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",b.guild.id,duda);
 assert.throws(()=>community.decideJoinRequest(a.guild.id,a.owner,id,true),/já entrou em outra guilda/);
 assert.equal(community.member(a.guild.id,duda),undefined);
 assert.equal(community.pendingJoinRequests(a.guild.id,a.owner).length,0);
});
test("inscrição: líder escolhe membros da guilda; só ele, só membros dele, dentro do limite",async()=>{
 const siteRegistration=require("../src/site-registration");
 const {config}=require("../src/config");
 const {registrationPage}=require("../web/components/registration");
 const {guild,owner}=fixture(),ana=user("Ana"),bia=user("Bia"),fora=user("Fora");
 for(const id of [ana,bia])store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",guild.id,id);
 const make=title=>store.createTournament({guildId:config.guildId,gameId:"valorant",ownerId:owner,title,startsAt:"2030-01-10T20:00:00.000Z",mode:"squad",teamSize:3,capacity:8,feeCents:0,rounds:1,vehicle:"Livre",first:"A",second:"B",mvp:"C",banner:null});
 const open=t=>{store.updateStatus(t.id,"open",owner);return store.tournament(t.id);};
 const t=open(make("Copa Escalação"));
 const page=registrationPage(t,session(owner));
 assert.match(page,/Escolha quem vai jogar/);assert.match(page,/data-reg-max="2"/);
 assert.ok(page.includes('name="members" value="'+ana+'"')&&page.includes('name="members" value="'+bia+'"'));
 assert.ok(!page.includes('name="members" value="'+owner+'"'),"o capitão não se marca");
 assert.doesNotMatch(page,/ style="|blackhole-campeonato\.gif/);
 assert.doesNotMatch(registrationPage(t,session(ana)),/name="members"/,"membro comum não vê a lista de escolha");
 const form=(extra)=>{const f=new URLSearchParams({tournament_id:String(t.id),team_name:"Equipe "+Math.random().toString(36).slice(2,8),guild_id:String(guild.id)});for(const [k,v] of extra)f.append(k,v);return f;};
 await assert.rejects(siteRegistration.enroll(session(ana),form([["members",bia]])),/Só o líder/);
 await assert.rejects(siteRegistration.enroll(session(owner),form([["members",fora]])),/não faz parte da sua guilda/);
 await assert.rejects(siteRegistration.enroll(session(owner),form([["members",owner]])),/já entra como capitão/);
 const done=await siteRegistration.enroll(session(owner),form([["members",ana],["members",bia]]));
 const players=store.all("SELECT game_name,role,discord_id FROM players WHERE registration_id=? ORDER BY id",done.registration.id);
 assert.deepEqual(players.map(p=>p.role),["capitão","jogador","jogador"]);
 assert.deepEqual(players.map(p=>p.discord_id),[owner,ana,bia],"membros escolhidos ficam ligados às contas");
 assert.deepEqual(players.slice(1).map(p=>p.game_name),["Ana","Bia"]);
 assert.match(registrationPage(t,session(owner)),/Vaga registrada/);
 const {canWatch}=require("../web/components/tournament");
 assert.equal(canWatch(t,session(owner)),true,"capitão vê o campeonato");
 assert.equal(canWatch(t,session(ana)),true,"jogador escolhido pelo líder também vê");
 assert.equal(canWatch(t,session(fora)),false,"quem não está inscrito não vê");
 assert.equal(canWatch(t,null),false);
 // Regras do dono: só o líder inscreve; membro da guilda inscrita vê o campeonato mesmo sem ter sido escalado.
 const reserva=user("Reserva");store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",guild.id,reserva);
 assert.equal(canWatch(t,session(reserva)),true,"membro não escalado da guilda inscrita também vê");
 const t2=open(make("Copa Regras"));
 assert.equal(canWatch(t2,session(ana)),false,"guilda ainda não inscrita neste campeonato: membro não vê");
 await assert.rejects(siteRegistration.enroll(session(ana),new URLSearchParams({tournament_id:String(t2.id),team_name:"Time da Ana"})),/Só o líder da guilda/);
 await assert.rejects(siteRegistration.enroll(session(fora),new URLSearchParams({tournament_id:String(t2.id),team_name:"Avulso"})),/liderar uma guilda/);
 const outra=fixture();
 await assert.rejects(siteRegistration.enroll(session(owner),new URLSearchParams({tournament_id:String(t2.id),team_name:"Guilda Alheia",guild_id:String(outra.guild.id)})),/só pode inscrever a guilda que lidera/);
 assert.match(registrationPage(t2,session(ana)),/Só o líder inscreve a guilda/);
 assert.ok(!registrationPage(t2,session(ana)).includes('action="/inscricao/confirmar"'),"membro comum não tem formulário de inscrição");
 assert.match(registrationPage(t2,session(fora)),/Você precisa de uma guilda/);
 assert.equal(canWatch(t,{userId:fora,isAdmin:true}),true,"organização sempre vê");
});

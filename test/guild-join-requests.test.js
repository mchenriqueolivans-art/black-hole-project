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
 assert.match(guildPage(guild,session(ana)),/data-bh-open="guild-request">Desejo entrar</);
 assert.match(guildPage(guild,null),/href="\/entrar\?next=%2Fguilda%2F\d+">Desejo entrar</);
 community.requestJoin(ana,guild.id,{nickname:"  Ana#BR1 ",playRole:"Sniper",schedule:"Noites",message:"Quero <jogar> com vocês"});
 const mine=guildPage(guild,session(ana));
 assert.match(mine,/Pedido enviado/);assert.match(mine,/action="\/guildas\/pedido\/cancelar"/);
 assert.doesNotMatch(mine,/id="guild-request"/);
 const leader=guildPage(guild,session(owner));
 assert.match(leader,/<h2>Pedidos de entrada<\/h2><span class="bh-gu-count">1<\/span>/);
 assert.ok(leader.indexOf("Pedidos de entrada")>leader.indexOf("<h2>Membros</h2>"),"pedidos ficam abaixo dos membros");
 assert.match(leader,/Ana &lt;Sniper&gt;/);assert.match(leader,/Ana#BR1/);assert.match(leader,/Quero &lt;jogar&gt; com vocês/);
 assert.doesNotMatch(leader,/<jogar>/);
 assert.match(leader,/name="decision" value="accept"/);assert.match(leader,/name="decision" value="reject"/);
 assert.ok(leader.includes('href="/perfil/'+ana+'" target="_blank" rel="noopener">Conhecer perfil'));
 assert.doesNotMatch(leader,/<style|\sstyle=|\sonclick=/i);
 // Visitante comum não enxerga pedidos de ninguém.
 assert.doesNotMatch(guildPage(guild,session(user())),/Pedidos de entrada|Ana#BR1/);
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
test("regras: uma guilda por jogador, apelido obrigatório, limite de pedidos e cancelamento",()=>{
 const a=fixture(),b=fixture(),c=fixture(),d=fixture(),caio=user();
 assert.throws(()=>community.requestJoin(caio,a.guild.id,{nickname:" "}),/apelido/i);
 assert.throws(()=>community.requestJoin(a.owner,b.guild.id,{nickname:"Lider"}),/já faz parte de uma guilda/);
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

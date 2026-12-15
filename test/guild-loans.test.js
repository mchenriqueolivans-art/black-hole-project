"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-loans-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.chdir(temporary);
const community=require("../src/community");
const store=require("../src/store");
const loans=require("../src/guild-loans");
const {guildPage}=require("../web/components/guilds");
let counter=0;
function user(name){const id=String(730000000000000000n+BigInt(++counter));community.syncDiscordProfile({id,username:"jog"+counter,global_name:name||"Jogador "+counter});return id;}
function guild(){const owner=user();const {guild:g}=community.createGuild(owner,"Guilda "+counter,"G"+counter,"Equipe","valorant");return {g,owner};}
function join(g,owner,id){const {id:rid}=community.requestJoin(id,g.id,{nickname:"N"+id.slice(-3)});community.decideJoinRequest(g.id,owner,rid,true);}
const session=id=>({userId:id,csrf:"c".repeat(64)});
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

test("pedido de empréstimo: valida, aparece em Notificação para os membros e o líder decide",()=>{
 const {g,owner}=guild(),ana=user("Ana");join(g,owner,ana);
 const other=guild(),bob=other.owner;
 // menu do cartão: perfil, Discord e o formulário de empréstimo para quem é de outra guilda
 const page=guildPage(g,session(bob),{tab:"membros"});
 assert.match(page,/data-bh-open="pm-/);assert.match(page,/Abrir perfil profissional/);assert.match(page,/discord\.gg\//);
 assert.match(page,/action="\/guildas\/emprestimo"/);
 assert.doesNotMatch(page,/\sstyle=|\sonclick=/i);
 // membro da própria guilda não vê o formulário
 assert.doesNotMatch(guildPage(g,session(ana),{tab:"membros"}),/action="\/guildas\/emprestimo"/);
 assert.throws(()=>loans.request(user(),g.id,ana,{duration:2,unit:"d",message:"campeonato sábado"}),/precisa estar numa guilda/);
 assert.throws(()=>loans.request(bob,g.id,ana,{duration:40,unit:"d",message:"campeonato"}),/1 a 30 dias/);
 assert.throws(()=>loans.request(bob,g.id,ana,{duration:2,unit:"d",message:""}),/conte na mensagem/);
 assert.throws(()=>loans.request(ana,g.id,owner,{duration:2,unit:"h",message:"treino hoje"}),/Você é desta guilda/);
 const {id}=loans.request(bob,g.id,ana,{duration:3,unit:"h",message:"Treino <hoje> 21h"});
 assert.throws(()=>loans.request(bob,g.id,ana,{duration:3,unit:"h",message:"de novo aqui"}),/já pediu/);
 for(const viewer of [owner,ana]){
  const n=guildPage(g,session(viewer),{tab:"notificacoes"});
  assert.match(n,/Pedidos de empréstimo/);assert.match(n,/por <b>3 horas<\/b>/);assert.match(n,/Treino &lt;hoje&gt; 21h/);
 }
 assert.match(guildPage(g,session(owner),{tab:"notificacoes"}),/name="loan_id"/);
 assert.doesNotMatch(guildPage(g,session(ana),{tab:"notificacoes"}),/name="loan_id"/);
 assert.doesNotMatch(guildPage(g,session(bob),{tab:"notificacoes"}),/Pedidos de empréstimo/);
 assert.throws(()=>loans.decide(g.id,ana,id,true),/Só o líder/);
 assert.equal(loans.decide(g.id,owner,id,true).status,"accepted");
 assert.throws(()=>loans.decide(g.id,owner,id,false),/já foi respondido/);
 assert.ok(community.member(g.id,ana));
});

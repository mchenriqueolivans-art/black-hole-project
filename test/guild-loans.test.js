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
const {SENHA,comSenha}=require("./apoio-senha");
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

test("alugar membro: reserva o valor, divide 88/10/2 ao aceitar e devolve ao recusar ou cancelar",()=>{
 const referrals=require("../src/referrals");
 const {g,owner}=guild(),ana=user("Ana");join(g,owner,ana);
 const other=guild(),bob=other.owner;
 const deposit=(id,c)=>store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at) VALUES(?,?,'approved',datetime('now','-30 days'))",id,c);
 const avail=id=>referrals.balance(id).available;
 // tela: escolha com os 2 módulos e o formulário de aluguel com o saldo
 const page=guildPage(g,session(bob),{tab:"membros"});
 assert.match(page,/data-bh-open="pick-/);assert.match(page,/PEDIR EMPRESTADO/);assert.match(page,/ALUGAR MEMBRO/);
 assert.match(page,/name="kind" value="rent"/);assert.match(page,/name="price"/);
 assert.throws(()=>loans.request(bob,g.id,ana,{kind:"rent",price:"50",duration:2,unit:"d",message:"camp sábado"}),/cadastre seu CPF e sua senha/);
 comSenha(bob);comSenha(ana);
 assert.throws(()=>loans.request(bob,g.id,ana,{kind:"rent",price:"50",duration:2,unit:"d",message:"camp sábado",senha:SENHA}),/Saldo insuficiente/);
 deposit(bob,10000);
 assert.equal(avail(bob),10000);
 assert.throws(()=>loans.request(bob,g.id,ana,{kind:"rent",price:"2",duration:2,unit:"d",message:"camp sábado",senha:SENHA}),/mínimo/);
 const {id}=loans.request(bob,g.id,ana,{kind:"rent",price:"50",duration:2,unit:"d",message:"camp sábado",senha:SENHA});
 assert.equal(avail(bob),5000,"valor fica reservado");
 assert.match(guildPage(g,session(bob),{tab:"membros"}),/Seus pedidos para esta guilda/);
 const n=guildPage(g,session(ana),{tab:"notificacoes"});
 assert.match(n,/ALUGUEL/);assert.match(n,/R\$\s?50,00/);assert.match(n,/alugado/);
 // recusa: volta inteiro
 loans.decide(g.id,owner,id,false);
 assert.equal(avail(bob),10000);assert.equal(avail(ana),0);
 // cancelar: volta inteiro
 const c=loans.request(bob,g.id,ana,{kind:"rent",price:"30",duration:5,unit:"h",message:"treino",senha:SENHA});
 assert.equal(avail(bob),7000);
 assert.throws(()=>loans.cancel(ana,c.id),/não está mais esperando/);
 loans.cancel(bob,c.id);assert.equal(avail(bob),10000);
 // aceito: sai 50, jogador 45, líder 5 (na carência para sacar)
 const a=loans.request(bob,g.id,ana,{kind:"rent",price:"50,00",duration:2,unit:"d",message:"campeonato",senha:SENHA});
 loans.decide(g.id,owner,a.id,true);
 assert.equal(avail(bob),5000);assert.equal(avail(ana),4400);assert.equal(avail(owner),500);
 assert.equal(Number(store.row("SELECT amount_cents v FROM guild_rent_payments WHERE loan_id=? AND role='platform'",a.id).v),100,"2% da BLACK HOLE");
 assert.equal(referrals.balance(ana).withdrawable,0,"recebido fica na carência");
 assert.throws(()=>loans.decide(g.id,owner,a.id,true),/já foi respondido/);
 // dinheiro recebido na carência não paga outro aluguel
 const third=guild();join(third.g,third.owner,user());
 const cara=community.guildMembers(third.g.id).find(m=>m.discord_id!==third.owner).discord_id;
 community.createGuild(ana,"Ana Squad","AN"+counter,"Equipe","fortnite");
 assert.throws(()=>loans.request(ana,third.g.id,cara,{kind:"rent",price:"10",duration:1,unit:"d",message:"teste",senha:SENHA}),/Saldo insuficiente/);
 // estorno do depósito de quem alugou desfaz o pagamento
 const back=loans.reverseForChargeback({id:1,discord_id:bob,approved_at:null},()=>false);
 assert.deepEqual(back,[a.id]);
 assert.equal(avail(ana),0);assert.equal(avail(owner),0);assert.equal(avail(bob),10000);
 // pedido sem resposta vence em 7 dias e o valor volta
 const e=loans.request(bob,g.id,ana,{kind:"rent",price:"20",duration:1,unit:"d",message:"vai vencer",senha:SENHA});
 store.run("UPDATE guild_loan_requests SET created_at=? WHERE id=?",Date.now()-8*86400000,e.id);
 assert.equal(avail(bob),10000);
 assert.throws(()=>loans.decide(g.id,owner,e.id,true),/venceu/);
});

test("aluguel recebido na carência não pode ser doado adiante",()=>{
 const {g,owner}=guild(),ana=user("Ana2");join(g,owner,ana);
 const bob=guild().owner;comSenha(bob);comSenha(ana);
 store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at) VALUES(?,?,'approved',datetime('now','-30 days'))",bob,10000);
 const r=loans.request(bob,g.id,ana,{kind:"rent",price:"50",duration:1,unit:"d",message:"campeonato",senha:SENHA});
 loans.decide(g.id,owner,r.id,true);
 assert.throws(()=>require("../src/doacoes").give(ana,bob,1000,{senha:SENHA}),/Saldo insuficiente/);
});

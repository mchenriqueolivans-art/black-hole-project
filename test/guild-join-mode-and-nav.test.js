"use strict";
// 2026-11-23: modo de entrada da guilda (convite / pedir / pública) e cabeçalho com
// aba atual destacada e "Sair" escondido no menu do perfil.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-join-mode-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.chdir(temporary); // dotenv nunca lê o ambiente real do app.
const community=require("../src/community");
const store=require("../src/store");
const requestContext=require("../src/request-context");
const c=require("../web/components/index");
const {guildPage}=require("../web/components/guilds");
let counter=0;
function user(name){const id=String(730000000000000000n+BigInt(++counter));community.syncDiscordProfile({id,username:"jogador"+counter,global_name:name||"Jogador "+counter});return id;}
function fixture(game="valorant"){const owner=user("Líder "+(counter+1));const created=community.createGuild(owner,"Guilda "+counter,"M"+counter,"Equipe",game);return {...created,owner};}
const session=id=>({userId:id,csrf:"c".repeat(64)});
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

test("guilda nova continua em 'pedir para entrar' (nada muda para as guildas existentes)",()=>{
  const {guild}=fixture();
  assert.equal(community.joinMode(community.guild(guild.id)),"request");
  assert.match(guildPage(community.guild(guild.id),session(user()),{tab:"recrutamento"}),/Enviar candidatura/);
});

test("só o líder muda o modo, e só para um dos três valores",()=>{
  const {guild,owner}=fixture(),other=user();
  assert.throws(()=>community.setJoinMode(guild.id,other,"open"));
  assert.throws(()=>community.setJoinMode(guild.id,owner,"aberta"),/Modo de entrada inválido/);
  for(const mode of ["invite","open","request"]){
    community.setJoinMode(guild.id,owner,mode);
    assert.equal(community.guild(guild.id).join_mode,mode);
  }
  const config=guildPage(community.guild(guild.id),session(owner));
  assert.match(config,/data-guild-panel="entry"/);
  assert.match(config,/action="\/guildas\/entrada"/);
  assert.match(config,/value="request" checked/);
  for(const v of ["invite","request","open"])assert.match(config,new RegExp(`name="join_mode" value="${v}"`));
});

test("somente convite: sem botão de pedido, pedido recusado no servidor, convite continua valendo",()=>{
  const {guild,owner,invite}=fixture(),ana=user();
  community.setJoinMode(guild.id,owner,"invite");
  const page=guildPage(community.guild(guild.id),session(ana),{tab:"recrutamento"});
  assert.match(page,/Entrada somente com convite/);
  assert.doesNotMatch(page,/id="guild-request"/);
  assert.doesNotMatch(page,/action="\/guildas\/entrar-aberta"/);
  assert.throws(()=>community.requestJoin(ana,guild.id,{nickname:"Ana"}),/somente por convite/);
  assert.throws(()=>community.joinOpen(ana,guild.id),/não é pública/);
  community.joinGuild(ana,invite);
  assert.equal(community.member(guild.id,ana).role,"member");
});

test("pública: entra na hora, respeita uma guilda por jogo e o limite de vagas",()=>{
  const {guild,owner}=fixture(),bia=user();
  community.setJoinMode(guild.id,owner,"open");
  const page=guildPage(community.guild(guild.id),session(bia),{tab:"recrutamento"});
  assert.match(page,/action="\/guildas\/entrar-aberta"/);
  assert.match(page,/Entrar na guilda/);
  assert.match(page,/bh-gu-mode-badge--open">Pública/);
  assert.match(guildPage(community.guild(guild.id),null,{tab:"recrutamento"}),/href="\/entrar\?next=%2Fguilda%2F\d+%3Faba%3Drecrutamento">Entrar na guilda</);
  assert.throws(()=>community.requestJoin(bia,guild.id,{nickname:"Bia"}),/pública/);
  const r=community.joinOpen(bia,guild.id);
  assert.equal(r.already,false);
  assert.equal(community.member(guild.id,bia).role,"member");
  assert.equal(community.joinOpen(bia,guild.id).already,true,"clicar de novo não duplica");
  // Já participa de uma guilda de VALORANT: não entra em outra do mesmo jogo (1 sua + 1 que participa).
  const second=fixture();community.setJoinMode(second.guild.id,second.owner,"open");
  assert.throws(()=>community.joinOpen(bia,second.guild.id),/já participa de uma guilda deste jogo/);
  // Quem lidera a própria guilda ainda pode participar de outra do mesmo jogo.
  assert.equal(community.joinOpen(owner,second.guild.id).already,false);
});

test("pedido pendente é encerrado se a pessoa entra quando a guilda vira pública",()=>{
  const {guild,owner}=fixture(),caio=user();
  community.requestJoin(caio,guild.id,{nickname:"Caio"});
  assert.ok(community.myJoinRequest(guild.id,caio));
  community.setJoinMode(guild.id,owner,"open");
  community.joinOpen(caio,guild.id);
  assert.equal(community.myJoinRequest(guild.id,caio),null);
});

test("cabeçalho: aba atual destacada e 'Sair' só dentro do menu do perfil",()=>{
  const id=user("Dani");
  const s={...session(id),avatar:""};
  const at=(path,sess)=>requestContext.run({session:sess,path},()=>c.header());
  const jogos=at("/jogo/valorant",s);
  assert.match(jogos,/<a href="\/campeonatos" aria-current="page">Jogos<\/a>/,"página de um jogo acende Jogos");
  assert.doesNotMatch(jogos,/<a href="\/ranking" aria-current/);
  assert.match(at("/guilda/3",s),/<a href="\/campeonatos" aria-current="page">Jogos<\/a>/,"guilda fica dentro de Jogos");
  assert.match(at("/ranking",s),/<a href="\/ranking" aria-current="page">Ranking<\/a>/);
  assert.match(at("/minha-conta",s),/<summary aria-current="page">/);
  // Sair não fica solto na barra: está no fim do menu do perfil, depois do separador.
  const bar=jogos.slice(jogos.indexOf('aria-label="Principal"'),jogos.indexOf('class="bh-menu"'));
  const menu=bar.slice(bar.indexOf('class="bh-account-menu"'));
  assert.match(menu,/role="separator"><\/div><form method="post" action="\/sair"/);
  assert.equal((bar.match(/action="\/sair"/g)||[]).length,1);
  assert.match(bar,/>Sair da conta</);
  // Visitante: sem menu de perfil, com o botão Entrar.
  const visitor=at("/",null);
  assert.doesNotMatch(visitor,/action="\/sair"/);
  assert.match(visitor,/<a href="\/entrar" class="bh-nav-cta">Entrar<\/a>/);
  assert.match(visitor,/<a href="\/" aria-current="page">Início<\/a>/);
});

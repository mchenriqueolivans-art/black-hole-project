"use strict";
// Menu do perfil enxuto, olhinho "Ver como público" e a página Minhas guildas (dono, 2026-11-24).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-menu-")),"t.sqlite");
const store=require("../src/store");
const community=require("../src/community");
const requestContext=require("../src/request-context");
const c=require("../web/components/index");
const {myGuildsPage}=require("../web/components/guilds");
const {myAccount:onlyAccount,settingsPage}=require("../web/components/account");const myAccount=(s,o)=>onlyAccount(s,o)+settingsPage(s,o);

let n=0;
function user(name="Jogador"){
  const id=String(910000000000000000n+BigInt(++n));
  community.syncDiscordProfile({id,username:"u"+n,global_name:name+" "+n});
  return id;
}
const session=id=>({userId:id,csrf:"x".repeat(32),avatar:"",isAdmin:false});
const at=(p,s,fn)=>requestContext.run({session:s,path:p},fn);

test("menu do perfil: só Meu perfil e Minhas guildas, sem perfil público nem uma linha por guilda",()=>{
  const id=user("Lia");
  const solo=at("/",session(id),()=>c.header());
  assert.doesNotMatch(solo,/Meu perfil público/);
  assert.match(solo,/Minhas guildas/,"sem guilda o atalho aparece: é lá que se cria ou entra com convite");
  community.createGuild(id,"Void Squad","VOID","","valorant");
  const menu=at("/",session(id),()=>c.header());
  assert.match(menu,/<a href="\/minhas-guildas"[^>]*>Minhas guildas<\/a>/);
  assert.doesNotMatch(menu,/href="\/guilda\/\d+"/,"as guildas não são listadas uma a uma no menu");
  assert.match(at("/minhas-guildas",session(id),()=>c.header()),/<summary aria-current="page">/);
});

test("Minhas guildas: uma carta de jogo por guilda, que abre a guilda daquele jogo",()=>{
  const id=user("Rui");
  community.createGuild(id,"Nébula Squad","NEB","","valorant");
  const g=community.guildsFor(id)[0];
  const html=at("/minhas-guildas",session(id),()=>myGuildsPage(session(id)));
  assert.match(html,new RegExp(`class="bh-gc bh-gc--sm" href="/guilda/${Number(g.id)}" data-game="valorant"`),"a carta do jogo abre a guilda");
  assert.match(html,new RegExp(`class="bh-myg-open" href="/guilda/${Number(g.id)}"`),"e o botão também");
  assert.match(html,/<h2>Nébula Squad<\/h2>/);
  assert.match(html,/<span class="bh-myg-role bh-myg-role--lead">Líder<\/span>/);
  assert.match(html,/data-bh-open="guild-create"/,"botão Criar guilda");
  assert.match(html,/data-bh-open="guild-join"/,"botão Entrar com convite");
  assert.match(html,/Abrir guilda/);
  assert.match(html,/bh-myg--p/,"pôsteres (dono, 2026-12-08)");
  assert.match(html,/bh-myg-solo/,"com 1 guilda só aparece o painel ao lado do pôster");
  assert.match(html,/Nova guilda/,"e a faixa de nova guilda");
  const none=user("Ana");
  assert.match(at("/minhas-guildas",session(none),()=>myGuildsPage(session(none))),/Você ainda não está em nenhuma guilda/);
});

test("Meu perfil tem o olhinho Ver como público apontando para o perfil público",()=>{
  const id=user("Téo");
  const html=at("/minha-conta",session(id),()=>myAccount(session(id)));
  assert.match(html,new RegExp(`href="/perfil/${id}" title="Ver como público"`));
  assert.match(html,/Ver como público/);
});

test("perfil público: o dono vê Editar perfil; visitante não",()=>{
  const {playerProfile}=require("../web/components/profile");
  const id=user("Iva"),other=user("Bea");
  assert.match(at("/perfil/"+id,session(id),()=>playerProfile(id)),/href="\/minha-conta" title="Editar perfil"/);
  assert.doesNotMatch(at("/perfil/"+id,session(other),()=>playerProfile(id)),/title="Editar perfil"/);
  assert.doesNotMatch(at("/perfil/"+id,null,()=>playerProfile(id)),/title="Editar perfil"/);
});

test("Minhas guildas sem o link Ver todas as guildas",()=>{
  const id=user("Gil");
  community.createGuild(id,"Órbita","ORB","","valorant");
  assert.doesNotMatch(at("/minhas-guildas",session(id),()=>myGuildsPage(session(id))),/Ver todas as guildas/);
});

test("ranking: sem pódio e sem a sinopse do jogo na placa",()=>{
  const {rankingPage}=require("../web/components/ranking");
  const html=rankingPage("valorant","jogadores");
  assert.doesNotMatch(html,/bh-rk-podium/);
  assert.doesNotMatch(html,/bh-gc-intro/,"sem a frase do jogo");
  // Placa do jogo (dono, 1 Jan 2027): só o nome e a posição na fila, com a lista de jogos junto dela.
  const placa=html.match(/<div class="bh-rk-faixa"[\s\S]*?<\/div>/)[0];
  assert.match(placa,/<b>VALORANT<\/b><small>\d+ de \d+<\/small>/);
  assert.match(placa,/<select aria-label="Escolher o jogo"/,"a lista de jogos fica na placa");
});

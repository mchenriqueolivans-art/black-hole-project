"use strict";
// Menu do perfil (dono, 2026-12-01): quem está em ADMIN_DISCORD_IDS vê "Campeonatos" e "Painel"
// sempre, mesmo quando a sessão de painel caiu (ela cai a cada reinício). Os demais não veem.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-admin-menu-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.ADMIN_DISCORD_IDS="100000000000000001,100000000000000002";
const requestContext=require("../src/request-context");
const c=require("../web/components/index");
test.after(()=>{try{require("../src/store").db.close();}catch{}fs.rmSync(temporary,{recursive:true,force:true});});

const csrf="a".repeat(64);
const at=(sess,p="/")=>requestContext.run({session:sess,path:p},()=>c.header());
const menu=html=>(/<div class="bh-account-menu">([\s\S]*?)<\/details>/.exec(html)||[])[1]||"";

test("admin da lista vê Campeonatos e Painel no menu mesmo sem sessão de painel",()=>{
  const html=at({userId:"100000000000000002",csrf,isAdmin:false,adminExpired:false});
  const m=menu(html);
  assert.match(m,/href="\/admin\/campeonatos"[^>]*>Campeonatos</);
  assert.match(m,/href="\/admin"[^>]*>Painel de controle</);
  assert.match(m,/bh-account-head">Administração</);
  const topo=html.slice(html.indexOf('aria-label="Principal"'),html.indexOf('<details class="bh-account">'));
  assert.doesNotMatch(topo,/>Painel/,"Painel não fica mais solto no topo");
});

test("conta comum não vê área de organização",()=>{
  const html=at({userId:"200000000000000009",csrf,isAdmin:false,adminExpired:false});
  assert.doesNotMatch(html,/\/admin\/campeonatos/);
  assert.doesNotMatch(html,/>Painel/);
  assert.doesNotMatch(html,/Administração/);
});

test("sessão de painel ativa continua mostrando os links",()=>{
  const html=at({userId:"200000000000000009",csrf,isAdmin:true},"/admin/campeonatos");
  assert.match(menu(html),/href="\/admin\/campeonatos"[^>]*aria-current="page">Campeonatos</);
});

test("visitante não vê nada de organização",()=>{
  assert.doesNotMatch(at(null),/\/admin/);
});

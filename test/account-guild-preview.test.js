"use strict";
// Fase 7 (continuação): formulário de perfil por jogo (endpoint real) e as
// telas de conta, guildas e torneio no visual novo (preview, só organização).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-ag-"));
process.env.DB_PATH=path.join(temp,"ag.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const profiles=require("../src/profiles");
const {createHttp}=require("../src/http");

const ana="2222222222222222222",org="5555555555555555555";
let server,base,sAna,sOrg,guildId,tourId;
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function form(url,who,fields){
  return fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:who.cookie,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({...fields,csrf:who.csrf})});
}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sAna=signIn(ana,"Ana",false);sOrg=signIn(org,"Org",true);
  guildId=community.createGuild(org,"Nebulosa","NBL","Equipe","valorant").guild.id;
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"VOID CUP",gameId:"valorant",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  tourId=t.id;store.updateStatus(t.id,"open",org);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("formulário cria, atualiza e remove o perfil de jogo (endpoint real, com CSRF)",async()=>{
  const created=await form("/perfil/jogo",sAna,{game:"valorant",nickname:"AnaVLR",ingame_id:"Ana#BR1",platform:"pc",region:"BR"});
  assert.equal(created.status,302);
  assert.equal(created.headers.get("location"),"/minha-conta");
  assert.deepEqual([profiles.profile(ana,"valorant").nickname,profiles.profile(ana,"valorant").region],["AnaVLR","BR"]);
  await form("/perfil/jogo",sAna,{game:"valorant",nickname:"AnaNova",platform:"pc"});
  assert.equal(profiles.profile(ana,"valorant").nickname,"AnaNova");
  assert.equal(profiles.profilesFor(ana).length,1,"atualizar não duplica");
  // Sem CSRF é recusado e nada muda.
  const noCsrf=await fetch(base+"/perfil/jogo",{method:"POST",redirect:"manual",headers:{Cookie:sAna.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:"game=valorant&nickname=Hacker"});
  assert.equal(noCsrf.status,403);
  assert.equal(profiles.profile(ana,"valorant").nickname,"AnaNova");
  // Dado inválido volta erro 400 (mensagem de validação), sem gravar.
  assert.equal((await form("/perfil/jogo",sAna,{game:"valorant",nickname:"A"})).status,400);
  assert.equal((await form("/perfil/jogo",sAna,{game:"legacy",nickname:"Ana"})).status,400);
  // Remover.
  assert.equal((await form("/perfil/jogo/remover",sAna,{game:"valorant"})).status,302);
  assert.equal(profiles.profile(ana,"valorant"),null);
});

test("as telas novas de conta/guildas/torneio são só da organização",async()=>{
  for(const url of ["/admin/preview/conta","/admin/preview/guildas","/admin/preview/guilda/"+guildId,"/admin/preview/torneio/"+tourId]){
    assert.equal((await get(url)).status,302,url);
    assert.equal((await get(url,sAna)).status,403,url+" barra membro");
    assert.equal((await get(url,sOrg)).status,200,url+" abre para org");
  }
});

test("minha conta tem o formulário de perfil por jogo e posta no endpoint certo",async()=>{
  const html=await (await get("/admin/preview/conta",sOrg)).text();
  assert.match(html,/Perfis por jogo/);
  assert.match(html,/action="\/perfil\/jogo"/);
  assert.match(html,/name="nickname"/);
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
});

test("guildas e guilda mostram os dados e os formulários do líder",async()=>{
  const dir=await (await get("/admin/preview/guildas",sOrg)).text();
  assert.match(dir,/Criar ou entrar/);
  assert.match(dir,/action="\/guildas\/criar"/);
  assert.match(dir,/data-guild-invite-demo/);
  assert.doesNotMatch(dir,/action="\/guildas\/entrar"/,
    "a etapa aprovada é apenas visual e não envia um ID fictício ao backend antigo");
  assert.doesNotMatch(dir,/Guildas do VOID/);
  assert.doesNotMatch(dir,/Minhas guildas/);
  assert.doesNotMatch(dir,/Explorar guildas/);
  assert.doesNotMatch(dir,/Nebulosa/,
    "o diretório não antecipa guildas: essa listagem será movida para outra área");
  const page=await (await get("/admin/preview/guilda/"+guildId,sOrg)).text();
  assert.match(page,/Nebulosa/);
  assert.match(page,/Gerenciar guilda/,"org é dona: vê os controles");
  assert.match(page,/action="\/guildas\/excluir"/);
  assert.equal((await get("/admin/preview/guilda/99999",sOrg)).status,404);
});

test("página de torneio mostra vagas, premiação e classificação; rascunho não abre",async()=>{
  const html=await (await get("/admin/preview/torneio/"+tourId,sOrg)).text();
  assert.match(html,/VOID CUP/);
  assert.match(html,/Classificação/);
  assert.match(html,/vagas/);
  assert.match(html,/Inscrever equipe grátis/,"gratuito e aberto: mostra inscrição");
  const draft=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Rascunho X",gameId:"valorant",
    startsAt:"2027-03-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  assert.match(await (await get("/admin/preview/torneio/"+draft.id,sOrg)).text(),/Campeonato indisponível/);
});

test("todas as telas novas respeitam a CSP (sem inline)",async()=>{
  for(const url of ["/admin/preview/conta","/admin/preview/guildas","/admin/preview/guilda/"+guildId,"/admin/preview/torneio/"+tourId]){
    const res=await get(url,sOrg);const html=await res.text();
    assert.doesNotMatch(html,/ style="/,url);
    assert.doesNotMatch(html,/ on[a-z]+="/,url);
  }
});

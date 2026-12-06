"use strict";
// Painel em endereço secreto (dono, 2026-12-03): com PAINEL_PATH, /admin some para todos e o painel
// abre só pelo endereço secreto; links e redirecionamentos da organização saem trocados.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-painel-"));
process.env.DB_PATH=path.join(temp,"p.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.PAINEL_PATH="painel-teste-abcdefghijklmnopq";
process.env.COFRE_PATH="cofre-teste-abcdefghijklmnop123";

const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");

const P="/painel-teste-abcdefghijklmnopq";
const DONO="1005627760485597236",ana="2222222222222222222";
let server,base,sDono,sAna;
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sDono=signIn(DONO,"Dono",true);sAna=signIn(ana,"Ana",false);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("/admin direto não existe mais, nem para o dono",async()=>{
  for(const url of ["/admin","/admin/loja","/admin/afiliados","/admin/login"]){
    assert.equal((await get(url,sDono)).status,404,url+" para o dono");
    assert.equal((await get(url,sAna)).status,404,url+" para membro");
  }
  const visitante=await get("/admin");
  assert.equal(visitante.status,302);
  assert.match(visitante.headers.get("location"),/^\/entrar/,"visitante: igual a endereço inventado");
});

test("o painel abre pelo endereço secreto e todos os links saem trocados",async()=>{
  const r=await get(P,sDono);
  assert.equal(r.status,200);
  const html=await r.text();
  assert.match(html,new RegExp('href="'+P+'/loja"'));
  assert.doesNotMatch(html,/(?:href|action)="\/admin(?:[/"?#])/,"nenhum link para /admin");
  assert.match(html,/href="\/cofre-teste-abcdefghijklmnop123"/,"item Cofre no menu do dono");
  assert.equal((await get(P+"/loja",sDono)).status,200);
  // Fora do painel, o "Painel" do menu do topo também aponta para o endereço secreto.
  const perfil=await (await get("/minha-conta",sDono)).text();
  assert.doesNotMatch(perfil,/href="\/admin"/);
});

test("membro e visitante no endereço secreto: nada de painel",async()=>{
  assert.equal((await get(P,sAna)).status,404,"membro vê página inexistente");
  const v=await get(P);
  assert.equal(v.status,302);
  assert.match(v.headers.get("location"),new RegExp("^"+P+"/login\\?next="),"visitante vai ao login do painel pelo endereço secreto");
  assert.doesNotMatch(await (await get("/minha-conta",sAna)).text(),new RegExp(P),"o endereço nunca vai para conta comum");
});

test("botão do Hidra pelo endereço secreto volta para a mesma página do jogador (não para o início)",async()=>{
  const voltar=P+"/hidra/jogador/"+ana+"?aba=arquivos";
  const r=await fetch(base+P+"/hidra/teclas",{method:"POST",redirect:"manual",
    headers:{Cookie:sDono.cookie,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({csrf:sDono.csrf,voltar,teclas:""}).toString()});
  assert.equal(r.status,302);
  assert.equal(r.headers.get("location"),voltar);
});

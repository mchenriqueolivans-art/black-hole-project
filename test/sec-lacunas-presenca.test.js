"use strict";
// Auditoria (2026-12-06, lacunas A4): a busca de jogadores (/api/social/buscar) dizia se QUALQUER
// pessoa estava online. Agora a presença só aparece para amigo aceito ou colega da mesma guilda;
// para os outros vai online:null (o chat já esconde a bolinha). A busca tem limite por conta.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-presenca-"));
process.env.DB_PATH=path.join(temp,"presenca.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const social=require("../src/social");
const {createHttp}=require("../src/http");
const realFetch=global.fetch;
const eu="8600000000000000001",amigo="8600000000000000002",colega="8600000000000000003",
  estranho="8600000000000000004",pedido="8600000000000000005",bloqueado="8600000000000000006";
let identity=eu;
global.fetch=(url,options)=>{
  const u=String(url);
  if(u==="https://discord.com/api/v10/oauth2/token")
    return Promise.resolve(new Response(JSON.stringify({access_token:"fake-shortlived-oauth-token"}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me")
    return Promise.resolve(new Response(JSON.stringify({id:identity,username:"pres_"+identity.slice(-3),
      global_name:"Presenca "+identity.slice(-3),avatar:null,bot:false}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me/guilds")
    return Promise.resolve(new Response(JSON.stringify([{id:process.env.DISCORD_GUILD_ID,owner:false,permissions:"0"}]),{status:200}));
  return realFetch(url,options);
};
let server,base;
test.before(async()=>{
  for(const id of [eu,amigo,colega,estranho,pedido,bloqueado])
    community.syncDiscordProfile({id,username:"pres_"+id.slice(-3),global_name:"Presenca "+id.slice(-3)});
  social.requestFriend(eu,null,amigo);social.answerFriend(amigo,null,eu,true);
  const g=community.createGuild(eu,"Guilda Presenca","GPR","","valorant","");
  community.joinByInvite(colega,g.invite);
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(async()=>{
  global.fetch=realFetch;
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  store.db.close();
  fs.rmSync(temp,{recursive:true,force:true});
});
async function login(discordId){
  identity=discordId;
  const html=await (await realFetch(base+"/entrar",{redirect:"manual"})).text();
  const href=/<a\b(?=[^>]*\bdata-login-discord\b)[^>]*\bhref="([^"]+)"/.exec(html)[1];
  const before=await realFetch(new URL(href.replace(/&amp;/g,"&"),base),{redirect:"manual"});
  const state=new URL(before.headers.get("location")).searchParams.get("state");
  const result=await realFetch(base+"/admin/callback?code=ok&state="+state,{redirect:"manual",headers:{Cookie:"winnerscup_oauth="+state}});
  const token=/winnerscup_session=([a-f0-9]{64})/.exec(result.headers.getSetCookie().join("; "))[1];
  return {cookie:"winnerscup_session="+token,session:community.getSession(token)};
}
const online=()=>{for(const id of [amigo,colega,estranho,pedido,bloqueado])social.touch(id);};
const achar=(me,id)=>social.searchPlayers(me,null,id).find(p=>p.id===id);

test("busca: online só para amigo aceito e colega de guilda; os outros recebem null",()=>{
  online();
  assert.equal(achar(eu,amigo).online,true,"amigo aceito vê");
  assert.equal(achar(eu,colega).online,true,"colega da mesma guilda vê");
  assert.equal(achar(eu,estranho).online,null,"estranho não vê");
  // Pedido de amizade pendente ainda não é amizade.
  const sent=social.requestFriend(eu,null,pedido);
  assert.equal(sent.status,"sent");
  assert.equal(sent.friend.online,null);
  assert.equal(achar(eu,pedido).online,null);
  assert.equal(social.friends(eu).sent.find(p=>p.id===pedido).online,null);
  assert.equal(social.friends(pedido).received.find(p=>p.id===eu).online,null);
  assert.equal(social.friends(eu).friends.find(p=>p.id===amigo).online,true,"lista de amigos continua mostrando");
  // Lista de bloqueados não diz se a pessoa está online.
  social.block(eu,bloqueado);
  assert.equal(social.blockedList(eu).find(p=>p.id===bloqueado).online,null);
});

test("GET /api/social/buscar: estranho sai com online:null e há limite por conta (429)",async()=>{
  online();
  const me=await login(eu);
  const get=url=>realFetch(base+url,{headers:{Cookie:me.cookie,Accept:"application/json"}});
  const first=await get("/api/social/buscar?q="+estranho);
  assert.equal(first.status,200);
  const body=await first.json();
  assert.equal(body.players.find(p=>p.id===estranho).online,null);
  let last;
  for(let i=0;i<40;i++){
    last=await get("/api/social/buscar?q=pres_"+i);
    if(last.status===429)break;
    assert.equal(last.status,200,"busca "+i);
    await last.arrayBuffer();
  }
  assert.equal(last.status,429,"passou do limite");
  assert.ok(Number(last.headers.get("retry-after"))>=1,"Retry-After presente");
  assert.equal((await last.json()).error,"rate_limited");
  // A rota da busca por jogo divide o mesmo limite.
  const byGame=await get("/api/social/valorant/buscar?q="+estranho);
  assert.equal(byGame.status,429);
  // Outra conta tem o próprio limite.
  const other=await login(amigo);
  const ok=await realFetch(base+"/api/social/buscar?q="+estranho,{headers:{Cookie:other.cookie,Accept:"application/json"}});
  assert.equal(ok.status,200);
});

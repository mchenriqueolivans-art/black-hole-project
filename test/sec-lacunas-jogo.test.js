"use strict";
// Auditoria (2026-12-06, lacunas A3): o registro de jogos era um objeto comum, então "constructor",
// "__proto__" e outros nomes do protótipo "existiam": findGame("constructor") devolvia a função
// Object, requireGame devolvia undefined e a guilda caía no jogo "legacy". /jogo/constructor dava 500.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-jogo-"));
process.env.DB_PATH=path.join(temp,"jogo.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const games=require("../src/games");
const {createHttp}=require("../src/http");
const realFetch=global.fetch;
const lider="8500000000000000001";
let identity=lider;
global.fetch=(url,options)=>{
  const u=String(url);
  if(u==="https://discord.com/api/v10/oauth2/token")
    return Promise.resolve(new Response(JSON.stringify({access_token:"fake-shortlived-oauth-token"}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me")
    return Promise.resolve(new Response(JSON.stringify({id:identity,username:"jogo_"+identity.slice(-3),
      global_name:"Jogo "+identity.slice(-3),avatar:null,bot:false}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me/guilds")
    return Promise.resolve(new Response(JSON.stringify([{id:process.env.DISCORD_GUILD_ID,owner:false,permissions:"0"}]),{status:200}));
  return realFetch(url,options);
};
let server,base;
test.before(async()=>{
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
const PROTO=["constructor","__proto__","toString","hasOwnProperty","valueOf","isPrototypeOf","__defineGetter__"];

test("nomes do protótipo não são jogo",()=>{
  for(const name of PROTO){
    assert.equal(games.findGame(name),null,name);
    assert.equal(games.findGame(name,{includeLegacy:true}),null,name+" (com legacy)");
    assert.throws(()=>games.requireGame(name),/Selecione um jogo válido/,name);
    assert.throws(()=>games.requireGame(name,{allowLegacy:true}),/Selecione um jogo válido/,name);
  }
  assert.equal(games.findGame("valorant").id,"valorant");
  assert.equal(games.findGame("legacy"),null);
  assert.equal(games.findGame("legacy",{includeLegacy:true}).id,"legacy");
});

test("criar guilda com jogo inválido ou vazio é recusado (não cai em legacy)",async()=>{
  const me=await login(lider);
  for(const game of [undefined,null,"","constructor","__proto__"])
    assert.throws(()=>community.createGuild(lider,"Guilda Fantasma","GFX","",game,""),/Selecione um jogo válido/,String(game));
  const legacy=()=>store.row("SELECT COUNT(*) n FROM esports_guilds WHERE game_id='legacy'").n;
  assert.equal(legacy(),0);
  // Pelo formulário do site (rota /guildas/criar).
  for(const game of ["constructor","__proto__","toString"]){
    const body=new URLSearchParams({csrf:me.session.csrf,name:"Guilda Fantasma",tag:"GFX",description:"",game_id:game});
    const r=await realFetch(base+"/guildas/criar",{method:"POST",redirect:"manual",
      headers:{"Content-Type":"application/x-www-form-urlencoded",Cookie:me.cookie},body});
    assert.equal(r.status,400,game);
    await r.arrayBuffer();
  }
  assert.equal(legacy(),0,"nenhuma guilda criada no jogo legacy");
  assert.equal(store.row("SELECT COUNT(*) n FROM esports_guilds").n,0);
  // Jogo de verdade continua criando normalmente.
  assert.equal(community.createGuild(lider,"Guilda Real","GRL","","valorant","").guild.game_id,"valorant");
});

test("/jogo/constructor e /jogo/__proto__ dão 404 (não 500)",async()=>{
  const me=await login(lider);
  for(const name of ["constructor","__proto__","tostring","hasownproperty","valueof"]){
    const r=await realFetch(base+"/jogo/"+name,{redirect:"manual",headers:{Cookie:me.cookie}});
    assert.equal(r.status,404,name);
    await r.arrayBuffer();
    const g=await realFetch(base+"/jogo/"+name+"/guildas",{redirect:"manual",headers:{Cookie:me.cookie}});
    assert.equal(g.status,404,name+"/guildas");
    await g.arrayBuffer();
  }
  // Visitante também não derruba a página.
  const visitor=await realFetch(base+"/jogo/constructor",{redirect:"manual"});
  assert.equal(visitor.status,404);
  assert.equal((await realFetch(base+"/jogo/valorant",{redirect:"manual"})).status,200);
});

test("plano de guilda: 'constructor', '__proto__' e 'toString' não são plano",()=>{
  const gt=require("../src/guild-teams");
  const dono="8500000000000000099";
  community.syncDiscordProfile({id:dono,username:"plano99",global_name:"Plano 99"});
  const g=community.createGuild(dono,"Guilda Plano","GPLN","","free-fire").guild;
  for(const p of ["constructor","__proto__","toString","hasOwnProperty","valueOf"])
    assert.throws(()=>gt.subscribe(g.id,dono,p),/Plano inválido/,p);
  assert.equal(gt.tierName("constructor"),"");
  assert.equal(gt.tierName("pro"),"Pro");
  assert.equal(gt.plan(g.id).id,"livre");
});

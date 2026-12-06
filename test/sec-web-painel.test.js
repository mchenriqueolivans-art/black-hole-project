"use strict";
// Auditoria (2026-12-06): o endereço secreto do painel (PAINEL_PATH) não vaza para conta comum
// pelo retorno do login (next=/admin?x) nem pela página de erro de /admin/callback.
// E o redirecionador /@nick/ir/LINK nunca é destino depois do login.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-painel-"));
process.env.DB_PATH=path.join(temp,"painel.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.RATE_LIMIT_LOGIN_PER_MINUTE="1000";
const SLUG="painelSecretoDeTesteAbc123XYZ";
process.env.PAINEL_PATH=SLUG;

const community=require("../src/community");
const store=require("../src/store");
const hub=require("../src/player-hub");
const {safeReturnPath}=require("../src/validate");
const {createHttp}=require("../src/http");

const playerId="8300000000000000001",ownerId="8300000000000000002";
let identity=playerId,owner=false,mfa=false;
const realFetch=global.fetch;
global.fetch=(url,options)=>{
  const u=String(url);
  if(u==="https://discord.com/api/v10/oauth2/token")
    return Promise.resolve(new Response(JSON.stringify({access_token:"fake-shortlived-oauth-token"}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me")
    return Promise.resolve(new Response(JSON.stringify({id:identity,username:"user_"+identity.slice(-3),global_name:"Pessoa",avatar:null,mfa_enabled:mfa}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me/guilds")
    return Promise.resolve(new Response(JSON.stringify([{id:process.env.DISCORD_GUILD_ID,owner,permissions:"0"}]),{status:200}));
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
  delete process.env.PAINEL_PATH;
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  store.db.close();
  fs.rmSync(temp,{recursive:true,force:true});
});
const get=(url,cookie)=>realFetch(base+url,{redirect:"manual",headers:cookie?{Cookie:cookie}:{}});
async function signIn(start,{who=playerId,isOwner=false,twoFactor=false}={}){
  identity=who;owner=isOwner;mfa=twoFactor;
  const r=await get(start);
  assert.equal(r.status,302,start);
  const state=new URL(r.headers.get("location")).searchParams.get("state");
  const done=await get("/admin/callback?code=ok&state="+state,"winnerscup_oauth="+state);
  return {status:done.status,location:done.headers.get("location"),body:await done.text()};
}

test("conta comum com next=/admin?x volta para o perfil, sem o endereço secreto",async()=>{
  for(const next of ["/admin?x","/admin#x","/admin?","/admin/?a=1"]){
    const s=await signIn("/entrar/discord?next="+encodeURIComponent(next));
    assert.equal(s.status,302,next);
    assert.equal(s.location,"/minha-conta",next);
    assert.ok(!String(s.location).includes(SLUG),next);
  }
});

test("página de erro de /admin/callback não mostra o endereço secreto",async()=>{
  const r=await get("/admin/callback?code=x&state="+"a".repeat(64),"winnerscup_oauth="+"b".repeat(64));
  assert.equal(r.status,403);
  assert.doesNotMatch(await r.text(),new RegExp(SLUG));
  // Dono do servidor sem 2FA pedindo o painel: instrução, também sem o endereço secreto.
  const denied=await signIn("/entrar/discord?destination=admin",{who:ownerId,isOwner:true,twoFactor:false});
  assert.equal(denied.status,403);
  assert.match(denied.body,/verificação em duas etapas/);
  assert.doesNotMatch(denied.body,new RegExp(SLUG));
});

test("organização com 2FA continua indo para o endereço secreto",async()=>{
  const ok=await signIn("/entrar/discord?destination=admin",{who:ownerId,isOwner:true,twoFactor:true});
  assert.equal(ok.status,302);
  assert.equal(ok.location,"/"+SLUG);
  const back=await signIn("/entrar/discord?next="+encodeURIComponent("/admin?aba=x"),{who:ownerId,isOwner:true,twoFactor:true});
  assert.equal(back.location,"/"+SLUG+"?aba=x");
});

test("/@nick/ir/LINK nunca é destino depois do login; a página de links segue com o 302 direto",async()=>{
  for(const evil of ["/@golpe/ir/l1","/@golpe/IR/l1","/@golpe/ir","/@golpe/ir/","/@golpe/ir/l1?x=1"])
    assert.equal(safeReturnPath(evil),null,evil);
  assert.equal(safeReturnPath("/@golpe"),"/@golpe","a página de links continua valendo como retorno");
  const s=await signIn("/entrar/discord?next="+encodeURIComponent("/@golpe/ir/l1"));
  assert.equal(s.location,"/minha-conta");
  // Recurso do streamer: quem clica no link da página vai direto ao site escolhido.
  hub.setHandle(playerId,"streamer.teste");
  hub.saveHub(playerId,{links:[{t:"Kick",u:"https://kick.com/streamer"}]});
  const go=await get("/@streamer.teste/ir/l1");
  assert.equal(go.status,302);
  assert.equal(go.headers.get("location"),"https://kick.com/streamer");
});

test("@ com termos de pagamento ou de oficial é reservado",()=>{
  community.syncDiscordProfile({id:"8300000000000000009",username:"reserva",global_name:"Reserva"});
  for(const bad of ["pix","pix2","admin_01","pagamentos","premio","blackholecup","pix_blackhole","blackhole.oficial","suporte_oficial","pagamento.pix","admin.bh","staff_bh"])
    assert.throws(()=>hub.setHandle("8300000000000000009",bad),/reservado/,bad);
  for(const ok of ["pixel_gamer","ana.premiada","jogador.um"])
    assert.equal(hub.setHandle("8300000000000000009",ok),ok,ok);
  // @ automático de quem tem nome reservado ganha outro, sem travar.
  community.syncDiscordProfile({id:"8300000000000000010",username:"pix_blackhole",global_name:"X"});
  const auto=hub.hub("8300000000000000010").handle;
  assert.ok(auto&&!/^pix_blackhole$/.test(auto),auto);
});

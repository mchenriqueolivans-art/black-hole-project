"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Dono (2026-12-05): "a possibilidade de eu mesmo adicionar o arquivo e jogo ali e salvar".
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-jogos-")),"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");
const {createHttp}=require("../src/http");

let server,base,sOrg;
const org="5555555555555555911",ana="2222222222222225911";
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=url=>fetch(base+url,{redirect:"manual",headers:{Cookie:sOrg.cookie}});
const post=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({csrf:sOrg.csrf,voltar:"/admin/hidra?aba=assinaturas",...fields}).toString()});
test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org",true);signIn(ana,"Ana",false);
});
test.after(()=>server.close());

test("painel tem a linha Adicionar jogo; adicionar entra na política dos apps e no sinal",async()=>{
  const html=await (await get("/admin/hidra?aba=assinaturas")).text();
  assert.match(html,/action="\/admin\/hidra\/jogos\/adicionar"/);
  assert.match(html,/<option value="GTA 6">/,"sugere jogo do site que ainda não está no Hidra");
  const before=ass.policy().version;
  assert.equal((await post("/admin/hidra/jogos/adicionar",{nome:"Farlight 84",exes:"SolarlandClient-Win64-Shipping.exe, Farlight.exe"})).status,302);
  ass.invalidate();
  const g=ass.policy().games.find(x=>x.id==="farlight-84");
  assert.deepEqual(g?.exe,["SolarlandClient-Win64-Shipping.exe","Farlight.exe"]);
  assert.notEqual(ass.policy().version,before,"apps baixam a política nova");
  const after=await (await get("/admin/hidra?aba=assinaturas")).text();
  assert.match(after,/Farlight 84<\/b><small class="bh-hd-sub">adicionado pela staff/);
  assert.match(after,/action="\/admin\/hidra\/jogos\/remover"/);
  // O app manda o id do jogo no sinal: o servidor aceita o jogo novo.
  const {code}=hidra.createPairCode(ana);
  const token=hidra.pair({code,hwid:{machine:crypto.createHash("sha256").update("jogos").digest("hex")},device_name:"PC-ANA",app_version:"1.0.0"}).token;
  hidra.heartbeat(hidra.authDevice("Bearer "+token),{seq:1,boot_id:"boot-jogos-0001",state:"protegido",app_version:"1.0.0",services:[],game:{id:"farlight-84",running:true}});
  assert.equal(require("../src/store").row("SELECT game_id FROM hidra_devices WHERE discord_id=?",ana).game_id,"farlight-84");
  assert.equal(hidra.gameNameOf("farlight-84"),"Farlight 84");
});

test("nome de jogo do site usa o mesmo id (o vigia da partida liga ao campeonato)",()=>{
  assert.equal(ass.addGame(org,{name:"gta 6",exes:"GTA6.exe"}),"gta-vi");
  assert.equal(hidra.gameNameOf("gta-vi"),"GTA 6");
});

test("recusa: repetido, sem .exe, .exe de outro jogo, programa do Windows",()=>{
  assert.throws(()=>ass.addGame(org,{name:"VALORANT",exes:"x.exe"}),/já está na lista/);
  assert.throws(()=>ass.addGame(org,{name:"Jogo Novo",exes:""}),/pelo menos um \.exe/);
  assert.throws(()=>ass.addGame(org,{name:"Jogo Novo",exes:"TslGame.exe"}),/já é de PUBG/);
  assert.throws(()=>ass.addGame(org,{name:"Jogo Novo",exes:"svchost.exe"}),/programa do Windows/);
  assert.throws(()=>ass.addGame(org,{name:"Jogo Novo",exes:"jogo.bat"}),/Nome inválido/);
});

test("trocar os .exe do jogo adicionado; remover só os adicionados",async()=>{
  ass.setGameExes(org,"farlight-84","Farlight84.exe");
  assert.deepEqual(hidra.allGames().find(g=>g.id==="farlight-84").exe,["Farlight84.exe"]);
  assert.throws(()=>ass.setGameExes(org,"farlight-84",""),/use Remover/);
  assert.throws(()=>ass.removeGame(org,"valorant"),/Só dá para remover/);
  assert.equal((await post("/admin/hidra/jogos/remover",{jogo:"farlight-84"})).status,302);
  assert.equal(hidra.allGames().some(g=>g.id==="farlight-84"),false);
  assert.ok(hidra.allGames().some(g=>g.id==="valorant"),"fixos continuam");
});

"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — avisos com data curta e horário de Brasília, sem título repetido (dono, 2026-12-02, print do aviso
// "Fechou o Hidra AC durante a análise" mostrando "02/12" e "16:16Z").
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-avisos-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const {createHttp}=require("../src/http");

let server,base;
test.before(async()=>{server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;});
test.after(()=>server.close());

test("aviso: data curta (2 Dez), horário antigo em UTC vira Brasília, título não repete",async t=>{
  // O ano só aparece quando não é o ano corrente (src/security.js): o relógio fica parado para o teste não vencer na virada.
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-02T18:00:00Z")});
  const org="5555555555555555403",id="2222222222222226001";
  community.syncDiscordProfile({id:org,username:"Org",global_name:"Org",avatar:null});
  const s=community.newSession(org,true);
  community.syncDiscordProfile({id,username:"J",global_name:"J",avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:crypto.randomBytes(32).toString("hex")},device_name:"DESKTOP-TESTE",app_version:"1.0.0"});
  const now=Date.parse("2026-12-02T16:16:55Z");
  hidra.addFindings(hidra.authDevice("Bearer "+token),{findings:[{code:"APP_CLOSED_IN_REVIEW",severity:"high",
    label:"Fechou o Hidra AC durante a análise",detail:"fechou pelo menu às 2026-12-02 16:16Z"}]},{now});
  const page=await (await fetch(base+"/admin/hidra/jogador/"+id+"?aba=avisos",{headers:{Cookie:"winnerscup_session="+s.token}})).text();
  assert.match(page,/fechou pelo menu às 2 Dez · 13:16/);
  assert.doesNotMatch(page,/16:16Z/);
  assert.match(page,/<time>2 Dez · 13:16<\/time>/);
  const avisos=page.slice(page.indexOf("bh-hd-aviso-text"));
  assert.equal((avisos.match(/Fechou o Hidra AC durante a análise/g)||[]).length,1,"título aparece uma vez só");
  // Visto no ano seguinte, a data leva o ano para não confundir a staff.
  t.mock.timers.setTime(Date.parse("2027-01-02T12:00:00Z"));
  const s2=community.newSession(org,true);
  const depois=await (await fetch(base+"/admin/hidra/jogador/"+id+"?aba=avisos",{headers:{Cookie:"winnerscup_session="+s2.token}})).text();
  assert.match(depois,/fechou pelo menu às 2 Dez 2026 · 13:16/);
  assert.match(depois,/<time>2 Dez 2026 · 13:16<\/time>/);
});

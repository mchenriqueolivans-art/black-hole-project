"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC Fase 1 (2026-12-05): "É cheat" continua contando, Hacker confirmado fora da linha do alerta,
// Hidra System desligado não diz "Tudo limpo", ruído do PC fora da partida vira contexto.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-f1-")),"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const store=require("../src/store");
const veredito=require("../src/hidra-veredito");
const {createHttp}=require("../src/http");

let server,base,sOrg,dev;
const org="5555555555555555901",ana="2222222222222225901";
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=url=>fetch(base+url,{redirect:"manual",headers:{Cookie:sOrg.cookie}});
test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org",true);signIn(ana,"Ana Teste",false);
  const {code}=hidra.createPairCode(ana);
  const token=hidra.pair({code,hwid:{machine:crypto.createHash("sha256").update("hidra:f1").digest("hex")},device_name:"PC-ANA",app_version:"1.0.0"}).token;
  dev=()=>hidra.authDevice("Bearer "+token);
});
test.after(()=>server.close());

test("fora da partida: Prefetch/PCA desligado e telagem média em Temp viram contexto; grave em Temp não",()=>{
  const d=dev();
  hidra.addFindings(d,{findings:[
    {code:"PREFETCH_DISABLED",severity:"medium",label:"Prefetch off",detail:"EnablePrefetcher=0"},
    {code:"PCA_DISABLED",severity:"high",label:"PCA off",detail:"PcaSvc parado"},
    {code:"REPORT_FLAG",severity:"medium",label:"Telagem · x",detail:String.raw`C:\Users\ana\AppData\Local\Temp\setup123.exe`},
    {code:"REPORT_FLAG",severity:"high",label:"Telagem · y",detail:String.raw`C:\Users\ana\AppData\Local\Temp\loader.exe`}]});
  const rows=store.all("SELECT code,severity,detail FROM hidra_findings WHERE device_id=? ORDER BY id",d.id);
  assert.deepEqual(rows.map(r=>r.severity),["info","info","info","high"]);
  assert.match(rows[0].detail,/contexto do PC/);
});

test("com o jogo aberto o mesmo sinal continua valendo",()=>{
  const d=dev();
  store.run("UPDATE hidra_devices SET game_id='valorant' WHERE id=?",d.id);
  hidra.addFindings(d,{findings:[{code:"PCA_DISABLED",severity:"medium",label:"PCA off na partida",detail:"PcaSvc parado"}]});
  assert.equal(store.row("SELECT severity FROM hidra_findings WHERE label='PCA off na partida'").severity,"medium");
  store.run("UPDATE hidra_devices SET game_id=NULL WHERE id=?",d.id);
});

test("É cheat: botão novo, sem Hacker confirmado na linha, e o alerta continua contando no Suspeito",async()=>{
  const html=await (await get("/admin/hidra?aba=alertas")).text();
  assert.match(html,/>É cheat</);
  assert.doesNotMatch(html,/>Confirmar</);
  assert.doesNotMatch(html,/Hacker confirmado \(bane sozinho\)/);
  const id=store.row("SELECT id FROM hidra_findings WHERE severity='high' AND status='open'").id;
  hidra.decideFinding(org,id,"confirm");
  assert.equal(veredito.verdictOf(ana).verdict,"suspeito","marcado É cheat não some do Suspeito");
  assert.equal(veredito.verdictOf(ana).confirmados,1);
  veredito.release(org,ana);
  assert.equal(veredito.verdictOf(ana).verdict,"limpo","Liberar (falso alarme) tira também os marcados");
});

test("Hidra System desligado: a tela vazia diz isso (sem faixa, dono 4 Dez) e nunca Tudo limpo",async()=>{
  hidra.setPaused(org,true);
  try{
    const html=await (await get("/admin/hidra?aba=alertas")).text();
    assert.match(html,/<h2>Hidra System desligado<\/h2>/);
    assert.doesNotMatch(html,/Tudo limpo/);
  }finally{hidra.setPaused(org,false);}
  assert.match(await (await get("/admin/hidra?aba=alertas")).text(),/Tudo limpo/);
});

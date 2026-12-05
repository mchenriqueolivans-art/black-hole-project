"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC Fase 1 (2026-12-05): PC de teste da staff — testar o Hidra sem desligar o Hidra System nem apagar prova.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-pct-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const owner="5555555555555555931",staff="5555555555555555932";
process.env.HIDRA_OWNER_IDS=owner;
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const T=require("../src/hidra-pc-teste");
const portao=require("../src/hidra-portao");
const store=require("../src/store");
const {createHttp}=require("../src/http");

let server,base,sOwner,sStaff;
let n=0;
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function player(){
  const id="22222222222222269"+String(10+(++n));signIn(id,"Jogador "+n,false);
  const {code}=hidra.createPairCode(id);
  const token=hidra.pair({code,hwid:{machine:crypto.createHash("sha256").update("pct"+n).digest("hex")},device_name:"PC-"+n,app_version:"1.0.0"}).token;
  const device=()=>hidra.authDevice("Bearer "+token);
  store.run("UPDATE hidra_devices SET last_seen=? WHERE id=?",Date.now(),device().id);
  return {id,device,token};
}
const get=(url,s=sOwner)=>fetch(base+url,{redirect:"manual",headers:{Cookie:s.cookie}});
const post=(url,fields,s=sOwner)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:s.cookie,"Content-Type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({csrf:s.csrf,voltar:"/admin/hidra?aba=alertas",...fields}).toString()});
const cheat={code:"PROCESS_MATCH",severity:"high",label:"Programa suspeito",detail:"cheat_teste.exe"};
let sent=[];
test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOwner=signIn(owner,"Dono",true);sStaff=signIn(staff,"Staff",true);
  hidra.setNotifier(async(device,list)=>{sent.push({device:device.id,list});return true;});
});
test.after(()=>server.close());

test("só o dono marca; a marca vale 7 dias e fica na auditoria",async()=>{
  const p=player(),id=p.device().id;
  assert.throws(()=>T.mark(staff,id),e=>e.code==="owner_only","staff comum não marca");
  assert.equal((await post("/admin/hidra/pc-teste",{device_id:id,acao:"marcar"},sStaff)).status,403);
  assert.equal(T.isTestDevice(id),false);
  const page=await (await get("/admin/hidra/jogador/"+p.id+"?aba=acoes",sStaff)).text();
  assert.doesNotMatch(page,/PC de teste \(só o dono\)/,"staff nem vê o painel");
  assert.equal((await post("/admin/hidra/pc-teste",{device_id:id,acao:"marcar"})).status,302);
  const t=T.testOf(id);
  assert.ok(t&&t.until-t.at===T.TEST_MS,"7 dias");
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.test_pc.on' AND actor=?",owner));
  assert.match(await (await get("/admin/hidra/jogador/"+p.id+"?aba=acoes")).text(),/Tirar marca de teste/);
  assert.match(await (await get("/admin/hidra/jogador/"+p.id+"?aba=pc")).text(),/bh-hd-testtag/,"selo TESTE na lista de PCs");
  // Vence sozinha.
  const later=Date.now()+T.TEST_MS+60000;
  assert.equal(T.isTestDevice(id,later),false);
  T.purgeExpired(later);
  assert.equal(T.isTestDevice(id),false,"marca vencida sai da lista");
});

test("achado do PC de teste fica gravado, mas fora dos Alertas, do Suspeito e do Discord",async()=>{
  const p=player(),id=p.device().id;
  T.mark(owner,id);
  sent=[];
  const r=hidra.addFindings(p.device(),{findings:[cheat]});
  assert.equal(r.accepted,1);
  const f=store.row("SELECT status,decided_by,note FROM hidra_findings WHERE device_id=?",id);
  assert.deepEqual({...f},{status:"dismissed",decided_by:T.TEST_BY,note:"PC de teste"});
  await new Promise(r=>setTimeout(r,30));
  assert.equal(sent.length,0,"não avisa o Discord");
  assert.equal(store.row("SELECT review_until FROM hidra_devices WHERE id=?",id).review_until||0,0,"sem análise automática");
  const alerts=await (await get("/admin/hidra?aba=alertas")).text();
  assert.match(alerts,/PC de teste: 1 achado nas últimas 24 h/,"aparece só no registro de teste");
  assert.doesNotMatch(alerts.replace(/<details class="bh-hd-testlog">[\s\S]*?<\/details>/,""),/cheat_teste\.exe/,"fora da lista de Alertas");
  assert.equal(portao.gate(p.id).reason,"teste","PC de teste não libera a senha da sala");
  // Tirou a marca: volta ao normal.
  T.unmark(owner,id);
  hidra.addFindings(p.device(),{findings:[{...cheat,detail:"outro_cheat.exe"}]});
  assert.equal(store.row("SELECT status FROM hidra_findings WHERE device_id=? AND detail='outro_cheat.exe'",id).status,"open");
  await new Promise(r=>setTimeout(r,30));
  assert.equal(sent.length,1,"PC normal avisa o Discord");
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.test_pc.off'"));
});

test("banir a conta de teste não bane as peças, não toca o aviso nos outros PCs e não põe ninguém em análise",async()=>{
  const p=player(),other=player(),id=p.device().id;
  T.mark(owner,id);
  assert.equal(hidra.ban(owner,p.id,"teste do banimento"),0);
  assert.ok(hidra.activeBan({discordId:p.id}),"a conta fica banida (para testar a tela de ban)");
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_bans WHERE kind='machine' AND discord_id=?",p.id).n,0,"peças do PC continuam liberadas");
  const beat=await (await fetch(base+"/api/ac/sinal",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+other.token},
    body:JSON.stringify({seq:1,boot_id:"boot-pct-00001",app_version:"1.0.0"})})).json();
  assert.equal(beat.ban_notice,undefined,"os outros PCs não recebem o aviso de banimento");
  assert.equal(store.row("SELECT review_until FROM hidra_devices WHERE id=?",other.device().id).review_until||0,0,"ninguém entra em análise");
  assert.match(store.row("SELECT metadata FROM audit_logs WHERE event='hidra.ban' ORDER BY id DESC LIMIT 1").metadata,/\(PC de teste\)/);
  hidra.liftBan(owner,p.id);
});

test("PC revogado não vira PC de teste; tirar marca que não existe não quebra",()=>{
  const p=player(),id=p.device().id;
  store.run("UPDATE hidra_devices SET revoked_at=? WHERE id=?",Date.now(),id);
  assert.throws(()=>T.mark(owner,id),e=>e.code==="not_found");
  assert.doesNotThrow(()=>T.unmark(owner,id));
});

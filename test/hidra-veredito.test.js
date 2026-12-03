"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — banimento automático só por arquivo marcado como "Hacker confirmado" (dono, 2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-autoban-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
// Frente 2 (dono, 2026-12-02): veredito automático Limpo / Suspeito / Detectado + fila de revisão.
const V=require("../src/hidra-veredito");
const store=require("../src/store");
const org="5555555555555555404";
const sha=s=>crypto.createHash("sha256").update("veredito:"+s).digest("hex");
let n=0;
function pc(){
  const id="2222222222222226"+String(10+(++n)).padStart(3,"0");
  community.syncDiscordProfile({id,username:"V"+n,global_name:"V"+n,avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:sha("m"+n),board:sha("b"+n),disk:sha("d"+n)},device_name:"PC-"+n,app_version:"1.0.0"});
  return {id,device:()=>hidra.authDevice("Bearer "+token)};
}
const alert=(p,severity,detail,code="PROCESS_MATCH",now)=>hidra.addFindings(p.device(),{findings:[{code,severity,label:"Programa suspeito",detail}]},now?{now}:{});

test("sem alerta é Limpo; 1 grave aberto vira Suspeito e entra na fila com o motivo",()=>{
  const a=pc(),b=pc();
  assert.equal(V.verdictOf(a.id).verdict,"limpo");
  alert(b,"high","Downloads/aimbot.exe");
  const v=V.verdictOf(b.id);
  assert.equal(v.verdict,"suspeito");
  assert.equal(v.graves,1);
  const q=V.reviewQueue();
  assert.ok(q.some(x=>x.discord_id===b.id&&x.reasons[0].severity==="high"));
  assert.ok(!q.some(x=>x.discord_id===a.id));
});

test("médios só viram Suspeito ao chegar no limite; leves nunca contam",()=>{
  const p=pc();
  alert(p,"low","leve 1");alert(p,"low","leve 2");alert(p,"low","leve 3");alert(p,"low","leve 4");
  alert(p,"medium","medio 1");alert(p,"medium","medio 2");
  assert.equal(V.verdictOf(p.id).verdict,"limpo","2 médios < 3");
  alert(p,"medium","medio 3");
  assert.equal(V.verdictOf(p.id).verdict,"suspeito");
});

test("alerta antigo (fora da janela de dias) não conta",()=>{
  const p=pc();
  alert(p,"high","velho",undefined,Date.now()-10*86400000);
  assert.equal(V.verdictOf(p.id).verdict,"limpo");
});

test("banido é Detectado (vale também para o ban automático)",()=>{
  const p=pc();
  alert(p,"high","cheat");
  hidra.ban(org,p.id,"Cheat confirmado");
  assert.equal(V.verdictOf(p.id).verdict,"detectado");
  assert.ok(!V.reviewQueue().some(x=>x.discord_id===p.id),"banido não fica na fila");
  hidra.liftBan(org,p.id);
  assert.equal(V.verdictOf(p.id).verdict,"suspeito");
});

test("Liberar descarta os alertas abertos, grava nota e auditoria; alerta novo volta a contar",()=>{
  const p=pc();
  alert(p,"high","falso alarme");
  assert.equal(V.release(org,p.id,{note:"programa de gravação"}),1);
  assert.equal(V.verdictOf(p.id).verdict,"limpo");
  const f=store.row("SELECT * FROM hidra_findings WHERE discord_id=? ORDER BY id DESC",p.id);
  assert.equal(f.status,"dismissed");
  assert.match(f.note,/Liberado na fila de revisão: programa de gravação/);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.verdict.release'"));
  alert(p,"high","outro cheat");
  assert.equal(V.verdictOf(p.id).verdict,"suspeito");
  assert.throws(()=>V.release(org,"abc"),/Conta inválida/);
});

test("limites editáveis: padrão, salvar, recusar fora da faixa",()=>{
  assert.deepEqual(V.limits(),{graves:1,medios:3,leves:8,dias:7});
  const p=pc();
  alert(p,"high","um grave");
  V.setLimits(org,{graves:"2",medios:"5",dias:"14"});
  assert.deepEqual(V.limits(),{graves:2,medios:5,leves:8,dias:14},"campo que não veio mantém o valor");
  assert.equal(V.verdictOf(p.id).verdict,"limpo","1 grave < 2");
  assert.throws(()=>V.setLimits(org,{graves:0,medios:3,dias:7}),/entre 1 e 10/);
  assert.throws(()=>V.setLimits(org,{graves:1,medios:3,dias:999}),/entre 1 e 60/);
  V.setLimits(org,V.DEFAULTS);
  const s=V.summary();
  assert.equal(s.limpo+s.suspeito+s.detectado,new Set(store.all("SELECT discord_id FROM hidra_devices").map(r=>r.discord_id)).size);
});

test("tela: aba Fila de revisão com números, motivo, Liberar, Banir e limites; selo no perfil e na lista",()=>{
  const p=pc();
  alert(p,"high","Downloads/menu.exe");
  const session={userId:org,csrf:"t",name:"Org"};
  const fila=require("../web/components/hidra-fila").queueTab(session,"/admin/hidra?aba=fila");
  assert.match(fila,/Suspeitos \(na fila\)/);
  assert.match(fila,/action="\/admin\/hidra\/fila\/liberar"/);
  assert.match(fila,/action="\/admin\/hidra\/banir"/);
  assert.match(fila,/action="\/admin\/hidra\/veredito\/limites"/);
  assert.match(fila,new RegExp(p.id));
  const badge=require("../web/components/hidra-fila").verdictBadge(V.verdictOf(p.id));
  assert.match(badge,/data-v="suspeito"/);
});

test("análise automática: virar Suspeito liga 30 min de análise sozinha (sem botão), nos PCs conectados",()=>{
  const p=pc();
  const beat=()=>hidra.heartbeat(p.device(),{seq:1,boot_id:"boot-auto-"+p.id,state:"protegido",app_version:"1.9.1",admin:true,services:[]});
  beat();
  alert(p,"medium","só um médio");
  assert.equal(hidra.reviewOf(p.id),null,"1 médio ainda é Limpo: sem análise");
  alert(p,"high","aimbot aberto");
  const r=hidra.reviewOf(p.id);
  assert.ok(r,"suspeito: análise ligou sozinha");
  assert.equal(r.by,hidra.AUTO_REVIEW_BY);
  assert.ok(r.until-r.from>=29*60000);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.review.auto'"));
  // outro alerta durante a análise não estica a janela para sempre
  const until=r.until;
  alert(p,"high","outro cheat");
  assert.equal(hidra.reviewOf(p.id).until,until);
});

test("análise automática não liga com a análise pausada; tela sem botões",()=>{
  const q=pc();
  hidra.heartbeat(q.device(),{seq:1,boot_id:"boot-pausa-"+q.id,state:"protegido",app_version:"1.9.1",admin:true,services:[]});
  hidra.setPaused(org,true);
  alert(q,"high","cheat com análise pausada");
  assert.equal(hidra.reviewOf(q.id),null);
  hidra.setPaused(org,false);
  const html=require("../web/components/hidra").adminPlayer({userId:org,csrf:"t",name:"Org"},q.id,{tab:"acoes"});
  assert.match(html,/Análise automática/);
  assert.doesNotMatch(html,/\/admin\/hidra\/analise/);
  assert.doesNotMatch(html,/Iniciar análise/);
});

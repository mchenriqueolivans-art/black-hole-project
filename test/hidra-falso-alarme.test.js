"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC Fase 1 (2026-12-05): falso alarme que ensina ("Não avisar mais" neste PC ou em todos).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-fa-")),"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const X=require("../src/hidra-excecoes");
const store=require("../src/store");
const veredito=require("../src/hidra-veredito");
const {createHttp}=require("../src/http");

let server,base,sOrg;
const org="5555555555555555921";
let n=0;
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function player(){
  const id="22222222222222259"+String(10+(++n));signIn(id,"Jogador "+n,false);
  const {code}=hidra.createPairCode(id);
  const token=hidra.pair({code,hwid:{machine:crypto.createHash("sha256").update("fa"+n).digest("hex")},device_name:"PC-"+n,app_version:"1.0.0"}).token;
  return {id,device:()=>hidra.authDevice("Bearer "+token)};
}
const get=url=>fetch(base+url,{redirect:"manual",headers:{Cookie:sOrg.cookie}});
const post=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({csrf:sOrg.csrf,voltar:"/admin/hidra?aba=alertas",...fields}).toString()});
const overlay=(when)=>({code:"PROCESS_MATCH",severity:"medium",label:"Programa suspeito",detail:"overlay_x.exe pid 4411 às "+when});
const open=p=>store.all("SELECT severity,status,detail FROM hidra_findings WHERE discord_id=? ORDER BY id",p.id);
test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org",true);
});
test.after(()=>server.close());

test("Não avisar mais neste PC: fecha o alerta e o mesmo caso volta só como informativo (outra hora e outro pid)",async()=>{
  const a=player(),b=player();
  hidra.addFindings(a.device(),{findings:[overlay("2026-12-05 14:00Z")]});
  const html=await (await get("/admin/hidra?aba=alertas")).text();
  assert.match(html,/action="\/admin\/hidra\/excecao"/);
  assert.match(html,/Não avisar mais/);
  const id=store.row("SELECT id FROM hidra_findings WHERE discord_id=?",a.id).id;
  assert.equal((await post("/admin/hidra/excecao",{id:String(id),escopo:"pc"})).status,302);
  assert.equal(open(a)[0].status,"dismissed");
  hidra.addFindings(a.device(),{findings:[{...overlay("2026-12-05 18:30Z"),detail:"overlay_x.exe pid 9 às 2026-12-05 18:30Z"}]},{now:Date.now()+3600000});
  const last=open(a).at(-1);
  assert.equal(last.severity,"info");assert.match(last.detail,/falso alarme conhecido/);
  assert.equal(veredito.verdictOf(a.id).verdict,"limpo");
  hidra.addFindings(b.device(),{findings:[overlay("2026-12-05 14:00Z")]});
  assert.equal(open(b)[0].severity,"medium","outro PC continua avisando");
});

test("em todos os PCs: vale para qualquer um, aparece na aba Assinaturas e Voltar a avisar desfaz",async()=>{
  const c=player();
  hidra.addFindings(c.device(),{findings:[{code:"WINDOW_MATCH",severity:"medium",label:"Janela",detail:"Overlay Sombra"}]});
  X.learn(org,store.row("SELECT id FROM hidra_findings WHERE discord_id=?",c.id).id,"todos");
  const d=player();
  hidra.addFindings(d.device(),{findings:[{code:"WINDOW_MATCH",severity:"medium",label:"Janela",detail:"Overlay Sombra"}]});
  assert.equal(open(d)[0].severity,"info");
  const tab=await (await get("/admin/hidra?aba=assinaturas")).text();
  assert.match(tab,/Falsos alarmes aprendidos/);
  assert.match(tab,/Todos os PCs/);
  const ex=X.list().find(e=>e.scope==="todos");
  assert.equal((await post("/admin/hidra/excecao",{acao:"remover",id:ex.id})).status,302);
  const e2=player();
  hidra.addFindings(e2.device(),{findings:[{code:"WINDOW_MATCH",severity:"medium",label:"Janela",detail:"Overlay Sombra"}]});
  assert.equal(open(e2)[0].severity,"medium","voltou a avisar");
});

test("nunca: cheat conhecido, eventos do app e análise da staff",()=>{
  const p=player();
  hidra.addFindings(p.device(),{findings:[{code:"HASH_MATCH",severity:"high",label:"Cheat conhecido",detail:"x.exe"},
    {code:"APP_DISCONNECTED",severity:"medium",label:"Desconectou",detail:"botão"}]});
  for(const f of store.all("SELECT id FROM hidra_findings WHERE discord_id=?",p.id))
    assert.throws(()=>X.learn(org,f.id,"todos"),/não pode ser ignorado/);
  assert.equal(X.canLearn("PROCESS_MATCH"),true);
  assert.equal(X.canLearn("SELF_TAMPER"),false);
  assert.equal(X.canLearn("GAME_NOT_SEEN"),false);
});

test("grave só pode ser calado no PC dele",()=>{
  const p=player();
  hidra.addFindings(p.device(),{findings:[{code:"PROCESS_MATCH",severity:"high",label:"Cheat Engine",detail:"cheatengine-x86_64.exe"}]});
  const id=store.row("SELECT id FROM hidra_findings WHERE discord_id=?",p.id).id;
  assert.throws(()=>X.learn(org,id,"todos"),/só pode deixar de avisar neste PC/);
  assert.equal(X.learn(org,id,"pc"),1);
});

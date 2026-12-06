"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC (2026-12-06): ScreenShare-Signatures somado à política e VirusTotal no ritmo do plano grátis
// (só impressão digital; nunca bane sozinho). Nada aqui chama o VirusTotal de verdade.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-vt-")),"v.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.VIRUSTOTAL_API_KEY="chave-falsa-de-teste";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");
const vt=require("../src/hidra-virustotal");
const store=require("../src/store");

const hex=s=>crypto.createHash("sha256").update("vt:"+s).digest("hex");
let n=0;
function pc(){
  const id="2222222222222288"+String(100+(++n));
  community.syncDiscordProfile({id,username:"Vt "+n,global_name:"Vt "+n,avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:hex("m"+n)},device_name:"PC-"+n,app_version:"1.16.1"});
  return {id,device:()=>hidra.authDevice("Bearer "+token)};
}
const resp=(status,body)=>async()=>({status,ok:status>=200&&status<300,json:async()=>body});
const stats=(malicious,undetected=60)=>({data:{attributes:{last_analysis_stats:{malicious,suspicious:0,undetected,harmless:0},
  popular_threat_classification:{suggested_threat_label:"trojan.cheat"}}}});

test("ScreenShare entra na política sem repetir a lista fixa, e a versão muda",()=>{
  const p=ass.policy();
  const m=k=>p.signatures[k].map(s=>s.match.toLowerCase());
  assert.ok(m("processes").includes("pcileech"));
  assert.ok(m("devices").includes("ven_10ee&dev_7011"));
  assert.ok(m("strings").includes("vmmdll_initialize"));
  assert.equal(m("processes").filter(x=>x==="kdmapper").length,1);
  assert.ok(!m("processes").includes("hwid_spoofer"),"spoofer da lista fixa já pega");
  assert.match(p.version,/\+[a-f0-9]{8}$/);
});

test("programa novo sem assinatura vai para a fila; com assinatura ou de Arquivos de Programas não",()=>{
  const p=pc();
  ass.addFiles(p.device(),{files:[
    {sha256:hex("a"),name:"x.exe",path:"C:\\Users\\a\\Downloads\\x.exe",source:"downloads",signer:""},
    {sha256:hex("b"),name:"y.exe",path:"C:\\Users\\a\\Downloads\\y.exe",source:"downloads",signer:"Empresa"},
    {sha256:hex("c"),name:"z.exe",path:"C:\\Program Files\\z.exe",source:"process",signer:""}]});
  const q=store.all("SELECT sha256,priority FROM hidra_vt WHERE status='fila'").map(r=>r.sha256);
  assert.deepEqual(q,[hex("a")]);
});

test("o que o cofre pede passa na frente; 7 antivírus vira alerta médio e não bane",async()=>{
  const p=pc();
  const sha=hex("cofre");
  ass.addFiles(p.device(),{files:[{sha256:sha,name:"c.png.exe",path:"C:\\Users\\a\\Desktop\\c.png.exe",source:"desktop",signer:""}]});
  assert.equal(store.row("SELECT priority FROM hidra_vt WHERE sha256=?",sha).priority,0);
  vt._reset();
  assert.equal(await vt.tick({fetchImpl:resp(200,stats(7))}),"ok");
  const r=store.row("SELECT * FROM hidra_vt WHERE sha256=?",sha);
  assert.equal(r.status,"ok");assert.equal(r.malicious,7);
  const s=store.row("SELECT severity,auto_ban,source FROM hidra_signatures WHERE kind='hash' AND value=?",sha);
  assert.equal(s.severity,"medium");assert.equal(s.auto_ban,0);assert.equal(s.source,"virustotal");
  assert.equal(hidra.activeBan({discordId:p.id}),null);
});

test("poucos antivírus não vira alerta; 404 e 429 tratados; cota do dia para",async()=>{
  vt._reset();
  assert.equal(await vt.tick({fetchImpl:resp(200,stats(2))}),"ok"); // hex("a")
  assert.equal(store.row("SELECT 1 x FROM hidra_signatures WHERE value=?",hex("a")),undefined);
  vt.enqueue(hex("d"),{priority:1});
  assert.equal(await vt.tick({fetchImpl:resp(429,{})}),"calma");
  assert.equal(await vt.tick({fetchImpl:resp(404,{})}),"parado");
  vt._reset();
  assert.equal(await vt.tick({fetchImpl:resp(404,{})}),"nao_achou");
  process.env.HIDRA_VT_POR_DIA="1";
  vt.enqueue(hex("e"),{priority:1});
  assert.equal(await vt.tick({fetchImpl:resp(200,stats(0))}),"cota");
  delete process.env.HIDRA_VT_POR_DIA;
  assert.equal(vt.info().ligado,true);
});

test("sem a chave fica desligado e não enfileira",()=>{
  const k=process.env.VIRUSTOTAL_API_KEY;delete process.env.VIRUSTOTAL_API_KEY;
  try{assert.equal(vt.enqueue(hex("f")),false);assert.equal(vt.info().ligado,false);}
  finally{process.env.VIRUSTOTAL_API_KEY=k;}
});

test("aba Arquivos: arquivo suspeito com um botão; acusado mostra o placar e só “Hacker confirmado”",async()=>{
  const p=pc();
  const tab=require("../web/components/hidra-arquivos");
  const sess={userId:"9",csrf:"x"};
  ass.addFiles(p.device(),{files:[
    {sha256:hex("g"),name:"WindowsService.exe",path:"C:\Users\a\Downloads\WindowsService.exe",source:"downloads",signer:""},
    {sha256:hex("h"),name:"ok.exe",path:"C:\Program Files\ok.exe",source:"process",signer:"Empresa"}]});
  store.run("DELETE FROM hidra_vt WHERE sha256=?",hex("g"));
  let html=tab.tab(sess,p.id,"/x");
  assert.equal(tab.count(p.id),1);
  assert.match(html,/WindowsService\.exe/);assert.match(html,/Enviar para análise/);
  assert.ok(vt.enqueue(hex("g"),{priority:0,reason:"staff",force:true}));
  store.run("UPDATE hidra_vt SET priority=-1 WHERE sha256=?",hex("g"));
  vt._reset();
  const body={data:{attributes:{last_analysis_stats:{malicious:38,suspicious:0,undetected:34,harmless:0},
    popular_threat_classification:{suggested_threat_label:"hacktool.riskware"},
    last_analysis_results:{Microsoft:{category:"malicious",engine_name:"Microsoft",result:"HackTool"},X:{category:"undetected",engine_name:"X",result:null}}}}};
  assert.equal(await vt.tick({fetchImpl:resp(200,body)}),"ok");
  html=tab.tab(sess,p.id,"/x");
  assert.match(html,/38\/72/);assert.match(html,/53%/);assert.match(html,/HackTool/);
  assert.match(html,/Hacker confirmado/);assert.doesNotMatch(html,/Enviar para análise/);
});

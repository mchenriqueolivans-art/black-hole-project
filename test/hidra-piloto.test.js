"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC Fase 2 (2026-12-05): modo piloto — mede os PCs, ninguém é banido sozinho, relatório "pronto para valer?".
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-pil-")),"p.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const owner="5555555555555555941";
process.env.HIDRA_OWNER_IDS=owner;
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");
const P=require("../src/hidra-piloto");
const T=require("../src/hidra-pc-teste");
const store=require("../src/store");
const {createHttp}=require("../src/http");

let server,base,sOrg;
let n=0;
const sha=s=>crypto.createHash("sha256").update("piloto:"+s).digest("hex");
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function player(){
  const id="22222222222222279"+String(10+(++n));signIn(id,"Piloto "+n,false);
  const {code}=hidra.createPairCode(id);
  const token=hidra.pair({code,hwid:{machine:sha("m"+n),board:sha("b"+n),disk:sha("d"+n)},device_name:"PC-"+n,app_version:"1.0.0"}).token;
  return {id,token,device:()=>hidra.authDevice("Bearer "+token)};
}
const get=url=>fetch(base+url,{redirect:"manual",headers:{Cookie:sOrg.cookie}});
const post=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({csrf:sOrg.csrf,voltar:"/admin/hidra?aba=piloto",...fields}).toString()});
/** Sinais do app em sequência, com o relógio na mão. */
function beats(p,boot,list){let seq=0;for(const [at,game] of list)hidra.heartbeat(p.device(),{seq:++seq,boot_id:boot,app_version:"1.0.0",...(game?{game:{id:game,running:true}}:{})},{now:at});}
const meter=id=>JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?","piloto:"+id).value);
test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(owner,"Dono",true);
  hidra.setNotifier(async()=>true); // Discord de mentira que entrega
});
test.after(()=>server.close());

test("sem piloto: nada é medido e a aba mostra só o botão de começar",async()=>{
  const p=player();
  beats(p,"boot-pil-00000",[[Date.now()-20000,null],[Date.now()-10000,"valorant"]]);
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_settings WHERE key LIKE 'piloto:%'").n,0);
  const page=await (await get("/admin/hidra?aba=piloto")).text();
  assert.match(page,/Modo piloto <b>DESLIGADO<\/b>/);
  assert.match(page,/Começar piloto/);
  assert.ok(page.includes('href="/admin/hidra?aba=piloto"'),"Piloto no menu do Hidra");
});

test("começar o piloto: mede tempo ligado, tempo de jogo e quedas; PC de teste fica fora",async()=>{
  assert.equal((await post("/admin/hidra/piloto",{acao:"iniciar"})).status,302);
  assert.equal(P.isOn(),true);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.pilot.on'"));
  assert.equal((await post("/admin/hidra/piloto",{acao:"iniciar"})).status,409,"não começa duas vezes");
  const t0=P.state().started_at+1000;
  const p=player(),dev=p.device().id;
  beats(p,"boot-pil-00001",[[t0,null],[t0+10000,"valorant"],[t0+20000,"valorant"],[t0+30000,"valorant"],
    [t0+120000,"valorant"],   // 90 s calado na mesma abertura = queda com o jogo aberto
    [t0+130000,"valorant"]]);
  const m=meter(dev);
  assert.equal(m.on,10000*4,"conta só os sinais seguidos");
  assert.equal(m.game,10000*3,"jogo conta quando o sinal anterior já tinha o mesmo jogo");
  assert.equal(m.games.valorant,30000);
  assert.equal(m.gaps,1);assert.equal(m.gap_game,1);
  // PC de teste não entra na conta.
  const q=player();T.mark(owner,q.device().id);
  beats(q,"boot-pil-00002",[[t0,null],[t0+10000,"valorant"]]);
  assert.equal(store.row("SELECT 1 x FROM hidra_settings WHERE key=?","piloto:"+q.device().id),undefined);
  // Controles do Ao vivo avisam que o piloto segura o ban automático.
  assert.match(await (await get("/admin/hidra")).text(),/Modo piloto ligado: ninguém é banido sozinho/);
});

test("piloto ligado: arquivo Hacker confirmado NÃO bane — vira alerta grave “Teria banido sozinho”",()=>{
  const h=sha("cheat-piloto");
  ass.addSignature(owner,{kind:"hash",value:h,label:"Mod menu P",severity:"high",autoBan:true});
  const p=player();
  const r=ass.addFiles(p.device(),{files:[{sha256:h,name:"menu.exe",path:"C:\\Users\\x\\Downloads\\menu.exe",size:100,signer:"",source:"downloads"}]});
  assert.equal(r.banned,undefined);
  assert.equal(hidra.activeBan({discordId:p.id}),null,"ninguém banido no piloto");
  const f=store.row("SELECT severity,status,label,detail FROM hidra_findings WHERE discord_id=? AND code='AUTO_BAN_HELD'",p.id);
  assert.equal(f.severity,"high");assert.equal(f.status,"open");
  assert.match(f.detail,/Mod menu P/);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.autoban.held'"));
  assert.equal(require("../src/hidra-excecoes").canLearn("AUTO_BAN_HELD"),false,"não dá para calar com “Não avisar mais”");
});

test("relatório: quedas, falsos alarmes, jogo não visto e o veredito",async()=>{
  await new Promise(r=>setTimeout(r,80)); // os alertas abaixo ficam entre o começo do piloto e agora
  const s=P.state(),at=Math.max(s.started_at+1,Date.now()-1000);
  const p=player(),dev=p.device();
  // Amostra grande o bastante: 5 PCs com 5 h de jogo cada (escrito direto, como se tivessem jogado).
  const ids=[dev.id];
  for(let i=0;i<4;i++)ids.push(player().device().id);
  for(const id of ids)store.run("INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    "piloto:"+id,JSON.stringify({on:6*3600000,game:5*3600000,games:{valorant:5*3600000},gaps:0,gap_game:0,first:at,last:at}),"t",at);
  // Os alertas já abertos dos outros testes ficam revisados (senão "Todo alerta revisado" reprova).
  store.run("UPDATE hidra_findings SET status='confirmed' WHERE status='open'");
  // Roteiro de burla feito no PC de teste (entra como "PC de teste": fora da conta de alertas do piloto).
  const tp=player();T.mark(owner,tp.device().id);
  hidra.addFindings(tp.device(),{findings:require("../src/hidra-burla").TESTS.filter(t=>t.core).map(t=>({code:t.codes[0],severity:"medium",label:t.title,detail:t.key}))});
  let r=P.report();
  assert.equal(r.checks.find(c=>c.key==="amostra").result,"ok");
  assert.equal(r.checks.find(c=>c.key==="revisado").result,"ok");
  assert.equal(r.verdict,"pronto",JSON.stringify(r.checks));
  // Um falso alarme a cada 10 h ainda passa; muitos reprovam.
  for(let i=0;i<4;i++)hidra.addFindings(dev,{findings:[{code:"PROCESS_MATCH",severity:"medium",label:"Programa suspeito",detail:"overlay"+i+".exe"}]},{now:at+i});
  store.run("UPDATE hidra_findings SET status='dismissed',decided_by=? WHERE discord_id=? AND code='PROCESS_MATCH'",owner,p.id);
  r=P.report();
  assert.equal(r.totals.noise,4);
  assert.equal(r.checks.find(c=>c.key==="ruido").result,"fail","4 descartados em 25 h passa do limite");
  assert.equal(r.verdict,"nao");
  assert.equal(r.codes[0].code,"PROCESS_MATCH","o tipo mais ruidoso vem primeiro");
  const pc=r.pcs.find(x=>x.id===dev.id);
  assert.equal(pc.noise,4);
  // Jogo do campeonato não visto reprova "Jogo reconhecido".
  store.run("UPDATE hidra_findings SET status='confirmed' WHERE discord_id=? AND code='PROCESS_MATCH'",p.id);
  hidra.addFindings(dev,{findings:[{code:"GAME_NOT_SEEN",severity:"medium",label:"Jogo não abriu",detail:"Valorant"}]},{now:at+50});
  r=P.report();
  assert.equal(r.checks.find(c=>c.key==="jogo").result,"fail");
  assert.equal(r.checks.find(c=>c.key==="revisado").result,"fail","alerta aberto reprova");
  // A tela mostra o veredito, a lista e a tabela de PCs.
  const page=await (await get("/admin/hidra?aba=piloto")).text();
  assert.match(page,/Modo piloto <b>LIGADO<\/b>/);
  assert.match(page,/<h2 id="hd-pil-v">Ainda não<\/h2>/);
  assert.match(page,/Jogo reconhecido/);
  assert.match(page,/Encerrar piloto/);
  assert.match(page,/Piloto \d+/,"nome do jogador na tabela");
});

test("encerrar congela o relatório; ban automático volta; piloto novo zera as medidas",async()=>{
  assert.equal((await post("/admin/hidra/piloto",{acao:"encerrar"})).status,302);
  const s=P.state();
  assert.equal(s.on,false);assert.ok(s.ended_at>=s.started_at);
  assert.ok(P.report().pcs.length>0,"as medidas ficam para consulta");
  assert.match(await (await get("/admin/hidra?aba=piloto")).text(),/Encerrado/);
  // Sem piloto, o Hacker confirmado bane de novo.
  const h=sha("cheat-depois");
  ass.addSignature(owner,{kind:"hash",value:h,label:"Mod menu Q",severity:"high",autoBan:true});
  const p=player();
  assert.equal(ass.addFiles(p.device(),{files:[{sha256:h,name:"q.exe",path:"C:\\Users\\x\\q.exe",size:1,signer:"",source:"downloads"}]}).banned,true);
  hidra.liftBan(owner,p.id);
  // Começar outro piloto zera.
  assert.equal((await post("/admin/hidra/piloto",{acao:"iniciar"})).status,302);
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_settings WHERE key LIKE 'piloto:%'").n,0);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.pilot.off'"));
  P.stop(owner);
});

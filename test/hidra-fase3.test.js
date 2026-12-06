"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — Fase 3 (dono, 2026-12-05): explicação de cada aviso, print do momento no cartão, selo "em análise até",
// Discord em camadas (grave marca o cargo, médio da partida sai calado, o resto vai num resumo de hora em hora).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-f3-")),"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const X=require("../web/components/hidra-explica");
const {createHttp}=require("../src/http");

let server,base,sOrg,token,device;
const org="5555555555555555702",player="2222222222222225702";
const sent=[];
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=url=>fetch(base+url,{redirect:"manual",headers:{Cookie:sOrg.cookie}});
const api=(url,body)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
const tick=()=>new Promise(r=>setImmediate(r));

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org",true);signIn(player,"Rui Fase",false);
  hidra.setNotifier(async alert=>{sent.push(alert);return true;});
  const {code}=hidra.createPairCode(player);
  token=hidra.pair({code,hwid:{machine:crypto.createHash("sha256").update("hidra:f3").digest("hex")},device_name:"PC-RUI",app_version:"1.0.0"}).token;
  device=store.row("SELECT * FROM hidra_devices WHERE discord_id=?",player);
});
test.after(()=>{hidra.setNotifier(null);server.close();});

test("todo tipo de aviso tem explicação simples e força da prova",()=>{
  const src=fs.readFileSync(path.join(__dirname,"../web/components/hidra.js"),"utf8");
  const block=src.match(/const CODE_LABEL=\{([\s\S]*?)\n\};/)[1];
  const codes=[...block.matchAll(/([A-Z_]{3,}):"/g)].map(m=>m[1]);
  assert.ok(codes.length>70,"lista de códigos lida");
  for(const c of codes){
    const e=X.explain(c);
    assert.ok(e,"sem explicação: "+c);
    assert.ok(["forte","media","fraca"].includes(e.forca),"força inválida: "+c);
    assert.ok(e.oque&&e.inocente&&e.fazer,"explicação incompleta: "+c);
  }
  assert.equal(X.explain("HASH_MATCH").forca,"forte");
  assert.match(X.forcaBadge("HASH_MATCH"),/data-forca="forte">Prova forte</);
  assert.equal(X.explainBlock("NAO_EXISTE"),"","código desconhecido não quebra o cartão");
});

test("cartão do alerta: print do momento, explicação e selo da análise",async()=>{
  const now=Date.now();
  await api("/api/ac/achados",{findings:[{code:"OVERLAY_WINDOW",severity:"high",label:"overlay",detail:"tela.exe"}]});
  const f=store.row("SELECT * FROM hidra_findings WHERE discord_id=? AND code='OVERLAY_WINDOW'",player);
  // Um print 30 s depois do alerta (do mesmo PC) e um de 1 h antes (não serve).
  store.run("INSERT INTO hidra_prints(device_id,discord_id,file,bytes,reason,created_at) VALUES(?,?,?,?,?,?)",device.id,player,"x1.jpg",10,"achado",Number(f.first_seen)+30000);
  store.run("INSERT INTO hidra_prints(device_id,discord_id,file,bytes,reason,created_at) VALUES(?,?,?,?,?,?)",device.id,player,"x0.jpg",10,"periodico",Number(f.first_seen)-3600000);
  const near=store.row("SELECT id FROM hidra_prints WHERE file='x1.jpg'").id;
  hidra.startReview(org,player,{now,minutes:30});
  const page=await (await get("/admin/hidra?aba=alertas")).text();
  assert.ok(page.includes(`class="bh-hd-al-shot" href="/admin/hidra/print/${near}"`),"print do momento dentro do cartão");
  assert.ok(!page.includes(`/admin/hidra/print/${store.row("SELECT id FROM hidra_prints WHERE file='x0.jpg'").id}"`),"print de 1 h antes não entra");
  assert.match(page,/<b>Overlay por cima do jogo<\/b><span class="bh-hd-forca" data-forca="media">Prova média<\/span>/);
  assert.match(page,/<summary>Entender este aviso<\/summary><dl class="bh-hd-explica">/);
  assert.match(page,/<span class="bh-hd-alg-rev"[^>]*>Em análise até \d{2}:\d{2}<\/span>/,"selo da análise no cartão do jogador");
  const prof=await (await get("/admin/hidra/jogador/"+player+"?aba=avisos")).text();
  assert.match(prof,/data-forca="media">Prova média/,"a página do jogador também mostra a força");
  hidra.stopReview(org,player);
});

test("Discord em camadas: grave marca o cargo, médio da partida sai calado, o resto vai no resumo",async()=>{
  sent.length=0;
  hidra.setNotifier(async alert=>{sent.push(alert);return true;}); // zera o "já avisei" (5 min por PC) do teste anterior
  // Grave: sai na hora com mention=true.
  await api("/api/ac/achados",{findings:[{code:"DEADMAN_TRIGGER",severity:"high",label:"panico",detail:"atalho"}]});
  await tick();await tick();
  assert.equal(sent.length,1);
  assert.equal(sent[0].mention,true,"grave marca o cargo da staff");
  assert.match(sent[0].title,/alerta grave/);

  // Resumo: 1ª vez só marca o ponto de partida.
  store.run("DELETE FROM hidra_settings WHERE key='discord_resumo'");
  const t0=Date.now();
  assert.equal(hidra.discordDigest(t0),0);
  // Dois médios fora da partida depois do ponto de partida (não saem na hora).
  const ins=(code,label,at)=>store.run(`INSERT INTO hidra_findings(device_id,discord_id,code,severity,label,detail,dedupe_key,game_id,first_seen,last_seen,data_json,status)
    VALUES(?,?,?,?,?,?,?,NULL,?,?,'{}','open')`,device.id,player,code,"medium",label,"d",crypto.randomUUID(),at,at);
  ins("SERVICE_STOPPED","Serviço parado",t0+1000);
  ins("PREFETCH_EMPTY","Prefetch apagado",t0+2000);
  // Médio da partida (código de partida) não entra no resumo: já saiu na hora.
  ins("GAME_NOT_SEEN","Jogo não visto",t0+3000);
  sent.length=0;
  assert.equal(hidra.discordDigest(t0+30*60000),0,"antes de 1 h não manda");
  const n=hidra.discordDigest(t0+61*60000);
  assert.equal(n,2,"só os médios fora da partida");
  await tick();await tick();
  assert.equal(sent.length,1);
  assert.equal(sent[0].mention,false,"resumo não marca ninguém");
  assert.match(sent[0].title,/resumo: 2 avisos médios fora da partida/);
  assert.match(sent[0].fields[0][1],/2 avisos: Serviço parado · Prefetch apagado/);
  assert.match(sent[0].url,/\/admin\/hidra\?aba=alertas$/);
  // Mesma janela não repete.
  assert.equal(hidra.discordDigest(t0+62*60000),0);
});

test("resumo que falha tenta de novo só depois de 10 min",async()=>{
  hidra.setNotifier(async()=>false);
  const t0=Date.now()+5*3600000;
  store.run("DELETE FROM hidra_settings WHERE key='discord_resumo'");
  hidra.discordDigest(t0);
  store.run(`INSERT INTO hidra_findings(device_id,discord_id,code,severity,label,detail,dedupe_key,game_id,first_seen,last_seen,data_json,status)
    VALUES(?,?,'SERVICE_STOPPED','medium','x','d',?,NULL,?,?,'{}','open')`,device.id,player,crypto.randomUUID(),t0+1000,t0+1000);
  assert.equal(hidra.discordDigest(t0+61*60000),1);
  await tick();await tick();
  assert.ok(hidra.discordFail(),"falha aparece no painel");
  assert.equal(hidra.discordDigest(t0+65*60000),0,"espera 10 min");
  hidra.setNotifier(async a=>{sent.push(a);return true;});
  sent.length=0;
  assert.equal(hidra.discordDigest(t0+72*60000),1,"tenta de novo e manda o mesmo resumo");
  await tick();await tick();
  assert.equal(sent.length,1);
  assert.equal(hidra.discordFail(),null,"deu certo: some o aviso de falha");
});

test("manual da staff: todos os avisos no guia, sem estilo solto",()=>{
  const html=require("../web/components/hidra-manual").manualTab();
  const {CODE_LABEL}=require("../web/components/hidra");
  assert.match(html,/id="manual-guia"/);
  assert.match(html,/Antes do campeonato/);
  for(const label of Object.values(CODE_LABEL))assert.ok(html.includes(label),`falta no guia: ${label}`);
  assert.doesNotMatch(html,/style="/,"CSP: nada de style no HTML");
});

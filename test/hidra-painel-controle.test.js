"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — painel de controle da aba Ao vivo (dono, 2026-12-04): ligar/desligar o Hidra System, teste de menu em
// todos, marcar/tirar suspeito, banir/desbanir pelo controle e limpar o histórico de todos.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-pctl-")),"p.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const V=require("../src/hidra-veredito");
const {createHttp}=require("../src/http");

let server,base,sOrg,sPlayer;
const org="5555555555555556601",ana="2222222222222226601",bia="2222222222222226602",nunca="2222222222222226609";
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");
const get=(url,s=sOrg)=>fetch(base+url,{redirect:"manual",headers:{Cookie:s.cookie}});
const form=(url,fields,s=sOrg)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:s.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:s.csrf,...fields})});
const ctl=(url,fields)=>form(url,{controle:"1",voltar:"/admin/hidra",...fields});
const api=(url,body,token)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
const audited=ev=>Boolean(store.row("SELECT 1 x FROM audit_logs WHERE event=?",ev));
const tokens={};let seq=0;
const beat=who=>api("/api/ac/sinal",{seq:++seq,boot_id:"boot-pctl-0000"+who.slice(-1),app_version:"1.0.0"},tokens[who]);

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org",true);sPlayer=signIn(ana,"Ana Jogadora",false);signIn(bia,"Bia Jogadora",false);signIn(nunca,"Nunca Conectou",false);
  for(const who of [ana,bia]){
    const {code}=hidra.createPairCode(who);
    tokens[who]=hidra.pair({code,hwid:{machine:hex("pc-"+who)},device_name:"PC-"+who.slice(-2),app_version:"1.0.0"}).token;
    await beat(who);
  }
});
test.after(()=>server.close());

test("Ao vivo: dashboard em cima, Controles embaixo, com a regra do ban automático à vista",async()=>{
  const page=await (await get("/admin/hidra")).text();
  const dash=page.indexOf("bh-hd-heroes"),ctlAt=page.indexOf('id="controles"');
  assert.ok(dash>0&&ctlAt>dash,"Controles vêm depois do dashboard");
  assert.match(page,/Hidra System <b>LIGADO<\/b>/);
  assert.match(page,/Desligar Hidra System/);
  assert.doesNotMatch(page,/Iniciar Hidra System/,"só o botão que faz sentido agora");
  assert.match(page,/Sem certeza = Suspeito, nunca ban automático/);
  assert.match(page,/Limpar histórico de todos/);
  assert.match(page,/Teste de menu em todos/);
  assert.match(page,/<option value="2222222222222226601"[^>]*>Ana Jogadora/,"lista de jogadores para escolher");
  assert.doesNotMatch(page,/Nunca Conectou/,"só quem já conectou o Hidra");
  assert.doesNotMatch(await (await get("/admin/hidra?aba=acoes")).text(),/Apagar dados/,"caixa antiga saiu das Ações");
});

test("Desligar e Iniciar Hidra System: o app recebe paused, o estado aparece e vai para a auditoria",async()=>{
  const off=await ctl("/admin/hidra/pausar",{acao:"parar"});
  assert.equal(off.status,302);
  assert.equal(off.headers.get("location"),"/admin/hidra?feito=desligado#controles");
  assert.equal(hidra.isPaused(),true);
  assert.equal((await (await beat(ana)).json()).paused,true,"o app para de conferir");
  const page=await (await get("/admin/hidra?feito=desligado")).text();
  assert.match(page,/Hidra System <b>DESLIGADO<\/b>/);
  assert.match(page,/Desligado por Org/);
  assert.match(page,/Iniciar Hidra System/);
  assert.doesNotMatch(page,/Desligar Hidra System/);
  assert.match(page,/Hidra System desligado\. Os apps só mandam sinal/,"aviso do que foi feito");
  assert.match(page,/Inicie o Hidra System para mandar o teste de menu/);
  assert.ok(audited("hidra.paused"));
  const on=await ctl("/admin/hidra/pausar",{acao:"retomar"});
  assert.equal(on.headers.get("location"),"/admin/hidra?feito=ligado#controles");
  assert.equal(hidra.isPaused(),false);
  assert.equal((await (await beat(ana)).json()).paused,false);
  assert.match(await (await get("/admin/hidra")).text(),/Hidra System <b>LIGADO<\/b>[\s\S]*Ligado por Org/);
  assert.ok(audited("hidra.resumed"));
});

test("Teste de menu em todos: só com o sistema ligado, um por PC conectado, sem passar por cima de outro pedido",async()=>{
  await beat(ana);await beat(bia);
  store.run("UPDATE hidra_devices SET command=NULL");
  const biaDev=store.row("SELECT id FROM hidra_devices WHERE discord_id=?",bia).id;
  hidra.requestCommand(org,biaDev,"print");
  hidra.setPaused(org,true);
  assert.equal((await ctl("/admin/hidra/teste-menu-todos",{})).status,409,"desligado: não manda");
  assert.equal(store.row("SELECT command FROM hidra_devices WHERE discord_id=?",ana).command,null);
  hidra.setPaused(org,false);
  store.run("UPDATE hidra_devices SET command=NULL WHERE discord_id=?",ana); // o retomar põe teste só em quem tem jogo aberto
  const r=await ctl("/admin/hidra/teste-menu-todos",{});
  assert.equal(r.status,302);
  assert.equal(r.headers.get("location"),"/admin/hidra?feito=menu-1#controles");
  assert.equal(store.row("SELECT command FROM hidra_devices WHERE discord_id=?",ana).command,"teste-menu");
  assert.equal(store.row("SELECT command FROM hidra_devices WHERE discord_id=?",bia).command,"print","pedido anterior fica");
  assert.equal((await (await beat(ana)).json()).command,"teste-menu","o app recebe o mesmo comando de sempre");
  assert.match(await (await get("/admin/hidra?feito=menu-1")).text(),/Teste de menu enviado para <b>1<\/b> PC\(s\)/);
  assert.ok(audited("hidra.command.teste-menu.todos"));
  store.run("UPDATE hidra_devices SET command=NULL");
});

test("Marcar suspeito: vira Suspeito no veredito, na fila, na tabela e no perfil; Tirar suspeita desfaz",async()=>{
  assert.equal(V.verdictOf(ana).verdict,"limpo");
  assert.equal((await ctl("/admin/hidra/suspeito",{acao:"marcar",discord_id:ana,motivo:"x"})).status,400,"motivo curto");
  assert.equal((await ctl("/admin/hidra/suspeito",{acao:"marcar",discord_id:nunca,motivo:"nunca conectou"})).status,404,"só jogador do Hidra");
  const bad=await form("/admin/hidra/suspeito",{acao:"marcar",discord_id:ana,motivo:"mira estranha",csrf:"0".repeat(64)});
  assert.equal(bad.status,403,"sem CSRF não marca");
  const r=await ctl("/admin/hidra/suspeito",{acao:"marcar",discord_id:ana,motivo:"mira estranha na final",voltar:"/admin/hidra?alvo="+ana});
  assert.equal(r.headers.get("location"),"/admin/hidra?alvo="+ana+"&feito=suspeito#controles");
  const v=V.verdictOf(ana);
  assert.equal(v.verdict,"suspeito");
  assert.equal(v.manual.reason,"mira estranha na final");
  assert.equal(v.reasons[0].code,V.MANUAL_CODE);
  assert.ok(V.reviewQueue().some(x=>x.discord_id===ana),"entra na Fila de revisão");
  assert.equal(V.summary().suspeito,1);
  assert.equal((await ctl("/admin/hidra/suspeito",{acao:"marcar",discord_id:ana,motivo:"de novo"})).status,409,"não marca duas vezes");
  const live=await (await get("/admin/hidra?alvo="+ana)).text();
  assert.match(await (await get("/admin/hidra/jogador/"+ana)).text(),/data-v="suspeito"/,"selo na página do jogador (a tabela de PCs saiu do Ao vivo)");
  assert.match(live,/Tirar suspeita/,"o botão vira Tirar suspeita");
  assert.match(live,/mira estranha na final/);
  assert.match(await (await get("/admin/hidra?aba=fila")).text(),/Marcado suspeito pela staff · mira estranha na final/);
  const profile=await (await get("/admin/hidra/jogador/"+ana)).text();
  assert.match(profile,/data-v="suspeito"/);
  assert.match(profile,/Suspeito de cheater<\/b> \(marcado pela staff/);
  assert.ok(audited("hidra.suspect"));
  // Quem não é da organização não marca nada.
  await form("/admin/hidra/suspeito",{acao:"tirar",discord_id:ana},sPlayer);
  assert.ok(V.suspectOf(ana),"jogador comum não tira a suspeita");
  assert.equal((await ctl("/admin/hidra/suspeito",{acao:"tirar",discord_id:ana,voltar:"/admin/hidra?alvo="+ana})).status,302);
  assert.equal(V.verdictOf(ana).verdict,"limpo");
  assert.match(await (await get("/admin/hidra?alvo="+ana)).text(),/Marcar suspeito/,"volta a Marcar suspeito");
  assert.equal((await ctl("/admin/hidra/suspeito",{acao:"tirar",discord_id:ana})).status,404);
  assert.ok(audited("hidra.unsuspect"));
  // "Liberar" da fila também tira a suspeita marcada à mão.
  V.markSuspect(org,bia,"teste da fila");
  V.release(org,bia);
  assert.equal(V.verdictOf(bia).verdict,"limpo");
  assert.equal(V.suspectOf(bia),null);
});

test("Banir pelo controle vira Desbanir; desbanir tira o bloqueio (o app confere a cada 20 s)",async()=>{
  let page=await (await get("/admin/hidra?alvo="+bia)).text();
  assert.match(page,/Banir jogador/);
  assert.doesNotMatch(page,/>Desbanir</);
  const r=await ctl("/admin/hidra/banir",{discord_id:bia,motivo:"Cheat Engine aberto",voltar:"/admin/hidra?alvo="+bia});
  assert.equal(r.headers.get("location"),"/admin/hidra?alvo="+bia+"&feito=banido#controles");
  assert.ok(hidra.activeBan({discordId:bia}));
  assert.equal(V.verdictOf(bia).verdict,"detectado");
  page=await (await get("/admin/hidra?alvo="+bia)).text();
  assert.match(page,/>Desbanir</,"o botão vira Desbanir");
  assert.match(page,/volta ao normal sozinho em até 20 s/);
  assert.doesNotMatch(page,/Banir jogador/);
  assert.match(page,/Banido: a suspeita não muda nada/);
  const back=await ctl("/admin/hidra/desbanir",{discord_id:bia,voltar:"/admin/hidra?alvo="+bia});
  assert.equal(back.headers.get("location"),"/admin/hidra?alvo="+bia+"&feito=desbanido#controles");
  assert.equal(hidra.activeBan({discordId:bia}),null);
  assert.equal((await beat(bia)).status,200,"o app do jogador volta a ser aceito");
  assert.match(await (await get("/admin/hidra?alvo="+bia)).text(),/Banir jogador/);
  assert.ok(audited("hidra.ban")&&audited("hidra.unban"));
});

test("Limpar histórico de todos pelo controle: pede LIMPAR, apaga o coletado e mantém suspeita e banimento",async()=>{
  await api("/api/ac/achados",{findings:[{code:"PROCESS_MATCH",severity:"high",label:"X",detail:"x.exe"}]},tokens[ana]);
  assert.ok(store.row("SELECT COUNT(*) n FROM hidra_findings").n>0);
  V.markSuspect(org,ana,"segue suspeito");
  hidra.ban(org,bia,"segue banido");
  assert.equal((await ctl("/admin/hidra/limpar",{confirmar:"sim"})).status,400);
  const r=await ctl("/admin/hidra/limpar",{confirmar:"LIMPAR"});
  assert.equal(r.headers.get("location"),"/admin/hidra?feito=limpo#controles");
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings").n,0);
  assert.ok(V.suspectOf(ana),"suspeita continua");
  assert.ok(hidra.activeBan({discordId:bia}),"banimento continua");
  assert.ok(audited("hidra.wipe"));
});

test("Nada bane sozinho fora do Hacker confirmado: alerta grave só deixa Suspeito",async()=>{
  hidra.liftBan(org,bia);
  await beat(bia);
  await api("/api/ac/achados",{findings:[{code:"PROCESS_MATCH",severity:"high",label:"Cheat Engine",detail:"cheatengine.exe"}]},tokens[bia]);
  assert.equal(hidra.activeBan({discordId:bia}),null,"não baniu");
  assert.equal(V.verdictOf(bia).verdict,"suspeito");
});

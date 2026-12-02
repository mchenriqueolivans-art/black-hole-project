"use strict";
// Hidra AC pelo servidor HTTP de verdade: app (/api/ac/*), página do jogador e painel (2026-12-01).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-hidra-")),"h.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const {createHttp}=require("../src/http");

const ana="2222222222222222201",org="5555555555555555501";
let server,base,sAna,sOrg;
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const form=(url,who,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:who.cookie,"Content-Type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({...fields,csrf:who.csrf})});
const api=(url,body,token)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sAna=signIn(ana,"Ana",false);sOrg=signIn(org,"Org",true);
});
test.after(()=>server.close());

test("fluxo completo: código no site → app pareia, manda sinal, achado e print → staff vê e banir derruba o app",async()=>{
  // Sem login, /hidra leva ao Discord.
  const anon=await get("/hidra");
  assert.equal(anon.status,302);
  assert.match(anon.headers.get("location"),/^\/entrar/);
  const page=await get("/hidra",sAna);
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/Hidra AC/);
  assert.match(html,/Prints da tela/,"o jogador é avisado dos prints");
  // CSRF errado não gera código.
  const bad=await fetch(base+"/hidra/codigo",{method:"POST",redirect:"manual",headers:{Cookie:sAna.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:"csrf="+"0".repeat(64)});
  assert.equal(bad.status,403);
  const gen=await form("/hidra/codigo",sAna,{});
  const code=/data-hidra-code>([A-Z2-9]{4}-[A-Z2-9]{4})</.exec(await gen.text())?.[1];
  assert.ok(code,"código aparece na página");

  const paired=await api("/api/ac/parear",{code,hwid:{machine:hex("m1"),board:hex("b1"),disk:hex("d1")},device_name:"PC-ANA",app_version:"1.0.0",build_hash:hex("exe")});
  assert.equal(paired.status,200);
  const {token,player,policy}=await paired.json();
  assert.equal(player.discord_id,ana);
  assert.equal(policy.required_services.length,8);
  assert.ok(policy.signatures.devices.length>0,"política traz assinaturas de aparelhos");

  const pol=await fetch(base+"/api/ac/politica",{headers:{Authorization:"Bearer "+token}});
  assert.equal(pol.status,200);
  assert.equal((await fetch(base+"/api/ac/politica")).status,401);

  const beat=await api("/api/ac/sinal",{seq:1,boot_id:"boot-http-0001",state:"protegido",app_version:"1.0.0",game:{id:"superhero",running:true},
    services:[{name:"DiagTrack",running:false,start:"disabled"}],admin:true},token);
  assert.equal(beat.status,200);
  assert.equal((await beat.json()).command,null);
  assert.equal((await api("/api/ac/sinal",{seq:1,boot_id:"boot-http-0001"},token)).status,409);

  const found=await api("/api/ac/achados",{boot_id:"boot-http-0001",findings:[{code:"DRIVER_MATCH",severity:"high",label:"Driver do Cheat Engine",detail:"dbk64.sys"}]},token);
  assert.deepEqual(await found.json(),{ok:true,accepted:1});

  const jpeg=Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(400,9)]);
  const shot=await fetch(base+"/api/ac/print",{method:"POST",headers:{"Content-Type":"image/jpeg",Authorization:"Bearer "+token,"X-AC-Reason":"achado"},body:jpeg});
  assert.equal(shot.status,200);
  const {id:printId}=await shot.json();
  const notJpeg=await fetch(base+"/api/ac/print",{method:"POST",headers:{"Content-Type":"text/plain",Authorization:"Bearer "+token},body:"oi"});
  assert.equal(notJpeg.status,415);

  // Jogador comum não abre o painel nem o print.
  assert.notEqual((await get("/admin/hidra",sAna)).status,200);
  assert.notEqual((await get("/admin/hidra/print/"+printId,sAna)).status,200);
  // Staff vê ao vivo, alerta e print.
  const live=await (await get("/admin/hidra",sOrg)).text();
  assert.match(live,/Ana/);
  assert.match(live,/Alerta/);
  assert.match(live,/DiagTrack/);
  const alerts=await (await get("/admin/hidra?aba=alertas",sOrg)).text();
  assert.match(alerts,/Driver suspeito carregado/);
  const img=await get("/admin/hidra/print/"+printId,sOrg);
  assert.equal(img.status,200);
  assert.equal(img.headers.get("content-type"),"image/jpeg");
  assert.ok(Buffer.from(await img.arrayBuffer()).equals(jpeg));

  // Staff pede print: o próximo sinal leva o comando.
  // (O painel não tem mais botão "Print agora": tudo é automático. O comando segue existindo na API.)
  const deviceId=String(require("../src/hidra-ac").authDevice("Bearer "+token).id);
  assert.equal((await form("/admin/hidra/comando",sOrg,{device_id:deviceId,comando:"print"})).status,302);
  assert.equal((await (await api("/api/ac/sinal",{seq:2,boot_id:"boot-http-0001"},token)).json()).command,"print");

  // Banir pela página do jogador derruba o app; tirar o banimento devolve.
  const detail=await (await get("/admin/hidra/jogador/"+ana+"?aba=acoes",sOrg)).text();
  assert.match(detail,/Banir conta e PCs/);
  // Página do jogador em tela cheia: sem menu lateral, com Voltar e Marcar como cheater no topo.
  assert.doesNotMatch(detail,/bh-adm-side/);
  assert.match(detail,/bh-adm-shell--full/);
  assert.match(detail,/href="\/admin\/hidra\?aba=jogadores"[^>]*>← Voltar/);
  assert.match(detail,/aba=acoes#banimento"[^>]*>Marcar como cheater/);
  // Abas do jogador (dono, 2026-12-02): registro com horário, prints e avisos separados.
  const tempo=await (await get("/admin/hidra/jogador/"+ana,sOrg)).text();
  assert.match(tempo,/class="bh-hd-log"/);assert.match(tempo,/Pareou o PC/);assert.match(tempo,/\[\d{2}\/\d{2} \d{2}:\d{2}:\d{2}\]/);
  assert.match(await (await get("/admin/hidra/jogador/"+ana+"?aba=prints",sOrg)).text(),/Prints \(últimos 7 dias\)/);
  assert.match(await (await get("/admin/hidra/jogador/"+ana+"?aba=avisos",sOrg)).text(),/<h2>Avisos<\/h2>/);
  assert.equal((await form("/admin/hidra/banir",sOrg,{discord_id:ana,motivo:"Cheat Engine na final",voltar:"/admin/hidra/jogador/"+ana})).status,302);
  const banned=await api("/api/ac/sinal",{seq:3,boot_id:"boot-http-0001"},token);
  assert.equal(banned.status,403);
  const bannedBody=await banned.json();
  assert.equal(bannedBody.error,"banned");
  assert.equal(bannedBody.ban.reason,"Cheat Engine na final","o app recebe o motivo e o id para a tela de banimento");
  assert.ok(Number.isInteger(bannedBody.ban.id)&&/^\d{4}-/.test(bannedBody.ban.since));
  assert.match(await (await get("/hidra",sAna)).text(),/banida do Hidra AC/);
  await form("/admin/hidra/desbanir",sOrg,{discord_id:ana});
  assert.equal((await api("/api/ac/sinal",{seq:4,boot_id:"boot-http-0001"},token)).status,200);

  // O jogador desconecta o PC pelo site: o app recebe 401 revoked.
  await form("/hidra/desconectar",sAna,{device_id:deviceId});
  const gone=await api("/api/ac/sinal",{seq:5,boot_id:"boot-http-0001"},token);
  assert.equal(gone.status,401);
  assert.equal((await gone.json()).error,"revoked");
});

test("banimento avisa os outros PCs conectados (v1.10): nome, motivo e volta ao Discord, por 10 min",async()=>{
  const pairAs=async(id,name,n)=>{
    const who=signIn(id,name,false);
    const code=/data-hidra-code>([A-Z2-9]{4}-[A-Z2-9]{4})</.exec(await (await form("/hidra/codigo",who,{})).text())[1];
    const r=await (await api("/api/ac/parear",{code,hwid:{machine:hex("m"+n),board:hex("b"+n),disk:hex("d"+n)},device_name:"PC-"+name,app_version:"1.8.0",build_hash:hex("exe")})).json();
    return r.token;
  };
  const bia="2222222222222222277",caio="2222222222222222288";
  const tBia=await pairAs(bia,"Bia",7),tCaio=await pairAs(caio,"Caio",8);
  const beat=async(t,seq)=>(await api("/api/ac/sinal",{seq,boot_id:"boot-aviso-"+t.slice(0,8),app_version:"1.8.0"},t)).json();
  assert.equal((await beat(tBia,1)).ban_notice,undefined,"sem banimento recente: nada");
  await form("/admin/hidra/banir",sOrg,{discord_id:caio,motivo:"Aimbot na semifinal",voltar:"/admin/hidra"});
  const n=(await beat(tBia,2)).ban_notice;
  assert.equal(n.name,"Caio");
  assert.equal(n.reason,"Aimbot na semifinal");
  assert.ok(Number.isInteger(n.id)&&/^\d{4}-/.test(n.at));
  assert.match(n.message,/Discord/);
  // A conta banida recebe o 403 de sempre (a própria tela de banido), não o aviso.
  assert.equal((await api("/api/ac/sinal",{seq:1,boot_id:"boot-aviso-caio0001",app_version:"1.8.0"},tCaio)).status,403);
  // Passados 10 min, o aviso some.
  const H=require("../src/hidra-ac");
  const dev=H.authDevice("Bearer "+tBia);
  assert.equal(H.heartbeat(dev,{seq:3,boot_id:"boot-aviso-"+tBia.slice(0,8),app_version:"1.8.0"},{now:Date.now()+11*60000}).ban_notice,undefined);
  // Banimento tirado: o aviso some também.
  await form("/admin/hidra/desbanir",sOrg,{discord_id:caio});
  assert.equal((await beat(tBia,4)).ban_notice,undefined);
});

test("API do app: código errado, JSON inválido, rota desconhecida e limite por IP",async()=>{
  assert.equal((await api("/api/ac/parear",{code:"AAAA-AAAA",hwid:{machine:hex("x")},app_version:"1.0.0"})).status,400);
  const raw=await fetch(base+"/api/ac/parear",{method:"POST",headers:{"Content-Type":"application/json"},body:"{nao é json"});
  assert.equal(raw.status,400);
  assert.equal((await fetch(base+"/api/ac/qualquer",{method:"POST"})).status,404);
  let last=0;
  for(let i=0;i<12;i++)last=(await api("/api/ac/parear",{code:"BBBB-BBBB",hwid:{machine:hex("y")},app_version:"1.0.0"})).status;
  assert.equal(last,429);
});

test("menu: o item Hidra AC aparece só para a organização e abre o painel",async()=>{
  const member=await (await get("/minha-conta",sAna)).text();
  assert.doesNotMatch(member,/>Hidra AC</);
  const org=await (await get("/minha-conta",sOrg)).text();
  assert.match(org,/href="\/admin\/hidra"[^>]*>Hidra AC</);
});

test("aba Telas mostra o último print de cada PC e marca tela preta",async()=>{
  // Pareia direto pelo módulo (o teste anterior esgotou o limite de pareamento por IP de propósito).
  const hidra=require("../src/hidra-ac");
  const {code}=hidra.createPairCode(org);
  const {token}=hidra.pair({code,hwid:{machine:hex("tela")},device_name:"PC-TELA",app_version:"1.0.0"});
  await api("/api/ac/sinal",{seq:1,boot_id:"boot-tela-0001",state:"protegido",game:{id:"valorant",running:true}},token);
  const jpeg=Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(300,3)]);
  const up=await fetch(base+"/api/ac/print",{method:"POST",headers:{"Content-Type":"image/jpeg",Authorization:"Bearer "+token,"X-AC-Reason":"periodico","X-AC-Note":"tela-preta"},body:jpeg});
  assert.equal(up.status,200);
  const html=await (await get("/admin/hidra?aba=telas",sOrg)).text();
  assert.match(html,/Telas dos jogadores/);
  assert.match(html,/PC-TELA|Org/);
  assert.match(html,/bloqueou a captura/);
  assert.match(html,/hidra-painel\.js/,"atualiza sozinha");
  const pol=await (await fetch(base+"/api/ac/politica",{headers:{Authorization:"Bearer "+token}})).json();
  assert.equal(pol.policy.print_only_in_game,true);
  assert.equal(pol.policy.print_minutes_in_game,1);
  assert.equal(pol.policy.scan_seconds_in_game,30,"conferência automática mais frequente na partida");
  assert.equal(pol.policy.auto_fix_services,true,"o app liga os serviços sozinho");
});

test("o site não entrega o app: só pelo Discord (dono, 2026-12-02)",async()=>{
  const {installerDir}=require("../src/routes/hidra");
  const dir=installerDir();fs.mkdirSync(dir,{recursive:true});
  const whole=Buffer.alloc(1000,1);
  fs.writeFileSync(path.join(dir,"HidraAC.exe"),whole);
  const r=await get("/hidra/baixar",sAna);
  assert.notEqual(r.headers.get("content-type"),"application/octet-stream","nunca serve o instalador");
  assert.ok(!r.headers.get("content-disposition"),"nada de anexo");
  const html=await (await get("/hidra",sAna)).text();
  assert.match(html,/Discord da BLACK HOLE/);
  assert.doesNotMatch(html,/href="\/hidra\/baixar/,"sem link de download");
  // Link secreto postado no Discord: só com o token certo, com login, e fica na auditoria.
  const token="abcDEF123_-abcDEF123_-xyz";
  assert.equal((await get("/hidra/baixar/"+token,sAna)).status,404,"sem a variável configurada, nada");
  process.env.HIDRA_DOWNLOAD_TOKEN=token;
  try{
    assert.equal((await get("/hidra/baixar/errado-errado-errado-errado",sAna)).status,404,"token errado");
    const anon=await get("/hidra/baixar/"+token);
    assert.equal(anon.status,302,"sem login vai para o login");
    const panel=await (await get("/hidra/baixar/"+token,sAna)).text();
    assert.match(panel,new RegExp(`href="/hidra/baixar/${token}/arquivo"`),"painel com o botão de baixar");
    assert.match(panel,/Copiar código/,"explica que o código sai da sala");
    const pub=await (await get("/hidra/baixar")).text();
    assert.match(pub,/Discord da BLACK HOLE/,"sem link: painel diz onde pegar");
    assert.doesNotMatch(pub,/\/arquivo/);
    assert.doesNotMatch(html,/action="\/hidra\/codigo"/,"o código não sai mais do /hidra");
    assert.equal((await get("/hidra/baixar/errado-errado-errado-errado/arquivo",sAna)).status,404);
    const ok=await get("/hidra/baixar/"+token+"/arquivo",sAna);
    assert.equal(ok.status,200);
    assert.equal(ok.headers.get("content-disposition"),'attachment; filename="HidraAC.exe"');
    assert.ok(Buffer.from(await ok.arrayBuffer()).equals(whole));
    assert.ok(require("../src/store").row("SELECT 1 x FROM audit_logs WHERE event='hidra.download'"),"download registrado");
  }finally{delete process.env.HIDRA_DOWNLOAD_TOKEN;fs.rmSync(path.join(dir,"HidraAC.exe"));}
});

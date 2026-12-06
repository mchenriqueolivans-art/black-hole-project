"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0"; // testes antigos usam apps 1.0–1.8
// Hidra AC — segurança (dono, 2026-12-02): prints/telagens criptografados no disco, auditoria de ações e
// acessos da staff, e o comando "teste de menu".
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-seg-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
delete process.env.HIDRA_DATA_KEY;
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const telagem=require("../src/hidra-telagem");
const seal=require("../src/hidra-crypto");
const {createHttp}=require("../src/http");

let server,base,sOrg,sPlayer,token,device;
const org="5555555555555555601",player="2222222222222225601";
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");
const get=(url,s=sOrg)=>fetch(base+url,{redirect:"manual",headers:{Cookie:s.cookie}});
const form=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...fields,csrf:sOrg.csrf})});
const jpeg=fill=>Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(500,fill),Buffer.from([0xFF,0xD9])]);
const report=name=>zlib.gzipSync(JSON.stringify({reason:"pedido",sections:{usn:[{t:"2026-12-02T01:00:00Z",name,reason:"FILE_DELETE"}]}}));
const KEY=crypto.randomBytes(32).toString("hex");

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org Chefe",true);sPlayer=signIn(player,"Rui Jogador",false);
  const {code}=hidra.createPairCode(player);
  token=hidra.pair({code,hwid:{machine:hex("seg")},device_name:"PC-RUI",app_version:"1.0.0"}).token;
  device=hidra.authDevice("Bearer "+token);
});
test.after(()=>server.close());

test("criptografia: sem chave grava como antes; com chave o arquivo no disco não abre sem ela, e o painel abre",async()=>{
  // Sem chave: arquivo antigo, em claro.
  hidra.noteAsk(device.id,"print");
  const oldPrint=hidra.savePrint(device,jpeg(1),{reason:"pedido"});
  const oldReport=telagem.saveReport(device,report("antigo.exe"));
  assert.equal(fs.readFileSync(hidra.printFile(oldPrint.id).full)[0],0xFF,"sem chave continua JPEG puro");
  assert.equal(seal.enabled(),false);
  assert.match(await (await get("/admin/hidra?aba=auditoria")).text(),/NÃO estão criptografados/);

  // Com chave: disco cifrado.
  process.env.HIDRA_DATA_KEY=KEY;
  assert.equal(seal.enabled(),true);
  hidra.noteAsk(device.id,"print");
  const newPrint=hidra.savePrint(device,jpeg(7),{reason:"pedido"});
  const raw=fs.readFileSync(hidra.printFile(newPrint.id).full);
  assert.equal(raw.subarray(0,4).toString(),"HAC1");
  assert.equal(raw.includes(Buffer.alloc(64,7)),false,"o conteúdo do print não aparece no disco");
  hidra.noteAsk(device.id,"report");
  const newReport=telagem.saveReport(device,report("segredo-do-jogador.exe"));
  const repRow=store.row("SELECT file FROM hidra_reports WHERE id=?",newReport.id);
  const repRaw=fs.readFileSync(path.join(telagem.dir(),repRow.file));
  assert.equal(repRaw.subarray(0,4).toString(),"HAC1");
  assert.throws(()=>zlib.gunzipSync(repRaw),"não é mais um gzip legível");

  // O painel entrega decifrado; arquivos antigos (sem prefixo) continuam abrindo.
  const served=Buffer.from(await (await get("/admin/hidra/print/"+newPrint.id)).arrayBuffer());
  assert.deepEqual(served,jpeg(7));
  assert.deepEqual(Buffer.from(await (await get("/admin/hidra/print/"+oldPrint.id)).arrayBuffer()),jpeg(1));
  assert.equal(telagem.loadReport(newReport.id).data.sections.usn[0].name,"segredo-do-jogador.exe");
  assert.equal(telagem.loadReport(oldReport.id).data.sections.usn[0].name,"antigo.exe");
  assert.match(await (await get("/admin/hidra?aba=auditoria")).text(),/criptografados no servidor/);

  // Chave errada ou ausente: não abre, e não derruba o site.
  process.env.HIDRA_DATA_KEY=crypto.randomBytes(32).toString("hex");
  assert.equal(hidra.readPrint(newPrint.id),null);
  assert.equal(telagem.loadReport(newReport.id),null);
  assert.equal((await get("/admin/hidra/print/"+newPrint.id)).status,404);
  delete process.env.HIDRA_DATA_KEY;
  assert.equal(hidra.readPrint(newPrint.id),null);
  // Arquivo adulterado (1 byte trocado) é recusado pela autenticação do AES-GCM.
  process.env.HIDRA_DATA_KEY=KEY;
  const full=hidra.printFile(newPrint.id).full,bad=Buffer.from(raw);bad[bad.length-1]^=1;
  fs.writeFileSync(full,bad);
  assert.equal(hidra.readPrint(newPrint.id),null);
  fs.writeFileSync(full,raw);
  assert.ok(hidra.readPrint(newPrint.id));
});

test("auditoria: registra quem abriu perfil, print e telagem (1x a cada 10 min) e as ações; jogador não vê",async()=>{
  const printId=store.row("SELECT id FROM hidra_prints ORDER BY id DESC LIMIT 1").id;
  const reportId=store.row("SELECT id FROM hidra_reports ORDER BY id DESC LIMIT 1").id;
  for(let i=0;i<3;i++){
    await get("/admin/hidra/jogador/"+player);
    await (await get("/admin/hidra/print/"+printId)).arrayBuffer();
    await get("/admin/hidra/telagem/"+reportId);
  }
  const views=store.all("SELECT event,actor,metadata FROM audit_logs WHERE event LIKE 'hidra.view.%' ORDER BY id");
  // O teste anterior já tinha aberto prints: mesmo assim, cada tipo de acesso fica com um registro só.
  assert.equal(views.length,3,"acessos repetidos contam uma vez cada tipo");
  for(const v of views.slice(-3)){assert.equal(v.actor,org);assert.equal(v.metadata,player);}
  assert.deepEqual(views.slice(-3).map(v=>v.event).sort(),["hidra.view.player","hidra.view.print","hidra.view.report"]);

  assert.equal((await form("/admin/hidra/banir",{discord_id:player,motivo:"Teste de auditoria",voltar:"/admin/hidra"})).status,302);
  assert.equal((await form("/admin/hidra/desbanir",{discord_id:player,voltar:"/admin/hidra"})).status,302);
  const page=await (await get("/admin/hidra?aba=auditoria")).text();
  for(const t of [/Org Chefe/,/Abriu o perfil/,/Viu print/,/Abriu telagem/,/Baniu/,/Tirou banimento/,/Rui Jogador/,/Teste de auditoria/])assert.match(page,t);
  const acessos=await (await get("/admin/hidra?aba=auditoria&tipo=acessos")).text();
  assert.match(acessos,/Abriu o perfil/);assert.doesNotMatch(acessos,/>Baniu</);
  const acoes=await (await get("/admin/hidra?aba=auditoria&tipo=acoes")).text();
  assert.match(acoes,/>Baniu</);assert.doesNotMatch(acoes,/Abriu o perfil/);
  // Jogador comum não entra no painel.
  const denied=await get("/admin/hidra?aba=auditoria",sPlayer);
  assert.notEqual(denied.status,200);
});

test("teste de menu: a staff pede, o app recebe o comando uma vez e o resultado vira aviso",async()=>{
  const api=(url,body)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
  await api("/api/ac/sinal",{seq:1,boot_id:"boot-seg-00001",app_version:"1.0.0",game:{id:"fivem",pid:10}});
  // Botões ficam na aba Ações (dono, 2026-12-02): no painel geral e na página do jogador; nada solto no topo.
  const acoes=await (await get("/admin/hidra/jogador/"+player+"?aba=acoes")).text();
  assert.ok(acoes.includes('name="comando" value="teste-menu"'),"botão do teste de menu na aba Ações do jogador");
  assert.match(acoes,/Banir conta e PCs/);assert.match(acoes,/Limpar histórico deste jogador/);
  assert.ok(!(await (await get("/admin/hidra/jogador/"+player+"?aba=pc")).text()).includes('value="teste-menu"'),"aba PC sem botão");
  // Aba Ações geral saiu do menu (dono, 2026-12-04: "já temos tudo no Ao vivo").
  const aoVivo=await (await get("/admin/hidra")).text();
  assert.ok(!aoVivo.includes('href="/admin/hidra?aba=acoes"'),"sem a aba Ações no menu");
  assert.match(aoVivo,/Desligar Hidra System|Iniciar Hidra System/,"ligar/desligar no Ao vivo");assert.match(aoVivo,/Limpar histórico de todos/,"limpar tudo nos Controles");assert.match(aoVivo,/Teste de menu em todos/,"teste de menu em todos no Ao vivo");
  assert.ok(!(await (await get("/admin/hidra?aba=alertas")).text()).includes('action="/admin/hidra/pausar"'),"topo das outras abas sem botões");
  assert.equal((await form("/admin/hidra/comando",{device_id:device.id,comando:"teste-menu",voltar:"/admin/hidra/jogador/"+player+"?aba=acoes"})).status,302);
  assert.match(await (await get("/admin/hidra/jogador/"+player+"?aba=acoes")).text(),/Teste de menu pedido/);
  assert.equal((await form("/admin/hidra/comando",{device_id:device.id,comando:"formatar",voltar:"/admin/hidra"})).status,400);
  assert.equal((await (await api("/api/ac/sinal",{seq:2,boot_id:"boot-seg-00001",app_version:"1.0.0"})).json()).command,"teste-menu");
  assert.equal((await (await api("/api/ac/sinal",{seq:3,boot_id:"boot-seg-00001",app_version:"1.0.0"})).json()).command,null,"entregue uma vez só");
  assert.ok(hidra.policy().menu_probe_keys.includes("Insert"));
  const r=await api("/api/ac/achados",{findings:[{code:"MENU_PROBE",severity:"high",label:"Menu apareceu ao apertar Insert",detail:"janela nova: overlay.exe",
    data:{keys:[{key:"Insert",diff_pct:18.4,new_windows:[{exe:"overlay.exe",class:"ImGui Platform"}]}]}}]});
  assert.equal(r.status,200);
  const f=store.row("SELECT code,severity FROM hidra_findings WHERE code='MENU_PROBE'");
  assert.deepEqual({...f},{code:"MENU_PROBE",severity:"high"});
  assert.match(await (await get("/admin/hidra?aba=alertas")).text(),/Teste de menu/);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.command.teste-menu' AND actor=?",org));
});

// ---- leitura global de segurança (2026-12-02): tetos por PC, limpeza do banco e app sem impressão digital ----
function newDevice(tag){
  const id="22222222222222256"+tag;
  community.syncDiscordProfile({id,username:"teto"+tag,global_name:"Teto "+tag,avatar:null});
  const {code}=hidra.createPairCode(id);
  const tk=hidra.pair({code,hwid:{machine:hex("teto"+tag)},device_name:"PC-TETO"+tag,app_version:"1.0.0"}).token;
  return {id,device:hidra.authDevice("Bearer "+tk),token:tk};
}

test("tetos por PC: prints, achados, telagens e arquivos param de ser guardados e viram o alerta APP_FLOOD",()=>{
  const T=Date.now();
  const a=newDevice("10");
  // 120 prints "achado" em uma hora passam (5 s entre eles); o 121º é recusado. Auditoria 2026-12-06: "pedido" só
  // pula o intervalo quando o site pediu (sinal com comando), "achado" também tem intervalo mínimo.
  for(let i=0;i<120;i++)hidra.savePrint(a.device,jpeg(2),{reason:"achado",now:T+i*5000});
  hidra.noteAsk(a.device.id,"print",T+600000);
  assert.throws(()=>hidra.savePrint(a.device,jpeg(2),{reason:"pedido",now:T+600000}),e=>e.status===429);
  assert.throws(()=>hidra.savePrint(a.device,jpeg(2),{reason:"achado",now:T+605000}),e=>e.status===429);
  assert.ok(store.row("SELECT 1 x FROM hidra_findings WHERE device_id=? AND code='APP_FLOOD'",a.device.id));
  const T2=T+600000+3600000;
  hidra.noteAsk(a.device.id,"teste-menu",T2);
  assert.ok(hidra.savePrint(a.device,jpeg(2),{reason:"pedido",now:T2+1000}).id,"na hora seguinte volta a aceitar");
  // A nota do print do teste de menu é aceita; lixo é descartado.
  const ok=hidra.savePrint(a.device,jpeg(3),{reason:"pedido",note:"teste-menu: Insert",now:T2+2000});
  assert.equal(store.row("SELECT note FROM hidra_prints WHERE id=?",ok.id).note,"teste-menu: Insert");
  const bad=hidra.savePrint(a.device,jpeg(3),{reason:"pedido",note:"<script>alert(1)</script>",now:T2+3000});
  assert.equal(store.row("SELECT note FROM hidra_prints WHERE id=?",bad.id).note,"");

  // Achados: 400 linhas novas por hora; o resto é descartado, mas os repetidos continuam somando.
  const b=newDevice("11");
  const batch=(from,n)=>({findings:Array.from({length:n},(_,i)=>({code:"PROCESS_MATCH",severity:"low",label:"x",detail:"proc-"+(from+i)}))});
  for(let k=0;k<10;k++)hidra.addFindings(b.device,batch(k*50,50),{now:T});
  const count=()=>store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=? AND code='PROCESS_MATCH'",b.device.id).n;
  assert.equal(count(),400);
  hidra.addFindings(b.device,batch(0,1),{now:T+1000});
  assert.equal(store.row("SELECT hits FROM hidra_findings WHERE device_id=? AND detail='proc-0'",b.device.id).hits,2);
  assert.equal(store.all("SELECT 1 x FROM hidra_findings WHERE device_id=? AND code='APP_FLOOD'",b.device.id).length,1,"um alerta só");

  // Telagens: 12 por hora, recusado antes de descomprimir.
  const c=newDevice("12");
  for(let i=0;i<12;i++){hidra.noteAsk(c.device.id,"report",T+i);telagem.saveReport(c.device,report("r"+i+".exe"),{now:T+i});}
  assert.throws(()=>telagem.saveReport(c.device,Buffer.alloc(64,1),{now:T+50}),e=>e.status===429,"nem tenta abrir o arquivo");
});

test("sinal sem a impressão digital do app é acusado quando existe versão oficial publicada",()=>{
  const d=newDevice("13");
  const official=crypto.createHash("sha256").update("oficial").digest("hex");
  hidra.rememberBuilds([official]);
  const beat=(seq,extra)=>hidra.heartbeat(hidra.authDevice("Bearer "+d.token),{seq,boot_id:"boot-fp-000001",app_version:"1.3.0",...extra});
  beat(1,{build_hash:official});
  assert.equal(store.all("SELECT 1 x FROM hidra_findings WHERE device_id=? AND code='APP_UNOFFICIAL'",d.device.id).length,0);
  beat(2,{});
  const f=store.row("SELECT severity,label FROM hidra_findings WHERE device_id=? AND code='APP_UNOFFICIAL'",d.device.id);
  assert.equal(f.severity,"high");assert.match(f.label,/impressão digital/);
  hidra.rememberBuilds([]);
});

test("vigia: silêncio com o jogo aberto é médio (pode ser internet); app congelado relatado pelo app é grave",()=>{
  const d=newDevice("14"),T=Date.now();
  hidra.heartbeat(d.device,{seq:1,boot_id:"boot-vig-000001",app_version:"1.3.0",game:{id:"valorant",running:true}},{now:T});
  hidra.watchdog(T+60000);
  const s=store.row("SELECT severity,detail FROM hidra_findings WHERE device_id=? AND code='APP_SILENT_IN_GAME'",d.device.id);
  assert.equal(s.severity,"medium");assert.match(s.detail,/internet/);
  hidra.addFindings(d.device,{findings:[{code:"APP_SUSPENDED",severity:"high",label:"Processo do Hidra AC ficou congelado 95 s",detail:"relógio do app parou; rede ok"},
    {code:"HEARTBEAT_GAP",severity:"info",label:"Sem conexão por 40 s",detail:"3 envios falharam"}]},{now:T+70000});
  assert.equal(store.row("SELECT severity FROM hidra_findings WHERE device_id=? AND code='APP_SUSPENDED'",d.device.id).severity,"high");
  assert.ok(store.row("SELECT 1 x FROM hidra_findings WHERE device_id=? AND code='HEARTBEAT_GAP'",d.device.id));
});

test("limpeza automática: avisos leves saem em 7 dias, médios/graves em 60, confirmados ficam; regras não empilham disparos",()=>{
  const d=newDevice("15"),T=Date.now();
  hidra.addFindings(d.device,{findings:[{code:"SECURITY_POSTURE",severity:"info",label:"info",detail:"a"},{code:"PROCESS_MATCH",severity:"high",label:"grave",detail:"b"},
    {code:"PROCESS_MATCH",severity:"high",label:"grave confirmado",detail:"c"}]},{now:T});
  const idc=store.row("SELECT id FROM hidra_findings WHERE device_id=? AND detail='c'",d.device.id).id;
  hidra.decideFinding(org,idc,"confirm",{now:T});
  const left=()=>store.all("SELECT detail FROM hidra_findings WHERE device_id=? AND code!='RULE_MATCH' ORDER BY detail",d.device.id).map(r=>r.detail);
  hidra.purgeOld(T+8*86400000);
  assert.deepEqual(left(),["b","c"],"o informativo saiu");
  hidra.purgeOld(T+61*86400000);
  assert.deepEqual(left(),["c"],"o confirmado é prova e fica");

  // Regra que dispara em toda avaliação: uma linha só em hidra_rule_hits dentro de 30 min.
  const regras=require("../src/hidra-regras");
  const parsed=regras.parse('regra "Sempre" {\n id = sempre\n nivel = info\n fonte = achados\n codigo = "PROCESS_MATCH"\n}');
  assert.deepEqual(parsed.errors,[]);
  const e=newDevice("16");
  hidra.addFindings(e.device,{findings:[{code:"PROCESS_MATCH",severity:"low",label:"x",detail:"y"}]},{now:T});
  for(let i=0;i<5;i++)assert.equal(regras.run(e.device,parsed,{now:T+i*60000}).length,1);
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_rule_hits WHERE device_id=? AND rule_key='sempre'",e.device.id).n,1);
  regras.run(e.device,parsed,{now:T+40*60000});
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_rule_hits WHERE device_id=? AND rule_key='sempre'",e.device.id).n,2,"depois de 30 min conta de novo");
  assert.match(regras.parse('regra "R" {\n fonte = achados\n nome ~ "'+"a".repeat(201)+'"\n}').errors[0].msg,/grande demais/);
});

test("v1.6: resultado do teste de menu aparece tecla por tecla e o print registra janelas escondidas",async()=>{
  const d=newDevice("17");
  const api=(url,body,headers={"Content-Type":"application/json"})=>fetch(base+url,{method:"POST",headers:{...headers,Authorization:"Bearer "+d.token},body:Buffer.isBuffer(body)?body:JSON.stringify(body)});
  await api("/api/ac/achados",{findings:[{code:"MENU_PROBE",severity:"high",label:"Menu apareceu ao apertar Insert",detail:"janela nova: loader.exe",
    data:{keys:[{key:"Insert",diff_pct:18.44,closed_diff_pct:0.2,new_windows:[{exe:"loader.exe",class:"ImGui Platform",signature:"nenhuma",hidden:true,lixo:{a:1},pid:77}],changed_windows:[]},
      {key:"Home",diff_pct:0.1,new_windows:[],changed_windows:[]},"lixo"],extra:{nao:"guardar"}}}]});
  const saved=JSON.parse(store.row("SELECT data_json FROM hidra_findings WHERE device_id=? AND code='MENU_PROBE'",d.device.id).data_json);
  assert.equal(saved.keys.length,2);
  assert.deepEqual(saved.keys[0].new_windows[0],{exe:"loader.exe",class:"ImGui Platform",signature:"nenhuma",pid:77,hidden:true});
  assert.equal(saved.extra,undefined,"só a lista de teclas pode ser aninhada");
  const page=await (await get("/admin/hidra/jogador/"+d.id+"?aba=avisos")).text();
  assert.match(page,/<li data-warn="1"><b>Insert<\/b>: janela nova: loader\.exe, classe ImGui Platform, assinatura nenhuma, escondida do print · tela mudou 18,4%/);
  assert.match(page,/<li><b>Home<\/b>: tela mudou 0,1%/);
  const up=await api("/api/ac/print",jpeg(5),{"Content-Type":"image/jpeg","X-AC-Reason":"pedido","X-AC-Note":"teste-menu: Insert","X-AC-Hidden-Windows":"2"});
  const {id}=await up.json();
  assert.equal(store.row("SELECT hidden_windows FROM hidra_prints WHERE id=?",id).hidden_windows,2);
  const prints=await (await get("/admin/hidra/jogador/"+d.id+"?aba=prints")).text();
  assert.match(prints,/teste de menu · tecla Insert · 2 janela\(s\) escondida\(s\) do print/);
  assert.match(await (await get("/admin/hidra?aba=telas")).text(),/2 janela\(s\) escondida\(s\) do print/);
});

test("política v1.4: listas de overlay, handle, elevado e disfarce chegam ao app; teclas do teste de menu trocáveis; assinatura curta recusada",()=>{
  const ass=require("../src/hidra-assinaturas");
  ass.invalidate();
  const p=ass.policy();
  for(const k of ["overlay_allowlist","handle_allowlist","elevated_watch"]){
    assert.ok(Array.isArray(p[k])&&p[k].length>5,k);
    assert.ok(p[k].every(v=>typeof v==="string"&&v===v.toLowerCase()&&v.length>=3),k+": trechos em minúsculas, 3+ letras");
  }
  assert.ok(p.overlay_allowlist.includes("discord")&&p.handle_allowlist.includes("steam")&&p.elevated_watch.includes("discord.exe"));
  assert.ok(p.masquerade.length>10);
  for(const m of p.masquerade){
    assert.match(m.name,/^[a-z0-9]+[.]exe$/);
    assert.equal(typeof m.signer,"string");
    assert.ok(Array.isArray(m.paths)&&(m.signer||m.paths.length),"regra de disfarce precisa de assinante ou pasta");
  }
  const svc=p.masquerade.find(m=>m.name==="svchost.exe");
  assert.deepEqual(svc.paths,[":\\Windows\\System32\\",":\\Windows\\SysWOW64\\"]);
  assert.equal(new Set(p.masquerade.map(m=>m.name)).size,p.masquerade.length,"sem nome repetido (o app usa a primeira regra)");
  // Teclas do teste de menu: as fixas, até a staff guardar outras em hidra_settings.
  assert.deepEqual(p.menu_probe_keys,hidra.POLICY.menu_probe_keys);
  store.run("INSERT INTO hidra_settings(key,value,updated_at) VALUES('menu_probe_keys',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(["F8","RightShift"]),Date.now());
  ass.invalidate();
  const q=ass.policy();
  assert.deepEqual(q.menu_probe_keys,["F8","RightShift"]);
  assert.notEqual(q.version,p.version,"trocar as teclas muda a versão: os apps baixam de novo");
  store.run("UPDATE hidra_settings SET value=? WHERE key='menu_probe_keys'",JSON.stringify(["F8","../../x"]));
  ass.invalidate();
  assert.deepEqual(ass.policy().menu_probe_keys,hidra.POLICY.menu_probe_keys,"lista inválida = volta para as fixas");
  store.run("DELETE FROM hidra_settings WHERE key='menu_probe_keys'");
  ass.invalidate();
  assert.deepEqual(ass.setProbeKeys(org,"F8, rightshift;F8  Pause").keys,["F8","rightshift","Pause"],"aceita vírgula/espaço e tira repetida");
  assert.deepEqual(ass.policy().menu_probe_keys,["F8","rightshift","Pause"]);
  assert.match(store.row("SELECT metadata FROM audit_logs WHERE event='hidra.probe_keys' ORDER BY id DESC LIMIT 1").metadata,/F8, rightshift, Pause/);
  assert.throws(()=>ass.setProbeKeys(org,"F8, Banana"),/Tecla desconhecida: "Banana"/);
  assert.throws(()=>ass.setProbeKeys(org,"F13"),/Tecla desconhecida/);
  assert.throws(()=>ass.setProbeKeys(org,"F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11"),/No máximo 10/);
  assert.deepEqual(ass.probeKeys().keys,["F8","rightshift","Pause"],"erro não muda o que estava salvo");
  assert.deepEqual(ass.setProbeKeys(org,"  "),{keys:hidra.POLICY.menu_probe_keys,custom:false},"vazio volta para as fixas");
  assert.throws(()=>ass.addSignature(org,{kind:"process",value:"ce"}),/4 a 80/);
  assert.throws(()=>ass.addSignature(org,{kind:"window",value:"abc"}),/4 a 80/);
  const id=ass.addSignature(org,{kind:"process",value:"trainerx"});
  assert.ok(ass.policy().signatures.processes.some(s=>s.match==="trainerx"));
  ass.removeSignature(org,id);
});

test("painel: staff troca as teclas do teste de menu pela aba Assinaturas",async()=>{
  const ass=require("../src/hidra-assinaturas");
  let page=await (await get("/admin/hidra?aba=assinaturas")).text();
  assert.match(page,/Teclas do teste de menu/);
  assert.match(page,/name="teclas"[^>]*value="Insert, Home, End, Delete, F8, RightShift"/);
  assert.match(page,/Usando o padrão do Hidra/);
  const ok=await form("/admin/hidra/teclas",{teclas:"Insert, F9",voltar:"/admin/hidra?aba=assinaturas"});
  assert.equal(ok.status,302);
  assert.deepEqual(ass.policy().menu_probe_keys,["Insert","F9"]);
  page=await (await get("/admin/hidra?aba=assinaturas")).text();
  assert.match(page,/value="Insert, F9"/);
  assert.match(page,/Lista escolhida pela staff/);
  const bad=await form("/admin/hidra/teclas",{teclas:"<script>"});
  assert.equal(bad.status,400);
  assert.doesNotMatch(await bad.text(),/<script>"/);
  assert.match(await (await get("/admin/hidra?aba=auditoria")).text(),/Trocou as teclas do teste de menu/);
  await form("/admin/hidra/teclas",{teclas:""});
  assert.equal(ass.probeKeys().custom,false);
});

test("painel: staff corrige os executáveis de um jogo sem publicar",async()=>{
  const ass=require("../src/hidra-assinaturas");
  const before=ass.policy();
  const fixed=before.games.find(g=>g.id==="fate-trigger").exe;
  let page=await (await get("/admin/hidra?aba=assinaturas")).text();
  assert.match(page,/Executáveis dos jogos/);
  assert.ok(page.includes('name="jogo" value="fate-trigger"'));
  const ok=await form("/admin/hidra/jogos",{jogo:"fate-trigger",exes:"Z1-Win64-Shipping.exe, FateTrigger.exe, z1-win64-shipping.exe",voltar:"/admin/hidra?aba=assinaturas"});
  assert.equal(ok.status,302);
  const after=ass.policy();
  assert.notEqual(after.version,before.version,"versão muda: os apps baixam a política de novo");
  assert.deepEqual(after.games.find(g=>g.id==="fate-trigger").exe,["Z1-Win64-Shipping.exe","FateTrigger.exe"]);
  assert.deepEqual(after.games.find(g=>g.id==="valorant").exe,hidra.POLICY.games.find(g=>g.id==="valorant").exe,"os outros jogos não mudam");
  page=await (await get("/admin/hidra?aba=assinaturas")).text();
  assert.match(page,/corrigido pela staff/);
  // Recusas: sem .exe, programa do Windows, jogo inexistente, HTML.
  for(const [jogo,exes] of [["fate-trigger","FateTrigger"],["fate-trigger","explorer.exe"],["fate-trigger","svchost.exe"],["nao-existe","Jogo.exe"],["fate-trigger","<b>.exe"]]){
    const bad=await form("/admin/hidra/jogos",{jogo,exes});
    assert.equal(bad.status,400,jogo+" "+exes);
    assert.doesNotMatch(await bad.text(),/<b>[.]exe/);
  }
  assert.deepEqual(ass.policy().games.find(g=>g.id==="fate-trigger").exe,["Z1-Win64-Shipping.exe","FateTrigger.exe"],"recusa não apaga o que estava salvo");
  assert.match(await (await get("/admin/hidra?aba=auditoria")).text(),/Trocou os executáveis de um jogo/);
  await form("/admin/hidra/jogos",{jogo:"fate-trigger",exes:""});
  assert.deepEqual(ass.policy().games.find(g=>g.id==="fate-trigger").exe,fixed);
  assert.equal(store.row("SELECT 1 AS x FROM hidra_settings WHERE key='game_exes'"),undefined);
});

test("otimizador: registros limpos antes de ativar o Hidra viram aviso leve; depois de ativar, fora do jogo, também leves (dono, 6 Dez)",()=>{
  const d=newDevice("19");
  const created=store.row("SELECT created_at FROM hidra_devices WHERE id=?",d.device.id).created_at;
  const minute=t=>new Date(t).toISOString().slice(0,16).replace("T"," ")+"Z";
  const send=(t,log)=>hidra.addFindings(d.device,{findings:[{code:"EVENTLOG_CLEARED",severity:"high",label:"Log do Windows limpo",
    detail:"evento 104 em System, "+minute(t)+": log "+log+" limpo"}]},{now:created+600000});
  send(created-2*86400000,"System");
  send(created+300000,"Application");
  send(created,"Setup"); // mesmo minuto da ativação: na dúvida, grave
  const rows=store.all("SELECT severity,label,detail FROM hidra_findings WHERE device_id=? AND code='EVENTLOG_CLEARED' ORDER BY id",d.device.id);
  assert.equal(rows.length,3);
  assert.equal(rows[0].severity,"low");
  assert.equal(rows[0].label,"Registros limpos antes de ativar o Hidra");
  assert.match(rows[0].detail,/antes de ativar o Hidra neste PC/);
  assert.equal(rows[1].severity,"low");assert.equal(rows[1].label,"Log do Windows limpo");
  assert.equal(rows[2].severity,"low");assert.equal(rows[2].label,"Log do Windows limpo");
  // Parear de novo não "lava" a limpeza: vale o primeiro pareamento da conta/hardware.
  store.run("UPDATE hidra_devices SET created_at=? WHERE id=?",created+86400000,d.device.id);
  const old=newDevice("19");
  const lateClear=created+3600000;
  hidra.addFindings(old.device,{findings:[{code:"EVENTLOG_CLEARED",severity:"high",label:"Log do Windows limpo",detail:"evento 104 em System, "+minute(lateClear)+": log System limpo"}]},{now:created+2*86400000});
  assert.equal(store.row("SELECT severity FROM hidra_findings WHERE device_id=? AND code='EVENTLOG_CLEARED' ORDER BY id DESC LIMIT 1",old.device.id).severity,"low");
});

test("v1.8: janelas do teste de menu em português, tecla sem foco, saúde do app e prints que não chegam",async()=>{
  const d=newDevice("18");
  const T=Date.now();
  hidra.addFindings(d.device,{findings:[{code:"MENU_PROBE",severity:"high",label:"Menu apareceu ao apertar F8",detail:"janela nova: loaderx.exe",
    data:{keys:[{key:"F8",sem_foco:false,diff_pct:9.26,closed_diff_pct:0.1,changed_windows:[],
        new_windows:[{pid:4321,exe:"loaderx.exe",caminho:"C:/Users/x/Downloads/loaderx.exe",titulo:"menu",classe:"WindowsForms10",assinatura:"nenhuma",captura:"escondida",retangulo:"700,350,520x380",lixo:"fora"}]},
      {key:"Insert",sem_foco:true,diff_pct:0,closed_diff_pct:0,new_windows:[],changed_windows:[]}],cobertura:"mostrada",bloqueio:"ativo"}}]},{now:T});
  const saved=JSON.parse(store.row("SELECT data_json FROM hidra_findings WHERE device_id=? AND code='MENU_PROBE'",d.device.id).data_json);
  assert.deepEqual(saved.keys[0].new_windows[0],{exe:"loaderx.exe",path:"C:/Users/x/Downloads/loaderx.exe",class:"WindowsForms10",title:"menu",signature:"nenhuma",rect:"700,350,520x380",pid:4321,hidden:true});
  assert.equal(saved.keys[0].sem_foco,undefined);
  assert.equal(saved.keys[1].sem_foco,true);
  // O print ao lado do alerta é o da tecla que abriu o menu, não o mais perto do horário do alerta.
  hidra.noteAsk(d.device.id,"teste-menu",T-4000);
  const shotF8=hidra.savePrint(d.device,jpeg(8),{reason:"pedido",note:"teste-menu: F8",now:T-3000}).id;
  const shotLater=hidra.savePrint(d.device,jpeg(9),{reason:"pedido",note:"teste-menu: RightShift",now:T-500}).id;
  const page=await (await get("/admin/hidra/jogador/"+d.id+"?aba=avisos")).text();
  assert.ok(page.includes('class="bh-hd-aviso-shot" href="/admin/hidra/print/'+shotF8+'"'),"mostra o print do F8");
  assert.ok(!page.includes('class="bh-hd-aviso-shot" href="/admin/hidra/print/'+shotLater+'"'));
  // Um print por tecla testada, embaixo do resultado (a tecla sem foco não foi apertada, então não tem print).
  const strip=page.split('class="bh-hd-probe-shots"')[1]?.split("</ul>")[0]||"";
  assert.ok(strip.includes('href="/admin/hidra/print/'+shotF8+'"'),"tira de prints tem o F8");
  assert.match(strip,/<b>F8 · algo apareceu<[/]b>/);
  assert.ok(!strip.includes("Insert"));
  assert.match(page,/Tela do Hidra: apareceu · mouse e teclado bloqueados/);
  assert.match(page,/<b>F8<[/]b>: janela nova: loaderx[.]exe, título &quot;menu&quot;, classe WindowsForms10, assinatura nenhuma, escondida do print, em C:[/]Users[/]x[/]Downloads[/]loaderx[.]exe · tela mudou 9,3%/);
  assert.match(page,/<li><b>Insert<[/]b>: não testada — o jogo não estava em primeiro plano<[/]li>/);

  // Saúde do app no sinal: guarda só números válidos; app antigo (sem os campos) não apaga nada.
  const beat=(seq,extra)=>hidra.heartbeat(hidra.authDevice("Bearer "+d.token),{seq,boot_id:"boot-saude-0001",app_version:"1.6.0",...extra},{now:T+seq*1000});
  beat(1,{scan_errors:3,counters:{achados:{sent:12,acked:12},prints:{sent:8,acked:1},arquivos:{sent:400,acked:999},lixo:{sent:1,acked:1},relatorios:{sent:"x",acked:1}}});
  const health=JSON.parse(store.row("SELECT health_json FROM hidra_devices WHERE id=?",d.device.id).health_json);
  assert.equal(health.scan_errors,3);
  assert.deepEqual(health.counters,{achados:{sent:12,acked:12},prints:{sent:8,acked:1},arquivos:{sent:400,acked:400}});
  const loss=()=>store.row("SELECT COUNT(*) n,MAX(severity) s FROM hidra_findings WHERE device_id=? AND code='APP_UPLOAD_LOSS'",d.device.id);
  assert.equal(loss().n,0,"menos de 10 tentativas ainda não acusa");
  beat(2,{});
  assert.equal(JSON.parse(store.row("SELECT health_json FROM hidra_devices WHERE id=?",d.device.id).health_json).scan_errors,3);
  beat(3,{scan_errors:0,counters:{prints:{sent:30,acked:4}}});
  assert.deepEqual({...loss()},{n:1,s:"medium"});
  beat(4,{scan_errors:0,counters:{prints:{sent:40,acked:5}}});
  assert.equal(loss().n,1,"repetido só soma (não enche a lista)");
  const other=newDevice("19");
  hidra.heartbeat(other.device,{seq:1,boot_id:"boot-saude-0002",app_version:"1.6.0",scan_errors:0,counters:{prints:{sent:30,acked:29}}},{now:T});
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=? AND code='APP_UPLOAD_LOSS'",other.device.id).n,0);
  const pc=await (await get("/admin/hidra/jogador/"+d.id+"?aba=pc")).text();
  assert.match(pc,/<div data-warn="1"><dt>Envios aceitos nesta abertura<[/]dt><dd>prints 5[/]40<[/]dd>/);
  assert.match(pc,/<dt>Erros na última varredura<[/]dt><dd>Nenhum<[/]dd>/);
});

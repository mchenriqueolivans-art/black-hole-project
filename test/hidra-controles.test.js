"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0"; // testes antigos usam apps 1.0–1.8
// Hidra AC — aba Jogadores, informações do PC, Parar análise e Limpar histórico (dono, 2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-ctl-")),"c.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const {createHttp}=require("../src/http");

let server,base,sOrg;
const org="5555555555555555501",player="2222222222222225501";
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");
const get=url=>fetch(base+url,{redirect:"manual",headers:{Cookie:sOrg.cookie}});
const form=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...fields,csrf:sOrg.csrf})});
const api=(url,body,token,headers={"Content-Type":"application/json"})=>fetch(base+url,{method:"POST",headers:{...headers,Authorization:"Bearer "+token},body:Buffer.isBuffer(body)?body:JSON.stringify(body)});
let token;

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org",true);signIn(player,"Lia Jogadora",false);
  const {code}=hidra.createPairCode(player);
  token=hidra.pair({code,hwid:{machine:hex("ctl")},device_name:"PC-LIA",app_version:"1.0.0"}).token;
});
test.after(()=>server.close());

test("aba Jogadores e perfil com informações do PC",async()=>{
  await api("/api/ac/sinal",{seq:1,boot_id:"boot-ctl-00001",app_version:"1.0.0",monitors:2,
    pc:{os:"Windows 11 Pro",build:"26100",cpu:"AMD Ryzen 7 5800X",gpu:"NVIDIA RTX 3070",ram_gb:32,board:"ASUS TUF B550",resolution:"1920x1080 + 2560x1440",segredo:"não guardar",
      install_date:"2026-08-05T22:59:00Z",system_uuid:"036e29df-fee3-4473-91d0-ea310d90be10",vpn:false,scan_ms:4100,
      gpus:[{name:"NVIDIA GeForce RTX 3070",vendor:"NVIDIA",vram_gb:8,driver:"566.36",x:1}],disks:[{model:"Samsung SSD 980 1TB",size_gb:931,type:"SSD"}],
      steam:[{id:"11000013d0f8f8c",name:"lia"}],services_start:[{name:"DPS",started:new Date(Date.now()-5*60000).toISOString()},{name:"SysMain",started:new Date(Date.now()-7*36e5).toISOString()}]}},token);
  const list=await (await get("/admin/hidra?aba=jogadores")).text();
  assert.match(list,/Lia Jogadora/);
  assert.match(list,/Conectado agora/);
  assert.match(await (await get("/admin/hidra?aba=jogadores&q=ninguem-com-esse-nome")).text(),/Ninguém encontrado/);
  const profile=await (await get("/admin/hidra/jogador/"+player+"?aba=pc")).text();
  assert.match(profile,/Informações do PC/);
  assert.match(profile,/AMD Ryzen 7 5800X/);
  assert.match(profile,/RTX 3070/);
  assert.match(profile,/32 GB/);
  assert.doesNotMatch(profile,/não guardar/,"campo desconhecido do PC é descartado");
  const pcTab=await (await get("/admin/hidra/jogador/"+player+"?aba=pc")).text();
  for(const t of [/NVIDIA GeForce RTX 3070 · 8 GB · driver 566.36/,/Samsung SSD 980 1TB · 931 GB · SSD/,/steam:11000013d0f8f8c/,/036e29df-fee3/,/HWID banido/,/Velocidade da varredura/,/4.1 s/])assert.match(pcTab,t);
  assert.match(pcTab,/data-warn="1"><dt>DPS<\/dt>/,"DPS reiniciado há 5 min fica em destaque");
  assert.doesNotMatch(pcTab,/data-warn="1"><dt>SysMain/,"SysMain rodando há 7 h não");
  assert.doesNotMatch(pcTab,/Print agora|Conferir PC|Pedir telagem/,"sem botões manuais");
});

test("Parar análise: o app recebe paused, o site ignora o que chega; Retomar volta ao normal",async()=>{
  assert.equal((await form("/admin/hidra/pausar",{acao:"parar",voltar:"/admin/hidra"})).status,302);
  assert.equal(hidra.isPaused(),true);
  const beat=await (await api("/api/ac/sinal",{seq:2,boot_id:"boot-ctl-00001",app_version:"1.0.0"},token)).json();
  assert.equal(beat.paused,true);
  const before=store.row("SELECT COUNT(*) n FROM hidra_findings").n;
  const r=await (await api("/api/ac/achados",{findings:[{code:"PROCESS_MATCH",severity:"high",label:"X",detail:"x.exe"}]},token)).json();
  assert.equal(r.paused,true);
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings").n,before,"nada guardado enquanto parado");
  assert.match(await (await get("/admin/hidra")).text(),/Hidra System <b>DESLIGADO<\/b>/);
  assert.match(await (await get("/admin/hidra")).text(),/Iniciar Hidra System/);
  assert.doesNotMatch(await (await get("/admin/hidra?aba=alertas")).text(),/Hidra System desligado\./,"sem faixa nas outras abas (dono, 2026-12-04: poluição)");
  await form("/admin/hidra/pausar",{acao:"retomar"});
  assert.equal(hidra.isPaused(),false);
  assert.equal((await (await api("/api/ac/sinal",{seq:3,boot_id:"boot-ctl-00001",app_version:"1.0.0"},token)).json()).paused,false);
});

test("Limpar histórico: exige LIMPAR; guarda a prova de banido e o 'É cheat'; mantém PC e banimento",async()=>{
  await api("/api/ac/achados",{findings:[{code:"PROCESS_MATCH",severity:"high",label:"X",detail:"x.exe"}]},token);
  const jpeg=Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(400,1),Buffer.from([0xFF,0xD9])]);
  const {id:printId}=await (await api("/api/ac/print",jpeg,token,{"Content-Type":"image/jpeg","X-AC-Reason":"pedido"})).json();
  await api("/api/ac/relatorio",zlib.gzipSync(JSON.stringify({reason:"pedido",sections:{usn:[{t:"2026-12-02T01:00:00Z",name:"a.exe",reason:"FILE_DELETE"}]}})),token,{"Content-Type":"application/json","Content-Encoding":"gzip"});
  await api("/api/ac/arquivos",{files:[{sha256:hex("arquivo"),name:"a.exe"}]},token);
  hidra.ban(org,player,"teste");
  const printFile=hidra.printFile(printId).full;
  assert.equal((await form("/admin/hidra/limpar",{confirmar:"talvez"})).status,400,"sem a palavra não limpa");
  assert.ok(store.row("SELECT COUNT(*) n FROM hidra_findings").n>0);
  // Banido: a prova fica.
  assert.equal((await form("/admin/hidra/limpar",{confirmar:"limpar"})).status,302);
  for(const t of ["hidra_findings","hidra_prints","hidra_reports","hidra_file_sightings","hidra_files"])
    assert.ok(store.row("SELECT COUNT(*) n FROM "+t).n>0,t+" do banido fica");
  assert.equal(fs.existsSync(printFile),true,"print do banido fica");
  assert.equal((await form("/admin/hidra/limpar-jogador",{confirmar:"LIMPAR",discord_id:player})).status,409,"banido não se limpa sozinho");
  assert.match(await (await get("/admin/hidra/jogador/"+player+"?aba=acoes")).text(),/a prova fica guardada enquanto o banimento estiver ativo/);
  // Tirou o ban: limpa tudo, menos o alerta marcado "É cheat".
  const fid=store.row("SELECT id FROM hidra_findings WHERE discord_id=? ORDER BY id LIMIT 1",player).id;
  store.run("UPDATE hidra_findings SET status='confirmed' WHERE id=?",fid);
  const confirmed=store.row("SELECT COUNT(*) n FROM hidra_findings WHERE status='confirmed'").n;
  hidra.liftBan(org,player);
  assert.equal((await form("/admin/hidra/limpar",{confirmar:"limpar"})).status,302);
  for(const t of ["hidra_prints","hidra_reports","hidra_file_sightings","hidra_files"])
    assert.equal(store.row("SELECT COUNT(*) n FROM "+t).n,0,t+" vazio");
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings").n,confirmed,"só o 'É cheat' fica");
  assert.ok(store.row("SELECT 1 x FROM hidra_findings WHERE id=?",fid),"o alerta 'É cheat' continua");
  assert.equal(fs.existsSync(printFile),false,"arquivo do print apagado");
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_devices WHERE discord_id=?",player).n,1,"PC continua conectado");
  assert.ok(store.row("SELECT 1 FROM audit_logs WHERE event='hidra.wipe'"),"fica na auditoria");
});

"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0"; // testes antigos usam apps 1.0–1.8
// Hidra AC — motor de regras (listas, qualquer/nenhum, tempo, exige, contagem) e a aba Regras (2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-rg-")),"r.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const regras=require("../src/hidra-regras");
const telagem=require("../src/hidra-telagem");
const {createHttp}=require("../src/http");

let server,base,sOrg;
const org="5555555555555555601";
let n=0;
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");
function pc(){const id="2222222222222226"+String(100+(++n));signIn(id,"Jogador R"+n,false);const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:hex("rg"+n)},device_name:"PC-R"+n,app_version:"1.0.0"});return {id,device:()=>hidra.authDevice("Bearer "+token)};}
const form=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...fields,csrf:sOrg.csrf})});
const NOW=Date.parse("2026-12-02T21:00:00Z");

const EXEMPLO=`# sinais fracos sozinhos, forte quando juntos
regra "Overlay escondido" {
    id = overlay
    nivel = info
    fonte = janelas
    captura = escondida
}

regra "External Cheat [[{processo}]]" {
    nivel = severe
    fonte = acessos
    exige = overlay
    acesso contem "VM_WRITE"
    assinatura != valida
}
lista "familia_x" {
    nomes = "inject.exe", "menu.exe"
}
regra "Família X recente [[{nome}]]" {
    nivel = alto
    fonte = executados
    qualquer { nome em familia_x ; caminho contem "\\menu\\" }
    nenhum { caminho comeca "C:\\Program Files\\" }
    quando < 24h
}
regra "Muitos executáveis apagados" {
    nivel = medio
    fonte = usn
    acao contem "FILE_DELETE"
    nome termina ".exe"
    contagem >= 3
}`;

test.before(async()=>{server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;sOrg=signIn(org,"Org",true);});
test.after(()=>server.close());

test("linguagem: o exemplo do dono é lido sem erro; erros vêm com a linha",()=>{
  const p=regras.parse(EXEMPLO);
  assert.deepEqual(p.errors,[]);
  assert.equal(p.rules.length,4);
  assert.equal(p.rules[1].level,"high","severe = grave");
  const bad=regras.parse('regra "a" {\n fonte = janelas\n nome em lista_que_nao_existe\n exige = fantasma\n}\nregra "b" {\n nivel = talvez\n}');
  const msgs=bad.errors.map(e=>e.line+":"+e.msg).join(" | ");
  assert.match(msgs,/lista_que_nao_existe/);
  assert.match(msgs,/fantasma/);
  assert.match(msgs,/7:Nível inválido/);
});

test("overlay escondido sozinho é só info; com escrita na memória do jogo sem assinatura vira grave",()=>{
  const p=pc();
  const parsed=regras.parse(EXEMPLO);
  const report={sections:{janelas:[{processo:"x.exe",titulo:"",classe:"Overlay",captura:"escondida"}],
    acessos:[{processo:"x.exe",caminho:"C:\\Users\\a\\x.exe",acesso:"VM_READ|VM_WRITE|VM_OPERATION",assinatura:"nenhuma",alvo:"jogo"},
      {processo:"Discord.exe",caminho:"C:\\Users\\a\\Discord.exe",acesso:"VM_WRITE",assinatura:"valida",alvo:"jogo"}]}};
  const only=regras.run(p.device(),parsed,{now:NOW,report:{sections:{janelas:report.sections.janelas}},dryRun:true});
  assert.deepEqual(only.map(f=>f.rule),["overlay"]);
  const both=regras.run(p.device(),parsed,{now:NOW,report,dryRun:true});
  const ext=both.find(f=>f.level==="high");
  assert.equal(ext.name,"External Cheat x.exe","nome com o campo do registro");
  assert.equal(ext.count,1,"o Discord assinado não conta");
  // Sem dryRun: vira alerta grave (RULE_MATCH) e o disparo fica guardado para "exige".
  regras.run(p.device(),parsed,{now:NOW,report});
  const f=hidra.findings({status:"all",discordId:p.id}).find(x=>x.code==="RULE_MATCH"&&x.severity==="high");
  assert.ok(f&&/External Cheat x\.exe/.test(f.label)&&/x\.exe/.test(f.detail));
  // Depois, só o acesso (sem overlay no relatório novo) ainda casa: o overlay disparou há menos de 30 min.
  assert.ok(regras.run(p.device(),parsed,{now:NOW+10*60000,report:{sections:{acessos:report.sections.acessos}},dryRun:false}).some(x=>x.level==="high"));
  assert.ok(!regras.run(p.device(),parsed,{now:NOW+60*60000,report:{sections:{acessos:report.sections.acessos}},dryRun:true}).some(x=>x.level==="high"),"fora da janela, não");
});

test("listas, qualquer/nenhum, tempo e contagem",()=>{
  const p=pc();
  const parsed=regras.parse(EXEMPLO);
  const report={sections:{
    prefetch:[{exe:"INJECT.EXE",name:"INJECT.EXE-1.pf",last_run:"2026-12-02T20:00:00Z"},{exe:"MENU.EXE",name:"MENU.EXE-2.pf",last_run:"2026-11-20T20:00:00Z"}],
    bam:[{path:"C:\\Program Files\\menu\\tool.exe",last_run:"2026-12-02T20:30:00Z"}],
    usn:[1,2,3].map(i=>({t:"2026-12-02T20:0"+i+":00Z",name:"a"+i+".exe",reason:"FILE_DELETE"}))}};
  const fired=regras.run(p.device(),parsed,{now:NOW,report,dryRun:true});
  const fam=fired.find(f=>/Família X/.test(f.name));
  assert.equal(fam.count,1,"só o inject.exe: o menu.exe é antigo (> 24h) e o do Program Files é excluído");
  assert.equal(fam.name,"Família X recente INJECT.EXE");
  assert.ok(fired.some(f=>f.name==="Muitos executáveis apagados"&&f.count===3));
  report.sections.usn.pop();
  assert.ok(!regras.run(p.device(),parsed,{now:NOW,report,dryRun:true}).some(f=>f.name==="Muitos executáveis apagados"),"2 não bastam");
});

test("telagem que chega passa pelas regras ativas; aba Regras salva, recusa com erro e testa sem gravar",async()=>{
  const p=pc();
  assert.equal((await form("/admin/hidra/regras",{acao:"salvar",texto:'regra "x" {\n fonte = nada\n}'})).status,200,"com erro fica na página");
  assert.match(await (await form("/admin/hidra/regras",{acao:"salvar",texto:'regra "x" {\n fonte = nada\n}'})).text(),/Linha 2/);
  const saved=await form("/admin/hidra/regras",{acao:"salvar",texto:EXEMPLO});
  assert.equal(saved.status,302);
  assert.equal(regras.activeSet().parsed.rules.length,4);
  telagem.saveReport(p.device(),zlib.gzipSync(JSON.stringify({reason:"pedido",sections:{
    janelas:[{processo:"cheat.exe",captura:"escondida"}],acessos:[{processo:"cheat.exe",acesso:"VM_WRITE",assinatura:"nenhuma"}]}})));
  assert.ok(hidra.findings({status:"all",discordId:p.id}).some(f=>f.code==="RULE_MATCH"&&/External Cheat cheat\.exe/.test(f.label)));
  const before=hidra.findings({status:"all"}).length;
  const tested=await (await form("/admin/hidra/regras",{acao:"testar",texto:EXEMPLO,jogador:p.id})).text();
  assert.match(tested,/Resultado do teste/);
  assert.match(tested,/External Cheat cheat\.exe/);
  assert.equal(hidra.findings({status:"all"}).length,before,"teste não grava alerta");
  const tab=await (await fetch(base+"/admin/hidra?aba=regras",{headers:{Cookie:sOrg.cookie}})).text();
  assert.match(tab,/Versões anteriores/);
  assert.match(tab,/Fontes e campos/);
});

test("regras padrão novas: disparam nos rastros de cheat e ficam quietas num PC comum",()=>{
  const parsed=regras.parse(regras.DEFAULT_TEXT);
  assert.deepEqual(parsed.errors,[]);
  const p=pc();
  const ago=ms=>new Date(NOW-ms).toISOString();
  const H=3600000;
  const sujo={sections:{
    prefetch:[{name:"KDMAPPER.EXE-11AA22BB.pf",exe:"KDMAPPER.EXE",last_run:ago(5*H)},{name:"CHEATENGINE-X86_64.EXE-1A2B3C4D.pf",exe:"CHEATENGINE-X86_64.EXE",last_run:ago(30*H)}],
    drivers:[{nome:"iqvw64e.sys",caminho:"C:\\Users\\x\\AppData\\Local\\Temp\\iqvw64e.sys",assinatura:"nenhuma"}],
    eventos:[{log:"System",id:7045,quando:ago(H/2),mensagem:"Serviço instalado: vgk_bypass"},{log:"Microsoft-Windows-Windows Defender/Operational",id:5001,quando:ago(3*H),mensagem:"Proteção em tempo real desativada"}],
    hosts:[{ip:"0.0.0.0",host:"blackholecup.com.br"}],
    ifeo:[{programa:"HidraAC.exe",debugger:"C:\\x\\stop.exe"}],
    wmi:[{filtro:"__InstanceCreation",consumidor:"Loader",comando:"C:\\x\\l.exe"}],
    tarefas:[{nome:"\\Updater",acao:"C:\\x\\l.exe",autor:"",escondida:true}],
    recycle:[{name:"menu.exe",original:"C:\\Users\\x\\Downloads\\menu.exe",deleted_at:ago(2*H)}],
    certificados:[{loja:"Root",assunto:"CN=Loader CA",emissor:"CN=Loader CA",sha1:"ab"}],
    injecao:[{caminho:"C:\\Users\\x\\Downloads\\inj.exe",sha256:"aa",motivo:"imports",assinatura:"nenhuma"}],
    acessos:[{processo:"inj.exe",pid:5,caminho:"C:\\Users\\x\\Downloads\\inj.exe",alvo:"game.exe",acesso:"VM_WRITE|CREATE_THREAD",assinatura:"nenhuma"}]
  }};
  const names=regras.run(p.device(),parsed,{now:NOW,report:sujo,dryRun:true}).map(f=>f.name);
  for(const want of ["Mapeador de driver ou spoofer de HWID executado KDMAPPER.EXE-11AA22BB.pf","Ferramenta de cheat executada CHEATENGINE-X86_64.EXE-1A2B3C4D.pf",
    "Driver sem assinatura válida fora do Windows iqvw64e.sys","Proteção do Defender desligada","Arquivo hosts bloqueando o Hidra blackholecup.com.br",
    "Programa sequestrado pelo IFEO HidraAC.exe","Persistência escondida pelo WMI Loader","Tarefa agendada escondida \\Updater",
    "Executável jogado na lixeira hoje menu.exe","Certificado raiz fora do padrão CN=Loader CA","Injetor + programa mexendo no jogo inj.exe"])
    assert.ok(names.includes(want),"faltou: "+want+" — disparou: "+names.join(" | "));
  assert.ok(names.some(n=>n.startsWith("Driver ou serviço instalado há pouco")));
  const limpo={sections:{
    prefetch:[{name:"DISCORD.EXE-1.pf",exe:"DISCORD.EXE",last_run:ago(H)},{name:"KDMAPPER.EXE-1.pf",exe:"KDMAPPER.EXE",last_run:ago(10*24*H)}],
    drivers:[{nome:"nvlddmkm.sys",caminho:"C:\\Windows\\System32\\DriverStore\\nvlddmkm.sys",assinatura:"nenhuma"},{nome:"vgk.sys",caminho:"C:\\Program Files\\Riot Vanguard\\vgk.sys",assinatura:"valida"}],
    eventos:[{log:"System",id:7045,quando:ago(30*H),mensagem:"Serviço instalado"},{log:"System",id:7036,quando:ago(H),mensagem:"x"}],
    hosts:[{ip:"127.0.0.1",host:"localhost"}],
    ifeo:[{programa:"taskmgr.exe",debugger:"C:\\Tools\\procexp64.exe"}],
    wmi:[{filtro:"SCM Event Log Filter",consumidor:"SCM Event Log Consumer",comando:""}],
    tarefas:[{nome:"\\Microsoft\\Windows\\Defrag\\ScheduledDefrag",autor:"Microsoft Corporation",escondida:true},{nome:"\\GoogleUpdate",autor:"Google",escondida:false}],
    recycle:[{name:"foto.png",original:"C:\\x\\foto.png",deleted_at:ago(H)},{name:"setup.exe",original:"C:\\x\\setup.exe",deleted_at:ago(3*24*H)}],
    injecao:[{caminho:"C:\\Program Files\\x\\ok.exe",sha256:"bb",motivo:"imports",assinatura:"valida"}],
    acessos:[{processo:"steam.exe",acesso:"VM_WRITE",assinatura:"valida"}]
  }};
  const quiet=regras.run(p.device(),parsed,{now:NOW,report:limpo,dryRun:true});
  assert.deepEqual(quiet.map(f=>f.name),[],"PC comum não dispara nada");
});

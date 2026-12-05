"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC Fase 2 (2026-12-05): Hidra em máquina virtual e roteiro de testes de burla.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-vm-")),"v.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const owner="5555555555555555951";
process.env.HIDRA_OWNER_IDS=owner;
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const VM=require("../src/hidra-vm");
const B=require("../src/hidra-burla");
const T=require("../src/hidra-pc-teste");
const portao=require("../src/hidra-portao");
const store=require("../src/store");
const {createHttp}=require("../src/http");

let server,base,sOrg;
let n=0;
const sha=s=>crypto.createHash("sha256").update("vm:"+s).digest("hex");
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function pc(id){
  id=id||"22222222222222289"+String(10+(++n));signIn(id,"VM "+n,false);
  const {code}=hidra.createPairCode(id);
  const token=hidra.pair({code,hwid:{machine:sha("m"+n+id),board:sha("b"+n+id),disk:sha("d"+n+id)},device_name:"PC-"+n,app_version:"1.0.0"}).token;
  return {id,device:()=>hidra.authDevice("Bearer "+token)};
}
let seq=0;
const beat=(p,pcInfo,boot="boot-vm-000001")=>hidra.heartbeat(p.device(),{seq:++seq,boot_id:boot,app_version:"1.0.0",...(pcInfo?{pc:pcInfo}:{})});
const DELL={system_model:"Dell Inc. Latitude 5430",board:"Dell Inc. 03WYCK",bios:"Dell Inc. 1.45.0 2026-09-29",gpu:"Intel(R) Iris(R) Xe Graphics",cpu:"12th Gen Intel(R) Core(TM) i5-1235U",
  gpus:[{name:"Intel(R) Iris(R) Xe Graphics",vendor:"Intel"}],disks:[{model:"SM2P41C3 NVMe ADATA 512GB",size_gb:512}]};
const VBOX={system_model:"innotek GmbH VirtualBox",board:"Oracle Corporation VirtualBox",bios:"innotek GmbH VirtualBox 2006-12-01",gpu:"VirtualBox Graphics Adapter (WDDM)",disks:[{model:"VBOX HARDDISK"}]};
test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(owner,"Dono",true);
  hidra.setNotifier(async()=>true);
});
test.after(()=>server.close());

test("reconhece VirtualBox, VMware, Hyper-V, QEMU e Parallels; PC normal (mesmo com VMware instalado ou VHD montado) não",()=>{
  assert.equal(VM.vmOf(VBOX).where,"Modelo do PC");
  assert.ok(VM.vmOf({system_model:"VMware, Inc. VMware7,1"}));
  assert.ok(VM.vmOf({board:"Intel Corporation 440BX Desktop Reference Platform"}),"placa típica do VMware");
  assert.ok(VM.vmOf({system_model:"Microsoft Corporation Virtual Machine",bios:"Microsoft Corporation Hyper-V UEFI Release v4.1"}));
  assert.ok(VM.vmOf({gpus:[{name:"Microsoft Hyper-V Video"}]}));
  assert.equal(VM.vmOf({disks:[{model:"QEMU HARDDISK"}]}).where,"Disco");
  assert.ok(VM.vmOf({system_model:"Parallels Software International Inc. Parallels Virtual Platform"}));
  assert.ok(VM.vmOf({system_model:"Xen HVM domU"}));
  assert.equal(VM.vmOf(DELL),null,"o PC real do dono");
  assert.equal(VM.vmOf({...DELL,adapters:[{name:"VMware Virtual Ethernet Adapter for VMnet8"},{name:"VirtualBox Host-Only Ethernet Adapter"}],
    disks:[{model:"Samsung SSD 980 1TB"},{model:"Msft Virtual Disk"}],gpu:"Microsoft Basic Display Adapter",cpu:"Intel(R) Xeon(R) W-2245"}),null,
    "VMware/VirtualBox instalado, VHD montado, vídeo sem driver e Xeon não são VM");
});

test("Hidra abre numa VM: alerta grave (uma vez a cada 12 h) e a senha da sala não sai; com PC real ligado junto, sai pelo PC real",()=>{
  const p=pc();
  beat(p,VBOX,"boot-vm-000001");
  const f=store.all("SELECT severity,status,detail FROM hidra_findings WHERE discord_id=? AND code='VM_DETECTED'",p.id);
  assert.equal(f.length,1);
  assert.equal(f[0].severity,"high");assert.equal(f[0].status,"open");
  assert.match(f[0].detail,/Modelo do PC: innotek GmbH VirtualBox · a senha da sala não sai/);
  beat(p,VBOX,"boot-vm-000002");
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings WHERE discord_id=? AND code='VM_DETECTED'",p.id).n,1,"reabrir não repete o alerta");
  const g=portao.gate(p.id);
  assert.equal(g.ok,false);assert.equal(g.reason,"vm");
  assert.match(g.text,/máquina virtual/);
  // O mesmo jogador abre o Hidra no PC de verdade: a senha sai por ele.
  const real=pc(p.id);
  hidra.heartbeat(real.device(),{seq:1,boot_id:"boot-vm-real01",app_version:"1.0.0",pc:DELL});
  const ok=portao.gate(p.id);
  assert.equal(ok.ok,true);assert.equal(ok.device.id,real.device().id);
  assert.equal(require("../src/hidra-excecoes").canLearn("VM_DETECTED"),false,"não dá para calar com “Não avisar mais”");
});

test("PC normal não gera alerta de VM",()=>{
  const p=pc();
  beat(p,DELL,"boot-vm-000003");
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings WHERE discord_id=? AND code='VM_DETECTED'",p.id).n,0);
  assert.equal(portao.gate(p.id).ok,true);
});

test("roteiro de burla: fica ✓ sozinho com o que o PC de teste e o PC do dono pegaram; jogador comum não conta",async()=>{
  store.run("DELETE FROM hidra_findings");
  let s=B.status();
  assert.equal(s.caught,0);assert.ok(s.core_total>=12);
  // PC de teste do dono (achado entra descartado como "PC de teste").
  const t=pc();T.mark(owner,t.device().id);
  hidra.addFindings(t.device(),{findings:[{code:"APP_KILLED",severity:"high",label:"Hidra encerrado à força",detail:"x"}]});
  // PC do próprio dono, sem marca de teste (teste da senha da sala).
  const o=pc(owner);
  hidra.addFindings(o.device(),{findings:[{code:"GAME_NOT_SEEN",severity:"medium",label:"Jogo não abriu",detail:"Valorant"}]});
  // Jogador comum mudando a hora: não é teste.
  const x=pc();
  hidra.addFindings(x.device(),{findings:[{code:"TIME_CHANGED",severity:"medium",label:"Hora mudada",detail:"+1 h"}]});
  s=B.status();
  const by=k=>s.tests.find(e=>e.key===k);
  assert.ok(by("matar").caught_at,"matar o Hidra no PC de teste");
  assert.ok(by("outro-pc").caught_at,"jogo não visto no PC do dono");
  assert.equal(by("hora").caught_at,null,"jogador comum não conta");
  assert.equal(by("congelar").caught_at,null);
  assert.equal(s.caught,2);
  // Fora da janela de 7 dias não conta.
  assert.equal(B.status({now:Date.now()+B.WINDOW_MS+60000}).caught,0);
  // Aba Piloto mostra o roteiro (mesmo sem piloto ligado).
  const page=await (await fetch(base+"/admin/hidra?aba=piloto",{headers:{Cookie:sOrg.cookie}})).text();
  assert.match(page,new RegExp("Testes de burla · 2 de "+s.core_total));
  assert.match(page,/Matar o Hidra no Gerenciador de Tarefas/);
  assert.match(page,/pegou \d+ \w+/);
  // No relatório do piloto o roteiro vira um item do "pronto para valer?".
  const P=require("../src/hidra-piloto");
  P.start(owner);
  const item=P.report().checks.find(c=>c.key==="burla");
  assert.equal(item.result,"wait");assert.equal(item.value,"2 de "+s.core_total);
  P.stop(owner);
});

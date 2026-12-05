"use strict";
// Dono (2026-12-02): teste de menu sozinho quando o jogo abre, ao retomar a análise e ao iniciar a análise de um
// jogador. Só em PC com o jogo aberto. E o Hidra nunca acusa os próprios arquivos nas regras.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-menuauto-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
const store=require("../src/store");
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const regras=require("../src/hidra-regras");

let n=0;
function user(){const id="64000000000000"+String(1000+(++n));community.syncDiscordProfile({id,username:"m"+n,global_name:"Jogador "+n});return id;}
const hex=s=>crypto.createHash("sha256").update("menu:"+s).digest("hex");
const T0=Date.now();
function paired(){
  const id=user(),tag=String(n);
  const {code}=hidra.createPairCode(id,T0);
  const r=hidra.pair({code,hwid:{machine:hex("m"+tag),board:hex("b"+tag),disk:hex("d"+tag)},device_name:"PC "+tag,app_version:"1.9.0"},{now:T0+1000});
  return {id,device:()=>hidra.authDevice("Bearer "+r.token)};
}
let seq=0;
const beat=(p,now,game=true)=>hidra.heartbeat(p.device(),{seq:++seq,boot_id:"boot-menu-"+p.id.slice(-4),state:"protegido",app_version:"1.9.0",
  services:[],...(game?{game:{id:"superhero",running:true}}:{})},{now});

test("jogo aberto: teste de menu uma vez por partida, depois de o jogo carregar",()=>{
  const p=paired();
  assert.equal(beat(p,T0+2000,false).command,null,"sem jogo, nada");
  assert.equal(beat(p,T0+10000).command,null,"jogo acabou de abrir: espera carregar");
  assert.equal(beat(p,T0+40000).command,null);
  assert.equal(beat(p,T0+60000).command,"teste-menu","45 s depois: testa");
  assert.equal(beat(p,T0+70000).command,null,"uma vez só por partida");
  assert.equal(beat(p,T0+5*60000).command,null);
  // fechou o jogo por mais de 3 min e abriu de novo = partida nova
  beat(p,T0+6*60000,false);
  assert.equal(beat(p,T0+10*60000).command,null);
  assert.equal(beat(p,T0+11*60000).command,"teste-menu");
});

test("análise parada: sem teste automático; retomar testa quem está com o jogo aberto",()=>{
  const comJogo=paired(),semJogo=paired();
  const t=T0+20*60000;
  hidra.setPaused("adm",true,{now:t});
  assert.equal(beat(comJogo,t+1000).paused,true);
  assert.equal(beat(comJogo,t+60000).command,null,"parada: não testa");
  beat(semJogo,t+60000,false);
  hidra.setPaused("adm",false,{now:t+61000});
  assert.equal(beat(comJogo,t+62000).command,"teste-menu","retomou: testa na hora");
  assert.equal(beat(semJogo,t+62000,false).command,null,"sem jogo aberto, as teclas iriam para outra janela");
  assert.equal(beat(comJogo,t+120000).command,null,"o automático da partida já conta como feito");
});

test("iniciar análise do jogador testa os PCs dele com o jogo aberto",()=>{
  const p=paired(),outro=paired();
  const t=T0+40*60000;
  beat(p,t);beat(outro,t);
  hidra.startReview("adm",p.id,{now:t+1000});
  assert.equal(beat(p,t+2000).command,"teste-menu");
  assert.equal(beat(outro,t+2000).command,null,"só o jogador analisado");
});

test("regras nunca acusam os arquivos do próprio Hidra AC",()=>{
  const parsed=regras.parse(`regra "Exe apagado [[{nome}]]" {
    nivel = alto
    fonte = usn
    acao contem "FILE_DELETE"
    nome termina ".exe"
}`);
  assert.ok(parsed.rules.length===1,"regra de teste válida");
  const own=[String.raw`C:\Users\x\Videos\hidra-ac\src\HidraAC\bin\Release\net8.0-windows\HidraAC.exe`,String.raw`C:\Program Files\HidraAC\HidraAC.exe`];
  process.env.HIDRA_TRUST_DEV="1"; // build de desenvolvimento só vale com a chave ligada
  for(const caminho of own)assert.equal(regras._test.hidraOwn({caminho,nome:"HidraAC.exe"}),true,caminho);
  delete process.env.HIDRA_TRUST_DEV;
  assert.equal(regras._test.hidraOwn({caminho:own[0]}),false,"sem a chave, pasta de desenvolvimento não é da casa");
  assert.equal(regras._test.hidraOwn({caminho:String.raw`C:\Users\x\Downloads\HidraAC.exe`,nome:"HidraAC.exe"}),false,"só o nome não basta");
  assert.equal(regras._test.hidraOwn({caminho:String.raw`C:\ProgramData\BlackHole\Restauracao\x.json`}),true,"Otimizador BLACK HOLE (backup, não roda)");
  assert.equal(regras._test.hidraOwn({caminho:String.raw`C:\ProgramData\BlackHole\Restauracao\x.exe`}),false,"exe em ProgramData não é da casa (qualquer um cria a pasta)");
  assert.equal(regras._test.hidraOwn({caminho:String.raw`C:\Users\x\Downloads\BlackHole.exe`}),false,"só o nome não basta");
  void store;
});

test("achados do app nas pastas do Hidra e do Otimizador BLACK HOLE são ignorados",()=>{
  const p=paired();
  const before=store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=?",p.device().id).n;
  hidra.addFindings(p.device(),{findings:[
    {code:"RULE_MATCH",severity:"high",label:"Exe apagado",detail:String.raw`C:\Program Files\HidraAC\HidraAC.exe`},
    {code:"RULE_MATCH",severity:"high",label:"Exe apagado",detail:String.raw`C:\ProgramData\BlackHole\Logs\otimizador.log`},
    {code:"RULE_MATCH",severity:"high",label:"Exe apagado",detail:String.raw`C:\Users\x\Desktop\loader.exe`}]},{now:T0+90*60000});
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=?",p.device().id).n-before,1,"só o de fora conta");
});

test("pasta confiável só na raiz do disco: imitação dentro do usuário não passa (Fase 1)",()=>{
  const ok=[String.raw`C:\Program Files\HidraAC\HidraAC.exe`,String.raw`D:\ProgramData\BlackHole\Logs\a.log`,
    String.raw`\?\C:\Program Files (x86)\BlackHole\x.dll`,String.raw`\Device\HarddiskVolume3\Program Files\HidraAC\HidraAC.exe`,
    String.raw`%ProgramData%\BlackHole\Restauracao\r.json`,String.raw`Processo HidraAC.exe em C:/Program Files/HidraAC/HidraAC.exe (pid 4)`];
  for(const t of ok)assert.equal(hidra.trustedPath(t),true,t);
  const bad=[String.raw`C:\Users\x\Program Files\HidraAC\cheat.exe`,String.raw`C:\Users\x\AppData\Local\Temp\programdata\blackhole\inject.exe`,
    String.raw`C:\Program Files\HidraAC\..\..\Users\x\cheat.exe`,String.raw`C:\Program Files\HidraAC\HidraAC.exe carregou C:\Users\x\menu.dll`,
    "HidraAC.exe","",String.raw`\servidor\Program Files\HidraAC\x.exe`,String.raw`\\servidor\Program Files\HidraAC\x.exe`,
    String.raw`C:\ProgramData\BlackHole\cheat.exe`,String.raw`C:\ProgramData\HidraAC\menu.dll`,String.raw`C:\ProgramData\BlackHole-x\a.exe`,
    String.raw`C:\Program Files\HidraAC\x.exe \\evil\share\cheat.dll`,String.raw`C:\Program Files\HidraAC\..`];
  for(const t of bad)assert.equal(hidra.trustedPath(t),false,t);
});

test("achado forte nunca é descartado pela pasta (Fase 1)",()=>{
  const p=paired();
  const before=store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=?",p.device().id).n;
  hidra.addFindings(p.device(),{findings:[
    {code:"HASH_MATCH",severity:"high",label:"Cheat conhecido",detail:String.raw`C:\Program Files\HidraAC\menu.exe`},
    {code:"RULE_MATCH",severity:"high",label:"Exe apagado",detail:String.raw`C:\Users\x\Program Files\HidraAC\cheat.exe`}]},{now:T0+95*60000});
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=?",p.device().id).n-before,2);
});

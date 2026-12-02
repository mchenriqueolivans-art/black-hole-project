"use strict";
// Dono (2026-12-02): ban grudento (outra conta/reinstalar no mesmo PC continua banido) e arquivo disfarçado
// de imagem/documento (cheat.png.exe). O ban grudento já era do pareamento; o teste tranca isso.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-grud-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
const store=require("../src/store");
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const sig=require("../src/hidra-assinaturas");

let n=0;
function user(){const id="65000000000000"+String(1000+(++n));community.syncDiscordProfile({id,username:"g"+n,global_name:"Jogador "+n});return id;}
const hex=s=>crypto.createHash("sha256").update("grud:"+s).digest("hex");
const PC={machine:hex("maq"),board:hex("placa"),disk:hex("disco")};
function pairOn(id,hw=PC){
  const {code}=hidra.createPairCode(id);
  return hidra.pair({code,hwid:hw,device_name:"PC",app_version:"1.9.0"}).token;
}

test("ban grudento: outra conta no MESMO PC não consegue parear nem usar o app",()=>{
  const trapaceiro=user();
  const token=pairOn(trapaceiro);
  hidra.ban("adm",trapaceiro,"HACKER");
  // o próprio aparelho cai na tela de banido
  assert.throws(()=>hidra.authDevice("Bearer "+token),e=>e.code==="banned");
  // mesma conta tentando gerar código de novo
  assert.throws(()=>hidra.createPairCode(trapaceiro),e=>e.code==="banned");
  // OUTRA conta no mesmo PC
  const laranja=user();
  assert.throws(()=>pairOn(laranja),e=>e.code==="banned","conta nova no PC banido é recusada");
  // mesmo trocando UMA peça do PC (disco novo), 2 de 3 ainda batem
  assert.throws(()=>pairOn(user(),{machine:PC.machine,board:PC.board,disk:hex("disco-novo")}),e=>e.code==="banned");
  // um PC totalmente diferente continua livre
  assert.ok(pairOn(user(),{machine:hex("x"),board:hex("y"),disk:hex("z")}),"outro PC não é afetado");
});

test("arquivo disfarçado de imagem/documento vira alerta grave",()=>{
  const id=user();
  const token=pairOn(id,{machine:hex("m2"),board:hex("b2"),disk:hex("d2")});
  const dev=hidra.authDevice("Bearer "+token);
  const before=store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=?",dev.id).n;
  sig.addFiles(dev,{files:[
    {sha256:hex("f1"),name:"minha foto.png.exe",path:"C:\\Users\\x\\Downloads\\minha foto.png.exe",signer:"",source:"downloads"},
    {sha256:hex("f2"),name:"relatorio.pdf.scr",path:"C:\\Users\\x\\Desktop\\relatorio.pdf.scr",signer:"",source:"desktop"},
    {sha256:hex("f3"),name:"foto-de-verdade.png",path:"C:\\Users\\x\\Pictures\\foto-de-verdade.png",signer:"",source:"downloads"}]});
  const found=store.all("SELECT severity,label,detail FROM hidra_findings WHERE device_id=? AND code='MASQUERADE'",dev.id);
  assert.equal(found.length,2,"os dois disfarçados viram achado, a foto de verdade não");
  assert.ok(found.every(f=>f.severity==="high"));
  assert.ok(store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=?",dev.id).n>before);
});

test("arquivos do Hidra e do Otimizador BLACK HOLE não contam como disfarce",()=>{
  const id=user();
  const token=pairOn(id,{machine:hex("m3"),board:hex("b3"),disk:hex("d3")});
  const dev=hidra.authDevice("Bearer "+token);
  sig.addFiles(dev,{files:[{sha256:hex("f4"),name:"logo.png.exe",path:"C:\\Program Files\\HidraAC\\logo.png.exe",signer:"",source:"process"}]});
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=? AND code='MASQUERADE'",dev.id).n,0);
});

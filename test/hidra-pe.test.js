"use strict";
// Hidra AC v1.19 (2026-12-06): data de compilacao do executavel (TimeDateStamp do PE) - src/hidra-pe.js, puro.
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const pe=require("../src/hidra-pe");

const {makePe,makeAppHost,BUNDLE_SIG}=require("./hidra-pe-fixture");
const NOW=Date.UTC(2026,11,6,12,0,0);

test("peStamp le Machine e TimeDateStamp de PE32+ e PE32",()=>{
  assert.deepEqual(pe.peStamp(makePe({ts:1733412345,machine:0x8664})),{ts:1733412345,machine:34404,repro:false,managed:false});
  assert.deepEqual(pe.peStamp(makePe({ts:1700000000,machine:0x14c,plus:false})),{ts:1700000000,machine:332,repro:false,managed:false});
  assert.deepEqual(pe.peStamp(makePe({machine:0xaa64,debug:false})),{ts:1733412345,machine:43620,repro:false,managed:false});
});

test("peStamp marca REPRO (debug tipo 16) e .NET (diretorio CLR)",()=>{
  assert.equal(pe.peStamp(makePe({repro:true})).repro,true);
  assert.equal(pe.peStamp(makePe({repro:true,plus:false})).repro,true);
  assert.equal(pe.peStamp(makePe({clr:true})).managed,true);
  assert.equal(pe.usable(pe.peStamp(makePe({repro:true})),NOW),false,"build reproduzivel: a data e um hash");
  assert.equal(pe.usable(pe.peStamp(makePe({clr:true})),NOW),false,".NET repete a data em todo app da versao");
  assert.equal(pe.usable(pe.peStamp(makePe()),NOW),true);
});

test("peStamp: apphost/singlefilehost do .NET (nativo, sem CLR), PyInstaller e AutoIt contam como 'managed' (stub comum)",()=>{
  // Revisao 2026-12-06: o apphost repete a data em todo app publicado com a mesma versao do SDK. A DENY so tinha o 8.0.33.
  const ts=1739999999; // data qualquer fora da DENY (outra versao do SDK)
  const host=pe.peStamp(makeAppHost({ts}));
  assert.equal(host.managed,true);assert.equal(host.ts,ts);
  assert.equal(pe.usable(host,NOW),false);
  const marks=[BUNDLE_SIG,Buffer.from("hostfxr","latin1"),Buffer.from("hostfxr","utf16le"),Buffer.from("DOTNET_ROOT","utf16le"),Buffer.from("DOTNET_ROOT","latin1"),
    Buffer.from([0x4d,0x45,0x49,0x0c,0x0b,0x0a,0x0b,0x0e]),Buffer.from("AU3!EA06","latin1")];
  for(const m of marks)assert.equal(pe.peStamp(makePe({ts,extra:m})).managed,true,"marca "+m.toString("hex"));
  assert.equal(pe.peStamp(makePe({ts,extra:Buffer.from("hostfx","latin1")})).managed,false,"pedaco da palavra nao conta");
  assert.equal(pe.peStamp(makePe({ts})).managed,false,"exe nativo comum continua aproveitavel");
});

test("whyUnusable explica o motivo de verdade",()=>{
  assert.match(pe.whyUnusable({ts:0}),/sem data \(n\u00e3o \u00e9 execut\u00e1vel\)/);
  assert.match(pe.whyUnusable(null),/sem data/);
  assert.match(pe.whyUnusable({ts:0x2A425E19}),/data padr\u00e3o do compilador/,"Delphi");
  assert.match(pe.whyUnusable({ts:pe.MIN_TS-1}),/data padr\u00e3o do compilador/);
  assert.match(pe.whyUnusable({ts:Math.floor(NOW/1000)+10*86400},NOW),/futuro/);
  assert.match(pe.whyUnusable({ts:1733412345,repro:true},NOW),/reproduz\u00edvel/);
  assert.match(pe.whyUnusable({ts:1733412345,managed:true},NOW),/\.NET ou empacotado/);
  assert.equal(pe.whyUnusable({ts:1733412345},NOW),"");
});

test("peStamp: nao PE, truncado ou cabecalho estragado devolve null (nunca lanca)",()=>{
  assert.equal(pe.peStamp(null),null);
  assert.equal(pe.peStamp(Buffer.from("nao e exe")),null);
  assert.equal(pe.peStamp(Buffer.alloc(200)),null,"sem MZ");
  const good=makePe();
  assert.equal(pe.peStamp(good.subarray(0,0x90)),null,"cortado antes do COFF inteiro");
  // Cortado depois do COFF mas antes do debug: le a data, repro fica false.
  const cut=pe.peStamp(makePe({repro:true}).subarray(0,0x1f0));
  assert.equal(cut.ts,1733412345);assert.equal(cut.repro,false);
  const bad=makePe();bad.writeUInt32LE(0x12345678,0x80);
  assert.equal(pe.peStamp(bad),null,"sem PE\\0\\0");
  const far=makePe();far.writeUInt32LE(0x7fffffff,0x3c);
  assert.equal(pe.peStamp(far),null,"e_lfanew fora do arquivo");
  const magic=makePe();magic.writeUInt16LE(0x107,0x98);
  assert.equal(pe.peStamp(magic),null,"magic desconhecido");
  // Lixo aleatorio com MZ nao quebra.
  for(let i=0;i<200;i++){const r=crypto.randomBytes(300);r[0]=0x4d;r[1]=0x5a;assert.doesNotThrow(()=>pe.peStamp(r));}
});

test("usable: 0, antes de 2005, futuro e lista DENY nunca servem",()=>{
  const at=ts=>pe.usable({ts,machine:34404,repro:false,managed:false},NOW);
  assert.equal(at(0),false);
  assert.equal(at(0xFFFFFFFF),false);
  assert.equal(at(0x2A425E19),false,"Delphi");
  assert.equal(at(pe.MIN_TS-1),false,"antes de 2005");
  assert.equal(at(pe.MIN_TS),true);
  assert.equal(at(Math.floor(NOW/1000)+2*86400),true,"ate 2 dias no futuro");
  assert.equal(at(Math.floor(NOW/1000)+2*86400+1),false);
  for(const ts of pe.DENY)assert.equal(at(ts),false,"DENY "+ts.toString(16));
  assert.ok(pe.DENY.has(0x6ada71a9),"apphost .NET 8 x64");
  assert.equal(pe.usable(null),false);
  assert.equal(pe.usable({ts:"1733412345"},NOW),true,"numero em texto ainda e inteiro");
  assert.equal(pe.usable({ts:1733412345.5},NOW),false);
});

test("iso formata em UTC sem milissegundos",()=>{
  assert.equal(pe.iso(1733412345),"2024-12-05T15:25:45Z");
  assert.equal(pe.iso(0),"");
});


test("data com os 16 bits de baixo zerados (apphost do SDK) e stubs do app nao servem para familia", () => {
  const pe = require("../src/hidra-pe");
  const now = Date.UTC(2026, 11, 6);
  assert.equal(pe.isCommonTs(0x6ada0000), true);
  assert.equal(pe.usable({ ts: 0x6ada0000, repro: false, managed: false }, now), false);
  assert.match(pe.whyUnusable({ ts: 0x6ada0000 }, now), /compilador/);
  assert.equal(pe.usable({ ts: 0x6ada1234, repro: false, managed: false }, now), true);
  for (const marca of ["NullsoftInst", "rDlPtS", "InnoSetupLdrWindow", "electron.asar", ">AUTOHOTKEY SCRIPT<", "AU3!EA05"])
    assert.equal(pe.isSharedStub(Buffer.concat([Buffer.alloc(64), Buffer.from(marca, "latin1"), Buffer.alloc(8)])), true, marca);
  assert.equal(pe.isSharedStub(Buffer.from([0, 0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0])), true, "7z");
  assert.equal(pe.isSharedStub(Buffer.from([0, 0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0])), true, "rar");
  assert.equal(pe.isSharedStub(Buffer.from("Nullsoft", "latin1")), false);
});

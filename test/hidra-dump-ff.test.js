"use strict";
// Hidra AC — ferramentas de dump e tipos de cheat pedidos pelo dono (2026-12-16): aim legit, silent, magnet,
// jetpack infinito, ghost hack, key infinita, key crack. Só nomes específicos: palavra solta não entra.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-dumpff-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
require("../src/community");
const ass=require("../src/hidra-assinaturas");

test("dump e tipos de cheat do dono entram na política dos apps",()=>{
  ass.invalidate();
  const s=ass.policy().signatures;
  const has=(list,m)=>list.some(x=>x.match===m);
  for(const m of ["il2cppinspector","il2cppdumper","ffmod","aimlegit","aim magnet","magic bullet","ghosthack",
    "jetpack infinito","keycrack","key infinita","silentaim","gameguardian","frida-"])
    assert.ok(has(s.processes,m),"processo: "+m);
  for(const m of ["il2cppinspector","aim legit","aim magnet","ghost hack","jetpack infinito","key crack","silent aim"])
    assert.ok(has(s.windows,m),"janela: "+m);
  for(const m of ["il2cpp","ffmod","aim legit","aim magnet","ghost hack","jetpack infinito","key crack","key infinita"])
    assert.ok(has(s.file_names,m),"nome de arquivo: "+m);
});

test("palavras soltas que pegariam programa inocente não entram",()=>{
  ass.invalidate();
  const s=ass.policy().signatures;
  const all=[...s.processes,...s.windows,...s.file_names].map(x=>x.match);
  for(const m of ["magnet","jetpack","ghost","legit","key","crack","silent","dump","offsets"])
    assert.ok(!all.includes(m),"não pode ter a palavra solta: "+m);
  const novos=["il2cpp","ffmod","aim legit","aim magnet","ghost hack","jetpack infinito","key crack","key infinita","head trick"];
  assert.ok(s.file_names.filter(x=>novos.includes(x.match)).every(x=>x.severity==="medium"),"nome de arquivo novo fica em médio");
});

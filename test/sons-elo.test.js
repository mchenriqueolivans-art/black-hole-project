"use strict";
// Sons da interface e subida de elo (dono, 30 Dez 2026).
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const ler=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
test("a subida de elo usa os mesmos ranks, na mesma ordem, do src/rank.js",()=>{
  const js=ler("web/ui/elo.js"),r=[...js.slice(js.indexOf("RANKS="),js.indexOf("ESTOURO=")).matchAll(/\["(\w+)","([^"]+)"/g)].map(m=>[m[1],m[2]]);
  assert.deepEqual(r,require("../src/rank").RANKS.map(x=>[x.key,x.name]));
});
test("os sons usados existem, são WAV e são leves",()=>{
  for(const [n,max] of [["passa",10],["clica",15],["aba",30],["elo",400]]){const b=fs.readFileSync(path.join(__dirname,"..","web","sons",n+".wav"));assert.equal(b.subarray(0,4).toString(),"RIFF");assert.ok(b.length<max*1024,n);assert.ok(ler("src/static-assets.js").includes(`"sons/${n}.wav"`));}
});

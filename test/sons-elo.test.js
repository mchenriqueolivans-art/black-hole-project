"use strict";
// Sons da interface e subida de elo (dono, 30 Dez 2026).
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const ler=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
test("a subida de elo usa os mesmos ranks, na mesma ordem, do src/rank.js",()=>{
  const js=ler("web/ui/elo.js"),r=[...js.slice(js.indexOf("RANKS="),js.indexOf("ESTOURO=")).matchAll(/\["(\w+)","([^"]+)"/g)].map(m=>[m[1],m[2]]);
  assert.deepEqual(r,require("../src/rank").RANKS.map(x=>[x.key,x.name]));
});
test("os sons usados existem, são WAV e são leves",()=>{
  for(const [n,max] of [["passa",10],["clica",15],["aba",30],["elo",400],["elo-ferro",400],["elo-bronze",400],["elo-prata",400],["elo-esmeralda",400],["elo-diamante",400],["elo-imortal",400],["elo-radiante",400]]){const b=fs.readFileSync(path.join(__dirname,"..","web","sons",n+".wav"));assert.equal(b.subarray(0,4).toString(),"RIFF");assert.ok(b.length<max*1024,n);assert.ok(ler("src/static-assets.js").includes(`"sons/${n}.wav"`));}
});
test("rank com filme próprio tem vídeo e som publicados",()=>{
  const js=ler("web/ui/elo.js"),lista=ler("src/static-assets.js"),filmes=[...js.slice(js.indexOf("FILMES="),js.indexOf("var meta=")).matchAll(/(\w+):\{pronto/g)].map(m=>m[1]);
  assert.deepEqual(filmes,require("../src/rank").RANKS.map(r=>r.key).filter(k=>k!=="sem"));
  for(const k of filmes){assert.ok(require("../src/rank").RANKS.some(r=>r.key===k),k);assert.ok(lista.includes(`"media/subida-${k}.mp4"`),k);assert.ok(lista.includes(`"sons/elo-${k}.wav"`),k);
    const b=fs.readFileSync(path.join(__dirname,"..","web","media",`subida-${k}.mp4`));assert.equal(b.subarray(4,8).toString(),"ftyp");assert.ok(b.length<2.5*1024*1024,"vídeo leve");}
});

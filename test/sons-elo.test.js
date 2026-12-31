"use strict";
// Sons da interface e subida de elo (dono, 30 Dez 2026).
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(require("node:os").tmpdir(),"bh-elo-")),"t.sqlite");process.env.MP_PAYMENTS_ENABLED="false";
const ler=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
test("a subida de elo usa os mesmos ranks, na mesma ordem, do src/rank.js",()=>{
  const js=ler("web/ui/elo.js"),r=[...js.slice(js.indexOf("RANKS="),js.indexOf("FILMES=")).matchAll(/\["(\w+)","([^"]+)"/g)].map(m=>[m[1],m[2]]);
  assert.deepEqual(r,require("../src/rank").RANKS.map(x=>[x.key,x.name]));
});
test("os sons usados existem, são WAV e são leves",()=>{
  for(const [n,max] of [["passa",10],["clica",15],["aba",30],["elo",400],["elo-ferro",400],["elo-bronze",400],["elo-prata",400],["elo-esmeralda",400],["elo-diamante",400],["elo-imortal",400],["elo-radiante",400]]){const b=fs.readFileSync(path.join(__dirname,"..","web","sons",n+".wav"));assert.equal(b.subarray(0,4).toString(),"RIFF");assert.ok(b.length<max*1024,n);assert.ok(ler("src/static-assets.js").includes(`"sons/${n}.wav"`));}
});
test("rank com filme próprio tem vídeo e som publicados",()=>{
  const js=ler("web/ui/elo.js"),lista=ler("src/static-assets.js"),filmes=[...js.slice(js.indexOf("FILMES="),js.indexOf("var meta=")).matchAll(/(\w+):\{pronto/g)].map(m=>m[1]);
  assert.deepEqual(filmes,require("../src/rank").RANKS.map(r=>r.key).filter(k=>k!=="sem"));
  assert.doesNotMatch(js,/prefers-reduced-motion|ESTOURO|sb-ver|rank-"/,"só existe a animação do filme (dono, 31 Dez 2026)");
  for(const k of filmes){assert.ok(require("../src/rank").RANKS.some(r=>r.key===k),k);assert.ok(lista.includes(`"media/subida-${k}.mp4"`),k);assert.ok(lista.includes(`"sons/elo-${k}.wav"`),k);
    const b=fs.readFileSync(path.join(__dirname,"..","web","media",`subida-${k}.mp4`));assert.equal(b.subarray(4,8).toString(),"ftyp");assert.ok(b.length<2.5*1024*1024,"vídeo leve");}
});
test("a subida de rank é liberada uma vez por conta, mesmo com duas abas ou dois aparelhos",()=>{
  const store=require("../src/store");require("../src/community");const rank=require("../src/rank"),id="970000000000000001";
  assert.equal(rank.visto(id),null);assert.equal(rank.comemora(id,5),true,"primeira anotação");assert.equal(rank.visto(id),0,"nunca acima do rank de verdade");
  store.run("UPDATE elo_visto SET nivel=-1 WHERE discord_id=?",id);
  assert.equal(rank.comemora(id,0),true);assert.equal(rank.comemora(id,0),false,"segunda aba não repete");
  store.run("UPDATE elo_visto SET nivel=3 WHERE discord_id=?",id);assert.equal(rank.comemora(id,0),false,"caiu: anota sem festa");assert.equal(rank.visto(id),0);
});

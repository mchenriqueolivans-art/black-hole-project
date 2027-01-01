"use strict";
// Abertura do Diário: filme publicado, só na entrada dos modos, e a tela não recarrega enquanto toca.
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path");
const le=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
test("a abertura do Diário está publicada e não prende ninguém",()=>{
  const {assetUrl}=require("../src/static-assets");
  assert.match(assetUrl("media/diario-abertura.mp4"),/\?v=/);assert.match(assetUrl("ui/diario-abertura.js"),/\?v=/);
  const b=fs.readFileSync(path.join(__dirname,"..","web","media","diario-abertura.mp4"));
  assert.equal(b.subarray(4,8).toString(),"ftyp");assert.ok(b.indexOf("moov")<b.indexOf("mdat"),"começa a tocar antes de baixar tudo");assert.ok(b.length<16*1024*1024);
  const tela=le("web/components/diario.js"),js=le("web/ui/diario-abertura.js");
  assert.ok(tela.includes('qual==="modos"?["ui/diario-abertura.js"]:[]'));
  assert.ok(js.includes('"bh-di-abertura-1-"+(eu?eu.content:"")'),"uma vez por jogador");
  assert.ok(js.includes("Pular")&&js.includes("Escape")&&js.includes("6000"));
  assert.ok(le("web/ui/diario.js").includes("sujo||el.dataset.abertura"));
});

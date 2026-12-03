"use strict";
// Otimização "não ficar pesado no PC do pessoal" (dono, 2026-12-03): economiza sem tirar função
// nem animação — a regra do site é animar sempre (ver motion-preference.test.js).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.join(__dirname,"..","web",p),"utf8");

test("animação infinita fora da tela pausa pelo atributo e volta ao aparecer",()=>{
  const js=read("ui/interactions.js"),css=read("ui.css");
  assert.match(js,/IntersectionObserver/);
  assert.match(js,/iterations!==Infinity/,"só mexe nas animações infinitas");
  assert.match(js,/setAttribute\("data-bh-off"/);assert.match(js,/removeAttribute\("data-bh-off"\)/);
  assert.match(css,/\[data-bh-off\][^{]*\{animation-play-state:paused!important\}/);
});
test("PC fraco perde só o desfoque do vidro; nenhuma animação é desligada",()=>{
  const css=read("ui.css");
  const rule=css.match(/html\.bh-lite[^{]*\{([^}]*)\}/);
  assert.ok(rule,"existe a regra do modo leve");
  assert.match(rule[1],/backdrop-filter:none/);
  assert.doesNotMatch(css,/html\.bh-lite[^{]*\{[^}]*animation/,"o modo leve não mexe em animação");
});
test("o laço da página inicial só escreve estilo quando o valor muda",()=>{
  const js=read("ui/home-scroll.js");
  assert.match(js,/function st\(el,k,v\)/);
  const loop=js.slice(js.indexOf("function frame(now)"),js.indexOf("Títulos [data-chars]"));
  assert.doesNotMatch(loop,/\.style\.[a-zA-Z]+=/,"nada de escrita direta dentro do laço");
});

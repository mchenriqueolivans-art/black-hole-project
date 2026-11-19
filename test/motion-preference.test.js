"use strict";
// Decisão do dono (2026-11-19): o site anima SEMPRE. Não há botão de reduzir
// animações nem modo reduzido — nem pelo aviso do sistema
// (prefers-reduced-motion), nem por escolha salva. core.js ainda apaga a
// escolha antiga ("bh-reduce") que navegadores guardaram quando o botão
// existia. Este teste trava esse comportamento no código-fonte (o render em si
// é conferido no navegador).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const WEB=path.join(__dirname,"..","web");
const read=p=>fs.readFileSync(path.join(WEB,p),"utf8");
const MOTION=["motion/core.js","motion/blackhole.js","motion/void-hole.js"];

test("o CSS do site novo não tem modo reduzido (nem pelo SO, nem por classe)",()=>{
  for(const file of ["tokens.css","ui.css","pages.css","account.css","home.css","auth.css","guildas.css","identity.css","player.css","shop.css"]){
    const css=read(file);
    assert.doesNotMatch(css,/@media\s*\(prefers-reduced-motion/,file+" não zera animação pelo @media do SO");
    assert.doesNotMatch(css,/\.bh-reduce/,file+" não tem modo reduzido por classe");
  }
});

test("os motores de animação não leem escolha de reduzir nem o aviso do sistema",()=>{
  for(const file of MOTION){
    const src=read(file);
    assert.doesNotMatch(src,/localStorage\.getItem\("bh-reduce"\)/,file+" não lê escolha de reduzir");
    assert.doesNotMatch(src,/classList\.(?:add|contains)\("bh-reduce"\)/,file+" não usa a classe de redução");
    assert.doesNotMatch(src,/matchMedia\([^)]*prefers-reduced-motion/,file+" não obedece ao aviso do sistema");
  }
  const core=read("motion/core.js");
  assert.match(core,/localStorage\.removeItem\("bh-reduce"\)/,"core.js apaga a escolha antiga salva no navegador");
  assert.match(core,/reduced:false/,"BHMotion.reduced fica sempre false (compatibilidade)");
});

test("o buraco negro usa palco fixo e desliza para o lado no scroll (estilo sites grandes)",()=>{
  const bh=read("motion/blackhole.js");
  assert.match(bh,/data-bh-stage/,"mede o progresso pelo palco fixo");
  assert.match(bh,/group\.position\.x\s*=/,"desliza o buraco negro no eixo X");
  const css=read("ui.css");
  assert.match(css,/\.bh-void-stage/);
  assert.match(css,/position:sticky/,"canvas/texto presos (sticky)");
  const comp=fs.readFileSync(path.join(__dirname,"..","web","components","index.js"),"utf8");
  assert.match(comp,/data-bh-stage/,"o hero alto cria o palco");
  const home=fs.readFileSync(path.join(__dirname,"..","web","components","home.js"),"utf8");
  assert.match(home,/data-void-hole/,"a home usa o buraco negro VOID fixo atrás da página");
  assert.match(read("ui/home-scroll.js"),/voidStage/,"a rolagem conduz o buraco negro da home");
});

test("não existe botão de reduzir animações em nenhuma tela do site novo",()=>{
  const inter=read("ui/interactions.js");
  assert.doesNotMatch(inter,/data-bh-motion-toggle|bh-reduce/,"sem handler do botão");
  const comp=fs.readFileSync(path.join(__dirname,"..","web","components","index.js"),"utf8");
  assert.doesNotMatch(comp,/data-bh-motion-toggle|Reduzir anima|Ativar anima/,"o rodapé não tem o botão");
  for(const file of ["account.js","identity.js","parallax.js","home-scroll.js"])
    assert.doesNotMatch(read("ui/"+file),/bh-reduce/,"ui/"+file+" não depende do modo reduzido");
});

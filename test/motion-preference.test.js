"use strict";
// Correção pedida pelo dono: as animações ficam LIGADAS por padrão, ignorando o
// prefers-reduced-motion do sistema (que PCs "otimizados" costumam reportar).
// A redução só acontece quando a pessoa escolhe (classe html.bh-reduce via
// localStorage), e há um botão de opt-out. Este teste trava esse comportamento
// no código-fonte (o render em si é conferido no navegador).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const WEB=path.join(__dirname,"..","web");
const read=p=>fs.readFileSync(path.join(WEB,p),"utf8");

test("o CSS não desliga animação pelo aviso do sistema; usa a classe de opt-in",()=>{
  for(const file of ["tokens.css","ui.css"]){
    const css=read(file);
    assert.doesNotMatch(css,/@media\s*\(prefers-reduced-motion/,file+" não deve zerar animação pelo @media do SO");
    assert.match(css,/\.bh-reduce/,file+" reduz só pela classe explícita");
  }
});

test("o motor e o buraco negro leem a escolha salva (localStorage), não o matchMedia",()=>{
  const core=read("motion/core.js");
  assert.match(core,/localStorage\.getItem\("bh-reduce"\)/);
  assert.doesNotMatch(core,/matchMedia\([^)]*prefers-reduced-motion/,"core.js não gate pelo SO");
  const bh=read("motion/blackhole.js");
  assert.match(bh,/localStorage\.getItem\("bh-reduce"\)/);
  assert.doesNotMatch(bh,/matchMedia\([^)]*prefers-reduced-motion/,"blackhole.js não gate pelo SO");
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
  assert.match(home,/data-bh-dock/,"a home usa a cena FIXA que ancora o buraco negro no canto ao rolar");
  assert.match(home,/data-bh-mode="home"/,"a home usa a coreografia do modo home");
});

test("existe o botão de opt-out e o handler que salva e recarrega",()=>{
  const inter=read("ui/interactions.js");
  assert.match(inter,/data-bh-motion-toggle/);
  assert.match(inter,/localStorage\.setItem\("bh-reduce","1"\)/);
  assert.match(inter,/location\.reload\(\)/);
  const comp=fs.readFileSync(path.join(__dirname,"..","web","components","index.js"),"utf8");
  assert.match(comp,/data-bh-motion-toggle/,"o rodapé tem o botão");
});

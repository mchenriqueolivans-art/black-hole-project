"use strict";
// Auditoria (2026-12-06, lacunas A6, defensivo): o texto livre das overlays da live (frase do
// cartão e @ do canal) não guarda caracteres de largura zero nem de direção do texto, que
// escondem ou invertem o que aparece na tela da live.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-ovtexto-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const {lerOpcoes,lerCena}=require("../src/routes/overlay");
test.after(()=>store.db.close());

const INVISIVEIS=["\u200b","\u200c","\u200d","\u200e","\u200f","\u202a","\u202b","\u202c","\u202d","\u202e","\u2066","\u2067","\u2068","\u2069"];

test("frase do cartão e @ do canal saem sem caracteres invisíveis ou de direção",()=>{
  for(const c of INVISIVEIS){
    const t=lerOpcoes(new URLSearchParams({t:`Campe${c}onatos ${c}valendo prêmio`})).t;
    assert.equal(t,"Campeonatos valendo prêmio",JSON.stringify(c));
    const n=lerCena(new URLSearchParams({n:`@${c}black${c}hole`})).n;
    assert.equal(n,"blackhole",JSON.stringify(c));
  }
  // Inversão do texto (U+202E) não sobra nem no começo nem no fim.
  assert.equal(lerOpcoes(new URLSearchParams({t:"\u202eoiv\u202c"})).t,"oiv");
  // Texto normal continua igual (acentos e emoji ficam).
  assert.equal(lerOpcoes(new URLSearchParams({t:"Bora jogar 🎮 às 20h!"})).t,"Bora jogar 🎮 às 20h!");
  assert.equal(lerCena(new URLSearchParams({n:"@Canal_Do.Zé"})).n,"Canal_Do.Zé");
});

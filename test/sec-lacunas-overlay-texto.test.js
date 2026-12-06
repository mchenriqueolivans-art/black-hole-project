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

// Revisão (2026-12-06): saem só os controles de direção e os invisíveis soltos. U+200C/U+200D, os
// seletores U+FE00-FE0F e as tags U+E0000-E007F ficam: fazem parte de emoji composto.
const INVISIVEIS=["\u200b","\u200e","\u200f","\u202a","\u202b","\u202c","\u202d","\u202e","\u2066","\u2067","\u2068","\u2069","\u061c","\ufeff","\u115f","\u1160","\u3164","\uffa0"];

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
  assert.equal(lerOpcoes(new URLSearchParams({t:"Bora jogar \u{1f3ae} às 20h!"})).t,"Bora jogar \u{1f3ae} às 20h!");
  assert.equal(lerCena(new URLSearchParams({n:"@Canal_Do.Zé"})).n,"Canal_Do.Zé");
});

test("emoji composto e escrita com ZWNJ continuam inteiros na overlay",()=>{
  const EMOJIS=[
    "\u2764\ufe0f\u200d\ud83d\udd25",                         // coração em chamas
    "\ud83d\udc68\u200d\ud83d\udcbb",                         // pessoa no computador
    "\ud83c\udff3\ufe0f\u200d\ud83c\udf08",                   // bandeira arco-íris
    "\ud83c\udff4\udb40\udc67\udb40\udc62\udb40\udc65\udb40\udc6e\udb40\udc67\udb40\udc7f", // bandeira com tags
    "1\ufe0f\u20e3",                                          // tecla 1
    "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645"        // persa com ZWNJ
  ];
  for(const e of EMOJIS){
    assert.equal(lerOpcoes(new URLSearchParams({t:"Bora "+e+" hoje"})).t,"Bora "+e+" hoje",JSON.stringify(e));
    assert.equal(lerCena(new URLSearchParams({n:"@canal"+e})).n,"canal"+e,JSON.stringify(e));
  }
  // Com controle de direção junto: o controle sai, o emoji fica.
  assert.equal(lerOpcoes(new URLSearchParams({t:"\u202e\u2764\ufe0f\u200d\ud83d\udd25\u200b!"})).t,"\u2764\ufe0f\u200d\ud83d\udd25!");
});

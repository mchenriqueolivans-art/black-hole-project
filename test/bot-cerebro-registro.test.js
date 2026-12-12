"use strict";
/* Caderno de perguntas do suporte (dono, 2026-12-12): anota o que o bot nao soube, junta a resposta da equipe. */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-cerebro-registro-"));
process.env.DB_PATH=path.join(temp,"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="3333333333333333333";

const store=require("../src/store");
const {responder}=require("../src/bot/cerebro");
const registro=require("../src/bot/cerebro/registro");

test("anota so o que o bot nao soube, sem dado pessoal, e soma repeticao",()=>{
  const fraca=m=>({texto:m,r:responder(m,{},{nome:"Ana"}),tipo:"duvidas"});
  assert.equal(registro.anotar(store,fraca("qual o link do site")),0); // respondeu com certeza: nao anota
  assert.equal(registro.anotar(store,fraca("oi")),0);
  const m="o xyzwq zarpelho fruta <@123456789012345678> me chama 71 99999-8888 em https://x.com";
  const id=registro.anotar(store,fraca(m));
  assert.ok(id>0);
  assert.equal(registro.anotar(store,fraca(m)),id);
  const [l]=registro.pendentes(store);
  assert.equal(l.vezes,2);
  assert.doesNotMatch(l.texto,/123456789012345678|99999|x\.com/);
  assert.match(l.texto,/@alguem.*\[numero\].*\[link\]/);
  assert.equal(l.tipo_ticket,"duvidas");
});

test("resposta da equipe fica junto da pergunta (ate 30 min)",()=>{
  const r=responder("como faço pra virar parceiro oficial do zarpelho",{},{});
  const id=registro.anotar(store,{texto:"como faço pra virar parceiro oficial do zarpelho",r:{...r,motivo:"sem_certeza"}});
  const em=Date.now();
  assert.ok(registro.respostaDaEquipe(store,{id,em,texto:"Manda seu canal que a gente avalia",agora:em+60_000}));
  assert.ok(!registro.respostaDaEquipe(store,{id,em,texto:"tarde demais",agora:em+31*60_000}));
  const l=registro.pendentes(store).find(x=>x.id===id);
  assert.equal(l.resposta_equipe,"Manda seu canal que a gente avalia");
  registro.marcar(store,[id]);
  assert.ok(!registro.pendentes(store).some(x=>x.id===id));
});

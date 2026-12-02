"use strict";
// Vitrine /jogos: mais jogados primeiro, recalculado à meia-noite de Brasília (dono, 2026-12-01).
const test=require("node:test");
const assert=require("node:assert/strict");
const os=require("node:os"),fs=require("node:fs"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-pop-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const community=require("../src/community");
const pop=require("../src/game-popularity");
const {GAMES}=require("../src/games");

test("o jogo mais jogado fica de frente e a ordem só muda à meia-noite de Brasília",()=>{
  pop._reset();
  const today=new Date("2026-12-01T15:00:00-03:00");
  const base=pop.showcaseOrder(today).map(x=>x.id);
  assert.equal(base.length,GAMES.length);
  for(let i=1;i<=3;i++){
    const id="62000000000000"+(1000+i);
    community.syncDiscordProfile({id,username:"p"+i,global_name:"Pop "+i});
    community.createGuild(id,"Pop "+i,"PO"+i,"","valorant");
  }
  assert.deepEqual(pop.showcaseOrder(today).map(x=>x.id),base,"no mesmo dia a ordem não muda");
  const tomorrow=new Date("2026-12-02T00:01:00-03:00");
  assert.equal(pop.ranked(tomorrow)[0].id,"valorant","depois da meia-noite, VALORANT é o mais jogado");
  // 2026-12-02: o SuperHero fica sempre na frente; o mais jogado vem logo ao lado.
  assert.equal(pop.showcaseOrder(tomorrow)[1].id,"superhero","SuperHero sempre na carta da frente");
  assert.equal(pop.showcaseOrder(tomorrow)[0].id,"valorant","o mais jogado fica ao lado dele");
  assert.equal(new Set(pop.showcaseOrder(tomorrow).map(x=>x.id)).size,GAMES.length,"nenhum jogo some nem repete");
  assert.equal(pop.dayKey(new Date("2026-12-02T02:30:00Z")),"2026-12-01","23:30 em Brasília ainda é o dia 1");
});

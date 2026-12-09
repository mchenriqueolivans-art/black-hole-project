"use strict";
// Campeonatos de 09/01/2027 (dono, 2026-12-09): 5 grátis em cada jogo (menos GTA 6), uma vez só.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-seed-")),"t.sqlite");
process.env.DISCORD_GUILD_ID=process.env.DISCORD_GUILD_ID||"guild-seed";
const store=require("../src/store");
const {config}=require("../src/config");
const {GAMES}=require("../src/games");
const {seedJaneiro2027}=require("../src/seed-campeonatos");

test("5 campeonatos grátis e abertos em cada jogo, no dia 09/01/2027, só uma vez",()=>{
  const made=seedJaneiro2027();
  const jogos=GAMES.filter(g=>g.id!=="gta-vi");
  assert.equal(made,jogos.length*5);
  for(const g of jogos){
    const list=store.all("SELECT * FROM tournaments WHERE guild_id=? AND game_id=?",config.guildId,g.id);
    assert.equal(list.length,5,g.id);
    for(const t of list){
      assert.equal(Number(t.fee_cents),0);
      assert.equal(t.status,"open");
      const at=Date.parse(t.starts_at);assert.ok(at>=Date.parse("2027-01-09T03:00:00Z")&&at<Date.parse("2027-01-10T03:00:00Z"),"dia 09/01/2027 no horário da Bahia");
    }
  }
  assert.equal(store.all("SELECT 1 FROM tournaments WHERE game_id='gta-vi'").length,0);
  assert.equal(seedJaneiro2027(),0,"não cria de novo");
});

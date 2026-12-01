"use strict";
// Fora do teste local (sem BH_PAGAMENTO_SIMULADO), campeonato pago não aceita pagar pela sala:
// nenhuma cobrança é criada e a vaga não é confirmada.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-sala2-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
delete process.env.BH_PAGAMENTO_SIMULADO;
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const squads=require("../src/squads");

test("sem pagamento simulado, campeonato pago recusa pagar pela sala",()=>{
  assert.equal(config.simulatedPayments,false);
  const id="950000000000000001";
  community.syncDiscordProfile({id,username:"solo",global_name:"Solo"});
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa Paga",startsAt:"2026-12-05T20:00",
    mode:"solo",teamSize:1,capacity:4,feeCents:500,rounds:3});
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
  const r=squads.createRoom(id,t.id,"Solo");
  squads.setPrize(id,r.id,"equal");
  assert.throws(()=>squads.pay(id,r.id),/ainda não foi liberado/);
  assert.equal(store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=?",t.id).n,0);
});

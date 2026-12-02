"use strict";
// Aba Discord do Hidra AC (dono, 2026-12-02): servidores do jogador e servidores marcados como cheat.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-hdc-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const community=require("../src/community");
const D=require("../src/hidra-discord");

const A="610000000000009001",B="610000000000009002";
const G1="900000000000000001",G2="900000000000000002",G3="900000000000000003";
community.syncDiscordProfile({id:A,username:"ana",global_name:"Ana"});
community.syncDiscordProfile({id:B,username:"bia",global_name:"Bia"});

test("palavra suspeita no nome é só pista",()=>{
  assert.equal(D.keyword("Free Fire XIT VIP 🔥"),"xit");
  assert.equal(D.keyword("BLACK HOLE Esports"),"");
  assert.equal(D.keyword("Mod-Menu Store"),"mod-menu");
  assert.equal(D.keyword("Espaço dos amigos"),"","'esp' dentro de palavra não conta");
});

test("login troca a lista inteira; marcado vale para todos e conta quem mais está lá",()=>{
  assert.equal(D.saveGuilds(A,[{id:G1,name:"BLACK HOLE"},{id:G2,name:"Aimbot Shop",owner:false,icon:"a".repeat(32)},{id:"x",name:"lixo"}]),2);
  D.saveGuilds(B,[{id:G2,name:"Aimbot Shop"}]);
  let v=D.forPlayer(A);
  assert.equal(v.counts.total,2);
  assert.equal(v.guilds[0].guild_id,G2,"suspeito vem primeiro");
  assert.equal(v.guilds[0].others,1,"Bia também está");
  assert.ok(v.account.guilds_synced_at>0);
  assert.ok(v.discord_created_at>1420070400000,"data de criação tirada do ID");
  D.markGuild(G2,"1",{note:"vende painel"});
  assert.equal(D.forPlayer(B).counts.bad,1,"marcação vale para a outra conta");
  assert.equal(D.badGuilds()[0].members,2);
  assert.throws(()=>D.markGuild(G3,"1"),/Nenhum jogador/);
  D.saveGuilds(A,[{id:G3,name:"Outro"}]);
  v=D.forPlayer(A);
  assert.deepEqual(v.guilds.map(g=>g.guild_id),[G3],"lista do login novo substitui a antiga");
  assert.equal(D.unmarkGuild(G2,"1"),true);
  assert.equal(D.forPlayer(B).counts.bad,0);
});

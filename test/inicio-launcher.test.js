"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),os=require("os"),path=require("path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-lh-")),"t.sqlite");process.env.MP_PAYMENTS_ENABLED="false";
const store=require("../src/store"),community=require("../src/community");
const {inicioLauncher,doLauncher}=require("../web/components/inicio-launcher"),{guildDirectory}=require("../web/components/guilds"),{GAMES}=require("../src/games");
const id="970000000000000001";community.syncDiscordProfile({id,username:"lh",global_name:"Lh"});

test("só o launcher recebe a tela de início dele",()=>{
  assert.equal(doLauncher({headers:{"user-agent":"Mozilla/5.0 BlackHoleLauncher/1.0.36"}}),true);
  for(const ua of ["Mozilla/5.0 Chrome/140",undefined])assert.equal(doLauncher({headers:{"user-agent":ua}}),false);
  assert.equal(doLauncher({}),false);
});
test("início do launcher abre para visitante, para jogador com guilda e com campeonato de jogo fora da lista",()=>{
  assert.match(inicioLauncher(null),/Comece aqui/i);
  community.createGuild(id,"Guilda Lh","LH","","el-rush");
  const cols=store.all("PRAGMA table_info(tournaments)").filter(c=>c.notnull&&c.dflt_value==null&&!c.pk&&!["title","game_id","starts_at","status"].includes(c.name));
  for(const g of ["el-rush","jogo-que-saiu"])store.run(`INSERT INTO tournaments(title,game_id,starts_at,status${cols.map(c=>","+c.name).join("")}) VALUES(?,?,?,'open'${cols.map(()=>",?").join("")})`,"Copa "+g,g,new Date(Date.now()+864e5).toISOString(),...cols.map(c=>c.name==="mode"?"squad":/INT|REAL/i.test(c.type)?8:"x"));
  const t=inicioLauncher({userId:id,csrf:"x"});
  assert.match(t,/Guilda Lh/);assert.match(t,/Copa el-rush/);assert.doesNotMatch(t,/Copa jogo-que-saiu/);
});
test("lista de guildas abre em todos os jogos, para visitante e para quem tem guilda",()=>{
  for(const s of [null,{userId:id,csrf:"x"}])for(const g of ["",...GAMES.map(x=>x.id)])assert.match(guildDirectory(s,g),/bh-gl-busca/,g);
});

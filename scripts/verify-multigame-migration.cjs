"use strict";
/* Run against a CLONE extracted from a Square Cloud snapshot, never production. */
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const snapshot=process.argv[2];
if(!snapshot || !fs.existsSync(snapshot) || !path.basename(snapshot).endsWith(".sqlite")){
 console.error("Usage: node verify-multigame-migration.cjs <snapshot-clone.sqlite>");process.exit(2);
}
const before=new DatabaseSync(snapshot,{readOnly:true});
const names=["tournaments","registrations","matches","players","user_accounts","esports_guilds","esports_guild_members"];
const exist=names.filter(t=>before.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t));
const counts=Object.fromEntries(exist.map(t=>[t,before.prepare("SELECT COUNT(*) AS n FROM "+t).get().n]));
const hadTournamentGame=before.prepare("PRAGMA table_info(tournaments)").all().some(c=>c.name==="game_id");
const hadGuildGame=before.prepare("PRAGMA table_info(esports_guilds)").all().some(c=>c.name==="game_id");
const beforeCheck=before.prepare("PRAGMA quick_check").get().quick_check;
before.close();
assert.equal(beforeCheck,"ok","Snapshot backup must be valid before migration");
process.env.DB_PATH=snapshot;
const store=require("../src/store");
require("../src/community");
const after=Object.fromEntries(exist.map(t=>[t,store.db.prepare("SELECT COUNT(*) AS n FROM "+t).get().n]));
assert.deepEqual(after,counts,"Migration must preserve every existing record");
assert.ok(store.db.prepare("PRAGMA table_info(tournaments)").all().some(c=>c.name==="game_id"));
assert.ok(store.db.prepare("PRAGMA table_info(esports_guilds)").all().some(c=>c.name==="game_id"));
const afterCheck=store.db.prepare("PRAGMA quick_check").get().quick_check;
assert.equal(afterCheck,"ok");
const newLegacyT=hadTournamentGame?null:store.db.prepare("SELECT COUNT(*) AS n FROM tournaments WHERE game_id='legacy'").get().n;
const newLegacyG=hadGuildGame?null:store.db.prepare("SELECT COUNT(*) AS n FROM esports_guilds WHERE game_id='legacy'").get().n;
if(!hadTournamentGame)assert.equal(newLegacyT,counts.tournaments||0);
if(!hadGuildGame)assert.equal(newLegacyG,counts.esports_guilds||0);
console.log(JSON.stringify({
 migration:"PASS",dbIntegrity:afterCheck,tablesPreserved:exist.length,
 tournamentsPreserved:counts.tournaments||0,guildsPreserved:counts.esports_guilds||0,
 tournamentGameColumn:true,guildGameColumn:true,legacyTournamentRows:newLegacyT,legacyGuildRows:newLegacyG
}));
store.db.close();

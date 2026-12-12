"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-archive-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.chdir(temporary); // dotenv must never read the app's real environment.
const community=require("../src/community");
const store=require("../src/store");
const {config}=require("../src/config");
const owner="730000000000000001",rival="730000000000000002",mate="730000000000000003";
for(const [id,name] of [[owner,"Lider"],[rival,"Rival"],[mate,"Parceiro"]])community.syncDiscordProfile({id,username:name.toLowerCase(),global_name:name});
const guild=community.createGuild(owner,"Guilda Arquivo","ARQ","","valorant").guild;
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

function finished(title){
 const t=store.createTournament({guildId:config.guildId,gameId:"valorant",ownerId:owner,title,startsAt:"2030-02-01T20:00:00.000Z",mode:"squad",teamSize:2,capacity:8,feeCents:0,rounds:1,vehicle:"Livre",first:"A",second:"B",mvp:"C",banner:null});
 store.updateStatus(t.id,"open",owner);
 const a=store.register({tournamentId:t.id,discordId:owner,captain:"Lider",teamName:"Time A "+t.id,players:"Lider\nParceiro",esportsGuildId:guild.id}).registration;
 const b=store.register({tournamentId:t.id,discordId:rival,captain:"Rival",teamName:"Time B "+t.id,players:"Rival\nOutro",esportsGuildId:null}).registration;
 store.run("UPDATE players SET discord_id=? WHERE registration_id=? AND game_name='Parceiro'",mate,a.id);
 store.result(t.id,a.id,1,1,7,owner);store.result(t.id,b.id,1,2,3,owner);
 const pa=store.all("SELECT id,game_name FROM players WHERE registration_id=? ORDER BY id",a.id);
 store.setPlayerResult(t.id,a.id,1,pa[0].id,5,1,owner,true);store.setPlayerResult(t.id,a.id,1,pa[1].id,2,0,owner,true);
 store.editRound(t.id,1,{label:"Queda 1",mapName:"Bind",status:"finished",scheduledAt:""},owner);
 store.updateStatus(t.id,"closed",owner);
 store.publishRound(t.id,1,owner);store.publishFinal(t.id,owner);
 return store.tournament(t.id);
}

test("homologar a final grava o registro leve; reabrir desfaz",()=>{
 const t=finished("Copa Arquivo");
 const archive=store.archiveFor(t.id);
 assert.equal(archive.champion_team,"Time A "+t.id);assert.equal(archive.mvp_name,"Lider");assert.equal(archive.total_teams,2);
 assert.deepEqual(archive.teams.map(x=>[x.position,x.guild_id,x.kills,x.wins]),[[1,guild.id,7,1],[2,null,3,0]]);
 assert.deepEqual(archive.players.filter(p=>p.games>0).map(p=>[p.position,p.game_name,p.kills,p.discord_id]),[[1,"Lider",5,owner],[2,"Parceiro",2,mate]]);
 assert.ok(store.retentionDeadline(t.id));
 store.reopenFinal(t.id,owner);
 assert.equal(store.archiveFor(t.id),null);
 store.publishFinal(t.id,owner);
 assert.ok(store.archiveFor(t.id));
});
test("só apaga depois de 7 dias, e o histórico continua para a guilda e para o jogador",()=>{
 const t=finished("Copa Sete Dias");
 assert.deepEqual(store.purgeFinishedTournaments(),[],"recém-encerrado não é apagado");
 assert.deepEqual(store.purgeFinishedTournaments(Date.now()+6*86400000),[]);
 const gone=store.purgeFinishedTournaments(Date.now()+8*86400000);
 assert.ok(gone.includes(t.id));
 assert.equal(store.tournament(t.id),undefined);
 for(const table of ["registrations","matches","round_settings","official_rounds","official_tournaments"])
  assert.equal(store.row(`SELECT COUNT(*) n FROM ${table} WHERE tournament_id=?`,t.id).n,0,table+" limpo");
 const archive=store.archiveFor(t.id);
 assert.ok(archive&&archive.purged_at,"registro leve fica");
 const mine=community.championshipsFor(mate).find(x=>Number(x.id)===t.id);
 assert.equal(mine.result,"campeao");assert.equal(mine.archive.kills,2);assert.equal(mine.archive.position,2);assert.equal(mine.archive.purged,true);
 assert.equal(community.competitiveRecordsFor(owner).valorant.wins>=1,true,"vitória continua contando");
 const guildHistory=community.guildChampionships(guild.id).find(x=>Number(x.id)===t.id);
 assert.equal(guildHistory.result,"campeao");assert.equal(guildHistory.purged,true);
 const {guildPage}=require("../web/components/guilds");
 const page=guildPage(community.guild(guild.id),{userId:owner,csrf:"f".repeat(64)},{tab:"historico"});
 assert.ok(page.includes('data-bh-open="guild-hist-'+t.id+'"')&&page.includes("Top 10 guildas"),"histórico da guilda abre o ranking");
 assert.ok(!page.includes('href="/torneio/'+t.id+'"'),"sem link para o campeonato apagado");
 const {myAccount}=require("../web/components/account");
 const account=myAccount({userId:mate,csrf:"f".repeat(64)});
 assert.ok(account.includes('data-bh-open="hist-'+t.id+'"')&&account.includes("Posição individual"),"histórico do jogador abre o desempenho");
 assert.doesNotMatch(page+account,/ style="/);
});
test("campeonato com pagamento nunca é apagado pela limpeza",()=>{
 const t=finished("Copa Paga");
 store.run("UPDATE registrations SET payment_id='pay-1' WHERE tournament_id=? AND captain_discord_id=?",t.id,owner);
 assert.ok(!store.purgeFinishedTournaments(Date.now()+30*86400000).includes(t.id));
 assert.ok(store.tournament(t.id));
});

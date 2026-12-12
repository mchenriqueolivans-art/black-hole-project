"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previous=process.cwd(),dir=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-games-"));
process.env.DB_PATH=path.join(dir,"test.sqlite");process.env.MP_PAYMENTS_ENABLED="false";process.chdir(dir);
const community=require("../src/community"),store=require("../src/store"),profiles=require("../src/profiles");
const {guildPage}=require("../web/components/guilds"),gt=require("../src/guild-teams");
let next=0;
function user(name){const id=String(760000000000000000n+BigInt(++next));community.syncDiscordProfile({id,username:"jogador"+next,global_name:name});return id;}
const session=id=>({userId:id,csrf:"a".repeat(64)});
test.after(()=>{store.db.close();process.chdir(previous);fs.rmSync(dir,{recursive:true,force:true});});

test("a mesma guilda tem elenco por jogo, perfil competitivo e pontuação separada",()=>{
 const owner=user("Líder"),player=user("Nome Discord"),outside=user("Fora"),fateOnly=user("Outro Discord");
 const {guild,invite}=community.createGuild(owner,"Guilda Multijogo","GMJ","Equipe","valorant");
 community.joinGuild(player,invite);
 profiles.saveProfile(player,"valorant",{nickname:"Nick VLR"});
 profiles.saveProfile(player,"superhero",{nickname:"Nick SH"});
 profiles.saveProfile(fateOnly,"fate-trigger",{nickname:"Nick Fate"});
 community.joinGuild(fateOnly,community.createInvite(guild.id,owner).code);
 store.run("UPDATE player_profiles SET photo_url=? WHERE discord_id=? AND game_id=?","/uploads/player-profiles/test.webp",player,"valorant");
 assert.deepEqual(community.memberGames(guild.id,player),["valorant"]);
 assert.throws(()=>community.setGuildMemberGames(guild.id,outside,player,["valorant","superhero"]),/líder e os sublíderes/);
 assert.throws(()=>community.setGuildMemberGames(guild.id,owner,player,["valorant","superhero"]),/Ative esse jogo/);
 community.setGuildGames(guild.id,owner,["valorant","superhero"]);
 community.setGuildMemberGames(guild.id,owner,player,["valorant","superhero"]);
 assert.deepEqual(community.guildGames(guild.id),["superhero","valorant"]);
 assert.equal(community.guildMembersByGame(guild.id,"superhero").find(p=>p.discord_id===player).profile_nickname,"Nick SH");
 assert.equal(community.guildMembersByGame(guild.id,"valorant").find(p=>p.discord_id===fateOnly).profile_nickname,"Nick Fate");
 assert.equal(community.guildMembers(guild.id).find(p=>p.discord_id===player).profile_nickname,"Nick VLR");
 assert.ok(community.guildsByGame("superhero").some(g=>g.id===guild.id));
 assert.equal(community.guildsForGame(owner,"superhero")[0].id,guild.id);
 const main=guildPage(community.guild(guild.id),session(owner));
 assert.match(main,/Nick VLR/);assert.match(main,/Nick Fate/,"Membros usa o perfil competitivo disponível mesmo que seja de outro jogo");assert.match(main,/player-profiles\/test.webp/);
 assert.match(main,/>@jogador2</);assert.match(main,/>JOGOS</);
 const games=guildPage(community.guild(guild.id),session(owner),{tab:"jogos",selectedGame:"superhero"});
 assert.match(games,/Nick SH/);assert.match(games,/aria-current="page">Super Hero/);
 assert.doesNotMatch(games,/<h2>Jogos da guilda<\/h2>|class="bh-guild-game-title"/);
 assert.match(games,/name="game_superhero" value="1" checked/);

 const archive=(id,game,wins)=>{const a=store.run("INSERT INTO tournament_archive(tournament_id,game_id,title,starts_at,finished_at,total_teams) VALUES(?,?,?,?,?,?)",id,game,"Copa "+game,"2027-01-01","2027-01-02",1);store.run("INSERT INTO tournament_archive_teams(archive_id,position,team_name,guild_id,kills,deaths,wins,rounds_played,points) VALUES(?,?,?,?,?,?,?,?,?)",Number(a.lastInsertRowid),1,"GMJ",guild.id,10,0,wins,3,30);};
 archive(91001,"superhero",4);archive(91002,"valorant",1);
 assert.equal(community.guildRanking({game:"superhero"}).find(g=>g.id===guild.id).wins,4);
 assert.equal(community.guildRanking({game:"valorant"}).find(g=>g.id===guild.id).wins,1);
 assert.equal(community.guildRanking({game:"fate-trigger"}).some(g=>g.id===guild.id),false);
 community.setGuildGames(guild.id,owner,["valorant"]);
 assert.deepEqual(community.guildGames(guild.id),["valorant"]);
 assert.equal(community.guildsByGame("superhero").some(g=>g.id===guild.id),false);
 assert.equal(community.guildRanking({game:"superhero"}).find(g=>g.id===guild.id).wins,4,"resultado histórico permanece no jogo correto");
});

test("sublíder pode organizar jogos; integrante comum não",()=>{
 const owner=user("Líder 2"),vice=user("Vice"),player=user("Jogador");
 const {guild,invite}=community.createGuild(owner,"Segunda Guilda","SGM","Equipe","valorant");
 community.joinGuild(vice,invite);
 const code=community.createInvite(guild.id,owner).code;community.joinGuild(player,code);
 assert.throws(()=>community.setGuildMemberGames(guild.id,player,vice,["valorant","superhero"]),/líder e os sublíderes/);
 gt.setVice(guild.id,owner,vice,true);
 community.setGuildGames(guild.id,owner,["valorant","superhero"]);
 assert.deepEqual(community.setGuildMemberGames(guild.id,vice,player,["valorant","superhero"]),["valorant","superhero"]);
 assert.match(guildPage(community.guild(guild.id),session(vice)),/data-bh-open="guild-games-manage"/);
});

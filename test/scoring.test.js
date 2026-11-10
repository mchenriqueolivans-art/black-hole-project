"use strict";
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'void-score-'));
process.env.DB_PATH=path.join(dir,'score.sqlite');
process.env.DISCORD_GUILD_ID='score-guild';
const store=require('../src/store');
const scoring=require('../src/scoring');
const views=require('../web/views');
const t=store.createTournament({guildId:'score-guild',ownerId:'moderator',title:'Teste de Pontos',startsAt:'2027-02-01T16:00:00.000Z',mode:'squad',teamSize:4,capacity:6,feeCents:0,rounds:4,vehicle:'Kuruma',first:'100',second:'50',mvp:'MVP'});
store.updateStatus(t.id,'open','moderator');
function reg(name,uid){return store.register({tournamentId:t.id,discordId:uid,teamName:name,captain:'C-'+uid,players:`C-${uid}\n${uid}-P2\n${uid}-P3\n${uid}-P4`}).registration;}
const alpha=reg('Alpha','u1'),beta=reg('Beta','u2');

test('regras aceitam classificações personalizadas e rejeitam duplicadas',()=>{
 assert.deepEqual(scoring.parsePlacement('1:20\n2=15\n3:10'),{1:20,2:15,3:10});
 assert.throws(()=>scoring.parsePlacement('1:12\n1:9'),/duplicada/i);
 assert.throws(()=>scoring.parsePlacement('1:-12'),/inválida/i);
 assert.throws(()=>scoring.parsePlacement('1:2000'),/1000/);
});
test('pontos de queda com kill, morte, bônus e classificação',()=>{
 assert.equal(store.result(t.id,alpha.id,1,1,5,'mod',2,3).score,20); // 12+5-0+3
 assert.equal(store.result(t.id,beta.id,1,2,3,'mod',4,0).score,12);
 assert.equal(store.match(t.id,alpha.id,1).deaths,2);
 assert.equal(store.standings(t.id)[0].team_name,'Alpha');
 assert.equal(store.standings(t.id)[0].deaths,2);
 assert.throws(()=>store.result(t.id,beta.id,1,1,4,'mod',1),/já foi atribuída/i);
});
test('edição de regras recalcula resultados anteriores e preserva manual',()=>{
 assert.equal(store.editScoring(t.id,{killPoints:2,deathPenalty:1,placements:'1:20\n2:12\n3:8'},'mod').kills_multiplier,2);
 assert.equal(store.match(t.id,alpha.id,1).score,31); //20+10-2+3
 assert.equal(store.match(t.id,beta.id,1).score,14); //12+6-4
 assert.throws(()=>store.result(t.id,alpha.id,2,1,2,'mod',0,0,70,''),/justificativa/i);
 assert.equal(store.result(t.id,alpha.id,2,1,2,'mod',0,0,70,'Penalidade anulada após revisão').score,70);
 store.editScoring(t.id,{killPoints:3,deathPenalty:0,placements:'1:10\n2:9'},'mod');
 assert.equal(store.match(t.id,alpha.id,1).score,28); //10+15+3
 assert.equal(store.match(t.id,alpha.id,2).score,70);
 assert.match(store.scoreCsv(t.id),/Penalidade anulada/);
 assert.match(store.standingsCsv(t.id),/Alpha/);
});
test('partida editável substitui pontuação e pode ser removida',()=>{
 assert.equal(store.result(t.id,beta.id,2,2,6,'mod',1,-2).score,25); // 9+18-2
 assert.equal(store.result(t.id,beta.id,2,3,5,'mod',2,2).score,17); // 0+15+2
 assert.equal(store.matchResults(t.id).filter(r=>r.registration_id===beta.id&&r.round_no===2).length,1);
 const oldPoints=store.standings(t.id).find(r=>r.registration_id===beta.id).points;
 store.deleteResult(t.id,beta.id,2,'mod');
 assert.equal(store.match(t.id,beta.id,2),undefined);
 assert.equal(store.standings(t.id).find(r=>r.registration_id===beta.id).points,oldPoints-17);
});
test('jogadores podem receber kills e mortes por queda, somando pontos da equipe',()=>{
 assert.throws(()=>store.setPlayerResult(t.id,alpha.id,1,store.playersForRegistration(beta.id)[0].id,3,0,'mod',true),/não pertence/i);
 assert.throws(()=>store.setPlayerResult(t.id,alpha.id,1,store.playersForRegistration(alpha.id)[0].id,3,1,'mod'),/Marque a confirmação/i);
 const p=store.playersForRegistration(alpha.id);
 store.setPlayerResult(t.id,alpha.id,1,p[0].id,4,1,'mod',true);
 store.setPlayerResult(t.id,alpha.id,1,p[1].id,2,1,'mod');
 assert.equal(store.match(t.id,alpha.id,1).kills,6);
 assert.equal(store.match(t.id,alpha.id,1).deaths,2);
 assert.equal(store.match(t.id,alpha.id,1).score,31); //10+6*3+bonus3 = 31
 assert.equal(store.playerResults(t.id).find(r=>r.player_id===p[0].id).kills,4);
 const previously=p[0].id;
 store.editRoster(alpha.id,'NOVO-ALFA\nu1-P2\nu1-P3\nu1-P4','mod');
 assert.equal(store.playersForRegistration(alpha.id)[0].id,previously);
 assert.equal(store.playerResults(t.id).find(r=>r.player_id===previously).game_name,'NOVO-ALFA');
 assert.throws(()=>store.editRoster(alpha.id,'NOVO-ALFA','mod'),/não é possível remover jogador/i);
 store.result(t.id,alpha.id,1,1,4,'mod',3,0); // limpa distribuição individual
 assert.equal(store.playerResults(t.id).filter(r=>r.games>0).length,0);
});
test('visualização pública/admin expõe placar, formulários de edição e CSV',()=>{
 assert.match(views.scorePublic(t),/Classificação por quedas/);
 assert.match(views.scorePublic(t),/Ranking individual/);
 assert.match(views.scoreAdmin(t,{username:'admin',csrf:'a'.repeat(64)},1),/Regras de pontuação/);
 assert.match(views.scoreAdmin(t,{username:'admin',csrf:'a'.repeat(64)},1),/Mortes/);
 assert.match(views.scoreAdmin(t,{username:'admin',csrf:'a'.repeat(64)},1),/Excluir resultado/);
 assert.match(views.scoreAdmin(t,{username:'admin',csrf:'a'.repeat(64)},1),/Estatística por jogador/);
 assert.match(views.eventDetails(t),/painel completo de pontos/);
});
test('proteção ao reduzir a quantidade de quedas após partidas registradas',()=>{
 const settings={title:t.title,startsAt:t.starts_at,mode:t.mode,teamSize:t.players_per_team,capacity:t.capacity,feeCents:t.fee_cents,
   rounds:1,vehicle:t.vehicle,first:t.prize_first,second:t.prize_second,mvp:t.prize_mvp,banner:null};
 assert.throws(()=>store.editTournament(t.id,settings,'mod'),/já existem resultados/i);
 assert.equal(store.tournament(t.id).rounds,4);
});
test('gerenciamento de partida: mapa, estado, data, edição e validações',()=>{
 const original=store.roundsForTournament(t.id);
 assert.equal(original.length,4);
 assert.equal(original[0].map_name,'Livre');
 const changed=store.editRound(t.id,1,{label:'Final - Galata',mapName:'Galata',status:'live',scheduledAt:'2027-02-01T16:30'},'mod');
 assert.equal(changed.status,'live');
 assert.equal(changed.map_name,'Galata');
 assert.match(views.scorePublic(t),/Final - Galata/);
 assert.match(views.scoreAdmin(t,{username:'admin',csrf:'a'.repeat(64)},1),/Configurar Final - Galata/);
 assert.throws(()=>store.editRound(t.id,2,{label:'Teste',mapName:'Galata',status:'foo'},'mod'),/Estado da partida/i);
 assert.throws(()=>store.editRound(t.id,2,{label:'Teste',mapName:'Galata',status:'scheduled',scheduledAt:'2027-02-31T16:30'},'mod'),/Data e horário/i);
 assert.throws(()=>store.editRound(t.id,9,{label:'Teste',mapName:'Galata',status:'scheduled'},'mod'),/Número da queda/i);
 assert.equal(store.roundsForTournament(t.id)[0].status,'live');
});
test('migração de tabelas existentes contém colunas novas e proteção CSV',()=>{
 const cols=store.all('PRAGMA table_info(matches)').map(c=>c.name);
 for(const c of ['deaths','bonus','manual_score','stats_source']) assert.ok(cols.includes(c),c);
 const tc=store.all('PRAGMA table_info(tournaments)').map(c=>c.name);
 assert.ok(tc.includes('scoring_rules'));
 assert.ok(store.all("SELECT name FROM sqlite_master WHERE name='round_settings'").length);
});
test('auditoria registra atualizações e exclusões',()=>{
 const logs=store.all('SELECT event FROM audit_logs ORDER BY id').map(r=>r.event);
 for(const name of ['scoring.rules','result.upsert','result.deleted','player.result','roster.edited','round.edited']) assert.ok(logs.includes(name),name);
});
test.after(()=>{store.db.close();fs.rmSync(dir,{recursive:true,force:true});});

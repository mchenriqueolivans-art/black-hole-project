"use strict";
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'bh-official-'));
process.env.DB_PATH=path.join(temp,'official.sqlite');
process.env.DISCORD_GUILD_ID='blackhole-test';
const store=require('../src/store');
const finalView=require('../web/final');
const views=require('../web/views');
const t=store.createTournament({guildId:'blackhole-test',ownerId:'staff',title:'BLACK HOLE CUP',startsAt:'2027-02-10T00:30:00.000Z',mode:'duo',teamSize:2,capacity:6,feeCents:0,rounds:2,
  vehicle:'Livre',first:'200',second:'100',mvp:'50'});
store.updateStatus(t.id,'open','staff');
const teamA=store.register({tournamentId:t.id,discordId:'captain-a',teamName:'BHL',captain:'Nova',players:'Nova\nVoid'}).registration;
const teamB=store.register({tournamentId:t.id,discordId:'captain-b',teamName:'ORBIT',captain:'Zero',players:'Zero\nLuna'}).registration;
const confRound=(r)=>store.editRound(t.id,r,{label:'Queda '+r,mapName:'Void',status:'finished'},'staff');

test('não anuncia vencedor antes de a organização homologar',()=>{
  assert.equal(store.officialState(t.id).published,undefined);
  assert.match(finalView.resultPage(store.finalReport(t.id),{preview:true}),/NÃO OFICIAL/);
  assert.throws(()=>store.publishRound(t.id,1,'staff'),/Feche as inscrições/i);
  store.updateStatus(t.id,'closed','staff');
  confRound(1);
  // Dono (2026-12-02): o painel é do ADM; basta 1 equipe com resultado.
  assert.throws(()=>store.publishRound(t.id,1,'staff'),/ao menos uma equipe/i);
  store.result(t.id,teamA.id,1,1,3,'staff',1);
  store.result(t.id,teamB.id,1,2,2,'staff',2);
  assert.equal(store.officialState(t.id).rounds.length,0);
});

test('homologação de queda cria resultado público e congela a edição',()=>{
  const result=store.publishRound(t.id,1,'staff');
  assert.equal(result.publication.published_by,'staff');
  assert.equal(result.rows[0].team_name,'BHL');
  assert.equal(store.officialState(t.id).rounds.length,1);
  assert.match(finalView.resultPage(result),/RESULTADO HOMOLOGADO/);
  assert.match(finalView.resultPage(result),/BLACK HOLE CUP/);
  assert.throws(()=>store.result(t.id,teamA.id,1,1,6,'staff'),/Reabra a queda/i);
  assert.throws(()=>store.deleteResult(t.id,teamB.id,1,'staff'),/Reabra a queda/i);
  assert.throws(()=>confRound(1),/Reabra a queda/i);
  assert.throws(()=>store.editScoring(t.id,{killPoints:1,deathPenalty:0,placements:'1:12\n2:9'},'staff'),/Reabra todas as quedas/i);
  assert.throws(()=>store.editRoster(teamA.id,'NOVA\nVoid','staff'),/Reabra as quedas|escalações estão travadas/i);
  assert.throws(()=>store.publishFinal(t.id,'staff'),/queda 2/i);
});

test('final exige todas as quedas, depois congela o campeonato inteiro',()=>{
  confRound(2);
  store.result(t.id,teamA.id,2,2,3,'staff',2);
  store.result(t.id,teamB.id,2,1,5,'staff',1);
  store.publishRound(t.id,2,'staff');
  const report=store.publishFinal(t.id,'staff');
  assert.equal(report.rows.length,2);
  assert.ok(report.publication);
  assert.match(finalView.resultPage(report),/CAMPEÃO/);
  assert.match(finalView.resultPage(report),/RESULTADO HOMOLOGADO/);
  assert.match(views.eventDetails(store.tournament(t.id)),/Ver campeões oficiais/);
  assert.throws(()=>store.updateStatus(t.id,'open','staff'),/Reabra a final/i);
  assert.throws(()=>store.reopenRound(t.id,1,'staff'),/Reabra a final/i);
  assert.throws(()=>store.setAnnouncement(t.id,'channel','message'),/Reabra a final/i);
  assert.throws(()=>store.publishFinal(t.id,'staff'),/já homologada/i);
});

test('reabertura autoriza correções auditadas e exige nova homologação',()=>{
  store.reopenFinal(t.id,'staff');
  assert.equal(store.officialState(t.id).published,undefined);
  store.reopenRound(t.id,2,'staff');
  assert.equal(store.officialState(t.id).rounds.length,1);
  store.result(t.id,teamA.id,2,2,10,'staff',2);
  assert.throws(()=>store.publishFinal(t.id,'staff'),/queda 2/i);
  store.publishRound(t.id,2,'staff');
  const final=store.publishFinal(t.id,'staff');
  assert.equal(final.rows[0].team_name,'BHL');
  const events=store.all("SELECT event FROM audit_logs WHERE event LIKE 'official.%'").map(x=>x.event);
  for(const name of ['official.round.published','official.final.published','official.round.reopened','official.final.reopened'])
    assert.ok(events.includes(name),name);
});

test('XSS não entra no HTML da classificação e o design se adapta à vista',()=>{
  const crafted={...store.finalReport(t.id),rows:[{team_name:'<script>alert(1)</script>',points:22,kills:5,deaths:1,rounds_played:2}]};
  const html=finalView.resultPage(crafted);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.match(html,/name="viewport"/);
  assert.match(views.scoreAdmin(store.tournament(t.id),{username:'Staff',csrf:'a'.repeat(64)},1),/Homologação e pódio/);
});

test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

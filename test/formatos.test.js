"use strict";
/* Formatos novos de battle royale (dono, 12 Dez 2026): Eliminatória BR e Modo Profissional. */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-formatos-"));
process.env.DB_PATH=path.join(temp,"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="3333333333333333333";

require("../src/community");
const store=require("../src/store");
const F=require("../src/formatos");
const brackets=require("../src/brackets");
const org="5555555555555555555";

function make(title,category,rounds,n,stage){
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title,gameId:"free-fire",format:"quedas",category,
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:1,capacity:16,feeCents:0,rounds});
  if(stage)store.run("UPDATE tournaments SET stage_rules=? WHERE id=?",JSON.stringify(stage),t.id);
  store.updateStatus(t.id,"open",org);
  const regs=[];
  for(let i=1;i<=n;i++)regs.push(store.register({tournamentId:t.id,discordId:String(6100000000000000000n+BigInt(i)+BigInt(t.id)*100n),teamName:title.slice(0,3)+i,captain:"C"+i,players:"C"+i}).registration);
  store.updateStatus(t.id,"closed",org);
  return {t:store.tournament(t.id),regs};
}
/** Lança a queda com a ordem dada (lista de inscrições, 1º primeiro). */
const play=(t,round,order)=>store.saveRound(t.id,round,order.map((r,i)=>({registrationId:r.id,placement:i+1,kills:0})),org);

test("Eliminatória BR: metade passa, eliminado não joga, a Final decide o pódio",()=>{
  const {t,regs}=make("Elim Metade","br-eliminatoria",3,8);
  assert.equal(F.aliveTeams(t,1).length,8);
  play(t,1,regs);                                      // 1..8 nessa ordem
  const q2=F.aliveTeams(store.tournament(t.id),2).map(r=>r.id);
  assert.deepEqual(q2,regs.slice(0,4).map(r=>r.id),"passam os 4 melhores da Queda 1");
  // Mandar um eliminado na Queda 2 é recusado.
  assert.throws(()=>store.saveRound(t.id,2,[...regs.slice(0,4),regs[7]].map((r,i)=>({registrationId:r.id,placement:i+1,kills:0})),org),/eliminado/);
  play(t,2,[regs[3],regs[2],regs[1],regs[0]]);         // invertido: 4,3 passam
  assert.deepEqual(F.aliveTeams(store.tournament(t.id),3).map(r=>r.id).sort(),[regs[2].id,regs[3].id].sort());
  play(t,3,[regs[2],regs[3]]);                         // Final: 3 campeão
  const s=store.standings(t.id).map(x=>x.registration_id);
  assert.equal(s[0],regs[2].id,"campeão = 1º da Final");
  assert.equal(s[1],regs[3].id,"vice = 2º da Final");
  assert.equal(s[2],regs[1].id,"3º = melhor dos que caíram na Queda 2");
  assert.equal(s[7],regs[7].id,"último = pior da Queda 1");
});

test("Eliminatória BR: quantos passam por queda e conferência do campo",()=>{
  const {t,regs}=make("Elim Custom","br-eliminatoria",3,6,{advance:[5,2]});
  play(t,1,regs);
  assert.equal(F.aliveTeams(store.tournament(t.id),2).length,5);
  assert.deepEqual(F.parseAdvance("6, 3",3),[6,3]);
  assert.equal(F.parseAdvance("",3),null);
  assert.throws(()=>F.parseAdvance("6",3),/2 número/);
  assert.throws(()=>F.parseAdvance("3,6",3),/aumentar/);
  assert.throws(()=>F.parseAdvance("a,b",3),/inteiros/);
});

test("Profissional: top 4 na chave 1º x 4º e 2º x 3º, só finaliza com campeão",()=>{
  const {t,regs}=make("Pro Semana","profissional",2,6,{cut:4});
  assert.equal(brackets.build(t.id).teams,0,"sem chave antes das quedas");
  play(t,1,regs);play(t,2,regs);                       // 1..6 por pontos
  const b=brackets.build(t.id);
  assert.equal(b.teams,4);
  const semis=b.rounds[0].matches.map(m=>[m.a.reg,m.b.reg].sort());
  assert.deepEqual(semis.map(x=>x.join()).sort(),[[regs[0].id,regs[3].id].sort().join(),[regs[1].id,regs[2].id].sort().join()].sort(),"1x4 e 2x3");
  assert.throws(()=>store.finishTournament(t.id,org),/chave final/);
  // Semis: 4º vence o 1º, 2º vence o 3º; final: 4º campeão.
  const m14=b.rounds[0].matches.findIndex(m=>[m.a.reg,m.b.reg].includes(regs[0].id));
  brackets.setWinner(t.id,1,m14,regs[3].id,org);
  brackets.setWinner(t.id,1,1-m14,regs[1].id,org);
  brackets.setWinner(t.id,2,0,regs[3].id,org);
  const s=store.standings(t.id).map(x=>x.registration_id);
  assert.deepEqual(s.slice(0,4),[regs[3].id,regs[1].id,regs[0].id,regs[2].id],"campeão, vice, semifinalistas pelos pontos");
  // P\u00e1gina p\u00fablica: a chave final aparece na aba Quedas, com o campe\u00e3o e o p\u00f3dio do formato.
  const page=require("../web/components/squad").bracketPage(null,store.tournament(t.id),{canWatch:true});
  const html=typeof page==="string"?page:page.body||JSON.stringify(page);
  assert.ok(html.includes("Final: os 4 melhores das quedas"),"chave final na p\u00e1gina p\u00fablica");
  assert.ok(html.includes("Campe\u00e3o desta edi\u00e7\u00e3o: <b>"+regs[3].team_name+"</b>"),"campe\u00e3o da chave");
  assert.ok(html.includes("Semifinal")&&html.includes(">Final<"),"cronograma com semifinal e final");
  store.finishTournament(t.id,org);
  assert.ok(store.officialState(t.id).published);
});

test("formatos antigos não mudam",()=>{
  const {t,regs}=make("Quedas Normal","quedas",1,3);
  play(t,1,[regs[2],regs[0],regs[1]]);
  assert.deepEqual(store.standings(t.id).map(x=>x.registration_id),[regs[2].id,regs[0].id,regs[1].id]);
  assert.equal(brackets.build(t.id).teams,3);
});

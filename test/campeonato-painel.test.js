"use strict";
// Aba PAINEL (classificação geral, um modelo por estilo), a tela do campeonato aberta pelo troféu do launcher e o
// troféu indo direto para a chave quando o campeonato já começou (dono, 18 Dez 2026).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-painel-"));
process.env.DB_PATH=path.join(temp,"painel.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.RATE_LIMIT_WRITE_PER_MINUTE="1000";
const KEY="p".repeat(40);
process.env.LAUNCHER_OBRIGATORIO="on";
process.env.LAUNCHER_CHAVE=KEY;

const {config}=require("../src/config");
const community=require("../src/community");
const store=require("../src/store");
const squads=require("../src/squads");
const brackets=require("../src/brackets");
const gate=require("../src/launcher-gate");
const {createHttp}=require("../src/http");
const P=require("../web/components/campeonato-painel");
const pages=require("../web/components/squad");

const ORG="8500000000000000001";
let n=0;
function cup(extra={},teams=6,rounds=3){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:ORG,title:"Copa Painel "+(++n),startsAt:new Date(Date.now()-3600000).toISOString(),
    mode:"squad",teamSize:1,capacity:16,feeCents:0,rounds,format:extra.format||"quedas",first:"R$ 100"});
  store.updateStatus(t.id,"open",ORG);
  if(extra.category||extra.rules)store.run("UPDATE tournaments SET category=?,stage_rules=? WHERE id=?",extra.category||null,extra.rules||"{}",t.id);
  const regs=[...Array(teams)].map((_,i)=>store.register({tournamentId:t.id,discordId:"86"+String(t.id).padStart(5,"0")+String(i).padStart(12,"0"),
    teamName:["GZM 1","Lá Máfia","Void Elite","ZK","Lycoris","IWNL","CMF Atlantic","Nox"][i],captain:"Cap "+i,players:"Cap "+i}).registration);
  store.updateStatus(t.id,"closed",ORG);
  return {t:store.tournament(t.id),regs};
}
function queda(t,regs,r,ordem){
  const F=require("../src/formatos");const vivos=new Set(F.aliveIds(store.tournament(t.id),r));
  const lista=(ordem||regs).filter(x=>vivos.has(x.id));
  store.saveRound(t.id,r,lista.map((x,i)=>({registrationId:x.id,placement:i+1,kills:3})),ORG);
  try{store.publishRound(t.id,r,ORG);}catch{}
}
const data=t=>require("../src/cup-center").build(t.id);

let server,base;
test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(async()=>{
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  store.db.close();
  fs.rmSync(temp,{recursive:true,force:true});
});

test("painel por quedas: classificação geral queda a queda, tag, vitórias, abates e regra no rodapé",()=>{
  const {t,regs}=cup();
  queda(t,regs,1);queda(t,regs,2,[...regs].reverse());
  const html=P.painel(t,data(t),{myReg:regs[0].id});
  assert.match(html,/Classificação <em>Geral<\/em>/);
  assert.match(html,/Após a queda 2 de 3/);
  assert.match(html,/<th scope="col">Q1<\/th><th scope="col" class="is-now">Q2<\/th>/);
  assert.match(html,/GZM1/,"tag sai do nome");
  assert.match(html,/Seu time/);
  assert.match(html,/Colocação 1º/);
  assert.match(html,/Desempate: pontos → vitórias → abates/);
  assert.equal((html.match(/class="bh-pn-row/g)||[]).length,6);
});

test("painel Match Point: barra até a meta e o primeiro que chega é o campeão",()=>{
  const {t,regs}=cup({rules:JSON.stringify({matchPoint:20})},4,20);
  queda(t,regs,1);queda(t,regs,2);
  const html=P.painel(t,data(t),{});
  assert.match(html,/Meta do Match Point: <b>20 pts<\/b>/);
  assert.match(html,/Campeão · Q2/);
  assert.match(html,/<progress class="bh-pn-bar"/);
  assert.ok(!html.includes(" style=\""),"sem estilo inline (o site bloqueia)");
  assert.match(html,/Após a queda 2</,"sem \"de 20\" no Match Point");
});

test("painel Eliminação por queda: quem caiu, em que queda, e a linha de corte",()=>{
  const {t,regs}=cup({category:"br-eliminatoria"},8,3);
  queda(t,regs,1);
  const html=P.painel(t,data(t),{});
  assert.equal((html.match(/Fora na Q1/g)||[]).length,4,"metade cai na Queda 1");
  assert.match(html,/Seguem na Queda 2/);
  assert.match(html,/is-live">Vivo/);
});

test("mata-mata: aba CHAVE no lugar de Quedas e painel com o caminho de cada time",()=>{
  const {t}=cup({format:"mata-mata",category:"eliminatoria"},4,1);
  const b=brackets.build(t.id);
  for(const m of b.rounds[0].matches)if(m.a&&m.b)brackets.setWinner(t.id,1,m.slot,m.a.reg,ORG);
  const html=P.painel(t,data(t),{isMM:true,bracket:brackets.build(t.id)});
  assert.match(html,/Caminho na <em>Chave<\/em>/);
  assert.equal((html.match(/Caiu na/g)||[]).length,2);
  assert.match(html,/2 de 3 jogos decididos/);
  const page=pages.bracketPage({userId:ORG,isAdmin:false},t,{canWatch:true});
  assert.match(page,/<a href="#quedas">Chave<\/a><a href="#painel">Painel<\/a>/);
  assert.match(page,/class="bh-vb"/,"chave no estilo playoffs");
  assert.match(page,/bh-vb-winner/);
});

test("painel só monta texto escapado (nome de time com HTML)",()=>{
  const {t,regs}=cup({},2,3);
  store.run("UPDATE registrations SET team_name=? WHERE id=?",'<img src=x onerror=alert(1)>',regs[0].id);
  const html=P.painel(t,data(t),{});
  assert.ok(!html.includes("<img src=x"),"sem HTML do nome");
  assert.match(html,/&lt;img src=x/);
});

test("tela do campeonato no launcher: sem 'Voltar para o jogo', Minha sala volta para a sala do app e sem o topo do site",()=>{
  const {t}=cup();
  const site=pages.bracketPage({userId:ORG,isAdmin:false},t,{canWatch:true});
  assert.match(site,/Voltar para Free Fire/);
  assert.ok(!site.includes("chave-app"));
  const app=pages.bracketPage({userId:ORG,isAdmin:false},t,{canWatch:true,app:true});
  assert.ok(!app.includes("Voltar para Free Fire"),"no app esse botão não levava a lugar nenhum");
  assert.match(app,/chave-app[^"]*\.css/);
  assert.match(app,/bh-ch--live is-app/);
});

test("troféu do launcher: campeonato começado com o time confirmado abre a chave; ?ver=sala abre a sala",async()=>{
  const cap="8700000000000000001",b="8700000000000000002";
  for(const id of [cap,b])community.syncDiscordProfile({id,username:"u"+id.slice(-1),global_name:"Jogador "+id.slice(-1)});
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:ORG,title:"Copa Troféu",startsAt:new Date(Date.now()+3600000).toISOString(),
    mode:"squad",teamSize:2,capacity:8,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open",ORG);
  squads.createRoom(cap,t.id,"Void Squad");
  const room=store.row("SELECT * FROM squad_rooms WHERE tournament_id=?",t.id);
  squads.joinByCode(b,room.code);
  const s=community.newSession(cap,false);
  const app="bh_app="+gate._test.marcaApp();
  const get=p=>fetch(base+p,{redirect:"manual",headers:{Cookie:"winnerscup_session="+s.token+"; "+app,"sec-fetch-mode":"navigate"}});
  let r=await get("/launcher/sala");
  assert.equal(r.status,200,"sala ainda montando: abre a sala");
  squads.adminConfirm(room.id,ORG);
  assert.equal(store.row("SELECT status FROM squad_rooms WHERE id=?",room.id).status,"confirmed");
  r=await get("/launcher/sala");
  assert.equal(r.status,200,"confirmado mas não começou: continua na sala");
  store.run("UPDATE tournaments SET starts_at=? WHERE id=?",new Date(Date.now()-60000).toISOString(),t.id);
  r=await get("/launcher/sala");
  assert.equal(r.status,302);
  assert.equal(r.headers.get("location"),"/torneio/"+t.id+"/chave");
  r=await get("/launcher/sala?ver=sala");
  assert.equal(r.status,200,"Minha sala continua abrindo a sala");
  const chave=await (await get("/torneio/"+t.id+"/chave")).text();
  assert.match(chave,/href="\/launcher\/sala\?ver=sala">Minha sala/);
  assert.ok(!chave.includes("Voltar para Free Fire"));
  // Sem o cookie do app (navegador comum): a mesma página, com os botões do site.
  const site=await (await fetch(base+"/torneio/"+t.id+"/chave",{headers:{Cookie:"winnerscup_session="+s.token}})).text();
  assert.match(site,/href="\/sala\/\d+">Minha sala/);
  assert.ok(!gate.doApp({headers:{cookie:"bh_app=123."+crypto.randomBytes(32).toString("base64url")}}),"cookie falso não vale");
});

test("organizador (dono, 18 Dez 2026): publicou, o troféu aparece e a sala mostra os times e as vagas livres",async()=>{
  const dono="8700000000000000011",cap="8700000000000000012";
  for(const id of [dono,cap])community.syncDiscordProfile({id,username:"u"+id.slice(-2),global_name:"Jogador "+id.slice(-2)});
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:dono,title:"Copa do Organizador",startsAt:new Date(Date.now()+86400000).toISOString(),
    mode:"squad",teamSize:2,capacity:4,feeCents:0,rounds:3});
  store.run("INSERT INTO campeonato_jogador(tournament_id,owner_id,order_id,criado_em) VALUES(?,?,?,?)",t.id,dono,"teste-org-"+t.id,Date.now());
  const sa=require("../src/sala-ativa");
  assert.equal(sa.salaAtiva(dono),null,"rascunho ainda não tem sala");
  store.updateStatus(t.id,"open",dono);
  assert.deepEqual(sa.salaAtiva(dono),{organizador:true,tournamentId:t.id,titulo:"Copa do Organizador"});
  squads.createRoom(cap,t.id,"Void Squad");
  const s=community.newSession(dono,false);
  const resumo=await (await fetch(base+"/conta/resumo.json",{headers:{Cookie:"winnerscup_session="+s.token}})).json();
  assert.equal(resumo.sala.url,"/launcher/sala");
  const r=await fetch(base+"/launcher/sala",{redirect:"manual",headers:{Cookie:"winnerscup_session="+s.token+"; bh_app="+gate._test.marcaApp(),"sec-fetch-mode":"navigate"}});
  assert.equal(r.status,200);
  const html=await r.text();
  assert.match(html,/Sala de espera · você organiza/);
  assert.match(html,/Void Squad/);assert.match(html,/Montando o time/);
  assert.equal((html.match(/is-free/g)||[]).length,3,"4 vagas, 1 time montando, 3 livres");
  assert.match(html,/\/torneio\/\d+" readonly/);
});

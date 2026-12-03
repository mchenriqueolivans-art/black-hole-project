"use strict";
// Fase 8: painel administrativo no visual novo. Confere que /admin e
// /admin/torneio/:id usam o design system, mantêm os endpoints e o financeiro
// é só leitura — sem inline (CSP), só organização.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-adminui-"));
process.env.DB_PATH=path.join(temp,"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.ADMIN_DISCORD_IDS="4444444444444444444";

const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");

const org="5555555555555555555",ana="2222222222222222222";
let server,base,sOrg,sAna,tourId;
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});return {cookie:"winnerscup_session="+community.newSession(id,admin).token,csrf:community.getSession(community.newSession(id,admin).token)};}
function admin(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,true);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function member(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,false);return {cookie:"winnerscup_session="+s.token};}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sOrg=admin(org,"Org");sAna=member(ana,"Ana");
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa de Gestão",gameId:"valorant",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  tourId=t.id;store.updateStatus(t.id,"open",org);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("o painel é só da organização",async()=>{
  assert.equal((await get("/admin")).status,302);
  assert.equal((await get("/admin",sAna)).status,403);
  assert.equal((await get("/admin",sOrg)).status,200);
  assert.equal((await get("/admin/torneio/"+tourId,sAna)).status,403);
});

test("dashboard novo: design system, criar campeonato e lista de eventos",async()=>{
  const html=await (await get("/admin",sOrg)).text();
  assert.match(html,/Central de operações/);
  assert.match(html,/tokens\.css/);assert.match(html,/ui\.css/,"usa o design system novo");
  assert.match(html,/admin\.css/,"painel no tema VOID");
  // Dono (2026-12-01): o Painel é só administração, loja, verificados e afiliados; tudo de
  // campeonato mora na área Campeonatos.
  assert.doesNotMatch(html,/Copa de Gestão/,"Painel não mostra campeonato");
  assert.ok(!html.includes('href="/admin/campeonatos/novo"'),"criar campeonato não fica no Painel");
  assert.ok(!html.includes('action="/admin/'),"visão geral sem formulários: cada tarefa tem a sua tela");
  for(const link of ["/admin/loja","/admin/verificados","/admin/afiliados"])assert.ok(html.includes('href="'+link+'"'),link+" no menu do Painel");
  assert.ok(html.includes('<a href="/admin" aria-current="page">'),"menu marca a tela atual");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  assert.doesNotMatch(html,/ style="/,"sem inline (CSP)");
  const list=await (await get("/admin/campeonatos",sOrg)).text();
  assert.match(list,/Copa de Gestão/,"lista o campeonato");assert.ok(!list.includes('action="/admin/criar"'));
  assert.ok(list.includes('href="/admin/campeonatos/novo"'),"criar campeonato na área Campeonatos");
  assert.ok(!list.includes('href="/admin/loja"')&&!list.includes('href="/admin/verificados"'),"área Campeonatos sem loja/verificados");
  const create=await (await get("/admin/campeonatos/novo",sOrg)).text();
  assert.ok(create.includes('action="/admin/criar"'),"formulário de criar campeonato na tela própria");
  for(const page of [list,create]){assert.equal((page.match(/<h1[ >]/g)||[]).length,1);assert.doesNotMatch(page,/ style="/);}
  assert.equal((await get("/admin/campeonatos",sAna)).status,403);assert.equal((await get("/admin/campeonatos/novo",sAna)).status,403);
});

test("gestão nova: mantém os endpoints de status, resultado, edição e escalação",async()=>{
  // Uma aba por assunto: cada endpoint mora na sua aba.
  // Resumo enxuto (dono, 2026-12-03): sem Ferramentas nem "Trocar jogadores"; exportar fica em Inscritos.
  const tabs={"":["/admin/status","/admin/sala-jogo","/admin/teste"],inscritos:["/admin/export/"+tourId],
    editar:["/admin/editar"],financeiro:["/admin/export-financeiro/"+tourId]};
  let html="";
  for(const [tab,actions] of Object.entries(tabs)){
    const page=await (await get("/admin/torneio/"+tourId+(tab?"?aba="+tab:""),sOrg)).text();html+=page;
    assert.match(page,/Copa de Gestão/);
    for(const action of actions)assert.ok(page.includes('action="'+action+'"')||page.includes('href="'+action+'"'),tab+": "+action);
    for(const other of ["inscritos","editar","financeiro"])assert.ok(page.includes('href="/admin/torneio/'+tourId+'?aba='+other+'"'),"aba "+other);
    assert.ok(page.includes('href="/admin/torneio/'+tourId+'/pontuacao"'),"aba quedas e placar");
    assert.equal((page.match(/<h1[ >]/g)||[]).length,1);
    assert.doesNotMatch(page,/ style="/);
  }
  const resumo=await (await get("/admin/torneio/"+tourId,sOrg)).text();
  assert.ok(!resumo.includes('action="/admin/editar"')&&!resumo.includes('action="/admin/resultado"'),"resumo não mistura edição nem resultado");
  assert.ok((await (await get("/admin/torneio/"+tourId+"?aba=inexistente",sOrg)).text()).includes('action="/admin/status"'),"aba desconhecida cai no resumo");
  assert.match(html,/Financeiro/);
  assert.match(html,/não aprova pagamentos|não movimenta dinheiro/,"financeiro é só leitura");
  assert.equal((await get("/admin/torneio/99999",sOrg)).status,404);
});

test("ações do painel continuam funcionando pelo visual novo",async()=>{
  const close=await fetch(base+"/admin/status",{method:"POST",redirect:"manual",
    headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({id:String(tourId),status:"closed",csrf:sOrg.csrf})});
  assert.equal(close.status,302);
  assert.equal(store.tournament(tourId).status,"closed");
  store.updateStatus(tourId,"open",org);
  // CSV continua servindo.
  const csv=await get("/admin/export/"+tourId,sOrg);
  assert.equal(csv.status,200);
  assert.match(csv.headers.get("content-disposition"),/inscritos-\d+\.csv/);
});

test("quedas: lançamento simples, uma queda por vez; salvar confirma e abre a próxima",async()=>{
  // Dono (2026-12-01): sem poluição visual. Só a queda da vez, colocação e abates de cada time,
  // "Salvar resultado" confirma a queda e a próxima abre; as futuras não aparecem.
  const post=(url,who,data)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:who.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(data).toString()});
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Quedas",gameId:"valorant",
    startsAt:"2027-03-01T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open",org);
  const ids=["5100000000000000001","5100000000000000002","5100000000000000003"];
  const regs=ids.map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Time "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  const page=async()=>(await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text());
  let html=await page();
  assert.ok(html.includes('value="closed"'),"com inscrições abertas pede para fechar antes");
  assert.ok(!html.includes('action="/admin/pontuacao/queda"'));
  store.updateStatus(t.id,"closed",org);
  html=await page();
  assert.ok(html.includes('action="/admin/pontuacao/queda"'));
  for(const r of regs){assert.ok(html.includes('name="placement_'+r.id+'"'));assert.ok(html.includes('name="kills_'+r.id+'"'));}
  assert.match(html,/bh-adm-round-now[^>]*>Queda 1</);
  assert.ok(!html.includes("Queda 2")&&!html.includes("Queda 3"),"quedas futuras não aparecem");
  assert.ok(!html.includes("Dados da partida")&&!html.includes('action="/admin/pontuacao/partida"'),"sem dados da partida");
  assert.doesNotMatch(html,/ style="/);
  const fields={csrf:sOrg.csrf,id:String(t.id),round:"1"};
  // Colocação repetida é recusada e nada é confirmado.
  const bad=await post("/admin/pontuacao/queda",sOrg,{...fields,["placement_"+regs[0].id]:"1",["kills_"+regs[0].id]:"5",["placement_"+regs[1].id]:"1",["kills_"+regs[1].id]:"2",["placement_"+regs[2].id]:"3",["kills_"+regs[2].id]:"0"});
  assert.notEqual(bad.status,302);
  assert.equal(store.officialState(t.id).rounds.length,0);
  // Pular para a queda 2 é recusado.
  const skip=await post("/admin/pontuacao/queda",sOrg,{...fields,round:"2",["placement_"+regs[0].id]:"1",["kills_"+regs[0].id]:"5",["placement_"+regs[1].id]:"2",["kills_"+regs[1].id]:"2",["placement_"+regs[2].id]:"3",["kills_"+regs[2].id]:"0"});
  assert.notEqual(skip.status,302);
  const ok=await post("/admin/pontuacao/queda",sOrg,{...fields,["placement_"+regs[0].id]:"1",["kills_"+regs[0].id]:"5",["placement_"+regs[1].id]:"2",["kills_"+regs[1].id]:"2",["placement_"+regs[2].id]:"3",["kills_"+regs[2].id]:"0"});
  assert.equal(ok.status,302);
  assert.deepEqual(store.officialState(t.id).rounds.map(r=>r.round_no),[1],"queda 1 confirmada e publicada");
  html=await page();
  assert.match(html,/bh-adm-round-done[^>]*>Queda 1/);
  assert.match(html,/bh-adm-round-now[^>]*>Queda 2</);
  assert.ok(!html.includes("Queda 3"),"a 3 ainda não aparece");
  assert.ok(html.includes("Classificação")&&html.includes("Time 1"));
  // A queda 1 não pode ser lançada de novo (está travada).
  const again=await post("/admin/pontuacao/queda",sOrg,{...fields,["placement_"+regs[0].id]:"2",["kills_"+regs[0].id]:"1",["placement_"+regs[1].id]:"1",["kills_"+regs[1].id]:"9",["placement_"+regs[2].id]:"3",["kills_"+regs[2].id]:"0"});
  assert.notEqual(again.status,302);
  assert.equal((await get("/admin/torneio/"+t.id+"/pontuacao",sAna)).status,403);
});

test("páginas públicas do campeonato no tema VOID: campeonato e placar por quedas",async()=>{
  // Quem não está inscrito só vê a tela de entrada; o campeonato acontecendo é para inscritos e organização.
  // Sem aba, antes de começar, a página leva ao card na página do jogo (dono, 2026-12-01).
  const toCard=await get("/torneio/"+tourId,sAna);
  assert.equal(toCard.status,302);assert.match(toCard.headers.get("location"),/^\/jogo\//);
  const closed=await (await get("/torneio/"+tourId+"?aba=guildas",sAna)).text();
  assert.match(closed,/O campeonato abre para quem está inscrito/);
  assert.ok(!closed.includes("/pontuacao")&&!closed.includes("Equipes confirmadas")&&!closed.includes("<h2>Classificação</h2>"),"sem classificação, placar nem equipes");
  const blocked=await get("/torneio/"+tourId+"/pontuacao",sAna);
  assert.equal(blocked.status,302);assert.equal(blocked.headers.get("location"),"/torneio/"+tourId);
  const page=await (await get("/torneio/"+tourId+"?aba=guildas",sOrg)).text();
  assert.ok(page.includes("score.css"),"campeonato usa o estilo novo");
  assert.ok(!page.includes("blackhole-campeonato.gif"),"sem o GIF antigo do buraco negro");
  assert.match(page,/Copa de Gestão/);
  assert.ok(page.includes('href="/torneio/'+tourId+'?aba=quedas#arena"'),"abas do campeonato por dentro");
  assert.ok(!page.includes("aba=classificacao")&&!/d+º · d+ pts/.test(page),"sem classificação nem pontos nos cartões das guildas");
  assert.ok(page.includes("Guildas inscritas"),"aba inicial: guildas inscritas");
  assert.ok(page.includes("data-countdown="),"contagem regressiva continua");
  assert.equal((page.match(/<h1[ >]/g)||[]).length,1);
  assert.doesNotMatch(page,/ style="/);
  const ranking=await (await get("/torneio/"+tourId+"?aba=classificacao",sOrg)).text();
  assert.ok(ranking.includes("Guildas inscritas")&&!ranking.includes("<h2>Classificação</h2>"),"aba antiga de classificação cai nas guildas inscritas");
  const players=await (await get("/torneio/"+tourId+"?aba=jogadores",sOrg)).text();
  assert.ok(players.includes("Classificação dos jogadores")&&players.includes("MVP"),"classificação só de jogadores, para o MVP");
  assert.ok(!players.includes("<th scope=\"col\">Equipe</th>"),"sem tabela de pontos por equipe");
  const history=await (await get("/torneio/"+tourId+"?aba=quedas",sOrg)).text();
  assert.ok(history.includes("Histórico das quedas")&&history.includes("bh-ar-timeline"),"histórico de cada queda");
  for(const html of [ranking,history]){assert.ok(!html.includes('action="/admin/'));assert.equal((html.match(/<h1[ >]/g)||[]).length,1);assert.doesNotMatch(html,/ style="/);}
  // O endereço antigo do placar leva para o histórico das quedas.
  const old=await get("/torneio/"+tourId+"/pontuacao",sOrg);
  assert.equal(old.status,302);assert.equal(old.headers.get("location"),"/torneio/"+tourId+"?aba=quedas#arena");
});

test("admin da lista com a sessão de painel caída (reinício) volta ao login do Discord, sem Acesso negado",async()=>{
  const listed=member("4444444444444444444","Listado");
  const r=await get("/admin/campeonatos",listed);
  assert.equal(r.status,302);
  assert.equal(r.headers.get("location"),"/admin/login?next=%2Fadmin%2Fcampeonatos");
  assert.equal((await get("/admin",sAna)).status,403,"conta comum continua barrada");
});

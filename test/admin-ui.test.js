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
  // Dono (4 Dez 2026): resumo do dia com 4 números clicáveis, fila "Pede atenção" e últimas atividades; Denúncias no menu.
  assert.equal((html.match(/class="bh-adm-stat bh-adm-kpi"/g)||[]).length,4,"quatro números úteis");
  for(const label of ["Vendas hoje","Optimizer","Hidra","Para decidir"])assert.ok(html.includes("<em>"+label+"</em>"),label);
  assert.ok(html.includes('href="/admin/denuncias"'),"Denúncias no menu do Painel");
  assert.match(html,/Tudo em dia/,"sem pendências, a fila diz que está tudo em dia");
  assert.match(html,/Últimas atividades/);
  assert.doesNotMatch(html,/Atalhos|bh-adm-shortcut/,"sem atalhos repetindo o menu");
  assert.doesNotMatch(html,/Olá, /,"texto do topo sem o nome (nomes com símbolo ficavam estranhos)");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  assert.doesNotMatch(html,/ style="/,"sem inline (CSP)");
  const list=await (await get("/admin/campeonatos?filtro=todos",sOrg)).text();
  assert.match(list,/Copa de Gestão/,"lista o campeonato");assert.ok(!list.includes('action="/admin/criar"'));
  // P5: aqui ainda não há campeonato pago nem dinheiro: sem colunas de dinheiro e o stat vira "em andamento".
  assert.ok(!list.includes(">Bruto</th>")&&!list.includes(">Pendentes</th>"),"sem colunas de dinheiro zeradas");
  assert.ok(!list.includes("receita bruta registrada")&&list.includes("em andamento"),"stat sem dinheiro");
  assert.ok(!list.includes("Pagamentos reais seguem desligados"),"sem dica de pagamentos");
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
    // A Copa de Gestão é de VALORANT (FPS): sem formato escolhido vira mata-mata, então a aba é a Chave (P1).
    assert.ok(page.includes('href="/torneio/'+tourId+'/chave"'),"aba da chave (mata-mata)");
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
  // format "quedas" explícito: VALORANT sem formato vira mata-mata, que não tem tela de quedas (P1).
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Quedas",gameId:"valorant",format:"quedas",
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

// ---- P1: fase real, aba Inscritos e mata-mata ----
const postForm=(url,who,data)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:who.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(data).toString()});

test("P1: o selo mostra a fase real (em andamento, queda da vez, finalizado) e não 'Inscrições encerradas'",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Fase",gameId:"free-fire",format:"quedas",
    startsAt:"2027-04-01T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open",org);
  const regs=["5200000000000000001","5200000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Fase "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  for(const url of ["/admin/torneio/"+t.id,"/admin/torneio/"+t.id+"/pontuacao"]){
    const html=await (await get(url,sOrg)).text();
    assert.ok(html.includes("Em andamento · Queda 1 de 3"),url+": fase real no cabeçalho");
    assert.ok(!html.includes("Inscrições encerradas"),url+": sem o selo que mente");
    assert.doesNotMatch(html,/ style="/);
  }
  const list=await (await get("/admin/campeonatos?filtro=todos",sOrg)).text();
  assert.ok(list.includes("Em andamento · Queda 1 de 3"),"lista de campeonatos também mostra a fase real");
  const ok=await postForm("/admin/pontuacao/queda",sOrg,{csrf:sOrg.csrf,id:String(t.id),round:"1",["placement_"+regs[0].id]:"1",["kills_"+regs[0].id]:"3",["placement_"+regs[1].id]:"2",["kills_"+regs[1].id]:"1"});
  assert.equal(ok.status,302);
  assert.ok((await (await get("/admin/torneio/"+t.id,sOrg)).text()).includes("Em andamento · Queda 2 de 3"),"avança para a queda 2");
  store.finishTournament(t.id,org);
  for(const url of ["/admin/torneio/"+t.id,"/admin/torneio/"+t.id+"/pontuacao"]){
    const html=await (await get(url,sOrg)).text();
    assert.match(html,/data-state="done">Finalizado</,url+": finalizado");
    assert.ok(!html.includes("Inscrições encerradas"));
  }
});

test("P1: aba Inscritos com rótulos simples, sem coluna de pagamento no grátis e com quem saiu recolhido",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Inscritos",gameId:"free-fire",format:"quedas",
    startsAt:"2027-05-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  const a=store.register({tournamentId:t.id,discordId:"5300000000000000001",teamName:"Equipe Alfa",captain:"Alfa",players:"Alfa"}).registration;
  const b=store.register({tournamentId:t.id,discordId:"5300000000000000002",teamName:"Equipe Beta",captain:"Beta",players:"Beta"}).registration;
  store.run("UPDATE registrations SET status='cancelled' WHERE id=?",b.id);
  const html=await (await get("/admin/torneio/"+t.id+"?aba=inscritos",sOrg)).text();
  assert.ok(!html.includes("Inscrições abertas confirmed"),"sem o rótulo misturado");
  assert.doesNotMatch(html,/<td>[^<]*\bconfirmed\b/,"sem a palavra crua do banco na célula");
  assert.ok(html.includes(">Inscrito<"),"rótulo em português");
  assert.ok(html.includes("de 4 jogadores"),"quantos jogadores o time tem");
  assert.ok(!html.includes("<th>Pagamento</th>"),"grátis: sem coluna de pagamento");
  assert.ok(html.includes("Saíram do campeonato (1)"),"inscrição cancelada vai para baixo");
  assert.ok(html.includes('name="voltar" value="inscritos"'),"recusar volta para a aba Inscritos");
  assert.ok(html.includes('href="/torneio/'+t.id+'"'),"link para a página do campeonato");
  assert.match(html,/aba=inscritos"[^>]*>Inscritos<span>1<\/span>/,"contador só com as ativas");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  assert.doesNotMatch(html,/ style="/);
  // Recusar pela aba Inscritos volta para ela.
  const refused=await postForm("/admin/times/recusar",sOrg,{csrf:sOrg.csrf,id:String(t.id),inscricao:String(a.id),voltar:"inscritos"});
  assert.equal(refused.status,302);
  assert.ok(refused.headers.get("location").endsWith("?aba=inscritos&ok=recusado"),"volta para ?aba=inscritos, com o aviso (P7)");
  assert.equal(store.registration(a.id).status,"cancelled");
  const after=await (await get("/admin/torneio/"+t.id+"?aba=inscritos",sOrg)).text();
  assert.ok(after.includes("Saíram do campeonato (2)"));
  assert.ok(after.includes("Nenhum time inscrito ainda."),"estado vazio explica o que fazer");
});

test("P1: mata-mata leva para a chave, sem tela de quedas",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Chave",gameId:"free-fire",format:"mata-mata",
    startsAt:"2027-06-01T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:1});
  // Rascunho: a chave pública ainda dá 404, então nem a aba nem /pontuacao apontam para ela.
  const chave='href="/torneio/'+t.id+'/chave"';
  const draft=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(!draft.includes(chave),"rascunho: a aba não leva à chave pública");
  assert.ok(draft.includes('href="/admin/torneio/'+t.id+'/pontuacao"'),"rascunho: a aba fica na tela explicativa");
  const draftScore=await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text();
  assert.ok(!draftScore.includes(chave)&&!draftScore.includes("Abrir a chave"),"rascunho: sem botão da chave");
  assert.ok(draftScore.includes("A chave aparece depois que você publicar o campeonato"),"rascunho: explica quando a chave aparece");
  const draftRegs=await (await get("/admin/torneio/"+t.id+"?aba=inscritos",sOrg)).text();
  assert.ok(draftRegs.includes("Publique o campeonato (aba Resumo)")&&!draftRegs.includes("Divulgue a página"),"rascunho: vazio manda publicar");
  store.updateStatus(t.id,"open",org);
  const [r1,r2]=["5400000000000000001","5400000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Chave "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  const resumo=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(resumo.includes('href="/torneio/'+t.id+'/chave"'),"a aba aponta para a chave");
  assert.ok(!resumo.includes('href="/admin/torneio/'+t.id+'/pontuacao"'),"sem a tela de quedas");
  assert.ok(!resumo.includes('name="voltar" value="pontuacao"'),"iniciar não manda para as quedas");
  const score=await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text();
  assert.ok(score.includes("bh-ch--admin")&&score.includes("ui/chave.js"),"a chave \u00e9 operada dentro do painel (dono, 12 Dez)");
  assert.ok(!score.includes("bh-q-form"),"sem formulário de quedas");
  assert.equal((score.match(/<h1[ >]/g)||[]).length,1);
  assert.doesNotMatch(score,/ style="/);
  // Mesmo pedindo voltar=pontuacao, o mata-mata volta para a gestão.
  const close=await postForm("/admin/status",sOrg,{csrf:sOrg.csrf,id:String(t.id),status:"closed",voltar:"pontuacao"});
  assert.equal(close.status,302);
  assert.equal(close.headers.get("location"),"/admin/torneio/"+t.id+"?ok=inscricoes-fechadas");
  const live=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(live.includes("Jogar a chave")&&live.includes("Abrir a chave"),"passo 2 é a chave");
  assert.ok(!live.includes('action="/admin/finalizar"'),"sem Finalizar (exige quedas)");
  assert.match(live,/data-state="live">Em andamento</);
  // Campeão marcado na final: o selo e o passo a passo mostram a chave concluída.
  require("../src/brackets").setWinner(t.id,1,0,r2.id,org);
  // P5: chave com campeão conta como finalizado e sai do filtro padrão (Ativos) da lista.
  for(const url of ["/admin/torneio/"+t.id,"/admin/campeonatos?filtro=finalizados"]){
    const html=await (await get(url,sOrg)).text();
    assert.match(html,/data-state="done">Campeão: Chave 2</,url+": selo com o campeão");
  }
  const done=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(done.includes("Chave concluída")&&done.includes("Concluído · passo 3")&&done.includes("Ver a chave"),"passo 3 com a chave concluída");
  assert.ok(!done.includes("Jogar a chave"),"não fica preso no passo 2");
  assert.ok(done.includes("novo?base="+t.id)&&done.includes("Criar próxima edição"),"chave concluída oferece Criar próxima edição");
  assert.ok(r1.id!==r2.id);
});

test("P1: no pago, pagamento em revisão não oferece Recusar e o aviso de devolução só aparece com inscrições abertas",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Paga",gameId:"free-fire",format:"quedas",
    startsAt:"2027-07-01T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:1000,rounds:2});
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
  const ids=[];
  for(const [i,status,pay] of [[1,"confirmed","pay-1"],[2,"review",null]]){
    store.run("INSERT INTO registrations(tournament_id,captain_discord_id,team_name,captain_name,status,payment_id) VALUES(?,?,?,?,?,?)",t.id,"550000000000000000"+i,"Paga "+i,"Cap "+i,status,pay);
    ids.push(store.row("SELECT id FROM registrations WHERE tournament_id=? AND team_name=?",t.id,"Paga "+i).id);
  }
  let html=await (await get("/admin/torneio/"+t.id+"?aba=inscritos",sOrg)).text();
  assert.ok(html.includes("Pago: devolva no Mercado Pago para recusar"),"pago confirmado: devolver antes");
  assert.ok(!html.includes('name="inscricao" value="'+ids[1]+'"'),"em revisão no pago: sem Recusar");
  assert.ok(html.includes('href="/admin/torneio/'+t.id+'?aba=financeiro">Ver no Financeiro'),"em revisão: leva ao Financeiro");
  store.run("UPDATE tournaments SET status='closed' WHERE id=?",t.id);
  html=await (await get("/admin/torneio/"+t.id+"?aba=inscritos",sOrg)).text();
  assert.ok(!html.includes("Pago: devolva no Mercado Pago"),"iniciado: não promete recusar");
  assert.ok(!html.includes('action="/admin/times/recusar"'),"iniciado: sem Recusar");
});

// ---- P2: resumo que guia (checklist, sala no lugar certo, finalizar sem armadilha, cabeçalho) ----
test("P2: checklist antes de iniciar, aviso 'Atenção:' no Iniciar e sala antes dos times",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Checklist",gameId:"free-fire",format:"quedas",
    startsAt:"2027-08-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  store.register({tournamentId:t.id,discordId:"5600000000000000001",teamName:"Time Único",captain:"Cap",players:"Cap"});
  const html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(html.includes("Pronto para começar?"),"checklist no resumo");
  assert.ok(html.includes("Sem senha da sala"),"aponta a falta de senha");
  assert.ok(html.includes("Só 1 time confirmado: o mínimo é 2"),"poucos times");
  assert.ok(html.includes("1 time incompleto: Time Único (1 de 4)"),"time incompleto com o nome");
  assert.ok(html.includes('href="#sala-do-jogo"')&&html.includes('href="#conferir-times"'),"links para resolver");
  assert.match(html,/<form method="post" action="\/admin\/status" data-bh-confirm="Atenção:[^"]*sem senha da sala/,"Iniciar avisa as pendências");
  assert.ok(html.includes('data-bh-confirm-title="Iniciar mesmo assim?"'));
  assert.ok(html.indexOf('id="sala-do-jogo"')>-1&&html.indexOf('id="sala-do-jogo"')<html.indexOf('id="conferir-times"'),"sala antes de conferir os times");
  assert.ok(html.includes('id="modo-teste"')&&html.includes('data-bh-confirm-title="Ligar modo teste?"'),"ligar modo teste pede confirmação");
  assert.ok(html.includes("vagas livres")&&!html.includes(">inscrição<"),"stats da fase, sem o cartão Grátis");
  assert.ok(html.includes("Equipe de 4 · Grátis"),"lead com modo e inscrição");
  assert.doesNotMatch(html,/ style="/);
});

test("P2: finalizar só aparece com queda confirmada; com todas, confirma no meio da tela",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Final",gameId:"free-fire",format:"quedas",
    startsAt:"2027-09-01T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  const regs=["5700000000000000001","5700000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Fin "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  let html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(!html.includes('action="/admin/finalizar"'),"0 quedas: sem finalizar");
  assert.ok(html.includes("Confirme pelo menos 1 queda para poder finalizar."));
  assert.ok(!html.includes("Pronto para começar?"),"checklist só com inscrições abertas");
  const round=async n=>assert.equal((await postForm("/admin/pontuacao/queda",sOrg,{csrf:sOrg.csrf,id:String(t.id),round:String(n),
    ["placement_"+regs[0].id]:"1",["kills_"+regs[0].id]:"3",["placement_"+regs[1].id]:"2",["kills_"+regs[1].id]:"1"})).status,302);
  await round(1);
  html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(html.includes("Encerrar antes (com 1 queda)")&&html.includes("Encerrar e publicar campeão"),"encerrar antes fica recolhido");
  assert.match(html,/action="\/admin\/finalizar" class="bh-adm-reopen">[\s\S]*?name="ack" value="yes" required/,"encerrar antes pede o checkbox");
  await round(2);
  html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(html.includes('data-bh-confirm-title="Finalizar o campeonato?"'),"confirmação no meio da tela");
  assert.ok(html.includes('<input type="hidden" name="ack" value="yes">'),"ack vai junto");
  assert.ok(html.includes("Finalizar e publicar campeão")&&html.includes("Ver placar"));
  assert.ok(!html.includes("Encerrar antes"));
  assert.ok(html.includes('data-bh-confirm="Todas as 2 quedas estão confirmadas. O campeão e o pódio vão para o site."'),"plural com 2 quedas");
  assert.doesNotMatch(html,/ style="/);
});

test("P2: sem time não marca 'Times completos' e queda única usa o singular",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Vazia",gameId:"free-fire",format:"quedas",
    startsAt:"2027-09-02T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:1});
  store.updateStatus(t.id,"open",org);
  let html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(html.includes("Nenhum time confirmado: o mínimo é 2"),"aponta a falta de times");
  assert.ok(!html.includes("Times completos"),"nada para conferir ainda: sem falso pronto");
  const regs=["5710000000000000001","5710000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Uni "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(html.includes('<b class="bh-flow-big">0</b> de 1 queda confirmada.'),"0 de 1 queda (singular)");
  assert.equal((await postForm("/admin/pontuacao/queda",sOrg,{csrf:sOrg.csrf,id:String(t.id),round:"1",
    ["placement_"+regs[0].id]:"1",["kills_"+regs[0].id]:"2",["placement_"+regs[1].id]:"2",["kills_"+regs[1].id]:"0"})).status,302);
  html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(html.includes('<b class="bh-flow-big">1</b> de 1 queda confirmada.'),"1 de 1 queda (singular)");
  assert.ok(html.includes('data-bh-confirm="A queda está confirmada. O campeão e o pódio vão para o site."'),"confirmação no singular");
  assert.ok(!html.includes("Todas as 1 quedas"));
});

test("P2: cabeçalho com página pública e divulgação, menos no rascunho",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Divulga",gameId:"free-fire",format:"quedas",
    startsAt:"2027-10-01T00:00:00.000Z",mode:"duo",teamSize:2,capacity:10,feeCents:0,rounds:2,first:"R$ 100"});
  let html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(!html.includes("data-bh-copy")&&!html.includes("Ver página pública"),"rascunho: sem divulgação");
  store.updateStatus(t.id,"open",org);
  html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(html.includes("Ver página pública")&&html.includes('href="/torneio/'+t.id+'"'));
  const copy=html.match(/data-bh-copy="([^"]*)"/);
  assert.ok(copy,"botão de copiar divulgação");
  assert.ok(copy[1].startsWith("Inscrições abertas")&&copy[1].includes("Copa Divulga")&&copy[1].includes("10 vagas livres")&&copy[1].includes("Inscrição: Grátis")&&copy[1].includes("Prêmio 1º: R$ 100"));
  assert.ok(copy[1].includes("https://blackholecup-bot.squareweb.app/torneio/"+t.id)&&!copy[1].includes("/pontuacao"),"link da página, nunca do placar");
  assert.ok(html.includes('data-bh-copy-ok="Divulgação copiada!"'));
  const score=await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text();
  assert.ok(score.includes("Ver página pública")&&score.includes("data-bh-copy"),"quedas também tem o cabeçalho");
  assert.doesNotMatch(html,/ style="/);
});

test("admin da lista com a sessão de painel caída (reinício) volta ao login do Discord, sem Acesso negado",async()=>{
  const listed=member("4444444444444444444","Listado");
  const r=await get("/admin/campeonatos",listed);
  assert.equal(r.status,302);
  assert.equal(r.headers.get("location"),"/admin/login?next=%2Fadmin%2Fcampeonatos");
  assert.equal((await get("/admin",sAna)).status,403,"conta comum continua barrada");
});

// ---- P3: lançar quedas (central da queda, sem perder digitação e corrigir qualquer queda) ----
test("P3: rascunho manda publicar, aberto pede Iniciar com confirmação e iniciado mostra a queda da vez",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Central",gameId:"free-fire",format:"quedas",
    startsAt:"2027-11-01T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  const score=async()=>(await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text());
  let html=await score();
  assert.ok(html.includes("Publique o campeonato primeiro"),"rascunho: manda publicar");
  assert.ok(!html.includes('action="/admin/status"'),"rascunho: sem iniciar");
  store.updateStatus(t.id,"open",org);
  const regs=["5800000000000000001","5800000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Central "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  html=await score();
  assert.ok(html.includes("Inicie o campeonato para lançar as quedas"));
  assert.match(html,/<form method="post" action="\/admin\/status" data-bh-confirm="[^"]+"[^>]*data-bh-confirm-ok="Iniciar campeonato">/,"iniciar pela tela de quedas também confirma");
  assert.ok(!html.includes("Fechar inscrições"),"sem o atalho que pulava a confirmação");
  store.updateStatus(t.id,"closed",org);
  html=await score();
  assert.ok(html.includes('action="/admin/pontuacao/comecar"')&&html.includes('id="sala-do-jogo"'),"começar e sala na queda da vez");
  assert.ok(html.includes("Senha da sala desta queda")&&html.includes('name="voltar" value="pontuacao"'));
  assert.ok(html.includes("Ainda não começou")&&html.includes("Começar Queda 1"));
  assert.ok(html.indexOf('class="bh-q-now')<html.indexOf('class="bh-q-form"'),"cartão antes do formulário");
  assert.ok(html.includes("data-q-left"),"contador do que falta");
  assert.ok(!html.includes("Queda 2")&&!html.includes("Dados da partida")&&!html.includes('action="/admin/pontuacao/partida"'));
  assert.doesNotMatch(html,/ style="/);
  // Pular queda é recusado; começar a queda da vez marca "Ao vivo".
  assert.notEqual((await postForm("/admin/pontuacao/comecar",sOrg,{csrf:sOrg.csrf,id:String(t.id),round:"2",status:"finished"})).status,302);
  const go=await postForm("/admin/pontuacao/comecar",sOrg,{csrf:sOrg.csrf,id:String(t.id),round:"1",status:"finished"});
  assert.equal(go.status,302);
  assert.equal(go.headers.get("location"),"/admin/torneio/"+t.id+"/pontuacao?ok=comecou&n=1");
  assert.equal(store.roundsForTournament(t.id)[0].status,"live","o estado vem do servidor, nunca do form");
  html=await score();
  assert.ok(html.includes(">Ao vivo<")&&html.includes("Ao terminar, lance o resultado abaixo."));
  assert.ok(!html.includes('action="/admin/pontuacao/comecar"'),"já começou: sem o botão");
  const pub=await (await get("/torneio/"+t.id+"?aba=quedas",sOrg)).text();
  assert.ok(pub.includes("Queda 1 em andamento"),"página pública mostra a queda em andamento");
  // Salvar a queda volta o estado para encerrada.
  assert.equal((await postForm("/admin/pontuacao/queda",sOrg,{csrf:sOrg.csrf,id:String(t.id),round:"1",
    ["placement_"+regs[0].id]:"1",["kills_"+regs[0].id]:"3",["placement_"+regs[1].id]:"2",["kills_"+regs[1].id]:"1"})).status,302);
  assert.equal(store.roundsForTournament(t.id)[0].status,"finished");
  // Queda confirmada vira um chip que abre "Corrigir" no meio da tela.
  html=await score();
  assert.ok(html.includes('data-bh-center="Corrigir Queda 1"')&&html.includes('name="operation" value="reopen-round"'));
  assert.ok(html.includes("inclusive os kills de cada jogador"));
});

test("P3: sala pela tela de quedas mantém o Hidra e volta para ela; reserva pendente aparece com Liberar",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Reserva",gameId:"free-fire",format:"quedas",
    startsAt:"2027-11-02T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:1});
  store.updateStatus(t.id,"open",org);
  store.register({tournamentId:t.id,discordId:"5810000000000000001",teamName:"Res 1",captain:"Cap 1",players:"Cap 1"});
  store.updateStatus(t.id,"closed",org);
  const room=await postForm("/admin/sala-jogo",sOrg,{csrf:sOrg.csrf,id:String(t.id),senha:"sala 77",hidra:"1",voltar:"pontuacao"});
  assert.equal(room.status,302);
  assert.equal(room.headers.get("location"),"/admin/torneio/"+t.id+"/pontuacao?ok=sala");
  assert.equal(Number(store.tournament(t.id).require_hidra),1,"Hidra continua exigido");
  assert.equal(store.tournament(t.id).room_password,"sala 77");
  // Reserva pendente (time que não pagou): a queda não salva, então a tela mostra quem e como liberar.
  store.run("INSERT INTO registrations(tournament_id,captain_discord_id,team_name,captain_name,status,expires_at) VALUES(?,?,?,?,?,?)",t.id,"5810000000000000002","Res Pendente","Cap 2","pending",Date.now()+3600000);
  const pend=store.row("SELECT id FROM registrations WHERE tournament_id=? AND status='pending'",t.id).id;
  let html=await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text();
  assert.ok(html.includes("Antes de lançar: 1 reserva pendente")&&html.includes("Res Pendente"));
  assert.ok(!html.includes('class="bh-q-form"'),"sem o formulário enquanto houver reserva");
  assert.ok(html.includes('data-bh-confirm-title="Liberar reserva de Res Pendente?"'));
  const freed=await postForm("/admin/cancelar-inscricao",sOrg,{csrf:sOrg.csrf,id:String(pend),voltar:"pontuacao"});
  assert.equal(freed.status,302);
  assert.equal(freed.headers.get("location"),"/admin/torneio/"+t.id+"/pontuacao?ok=liberada");
  html=await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text();
  assert.ok(html.includes('class="bh-q-form"')&&!html.includes("Antes de lançar"));
});

test("P3: reabrir uma queda traz os números (com kills por jogador) e deixa trocar colocações",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Corrige",gameId:"free-fire",format:"quedas",
    startsAt:"2027-11-03T00:00:00.000Z",mode:"squad",teamSize:2,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  store.setTestMode(t.id,true,org);
  const [a,b]=["5820000000000000001","5820000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Cor "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)+"\nAux "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  const pa=store.playersForRegistration(a.id),pb=store.playersForRegistration(b.id);
  assert.ok(pa.length>=1&&pb.length>=1);
  // Queda 1: A=1º com kills por jogador, B=2º só com o total do time.
  const rows=(placeA,placeB)=>[{registrationId:a.id,placement:placeA,kills:"",players:pa.map((p,i)=>({playerId:p.id,kills:String(i+2)}))},
    {registrationId:b.id,placement:placeB,kills:"4",players:pb.map(p=>({playerId:p.id,kills:""}))}];
  store.saveRound(t.id,1,rows(1,2),org);
  const before=store.all("SELECT ps.player_id,ps.kills FROM player_match_stats ps JOIN matches m ON m.id=ps.match_id WHERE m.tournament_id=? ORDER BY ps.player_id",t.id);
  assert.equal(before.length,pa.length);
  // Reabrir pelo painel.
  assert.equal((await postForm("/admin/oficial",sOrg,{csrf:sOrg.csrf,id:String(t.id),round:"1",operation:"reopen-round",ack:"yes"})).status,302);
  const html=await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text();
  assert.ok(html.includes("Correção: os números já lançados vêm preenchidos."));
  assert.ok(html.includes("Em correção")&&!html.includes('action="/admin/pontuacao/comecar"'),"queda já jogada não oferece Começar");
  pa.forEach((p,i)=>assert.ok(html.includes('name="pk_'+p.id+'" type="number" inputmode="numeric" min="0" max="999" placeholder="0" value="'+(i+2)+'"'),"kills do jogador preenchidos"));
  pb.forEach(p=>assert.ok(!new RegExp('name="pk_'+p.id+'"[^>]*value=').test(html),"time lançado pelo total: jogadores vazios"));
  assert.ok(new RegExp('name="kills_'+a.id+'"[^>]*value=""').test(html),"total vazio quando veio dos jogadores");
  assert.ok(new RegExp('name="kills_'+b.id+'"[^>]*value="4"').test(html),"total do time preenchido");
  // Salvar sem mudar nada (o que o navegador mandaria) mantém os kills por jogador.
  const form={csrf:sOrg.csrf,id:String(t.id),round:"1"};
  for(const m of html.matchAll(/name="((?:placement|kills|pk)_\d+)"[^>]*value="([^"]*)"/g))form[m[1]]=m[2];
  assert.equal((await postForm("/admin/pontuacao/queda",sOrg,form)).status,302);
  const after=store.all("SELECT ps.player_id,ps.kills FROM player_match_stats ps JOIN matches m ON m.id=ps.match_id WHERE m.tournament_id=? ORDER BY ps.player_id",t.id);
  assert.deepEqual(after,before,"player_match_stats intacto");
  // Trocar colocações numa correção: A=2º e B=1º, sem "já foi atribuída".
  store.reopenRound(t.id,1,org);
  store.saveRound(t.id,1,rows(2,1),org);
  const placed=new Map(store.matchResults(t.id).filter(m=>m.round_no===1).map(m=>[m.registration_id,m]));
  assert.equal(placed.get(a.id).placement,2);assert.equal(placed.get(b.id).placement,1);
  const sb=store.standings(t.id);
  assert.equal(sb[0].registration_id,b.id,"placar trocado: B na frente");
  assert.deepEqual(store.officialState(t.id).rounds.map(r=>r.round_no),[1]);
});

test("P3: publicar o resultado final pede confirmação e a publicação fala em confirmar",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Publica",gameId:"free-fire",format:"quedas",
    startsAt:"2027-11-04T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:1});
  store.updateStatus(t.id,"open",org);
  const regs=["5830000000000000001","5830000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Pub "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  store.saveRound(t.id,1,[{registrationId:regs[0].id,placement:1,kills:2},{registrationId:regs[1].id,placement:2,kills:0}],org);
  const html=await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text();
  assert.ok(html.includes('data-bh-confirm-title="Publicar o resultado final?"')&&html.includes('data-bh-confirm-ok="Publicar resultado"'));
  const pub=await (await get("/admin/torneio/"+t.id+"/pontuacao?secao=publicacao",sOrg)).text();
  assert.ok(pub.includes("Confirmar resultado final")&&pub.includes("quedas confirmadas")&&pub.includes("Final ainda não confirmada"));
  assert.ok(!/Homologar|homologada/.test(pub.replace(/Mercado Pago ser homologado/g,"")),"sem 'homologar' na publicação");
  assert.ok(!pub.includes("Divulgar no Discord"));
  store.publishFinal(t.id,org);
  assert.throws(()=>store.result(t.id,regs[0].id,1,1,1,org),/Voltar para Em andamento/);
});

// ---- P4: cronograma, navegação de Quedas e placar, regras, auditoria e financeiro em PT ----
test("P4: fmtRoundTime lê o horário da Bahia sem fuso e fmtSqlTime lê o UTC do SQLite (também com TZ=UTC)",()=>{
  const {fmtRoundTime,fmtSqlTime}=require("../src/security");
  assert.match(fmtRoundTime("2026-12-20T21:00"),/^20 Dez( 2026)? · 21:00$/);
  assert.equal(fmtRoundTime(""),"");assert.equal(fmtRoundTime(null),"");
  // 2026-12-21 00:30 UTC = 20 Dez 21:30 na Bahia.
  assert.match(fmtSqlTime("2026-12-21 00:30:00"),/^20 Dez( 2026)? · 21:30$/);
  assert.match(fmtSqlTime("2026-12-21T00:30:00Z"),/^20 Dez( 2026)? · 21:30$/);
  assert.match(fmtSqlTime("2026-12-21T00:30:00-03:00"),/^21 Dez( 2026)? · 00:30$/);
  assert.equal(fmtSqlTime(""),"—");assert.equal(fmtSqlTime(null),"—");
  // O fuso do servidor não muda nada.
  const out=require("node:child_process").execFileSync(process.execPath,["-e",
    "const s=require('./src/security');process.stdout.write(s.fmtRoundTime('2026-12-20T21:00')+'|'+s.fmtSqlTime('2026-12-21 00:30:00'))"],
    {cwd:path.join(__dirname,".."),env:{...process.env,TZ:"UTC"}}).toString();
  assert.match(out,/^20 Dez( 2026)? · 21:00\|20 Dez( 2026)? · 21:30$/);
});

test("P4: cronograma grava nome, mapa e horário, mantém o estado e ignora queda confirmada",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Cronograma",gameId:"free-fire",format:"quedas",
    startsAt:"2027-11-10T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open",org);
  const regs=["5900000000000000001","5900000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Crono "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  const cron=async()=>(await (await get("/admin/torneio/"+t.id+"/pontuacao?secao=cronograma",sOrg)).text());
  let html=await cron();
  assert.ok(html.includes('action="/admin/pontuacao/cronograma"'));
  for(const n of [1,2,3])assert.ok(html.includes('name="label_'+n+'"')&&html.includes('name="when_'+n+'"'),"queda "+n+" no formulário");
  assert.ok(html.includes('list="bh-mapas"')&&html.includes('<datalist id="bh-mapas">')&&html.includes("Purgatório"),"Free Fire sugere os mapas");
  assert.ok(html.includes("data-cron-fill")&&html.includes("data-cron-gap"),"preencher os horários seguintes");
  assert.ok(html.includes("Salvar cronograma"));
  assert.doesNotMatch(html,/ style="/);
  // Resumo: o checklist avisa que falta o horário e leva ao cronograma.
  let resumo=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(resumo.includes("Horário das quedas ainda não definido")&&resumo.includes('/pontuacao?secao=cronograma"'));
  const fields={csrf:sOrg.csrf,id:String(t.id)};
  const ok=await postForm("/admin/pontuacao/cronograma",sOrg,{...fields,label_1:"Abertura",map_1:"Bermuda",when_1:"2026-12-20T21:00",label_2:"Queda 2",map_2:"",when_2:"",label_3:"Queda 3",map_3:"",when_3:"",status:"finished"});
  assert.equal(ok.status,302);
  assert.equal(ok.headers.get("location"),"/admin/torneio/"+t.id+"/pontuacao?secao=cronograma&ok=cronograma");
  let rounds=store.roundsForTournament(t.id);
  assert.equal(rounds[0].label,"Abertura");assert.equal(rounds[0].map_name,"Bermuda");assert.equal(rounds[0].scheduled_at,"2026-12-20T21:00");
  assert.equal(rounds[0].status,"scheduled","o estado vem do banco, nunca do formulário");
  assert.equal(rounds[1].map_name,"Livre");
  resumo=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(/Horário das quedas: Abertura · 20 Dez( 2026)? · 21:00/.test(resumo),"checklist mostra o horário da queda 1");
  // Salvar de novo sem mudar nada não grava nem audita outra vez (o histórico tem só 40 linhas).
  const edits=()=>store.row("SELECT COUNT(*) n FROM audit_logs WHERE event='round.edited' AND entity_id=?",t.id).n;
  const before=edits();
  assert.equal((await postForm("/admin/pontuacao/cronograma",sOrg,{...fields,label_1:"Abertura",map_1:"Bermuda",when_1:"2026-12-20T21:00",label_2:"Queda 2",map_2:"",when_2:"",label_3:"Queda 3",map_3:"",when_3:""})).status,302);
  assert.equal(edits(),before,"salvar sem mudança não cria 'Queda editada'");
  assert.equal((await postForm("/admin/pontuacao/cronograma",sOrg,{...fields,label_1:"Abertura",map_1:"Bermuda",when_1:"2026-12-20T21:00",label_2:"Queda 2",map_2:"Alpine",when_2:"",label_3:"Queda 3",map_3:"",when_3:""})).status,302);
  assert.equal(edits(),before+1,"só a queda que mudou é auditada");
  store.editRound(t.id,2,{label:"Queda 2",mapName:"Livre",status:"scheduled",scheduledAt:""},org);
  // Página pública com a hora certa (horário da Bahia, sem as 3 horas de diferença).
  store.updateStatus(t.id,"closed",org);
  let pub=await (await get("/torneio/"+t.id+"?aba=quedas",sOrg)).text();
  assert.ok(/20 Dez( 2026)? · 21:00/.test(pub),"a página do campeonato mostra 20 Dez · 21:00");
  assert.ok(pub.includes("Mapa: Bermuda")&&!pub.includes("Mapa: Livre"),"Mapa: Livre não aparece");
  assert.ok(/Próxima: Abertura · Mapa Bermuda · 20 Dez( 2026)? · 21:00/.test(pub),"próxima queda com horário");
  resumo=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(resumo.includes("Próxima: <b>Abertura</b>")&&resumo.includes("Ajustar cronograma"),"Resumo mostra a próxima queda");
  // Confirmar a queda 1 e começar a 2: o cronograma ignora a 1 e mantém a 2 ao vivo.
  store.saveRound(t.id,1,[{registrationId:regs[0].id,placement:1,kills:2},{registrationId:regs[1].id,placement:2,kills:0}],org);
  assert.equal((await postForm("/admin/pontuacao/comecar",sOrg,{...fields,round:"2"})).status,302);
  html=await cron();
  assert.ok(html.includes("Confirmada ✓ · reabra para editar")&&!html.includes('name="label_1"'),"queda confirmada só para leitura");
  assert.ok(html.includes('name="label_2"')&&html.includes(">Ao vivo<"),"queda ao vivo segue editável");
  assert.equal((await postForm("/admin/pontuacao/cronograma",sOrg,{...fields,label_1:"Mudou",map_1:"Kalahari",when_1:"2026-12-21T10:00",label_2:"Semifinal",map_2:"Alpine",when_2:"2026-12-20T21:20"})).status,302);
  rounds=store.roundsForTournament(t.id);
  assert.equal(rounds[0].label,"Abertura","queda confirmada é ignorada");assert.equal(rounds[0].map_name,"Bermuda");
  assert.equal(rounds[1].label,"Semifinal");assert.equal(rounds[1].map_name,"Alpine");assert.equal(rounds[1].status,"live","continua ao vivo");
  assert.equal(rounds[2].scheduled_at,null,"campo ausente mantém o que estava");
  // Horário inválido diz qual queda.
  const bad=await postForm("/admin/pontuacao/cronograma",sOrg,{...fields,label_2:"Semifinal",when_2:"2026-02-31T21:00"});
  assert.equal(bad.status,400);
  assert.match(await bad.text(),/Semifinal:/);
  // Resultado final publicado: tudo só leitura, sem botão, e o servidor recusa.
  store.saveRound(t.id,2,[{registrationId:regs[0].id,placement:2,kills:1},{registrationId:regs[1].id,placement:1,kills:3}],org);
  store.saveRound(t.id,3,[{registrationId:regs[0].id,placement:1,kills:1},{registrationId:regs[1].id,placement:2,kills:0}],org);
  store.publishFinal(t.id,org);
  html=await cron();
  assert.ok(html.includes("Resultado final publicado: volte para Em andamento no Resumo para mudar o cronograma."));
  assert.ok(!html.includes('action="/admin/pontuacao/cronograma"')&&!html.includes("Salvar cronograma"));
  assert.notEqual((await postForm("/admin/pontuacao/cronograma",sOrg,{...fields,label_3:"Final"})).status,302);
  // Fora do Free Fire o mapa é campo livre (sem sugestões).
  const v=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Mapa Livre",gameId:"valorant",format:"quedas",
    startsAt:"2027-11-11T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  const vh=await (await get("/admin/torneio/"+v.id+"/pontuacao?secao=cronograma",sOrg)).text();
  assert.ok(vh.includes('name="map_1"')&&!vh.includes("bh-mapas"));
});

test("P4: navegação de Quedas e placar, Avançado na Classificação e modelos de regras",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Navegação",gameId:"free-fire",format:"quedas",
    startsAt:"2027-11-12T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  const regs=["5910000000000000001","5910000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Nav "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  const here="/admin/torneio/"+t.id+"/pontuacao";
  const page=async q=>(await (await get(here+q,sOrg)).text());
  const html=await page("");
  assert.ok(html.includes('<nav class="bh-adm-pills" aria-label="Quedas e placar">'));
  for(const s of ["cronograma","classificacao","regras"])assert.ok(html.includes('href="'+here+'?secao='+s+'"'),"nav com "+s);
  assert.ok(html.includes('<a href="'+here+'" aria-current="page">Lançar resultados</a>'));
  assert.ok(!html.includes("← Lançar quedas")&&!html.includes(">Regras de pontuação<"),"sem o voltar e sem o link solto");
  assert.match(html,/class="bh-q-rules"><span>1º = 12 pts<\/span><span>2º = 9<\/span><span>3º = 7<\/span><span>abate = 1 pt<\/span>/,"regras em chips acima do lançamento");
  assert.ok(!html.includes("Queda 2"),"a próxima queda continua escondida");
  const cls=await page("?secao=classificacao");
  assert.ok(cls.includes('href="'+here+'?secao=classificacao" aria-current="page"'));
  assert.ok(cls.includes("<summary>Avançado</summary>")&&cls.includes('?secao=publicacao">Publicação oficial queda a queda')&&cls.includes('?secao=auditoria">Histórico de alterações'));
  let rules=await page("?secao=regras");
  assert.equal((rules.match(/data-score-preset/g)||[]).length,3,"três modelos prontos");
  assert.ok(rules.includes("Padrão BLACK HOLE (12-9-7-5-4-3-2-1)")&&rules.includes("Estilo LBFF (12-9-8-7-6-5-4-3-2-1)")&&rules.includes("Só abates"));
  assert.ok(rules.includes('data-placements="1:0"'));
  assert.ok(rules.includes('data-places-preview')&&rules.includes("<li>1º · 12 pts</li>")&&rules.includes("<li>8º · 1 pt</li>"),"chips gerados no servidor");
  assert.ok(!/data-score-preset[^>]*disabled/.test(rules)&&!rules.includes("As regras estão travadas"));
  assert.ok(rules.includes('<fieldset class="bh-adm-fieldset">')&&!/<button[^>]*type="submit"[^>]*disabled/.test(rules),"sem queda confirmada o formulário fica livre");
  assert.doesNotMatch(rules,/ style="/);
  store.saveRound(t.id,1,[{registrationId:regs[0].id,placement:1,kills:2},{registrationId:regs[1].id,placement:2,kills:0}],org);
  rules=await page("?secao=regras");
  assert.ok(/<button[^>]*data-score-preset[^>]*disabled/.test(rules)||/<button[^>]*disabled[^>]*data-score-preset/.test(rules),"com queda confirmada os modelos ficam travados");
  // O formulário inteiro trava (campos, textarea e botão) e o aviso fica no topo com o caminho para reabrir.
  assert.ok(rules.includes('<fieldset class="bh-adm-fieldset" disabled>'),"campos travados");
  assert.match(rules,/<button[^>]*disabled[^>]*>Atualizar regras e recalcular<\/button>/);
  assert.ok(rules.indexOf("As regras estão travadas porque há quedas confirmadas")<rules.indexOf('action="/admin/pontuacao/regras"'),"aviso antes do formulário");
  assert.ok(rules.includes('href="'+here+'?secao=publicacao">Publicação oficial</a>'));
});

test("P4: regra de 1 ponto no singular, queda reaberta em correção no cronograma",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Singular",gameId:"free-fire",format:"quedas",
    startsAt:"2027-11-12T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  const regs=["5930000000000000001","5930000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Sing "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  store.editScoring(t.id,{killPoints:1,deathPenalty:0,placements:"1:1"},org);
  const here="/admin/torneio/"+t.id+"/pontuacao";
  const html=await (await get(here,sOrg)).text();
  assert.ok(html.includes("<span>1º = 1 pt</span>"),"1 ponto no singular");
  store.saveRound(t.id,1,[{registrationId:regs[0].id,placement:1,kills:2},{registrationId:regs[1].id,placement:2,kills:0}],org);
  let cron=await (await get(here+"?secao=cronograma",sOrg)).text();
  assert.ok(cron.includes("Confirmada ✓ · reabra para editar"));
  store.reopenRound(t.id,1,org);
  cron=await (await get(here+"?secao=cronograma",sOrg)).text();
  assert.ok(!cron.includes("Confirmada ✓"),"reaberta não aparece como confirmada");
  assert.ok(cron.includes('<p class="bh-cron-state" data-state="fix">Já jogada · em correção em <a class="bh-adm-link" href="'+here+'">Lançar resultados</a></p>'));
});

test("P4: auditoria só do campeonato, em português, e financeiro com rótulos simples",async()=>{
  const mk=(title,ids)=>{
    const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title,gameId:"free-fire",format:"quedas",
      startsAt:"2027-11-13T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
    store.updateStatus(t.id,"open",org);
    const regs=ids.map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:title+" T"+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
    store.updateStatus(t.id,"closed",org);
    return {t,regs};
  };
  const A=mk("Auditada",["5920000000000000001","5920000000000000002"]);
  const B=mk("Vizinha",["5920000000000000003","5920000000000000004"]);
  store.result(A.t.id,A.regs[0].id,1,2,5,org);
  store.result(B.t.id,B.regs[0].id,1,1,9,org);
  store.editScoring(B.t.id,{killPoints:2,deathPenalty:0,placements:"1:20"},org);
  store.editRound(A.t.id,2,{label:"Final",mapName:"Bermuda",status:"scheduled",scheduledAt:"2026-12-20T21:00"},org);
  const html=await (await get("/admin/torneio/"+A.t.id+"/pontuacao?secao=auditoria",sOrg)).text();
  assert.ok(html.includes("Resultado lançado")&&html.includes("Queda editada"));
  assert.ok(html.includes("Queda 1 · Auditada T1 · 2º · 5 abates"),"detalhe legível do resultado");
  assert.ok(/Final · Bermuda · 20 Dez( 2026)? · 21:00 · agendada/.test(html),"detalhe da queda editada, com o estado");
  // "Começar" grava o estado: fica distinguível de uma edição do cronograma.
  store.editRound(A.t.id,1,{label:"Queda 1",mapName:"Livre",status:"live",scheduledAt:""},org);
  // Abates de UM jogador: o detalhe diz de quem são.
  const player=store.row("SELECT id,game_name FROM players WHERE registration_id=?",A.regs[0].id);
  store.setPlayerResult(A.t.id,A.regs[0].id,1,player.id,3,0,org,true);
  const html2=await (await get("/admin/torneio/"+A.t.id+"/pontuacao?secao=auditoria",sOrg)).text();
  assert.ok(html2.includes("Queda 1 · ao vivo"),"estado da queda no detalhe");
  assert.ok(html2.includes("Queda 1 · Auditada T1 · "+player.game_name+": 3 abates"),"abates do jogador com o nome");
  assert.ok(html.includes("<td>Org</td>"),"quem fez aparece pelo nome");
  assert.ok(html.includes("As 40 alterações mais recentes deste campeonato."));
  assert.ok(!html.includes("Vizinha T1")&&!html.includes("Regras alteradas"),"nada do campeonato B");
  assert.ok(!html.includes("result.upsert")&&!html.includes("round.edited"),"sem o nome técnico do evento");
  assert.doesNotMatch(html,/ style="/);
  // Financeiro: rótulos em português na tela; o CSV continua cru.
  store.run("INSERT INTO payment_events(payment_id,registration_id,resource_type,status,gross_cents,fee_cents,reconciliation_status,last_seen_at) VALUES(?,?,?,?,?,?,?,?)",
    "PAY-P4-1",A.regs[1].id,"payment","approved",1000,50,"verified","2026-12-21 00:30:00");
  const fin=await (await get("/admin/torneio/"+A.t.id+"?aba=financeiro",sOrg)).text();
  assert.ok(fin.includes("<td>Aprovado</td>")&&fin.includes("<td>Pagamento</td>")&&fin.includes("<td>Conferido</td>"));
  assert.ok(!fin.includes(">approved<")&&!fin.includes(">verified<"));
  assert.ok(/20 Dez( 2026)? · 21:30/.test(fin),"visto em com data curta");
  const csv=await (await get("/admin/export-financeiro/"+A.t.id,sOrg)).text();
  assert.match(csv,/approved/,"CSV continua cru");
});

// ---- P5: lista de campeonatos (o que precisa de mim agora) e Nova edição ----
test("P5: lista com filtros, próximo passo de cada campeonato e alertas",async()=>{
  const G="3333333333333333333";
  const live=store.createTournament({guildId:G,ownerId:org,title:"Copa Lista Viva",gameId:"free-fire",format:"quedas",
    startsAt:"2027-09-01T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(live.id,"open",org);
  for(const [i,d] of ["6100000000000000001","6100000000000000002"].entries())store.register({tournamentId:live.id,discordId:d,teamName:"Viva "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)});
  store.updateStatus(live.id,"closed",org);
  const done=store.createTournament({guildId:G,ownerId:org,title:"Copa Encerrada P5",gameId:"free-fire",format:"quedas",
    startsAt:"2027-09-02T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:1});
  store.updateStatus(done.id,"open",org);
  const regs=["6110000000000000001","6110000000000000002"].map((d,i)=>store.register({tournamentId:done.id,discordId:d,teamName:"Fim "+(i+1),captain:"Fim "+(i+1),players:"Fim "+(i+1)}).registration);
  store.updateStatus(done.id,"closed",org);
  const ok=await postForm("/admin/pontuacao/queda",sOrg,{csrf:sOrg.csrf,id:String(done.id),round:"1",["placement_"+regs[0].id]:"1",["kills_"+regs[0].id]:"2",["placement_"+regs[1].id]:"2",["kills_"+regs[1].id]:"0"});
  assert.equal(ok.status,302);
  store.finishTournament(done.id,org);
  // Abre em menos de 24 h e ainda sem senha da sala.
  const soon=store.createTournament({guildId:G,ownerId:org,title:"Copa Logo Mais",gameId:"free-fire",format:"quedas",
    startsAt:new Date(Date.now()+3*3600000).toISOString(),mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(soon.id,"open",org);

  // Ativos (dono, 12 Dez: "clean"): s\u00f3 cart\u00f5es, sem n\u00fameros nem tabela; links para Finalizados e Todos.
  const clean=await (await get("/admin/campeonatos",sOrg)).text();
  assert.ok(clean.includes("Campeonatos ativos")&&clean.includes("bh-cl-card"),"cart\u00f5es dos ativos");
  assert.ok(!clean.includes('<table class="bh-table"')&&!clean.includes("bh-adm-stats"),"sem tabela e sem n\u00fameros");
  assert.ok(clean.includes("Copa Lista Viva")&&clean.includes("Copa Logo Mais")&&!clean.includes("Copa Encerrada P5"),"finalizado fora do padr\u00e3o");
  assert.match(clean,/href="\/admin\/campeonatos\?filtro=finalizados">Finalizados \(\d+\)/);
  assert.ok(clean.includes("começa em menos de 24 h sem senha da sala"),"alerta continua nos ativos");
  assert.doesNotMatch(clean,/ style="/);
  const list=await (await get("/admin/campeonatos?filtro=todos",sOrg)).text();
  assert.match(list,/aria-current="page">Todos \(\d+\)<\/a>/,"pílula Todos marcada");
  assert.match(list,/Finalizados \(\d+\)/);assert.match(list,/Ativos \(\d+\)/);
  assert.ok(list.includes('href="/admin/torneio/'+live.id+'/pontuacao?queda=1"')&&list.includes("Lançar Queda 1"),"próximo passo do em andamento");
  assert.ok(list.includes('href="/admin/torneio/'+soon.id+'#conferir-times"'),"inscrições abertas: conferir times");
  const rowsHtml=list.slice(list.indexOf('<table class="bh-table"'));
  assert.ok(rowsHtml.indexOf("Copa Lista Viva")>-1&&rowsHtml.indexOf("Copa Lista Viva")<rowsHtml.indexOf("Copa Logo Mais"),"em andamento vem antes das inscrições abertas");
  assert.ok(list.includes('href="/admin/campeonatos/novo?base='+live.id+'"')&&list.includes(">Nova edição<"),"atalho Nova edição");
  assert.ok(list.includes('aria-label="Mais ações: excluir Copa Lista Viva"')&&list.includes('action="/admin/excluir"'),"excluir discreto, mesmo formulário");
  assert.ok(list.includes("começa em menos de 24 h sem senha da sala")&&list.includes('href="/admin/torneio/'+soon.id+'"'),"alerta de senha");
  assert.ok(list.includes('<span class="bh-adm-when">'),"data sem quebra");
  // Agora existe campeonato pago neste banco (teste P1): as colunas de dinheiro voltam.
  assert.ok(list.includes(">Bruto</th>")&&list.includes("Receita bruta, sem descontar taxas."),"dinheiro quando existe");
  assert.equal((list.match(/<h1[ >]/g)||[]).length,1);assert.doesNotMatch(list,/ style="/);
  assert.ok(!/<details[^>]*>(?:(?!<\/details>)[\s\S])*<details/.test(list),"sem details dentro de details");

  const fin=await (await get("/admin/campeonatos?filtro=finalizados",sOrg)).text();
  assert.match(fin,/aria-current="page">Finalizados \(\d+\)/);
  assert.ok(fin.includes("Copa Encerrada P5")&&!fin.includes("Copa Lista Viva"),"filtro finalizados");
  assert.ok(fin.includes('href="/torneio/'+done.id+'/resultado-final"')&&fin.includes("Ver resultado"));
  const all=await (await get("/admin/campeonatos?filtro=todos",sOrg)).text();
  assert.ok(all.includes("Copa Encerrada P5")&&all.includes("Copa Lista Viva")&&all.includes("Todos os campeonatos"));
  const bad=await (await get("/admin/campeonatos?filtro=%3Cx%3E",sOrg)).text();
  assert.ok(bad.includes("Campeonatos ativos")&&!bad.includes("Copa Encerrada P5"),"filtro desconhecido vira Ativos");
  // Finalizado: "Criar próxima edição" ao lado do resultado oficial.
  const resumo=await (await get("/admin/torneio/"+done.id,sOrg)).text();
  assert.ok(resumo.includes('href="/admin/campeonatos/novo?base='+done.id+'"')&&resumo.includes("Criar próxima edição"));
});

test("P5: Nova edição vem preenchida da base; base inválida ou de outro servidor mostra o formulário vazio",async()=>{
  const G="3333333333333333333";
  const b=store.createTournament({guildId:G,ownerId:org,title:"Copa Semanal #7",gameId:"free-fire",format:"quedas",
    startsAt:"2020-01-08T23:00:00.000Z",mode:"squad",teamSize:4,capacity:24,feeCents:0,rounds:5,first:"R$ 50",third:"R$ 10"});
  store.setRoomAccess(b.id,{password:"segredo-da-sala",requireHidra:true},org);
  const html=await (await get("/admin/campeonatos/novo?base="+b.id,sOrg)).text();
  assert.ok(html.includes('value="Copa Semanal #8"'),"título com o próximo número");
  assert.ok(html.includes('name="capacity" type="number" min="2" max="512" required value="24"'),"vagas da base");
  assert.ok(html.includes('name="rounds" type="number" min="1" max="50" required value="5"'),"quedas da base");
  assert.ok(html.includes('value="R$ 50"')&&html.includes('value="R$ 10"'),"prêmios da base");
  assert.ok(html.includes("Copiamos tudo de <b>Copa Semanal #7</b>"),"nota no topo");
  assert.ok(html.includes(">Nova edição<")&&html.includes('href="/admin/torneio/'+b.id+'"'),"crumbs com a base");
  assert.ok(!html.includes("segredo-da-sala"),"não copia a senha da sala");
  assert.ok(!html.includes('name="regras_de"'),"pontuação padrão: nada a copiar");
  const when=/name="starts_at" type="datetime-local" required value="(\d{4}-\d\d-\d\dT20:00)"/.exec(html);
  assert.ok(when,"mesmo horário da base (20:00 na Bahia)");
  assert.ok(Date.parse(when[1]+":00-03:00")>Date.now()+3600000,"data no futuro");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);assert.doesNotMatch(html,/ style="/);
  const plain=store.createTournament({guildId:G,ownerId:org,title:"Copa Sem Número",gameId:"free-fire",format:"quedas",
    startsAt:"2027-09-03T00:00:00.000Z",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:2});
  assert.ok((await (await get("/admin/campeonatos/novo?base="+plain.id,sOrg)).text()).includes('value="Copa Sem Número #2"'));
  // Título no limite de 80: o corte não gruda o "#" no texto.
  const long=store.createTournament({guildId:G,ownerId:org,title:"Y".repeat(76)+" #99",gameId:"free-fire",format:"quedas",
    startsAt:"2027-09-03T00:00:00.000Z",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:2});
  assert.ok((await (await get("/admin/campeonatos/novo?base="+long.id,sOrg)).text()).includes('value="'+"Y".repeat(75)+' #100"'),"espaço antes do #100 e até 80 letras");
  // Tipo que existe nos dois estilos (Eliminatória): marcado só no grupo do jogo da base.
  const elim=store.createTournament({guildId:G,ownerId:org,title:"Copa Elim",gameId:"free-fire",format:"mata-mata",category:"eliminatoria",
    startsAt:"2027-09-03T00:00:00.000Z",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:1});
  const elimHtml=await (await get("/admin/campeonatos/novo?base="+elim.id,sOrg)).text();
  // P6: cada tipo leva data-format (o script esconde o Formato da chave quando o tipo já decide).
  // Telas (12 Dez): mata-mata de battle royale abre no cartão Contra Squad, um só marcado.
  const sel=elimHtml.match(/name="modalidade"[^>]*checked/g)||[];
  assert.equal(sel.length,1,"um só tipo marcado");
  assert.match(sel[0],/value="contra-squad"/,"marcado no Contra Squad do battle royale");
  const other=store.createTournament({guildId:"9999999999999999999",ownerId:org,title:"Copa de Outro Servidor",gameId:"free-fire",format:"quedas",
    startsAt:"2027-09-03T00:00:00.000Z",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:2});
  for(const q of ["abc","-1","0",String(other.id),"99999"]){
    const r=await get("/admin/campeonatos/novo?base="+encodeURIComponent(q),sOrg);
    assert.equal(r.status,200,"base "+q+" sem erro");
    const page=await r.text();
    assert.ok(!page.includes("Copiamos tudo")&&!page.includes("Copa de Outro Servidor")&&page.includes(">Novo campeonato<"),"base "+q+": formulário vazio");
  }
});

test("P5: Nova edição copia as regras de pontuação personalizadas e nasce como rascunho",async()=>{
  const G="3333333333333333333";
  const b=store.createTournament({guildId:G,ownerId:org,title:"Copa Regras",gameId:"free-fire",format:"quedas",
    startsAt:"2027-09-04T00:00:00.000Z",mode:"squad",teamSize:4,capacity:8,feeCents:0,rounds:2});
  store.editScoring(b.id,{killPoints:2,deathPenalty:1,placements:"1:20\n2:10\n3:5"},org);
  const html=await (await get("/admin/campeonatos/novo?base="+b.id,sOrg)).text();
  assert.ok(html.includes('name="regras_de" value="'+b.id+'"')&&html.includes('name="copiar_regras" value="1" checked'),"oferece copiar as regras");
  const r=await postForm("/admin/criar",sOrg,{csrf:sOrg.csrf,title:"Copa Regras #2",game:"free-fire",starts_at:"2027-09-11T20:00",mode:"squad",team_size:"4",
    capacity:"8",fee:"0",format:"quedas",rounds:"2",regras_de:String(b.id),copiar_regras:"1"});
  assert.equal(r.status,302);
  const id=Number(/\/admin\/torneio\/(\d+)(\?ok=criado)?$/.exec(r.headers.get("location"))[1]);
  const t=store.tournament(id),base0=store.tournament(b.id);
  assert.equal(t.status,"draft","nasce como rascunho");
  assert.equal(t.kills_multiplier,base0.kills_multiplier);assert.equal(t.death_penalty,base0.death_penalty);
  assert.equal(t.scoring_rules,base0.scoring_rules,"mesma tabela de colocação");
  // Sem marcar o checkbox, fica a regra padrão.
  const r2=await postForm("/admin/criar",sOrg,{csrf:sOrg.csrf,title:"Copa Regras #3",game:"free-fire",starts_at:"2027-09-18T20:00",mode:"squad",team_size:"4",
    capacity:"8",fee:"0",format:"quedas",rounds:"2",regras_de:String(b.id)});
  const t2=store.tournament(Number(new URL(r2.headers.get("location"),"http://x").pathname.split("/").pop()));
  assert.equal(Number(t2.kills_multiplier),1);assert.notEqual(t2.scoring_rules,base0.scoring_rules);
});

test("criar em passos grava o cronograma de cada queda e aparece na sala de controle (12 Dez)",async()=>{
  const sOrg=admin(org,"Org");
  const page=await (await get("/admin/campeonatos/novo",sOrg)).text();
  for(const n of ["1","2","3","4","5","6"])assert.ok(page.includes('data-camp-step="'+n+'"'),"passo "+n);
  const bad=await postForm("/admin/criar",sOrg,{csrf:sOrg.csrf,title:"Copa Hor\u00e1rio Ruim",game:"free-fire",starts_at:"2027-10-02T20:00",mode:"squad",team_size:"4",
    capacity:"8",fee:"0",format:"quedas",rounds:"2",when_1:"amanh\u00e3"});
  assert.ok(!store.tournaments().some(t=>t.title==="Copa Hor\u00e1rio Ruim"),"hor\u00e1rio inv\u00e1lido n\u00e3o cria nada ("+bad.status+")");
  const r=await postForm("/admin/criar",sOrg,{csrf:sOrg.csrf,title:"Copa Cronograma",game:"free-fire",starts_at:"2027-10-02T20:00",mode:"squad",team_size:"4",
    capacity:"8",fee:"0",format:"quedas",rounds:"2",when_1:"2027-10-02T20:00",map_1:"Bermuda",when_2:"2027-10-02T20:30",map_2:""});
  assert.equal(r.status,302);
  const id=Number(/\/admin\/torneio\/(\d+)/.exec(r.headers.get("location"))[1]);
  const rounds=store.roundsForTournament(id);
  assert.equal(rounds[0].scheduled_at,"2027-10-02T20:00");assert.equal(rounds[0].map_name,"Bermuda");
  assert.equal(rounds[1].scheduled_at,"2027-10-02T20:30");assert.equal(rounds[1].map_name,"Livre");
  const resumo=await (await get("/admin/torneio/"+id,sOrg)).text();
  assert.match(resumo,/bh-sala-q[^]*Bermuda/,"linha do tempo mostra o mapa");
  assert.match(resumo,/bh-sala--prize/,"cart\u00e3o da premia\u00e7\u00e3o");
});

test("criar em telas: a \u00faltima queda \u00e9 a Final e o Rel\u00e2mpago tem uma queda s\u00f3 sem kills (12 Dez)",async()=>{
  const sOrg=admin(org,"Org");
  const page=await (await get("/admin/campeonatos/novo",sOrg)).text();
  assert.ok(page.includes('name="modalidade" value="relampago"')&&page.includes('name="banner_mode"'),"cart\u00f5es de formato e banner");
  assert.doesNotMatch(page,/name="modalidade"[^>]*disabled/,"todos os formatos liberados");
  // Eliminat\u00f3ria BR guarda quantos passam; n\u00famero errado n\u00e3o cria nada. Profissional nasce com o corte de 4.
  const base0={csrf:sOrg.csrf,game:"free-fire",starts_at:"2027-10-02T20:00",mode:"squad",team_size:"4",capacity:"12",fee:"0",format:"quedas"};
  await postForm("/admin/criar",sOrg,{...base0,title:"Copa Elim Ruim",category:"br-eliminatoria",modalidade:"br-eliminatoria",rounds:"3",advance:"6"});
  assert.ok(!store.tournaments().some(x=>x.title==="Copa Elim Ruim"),"passam com n\u00famero faltando n\u00e3o cria");
  let e=await postForm("/admin/criar",sOrg,{...base0,title:"Copa Elim",category:"br-eliminatoria",modalidade:"br-eliminatoria",rounds:"3",advance:"6,3",when_3:"2027-10-09T20:00"});
  let eid=Number(/\/admin\/torneio\/(\d+)/.exec(e.headers.get("location"))[1]);
  assert.deepEqual(JSON.parse(store.tournament(eid).stage_rules),{advance:[6,3]});
  assert.equal(store.roundsForTournament(eid)[2].label,"Final");
  e=await postForm("/admin/criar",sOrg,{...base0,title:"Copa Pro",category:"profissional",modalidade:"profissional",rounds:"2",when_2:"2027-10-09T20:00"});
  eid=Number(/\/admin\/torneio\/(\d+)/.exec(e.headers.get("location"))[1]);
  assert.deepEqual(JSON.parse(store.tournament(eid).stage_rules),{cut:4});
  assert.equal(store.roundsForTournament(eid)[1].label,"Queda 2","no Profissional a final \u00e9 a chave");
  let r=await postForm("/admin/criar",sOrg,{csrf:sOrg.csrf,title:"Copa Final",game:"free-fire",starts_at:"2027-10-02T20:00",mode:"squad",team_size:"4",
    capacity:"8",fee:"0",category:"quedas",format:"quedas",modalidade:"quedas",rounds:"3",when_1:"2027-10-02T20:00",when_2:"2027-10-02T20:30",when_3:"2027-10-09T20:00"});
  let id=Number(/\/admin\/torneio\/(\d+)/.exec(r.headers.get("location"))[1]);
  assert.deepEqual(store.roundsForTournament(id).map(x=>x.label),["Queda 1","Queda 2","Final"]);
  r=await postForm("/admin/criar",sOrg,{csrf:sOrg.csrf,title:"Copa Rel\u00e2mpago",game:"free-fire",starts_at:"2027-10-02T20:00",mode:"squad",team_size:"4",
    capacity:"8",fee:"0",category:"relampago",format:"quedas",modalidade:"relampago",rounds:"5"});
  id=Number(/\/admin\/torneio\/(\d+)/.exec(r.headers.get("location"))[1]);
  const t=store.tournament(id);
  assert.equal(t.rounds,1,"uma queda s\u00f3");assert.equal(t.category,"relampago");
  const rules=require("../src/scoring").scoringRules(t);
  assert.equal(rules.killPoints,0,"sem pontos por kill");
  assert.ok(rules.placements[1]>rules.placements[2]&&rules.placements[2]>rules.placements[3],"coloca\u00e7\u00e3o decide");
  // Banner: sem CSRF ou sem arquivo n\u00e3o grava nada.
  const up=await fetch(base+"/admin/campeonatos/banner",{method:"POST",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:"csrf=00"});
  assert.equal(up.status,403);
});

/** Campos que o navegador enviaria do formulário (inputs com name e a opção marcada de cada select com name). */
function formFields(html,action){
  const start=html.indexOf('action="'+action+'"');
  const body=html.slice(start,html.indexOf("</form>",start));
  const un=s=>String(s).replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&");
  const out={};
  for(const m of body.matchAll(/<input\b[^>]*>/g)){
    const name=/\bname="([^"]*)"/.exec(m[0]);if(!name)continue;
    if(/type="(?:checkbox|radio)"/.test(m[0])&&!/\bchecked\b/.test(m[0]))continue;
    const value=/\bvalue="([^"]*)"/.exec(m[0]);out[name[1]]=value?un(value[1]):"";
  }
  for(const m of body.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)){
    const name=/\bname="([^"]*)"/.exec(m[1]);if(!name)continue;
    const chosen=/<option\b[^>]*value="([^"]*)"[^>]*\bselected\b/.exec(m[2])||/<option\b[^>]*value="([^"]*)"/.exec(m[2]);
    out[name[1]]=chosen?un(chosen[1]):"";
  }
  return out;
}

test("P6: Criar em blocos, com o script, data já preenchida e sem estilo inline",async()=>{
  const html=await (await get("/admin/campeonatos/novo",sOrg)).text();
  assert.ok(html.includes("ui/admin-campeonato.js"),"script do formulário");
  assert.ok(html.includes("<legend>1. O básico</legend>")&&html.includes("<legend>2. Formato</legend>"),"blocos");
  assert.ok(html.includes("<legend>5. Premia\u00e7\u00e3o</legend>")&&html.includes("bh-pz-card is-gold"),"premia\u00e7\u00e3o em p\u00f3dio na cria\u00e7\u00e3o (12 Dez)");
  assert.ok(html.includes("data-camp-form")&&html.includes("data-camp-summary")&&html.includes("name=\"modalidade\"")&&html.includes("data-camp-rounds"));
  assert.ok(!html.includes("/campeonato publicar"));
  assert.doesNotMatch(html,/ style="/,"sem inline (CSP)");
  const when=/name="starts_at" type="datetime-local" required value="(\d{4}-\d\d-\d\dT20:00)" min="\d{4}-\d\d-\d\dT\d\d:\d\d"/.exec(html);
  assert.ok(when,"amanhã às 20:00, com mínimo de agora");
  const at=Date.parse(when[1]+":00-03:00");
  assert.ok(at>Date.now()&&at<Date.now()+2*86400000,"é amanhã");
  assert.ok(html.includes("Ele nasce como rascunho"),"dica nova");
  assert.ok(/<option data-genre="fps" value="valorant"/.test(html)&&/class="bh-cf-card[^"]*" data-genre="br"/.test(html),"jogo e formato ligados pelo estilo");
  // Os names não mudaram: o formulário criado do jeito que o navegador envia passa no servidor.
  const fields={...formFields(html,"/admin/criar"),csrf:sOrg.csrf,title:"Copa Blocos",game:"free-fire"};
  const r=await postForm("/admin/criar",sOrg,fields);
  assert.equal(r.status,302);
  const t=store.tournament(Number(new URL(r.headers.get("location"),"http://x").pathname.split("/").pop()));
  assert.equal(t.title,"Copa Blocos");assert.equal(t.status,"draft");assert.equal(t.capacity,16);
});

test("P6: Editar com inscrição trava jogo, modo, jogadores, vagas e valor, e salvar o nome funciona",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Travada",gameId:"free-fire",format:"quedas",
    startsAt:"2027-10-01T23:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  let html=await (await get("/admin/torneio/"+t.id+"?aba=editar",sOrg)).text();
  assert.ok(/<select[^>]*name="mode"/.test(html),"sem inscrição: modo livre");
  assert.ok(!html.includes("Travado: já houve inscrição"));
  assert.ok(html.includes("Zona de perigo")&&html.includes('data-bh-center="Excluir campeonato"')&&html.includes('action="/admin/excluir"'),"excluir na zona de perigo");
  store.updateStatus(t.id,"open",org);
  store.register({tournamentId:t.id,discordId:"5900000000000000001",teamName:"Trava 1",captain:"Cap",players:"Cap"});
  html=await (await get("/admin/torneio/"+t.id+"?aba=editar",sOrg)).text();
  assert.ok(html.includes("ui/admin-campeonato.js"));
  assert.ok(!/<select[^>]*name="mode"/.test(html)&&!/<select[^>]*name="game"/.test(html),"select de modo e jogo sem name");
  assert.ok(html.includes('<input type="hidden" name="mode" value="squad">')&&html.includes('<input type="hidden" name="game" value="free-fire">'),"modo e jogo vão por hidden");
  for(const name of ["team_size","capacity","fee"])assert.match(html,new RegExp('name="'+name+'"[^>]*readonly'),name+" readonly");
  assert.ok(!/<input[^>]*name="(team_size|capacity|fee)"[^>]*disabled/.test(html),"nada que precisa ir é disabled");
  assert.ok(html.includes("Travado: já houve inscrição neste campeonato."));
  assert.ok(html.includes("Depois da 1ª inscrição, jogo, modo, jogadores, vagas e valor travam."));
  assert.doesNotMatch(html,/ style="/);
  const fields={...formFields(html,"/admin/editar"),csrf:sOrg.csrf,title:"Copa Travada Nova"};
  assert.equal(fields.mode,"squad");assert.equal(fields.fee,"0.00");
  const r=await postForm("/admin/editar",sOrg,fields);
  assert.equal(r.status,302,"salvar só o nome não cai no erro de 'não dá para mudar'");
  assert.equal(store.tournament(t.id).title,"Copa Travada Nova");
});

test("P6: Editar com queda confirmada mostra o motivo e não tem Salvar",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Congelada",gameId:"free-fire",format:"quedas",
    startsAt:"2027-10-02T23:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  const regs=["5910000000000000001","5910000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Gelo "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  assert.equal((await postForm("/admin/pontuacao/queda",sOrg,{csrf:sOrg.csrf,id:String(t.id),round:"1",
    ["placement_"+regs[0].id]:"1",["kills_"+regs[0].id]:"3",["placement_"+regs[1].id]:"2",["kills_"+regs[1].id]:"1"})).status,302);
  const html=await (await get("/admin/torneio/"+t.id+"?aba=editar",sOrg)).text();
  assert.ok(html.includes("Há 1 queda confirmada")&&html.includes("Reabra as quedas"),"motivo antes do formulário");
  assert.ok(html.includes('href="/admin/torneio/'+t.id+'/pontuacao"'),"link para Quedas e placar");
  assert.ok(html.includes('<fieldset disabled class="bh-adm-locked">'),"campos travados");
  assert.ok(!html.includes("Salvar alterações"),"sem botão Salvar");
  assert.doesNotMatch(html,/ style="/);
});

test("P7: aviso depois da ação só com código conhecido, e ok= antes do #",async()=>{
  const saved=await (await get("/admin/torneio/"+tourId+"?aba=editar&ok=salvo",sOrg)).text();
  assert.ok(saved.includes('<p class="bh-adm-flash" role="status">Alterações salvas.</p>'),"aviso de salvo");
  assert.doesNotMatch(saved,/ style="/);
  for(const junk of ["%3Cscript%3Ealert(1)%3C%2Fscript%3E","nada","__proto__","constructor","toString"]){
    const html=await (await get("/admin/torneio/"+tourId+"?aba=editar&ok="+junk,sOrg)).text();
    assert.ok(!html.includes("bh-adm-flash"),"código desconhecido não mostra aviso: "+junk);
    assert.ok(!html.includes("<script>alert"),"texto da URL nunca vai para a tela");
  }
  // Queda com número: valida o n e diz qual é a próxima.
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Aviso",gameId:"free-fire",format:"quedas",
    startsAt:"2027-10-05T23:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:3});
  const q=await (await get("/admin/torneio/"+t.id+"/pontuacao?ok=queda&n=1",sOrg)).text();
  assert.ok(q.includes("Queda 1 confirmada. Agora a Queda 2."),"queda confirmada com a próxima");
  const last=await (await get("/admin/torneio/"+t.id+"/pontuacao?ok=queda&n=3",sOrg)).text();
  assert.ok(last.includes("Queda 3 confirmada.")&&!last.includes("Agora a Queda 4"),"sem próxima que não existe");
  for(const n of ["abc","1e400","-2","1.5",""]){
    const bad=await (await get("/admin/torneio/"+t.id+"/pontuacao?ok=queda&n="+n,sOrg)).text();
    assert.ok(!bad.includes("bh-adm-flash"),"n inválido não mostra aviso: "+n);
  }
  const live=await (await get("/admin/torneio/"+t.id+"/pontuacao?ok=comecou&n=2",sOrg)).text();
  assert.ok(live.includes("Queda 2 marcada como ao vivo."));
  const list=await (await get("/admin/campeonatos?ok=excluido",sOrg)).text();
  assert.ok(list.includes("Campeonato excluído."),"aviso também na lista");
  // Recusar pelo Resumo: ok= entra antes do #conferir-times.
  store.updateStatus(t.id,"open",org);
  const reg=store.register({tournamentId:t.id,discordId:"5920000000000000001",teamName:"Aviso 1",captain:"Cap",players:"Cap"}).registration;
  const refused=await postForm("/admin/times/recusar",sOrg,{csrf:sOrg.csrf,id:String(t.id),inscricao:String(reg.id)});
  assert.equal(refused.status,302);
  assert.equal(refused.headers.get("location"),"/admin/torneio/"+t.id+"?ok=recusado#conferir-times");
  const page=await (await get(refused.headers.get("location").split("#")[0],sOrg)).text();
  assert.ok(page.includes("Time recusado."));
});

test("P7: erro de ação fica dentro do painel, com o motivo e o caminho de volta",async()=>{
  const r=await postForm("/admin/criar",sOrg,{csrf:sOrg.csrf,title:"Copa Erro",game:"free-fire",starts_at:"2027-09-18T20:00",mode:"solo",team_size:"4",
    capacity:"8",fee:"0",format:"quedas",rounds:"2"});
  assert.equal(r.status,400);
  const html=await r.text();
  assert.ok(html.includes("Não deu para concluir"),"título do erro no painel");
  assert.ok(html.includes("Formato e quantidade de jogadores incompatíveis."),"motivo");
  assert.ok(/class="bh-adm[ "]/.test(html)&&html.includes("bh-adm-side"),"com a moldura e o menu do painel");
  assert.ok(html.includes('href="/admin/campeonatos/novo"'),"volta para o formulário");
  assert.ok(/<a[^>]*data-bh-back[^>]*>Voltar<\/a>/.test(html),"botão Voltar com histórico");
  assert.ok(html.includes("Nada foi alterado."),"diz que nada mudou");
  assert.ok(html.includes(">Começar de novo</a>")&&!html.includes("Voltar ao formulário"),"segundo botão não repete o Voltar");
  assert.doesNotMatch(html,/SQLITE|constraint/i,"sem erro de banco");
  assert.doesNotMatch(html,/ style="/);
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  // Id inválido e ação desconhecida também ficam no painel; erro de quedas volta para Quedas e placar.
  const badId=await postForm("/admin/editar",sOrg,{csrf:sOrg.csrf,id:"abc"});
  assert.equal(badId.status,400);assert.ok((await badId.text()).includes("Não deu para concluir"));
  const unknown=await postForm("/admin/nao-existe",sOrg,{csrf:sOrg.csrf});
  assert.equal(unknown.status,404);assert.ok((await unknown.text()).includes('href="/admin/campeonatos"'));
  const q=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Erro Quedas",gameId:"free-fire",format:"quedas",
    startsAt:"2027-10-06T23:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  const score=await postForm("/admin/pontuacao/regras",sOrg,{csrf:sOrg.csrf,id:String(q.id),kill_points:"999999",death_penalty:"0",placements:"x"});
  assert.equal(score.status,400);
  const scoreHtml=await score.text();
  assert.ok(scoreHtml.includes('href="/admin/torneio/'+q.id+'/pontuacao"')&&scoreHtml.includes("Ir para Quedas e placar"),"erro de quedas volta para Quedas e placar");
  // CSRF continua com a página antiga de acesso negado.
  const csrfFail=await postForm("/admin/editar",sOrg,{csrf:"0".repeat(64),id:String(tourId)});
  assert.equal(csrfFail.status,403);assert.ok(!(await csrfFail.text()).includes("Não deu para concluir"));
});

test("P7: avisos dizem o que aconteceu e somem do endereço depois de mostrados",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Apagar",gameId:"free-fire",format:"quedas",
    startsAt:"2027-11-20T23:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  const reg=store.register({tournamentId:t.id,discordId:"5930000000000000001",teamName:"Apaga 1",captain:"Cap",players:"Cap"}).registration;
  store.updateStatus(t.id,"closed",org);
  store.result(t.id,reg.id,1,1,4,org);
  const del=await postForm("/admin/pontuacao/apagar",sOrg,{csrf:sOrg.csrf,id:String(t.id),registration_id:String(reg.id),round:"1"});
  assert.equal(del.status,302);
  assert.equal(del.headers.get("location"),"/admin/torneio/"+t.id+"/pontuacao?queda=1&ok=resultado-apagado");
  assert.equal(store.match(t.id,reg.id,1),undefined,"resultado apagado de verdade");
  const page=await (await get(del.headers.get("location"),sOrg)).text();
  assert.ok(page.includes("Resultado apagado.")&&!page.includes("Resultado salvo."),"aviso diz que apagou");
  const sala=await (await get("/admin/torneio/"+t.id+"/pontuacao?ok=sala",sOrg)).text();
  assert.ok(sala.includes("Sala do jogo salva.")&&!sala.includes("Senha da sala salva."));
  // O script tira ok e n do endereço (F5/Voltar não repetem o aviso) e limpa o aviso vindo do bfcache.
  const js=fs.readFileSync(path.join(__dirname,"..","web","ui","interactions.js"),"utf8");
  assert.match(js,/querySelector\("\.bh-adm-flash"\)/);
  assert.match(js,/searchParams\.delete\("ok"\);u\.searchParams\.delete\("n"\)/);
  assert.match(js,/history\.replaceState\(/);
  assert.match(js,/addEventListener\("pageshow"[\s\S]*?e\.persisted/);
});

// ---- Revisão do painel de campeonato: estados presos e avisos coerentes ----
test("revisão: reabrir inscrições depois de Começar não deixa a queda presa Ao vivo",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Reabre Viva",gameId:"free-fire",format:"quedas",
    startsAt:"2027-12-01T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  ["5960000000000000001","5960000000000000002"].forEach((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Viva "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}));
  store.updateStatus(t.id,"closed",org);
  const fields={csrf:sOrg.csrf,id:String(t.id)};
  assert.equal((await postForm("/admin/pontuacao/comecar",sOrg,{...fields,round:"1"})).status,302);
  assert.equal(store.roundsForTournament(t.id)[0].status,"live");
  const reopen=await postForm("/admin/status",sOrg,{...fields,status:"open"});
  assert.equal(reopen.status,302);
  assert.equal(store.tournament(t.id).status,"open");
  assert.equal(store.roundsForTournament(t.id)[0].status,"scheduled","a queda volta para Ainda não começou");
  const pub=await (await get("/torneio/"+t.id+"?aba=quedas",sOrg)).text();
  assert.ok(!pub.includes("Queda 1 em andamento"),"página pública não mostra queda em andamento");
  store.updateStatus(t.id,"closed",org);
  const html=await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text();
  assert.ok(html.includes("Começar Queda 1")&&html.includes('action="/admin/pontuacao/comecar"'),"ao reiniciar, a queda pode começar de novo");
});

test("revisão: mata-mata com 1 time não vira campeão por BYE e mantém Reabrir inscrições",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Chave Solitária",gameId:"free-fire",format:"mata-mata",
    startsAt:"2027-12-02T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:1});
  store.updateStatus(t.id,"open",org);
  store.register({tournamentId:t.id,discordId:"5961000000000000001",teamName:"Sozinho",captain:"Cap",players:"Cap"});
  assert.equal((await postForm("/admin/status",sOrg,{csrf:sOrg.csrf,id:String(t.id),status:"closed"})).status,302);
  // A chave dá o BYE, mas isso não é final jogada: nem a chave nem o painel mostram campeão.
  assert.equal(require("../src/brackets").build(t.id).champion,null,"BYE na chave de 2 não é campeão");
  const html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(!html.includes("Chave concluída")&&!html.includes("Campeão: Sozinho"),"sem campeão por BYE");
  assert.match(html,/data-state="live">Em andamento</);
  assert.ok(html.includes("Jogar a chave")&&html.includes("Só 1 time confirmado: a chave já mostra o time aguardando adversário."),"passo 2 mostra o estado da chave com um time");
  assert.ok(html.includes('<input type="hidden" name="status" value="open">')&&html.includes("Reabrir inscrições"),"Reabrir inscrições continua disponível");
  const fin=await (await get("/admin/campeonatos?filtro=finalizados",sOrg)).text();
  assert.ok(!fin.includes("Copa Chave Solitária"),"não vai para Finalizados");
  const ativos=await (await get("/admin/campeonatos",sOrg)).text();
  assert.ok(ativos.includes("Copa Chave Solitária"),"continua em Ativos");
  assert.doesNotMatch(html,/ style="/);
});

test("revisão: Começar não põe Ao vivo numa queda reaberta para correção; clicar de novo numa queda ao vivo não muda nada",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Começa Uma Vez",gameId:"free-fire",format:"quedas",
    startsAt:"2027-12-03T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  const regs=["5962000000000000001","5962000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Uma "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  store.saveRound(t.id,1,[{registrationId:regs[0].id,placement:1,kills:2},{registrationId:regs[1].id,placement:2,kills:0}],org);
  store.reopenRound(t.id,1,org);
  assert.equal(store.roundsForTournament(t.id)[0].status,"finished");
  const fields={csrf:sOrg.csrf,id:String(t.id)};
  const late=await postForm("/admin/pontuacao/comecar",sOrg,{...fields,round:"1"});
  assert.equal(late.status,400);
  assert.ok((await late.text()).includes("Esta queda já foi jogada: corrija em Lançar resultados."));
  assert.equal(store.roundsForTournament(t.id)[0].status,"finished","queda reaberta continua em correção");
  const html=await (await get("/admin/torneio/"+t.id+"/pontuacao",sOrg)).text();
  assert.ok(html.includes("Em correção"));
  // Confirmada de novo, a Queda 2 começa; o 2º clique (página velha) não grava nem audita outra vez.
  store.saveRound(t.id,1,[{registrationId:regs[0].id,placement:1,kills:2},{registrationId:regs[1].id,placement:2,kills:0}],org);
  assert.equal((await postForm("/admin/pontuacao/comecar",sOrg,{...fields,round:"2"})).status,302);
  const edits=()=>store.row("SELECT COUNT(*) n FROM audit_logs WHERE event='round.edited' AND entity_id=?",t.id).n;
  const before=edits();
  const again=await postForm("/admin/pontuacao/comecar",sOrg,{...fields,round:"2"});
  assert.equal(again.status,302);
  assert.equal(again.headers.get("location"),"/admin/torneio/"+t.id+"/pontuacao?ok=comecou&n=2");
  assert.equal(store.roundsForTournament(t.id)[1].status,"live");
  assert.equal(edits(),before,"sem gravação repetida");
});

test("revisão: queda marcada terminada sem resultado pode começar; reabrir inscrições com queda ao vivo e resultado lançado é recusado",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Sem Jogo",gameId:"free-fire",format:"quedas",
    startsAt:"2027-12-03T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  const regs=["5963000000000000001","5963000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Sem "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  const meta=store.roundsForTournament(t.id)[0];
  store.editRound(t.id,1,{label:meta.label,mapName:meta.map_name,status:"finished",scheduledAt:""},org);
  const fields={csrf:sOrg.csrf,id:String(t.id)};
  assert.equal((await postForm("/admin/pontuacao/comecar",sOrg,{...fields,round:"1"})).status,302);
  assert.equal(store.roundsForTournament(t.id)[0].status,"live","sem resultado salvo a queda começa");
  store.result(t.id,regs[0].id,1,1,3,org);
  const reopen=await postForm("/admin/status",sOrg,{...fields,status:"open"});
  assert.equal(reopen.status,400);
  assert.ok((await reopen.text()).includes("já tem resultados lançados"));
  assert.equal(store.tournament(t.id).status,"closed","continua em andamento");
  assert.equal(store.roundsForTournament(t.id)[0].status,"live");
});

test("revisão: cronograma sem o campo do mapa no POST mantém o mapa",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Mapa Fica",gameId:"free-fire",format:"quedas",
    startsAt:"2027-12-04T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2});
  store.updateStatus(t.id,"open",org);
  const fields={csrf:sOrg.csrf,id:String(t.id)};
  assert.equal((await postForm("/admin/pontuacao/cronograma",sOrg,{...fields,label_1:"Abertura",map_1:"Bermuda",when_1:"2026-12-20T21:00",label_2:"Queda 2",map_2:"Alpine",when_2:""})).status,302);
  // Formulário parcial/antigo: só nome e horário da Queda 1.
  assert.equal((await postForm("/admin/pontuacao/cronograma",sOrg,{...fields,label_1:"Grande Abertura",when_1:"2026-12-20T22:00"})).status,302);
  const rounds=store.roundsForTournament(t.id);
  assert.equal(rounds[0].label,"Grande Abertura");assert.equal(rounds[0].scheduled_at,"2026-12-20T22:00");
  assert.equal(rounds[0].map_name,"Bermuda","mapa ausente no POST continua o mesmo");
  assert.equal(rounds[1].map_name,"Alpine","queda sem nenhum campo fica igual");
  // Campo presente e vazio continua virando "Livre".
  assert.equal((await postForm("/admin/pontuacao/cronograma",sOrg,{...fields,label_1:"Grande Abertura",map_1:"",when_1:"2026-12-20T22:00"})).status,302);
  assert.equal(store.roundsForTournament(t.id)[0].map_name,"Livre");
});

test("revisão: Encerrar antes só aparece com as quedas confirmadas em sequência e sem queda reaberta",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Encerra Certo",gameId:"free-fire",format:"quedas",
    startsAt:"2027-12-05T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open",org);
  const regs=["5963000000000000001","5963000000000000002"].map((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Enc "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  store.updateStatus(t.id,"closed",org);
  const rows=[{registrationId:regs[0].id,placement:1,kills:2},{registrationId:regs[1].id,placement:2,kills:0}];
  store.saveRound(t.id,1,rows,org);store.saveRound(t.id,2,rows,org);
  const resumo=async()=>(await (await get("/admin/torneio/"+t.id,sOrg)).text());
  let html=await resumo();
  assert.ok(html.includes("Encerrar antes (com 2 quedas)")&&html.includes("A queda 3 é descartada"),"sequência 1..2: oferece encerrar");
  // Queda 1 reaberta: confirmadas = {2}, fora de sequência. O servidor recusaria, então só avisa.
  store.reopenRound(t.id,1,org);
  html=await resumo();
  assert.ok(html.includes("Confirme a Queda 1 antes de encerrar."),"avisa qual queda confirmar");
  assert.ok(!html.includes('action="/admin/finalizar"')&&!html.includes("Encerrar e publicar campeão"),"sem o botão que o servidor recusa");
  assert.ok(!html.includes("é descartada")&&!html.includes("são descartadas"),"sem texto de quedas descartadas errado");
  assert.notEqual((await postForm("/admin/finalizar",sOrg,{csrf:sOrg.csrf,id:String(t.id),ack:"yes"})).status,302,"servidor concorda");
  // Queda 2 reaberta (confirmadas = {1}, mas a 2 tem resultado lançado): avisa a Queda 2.
  store.saveRound(t.id,1,rows,org);
  store.reopenRound(t.id,2,org);
  html=await resumo();
  assert.ok(html.includes("Confirme a Queda 2 antes de encerrar.")&&!html.includes('action="/admin/finalizar"'));
  assert.notEqual((await postForm("/admin/finalizar",sOrg,{csrf:sOrg.csrf,id:String(t.id),ack:"yes"})).status,302);
  assert.doesNotMatch(html,/ style="/);
});

test("revisão: checklist e aviso do Iniciar usam o mesmo critério; campo de intervalo não bloqueia o cronograma",async()=>{
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Coerente",gameId:"free-fire",format:"quedas",
    startsAt:"2027-12-06T00:00:00.000Z",mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:2,first:"R$ 1",second:"R$ 1",third:"R$ 1"});
  store.updateStatus(t.id,"open",org);
  ["5964000000000000001","5964000000000000002"].forEach((d,i)=>store.register({tournamentId:t.id,discordId:d,teamName:"Coe "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}));
  let html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  assert.ok(html.includes('data-bh-confirm-title="Iniciar mesmo assim?"')&&!html.includes("Tudo pronto para começar"),"sem senha: nem 'Tudo pronto' nem confirmação limpa");
  store.setRoomAccess(t.id,{password:"sala 1",requireHidra:false},org);
  html=await (await get("/admin/torneio/"+t.id,sOrg)).text();
  const ready=html.includes("Tudo pronto para começar"),plain=html.includes('data-bh-confirm-title="Iniciar o campeonato?"');
  assert.ok(ready&&plain,"com senha: 'Tudo pronto' e confirmação sem 'Atenção'");
  const cron=await (await get("/admin/torneio/"+t.id+"/pontuacao?secao=cronograma",sOrg)).text();
  const gap=cron.match(/<input[^>]*data-cron-gap[^>]*>/);
  assert.ok(gap&&!/\smin=|\smax=|\srequired/.test(gap[0])&&!gap[0].includes('name="'),"intervalo não entra na validação nem no envio");
  const js=fs.readFileSync(path.join(__dirname,"..","web","ui","admin-quedas.js"),"utf8");
  assert.match(js,/\[data-cron-gap\][\s\S]*?preventDefault\(\)[\s\S]*?\[data-cron-fill\][\s\S]*?\.click\(\)/,"Enter no intervalo preenche em vez de salvar");
  assert.match(js,/addEventListener\("wheel"[\s\S]*?blur\(\)[\s\S]*?passive:true/,"roda do mouse não muda colocação focada");
});

test("Novo campeonato: publicar em todos os jogos ao mesmo tempo (teste)",async()=>{
  const games=require("../src/games");
  const html=await (await get("/admin/campeonatos/novo",sOrg)).text();
  assert.ok(html.includes('name="todos_jogos" value="1"'),"opção no formulário");
  assert.ok(!/name="todos_jogos"[^>]*checked/.test(html),"desmarcada por padrão");
  const before=new Set(store.all("SELECT id FROM tournaments").map(r=>r.id));
  const r=await postForm("/admin/criar",sOrg,{csrf:sOrg.csrf,title:"Copa Teste Geral",game:"",category:"quedas",starts_at:"2027-10-02T20:00",mode:"squad",team_size:"4",
    capacity:"8",fee:"0",format:"quedas",rounds:"2",todos_jogos:"1"});
  assert.equal(r.status,302);
  assert.match(r.headers.get("location"),/^\/admin\/campeonatos\?ok=todos-jogos&n=\d+$/);
  const made=store.all("SELECT * FROM tournaments").filter(t=>!before.has(t.id));
  assert.equal(made.length,games.GAMES.length,"um por jogo");
  assert.deepEqual(made.map(t=>t.game_id).sort(),games.GAMES.map(g=>g.id).sort());
  for(const t of made){assert.equal(t.status,"open");assert.equal(Number(t.test_mode),1);assert.equal(t.title,"Copa Teste Geral");}
  assert.equal(made.find(t=>t.game_id==="valorant").format,"mata-mata","FPS vai para mata-mata");
  // Na tela de nova edição a opção não aparece.
  const ed=await (await get("/admin/campeonatos/novo?base="+made[0].id,sOrg)).text();
  assert.ok(!ed.includes('name="todos_jogos"'));
});

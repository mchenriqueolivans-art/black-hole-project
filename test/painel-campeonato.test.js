"use strict";
/* Painel do campeonato criado no CRIAR, dentro do Hidra Controle (dono, 18 Dez 2026). */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-pcamp-")),"p.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.WALLET_PIX_IDS="*";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const licensing=require("../src/licensing");
const C=require("../src/criar-campeonato");
const PC=require("../src/painel-campeonato");
const {createHttp}=require("../src/http");

let server,base;
function signIn(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,false);return {id,cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=(url,s)=>fetch(base+url,{redirect:"manual",headers:s?{Cookie:s.cookie}:{}});
const post=(url,fields,s,{csrf=true}={})=>{
  const body=new URLSearchParams(csrf?{csrf:s.csrf}:{});
  for(const [k,v] of Object.entries(fields))for(const x of [].concat(v))body.append(k,x);
  return fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:s.cookie,"Content-Type":"application/x-www-form-urlencoded"},body});
};
const acao=(s,fields)=>post("/hidra/controle/acao",fields,s);
const msg=r=>{const l=r.headers.get("location")||"";const u=new URL(l,"http://x");return {ok:u.searchParams.get("ok")||"",erro:u.searchParams.get("erro")||"",aba:u.searchParams.get("aba")||""};};
const futuro=(dias=3)=>{const d=new Date(Date.now()+dias*86400000);const p=n=>String(n).padStart(2,"0");return d.getUTCFullYear()+"-"+p(d.getUTCMonth()+1)+"-"+p(d.getUTCDate())+"T12:00";};
const campos=(extra={})=>({title:"Copa do Painel",game:"free-fire",formato:"pontos",modo:"squad4",capacity:"16",rounds:"3",fee:"0",
  first:"R$ 100",second:"R$ 50",third:"",mvp:"",dia:[futuro(3),futuro(4)],dia_quedas:["2","1"],resultado:"manual",anticheat:"sem",...extra});
const pagarTaxa=id=>{const o=licensing.createOrder(id,C.SLUG);licensing.confirmOrderPayment(o.id,"teste-"+o.id);};
async function criar(s,extra={}){
  pagarTaxa(s.id);
  const r=await post("/criar",campos(extra),s);
  assert.equal(r.status,200,"campeonato criado");
  return store.row("SELECT tournament_id id FROM campeonato_jogador WHERE owner_id=? ORDER BY tournament_id DESC",s.id).id;
}
let n=0;
const time=(id,nome)=>store.register({tournamentId:id,discordId:String(5800000000000000000n+BigInt(++n)),teamName:nome,captain:"Cap "+nome,players:"Cap "+nome}).registration;

test.before(async()=>{server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;});
test.after(()=>server.close());

test("acesso: quem criou campeonato entra no painel sem o plano; quem não criou vê a venda",async()=>{
  const ana=signIn("2222222222222228801","Ana Painel"),bia=signIn("2222222222222228802","Bia Sem Nada");
  const id=await criar(ana);
  let r=await get("/hidra/controle",ana);
  assert.equal(r.status,200);
  let html=await r.text();
  assert.match(html,/SEU CAMPEONATO/);assert.match(html,/Copa do Painel/);
  assert.match(html,/Publique para abrir as inscrições/,"rascunho: o próximo passo é publicar");
  assert.match(html,/pc-switch/,"menu com a troca Campeonato / Anti-cheat");
  html=await (await get("/hidra/controle?aba=ao-vivo",ana)).text();
  assert.match(html,/Anti-cheat do seu campeonato/,"sem o plano, o anti-cheat mostra o que ganha e onde assinar");
  assert.match(html,/\/loja\/checkout\?plano=hidra-controle-7-dias/);
  assert.equal((await get("/hidra/controle/acesso",ana)).status,200,"o launcher libera o painel para o organizador");
  assert.equal((await get("/hidra/controle/acesso",bia)).status,302,"sem campeonato e sem plano: venda");
  html=await (await get("/hidra/controle",bia)).text();
  assert.doesNotMatch(html,/SEU CAMPEONATO/);
  // Sem o plano, nenhuma ação do anti-cheat.
  r=await acao(ana,{acao:"codigo",aba:"ao-vivo"});
  assert.match(msg(r).erro,/HIDRA Security/);
  r=await acao(ana,{acao:"camp-anticheat",id:String(id),aba:"resumo"});
  assert.match(msg(r).erro,/HIDRA Security/);
  // Tela de jogador (print) continua só do plano.
  assert.equal((await get("/hidra/controle/tela/1",ana)).status,403);
});

test("segurança: outra conta não mexe no campeonato, e sem CSRF nada acontece",async()=>{
  const eva=signIn("2222222222222228803","Eva Dona"),ivo=signIn("2222222222222228804","Ivo Intruso");
  const id=await criar(eva,{title:"Copa da Eva"});
  await criar(ivo,{title:"Copa do Ivo"});
  for(const a of ["publicar","iniciar","dados","regras","cronograma","encerrar","comecar-queda","vencedor","recusar-time","lancar","forma","saldo","liberar","sobra","apagar","reabrir","banner","modo"]){
    const r=await acao(ivo,{acao:"camp-"+a,forma:"pix",valor:"10",id:String(id),aba:"resumo",titulo:"Roubado",ack:"yes"});
    assert.equal(r.status,302);assert.equal(msg(r).erro,"Campeonato não encontrado.",a+" de outra conta é recusado");
  }
  assert.equal(store.tournament(id).title,"Copa da Eva");assert.equal(store.tournament(id).status,"draft");
  const r=await post("/hidra/controle/acao",{acao:"camp-publicar",id:String(id),aba:"resumo"},eva,{csrf:false});
  assert.equal(r.status,403);assert.equal(store.tournament(id).status,"draft");
  assert.match(msg(await acao(eva,{acao:"camp-qualquer",id:String(id),aba:"resumo"})).erro,/Ação inválida/);
});

test("fluxo completo: lançar já começa, pontos manuais, corrigir qualquer queda, regras recalculam, encerrar",async()=>{
  const s=signIn("2222222222222228805","Leo Organiza");
  const id=await criar(s,{title:"Copa Completa",first:"Skin lendária",second:"Emote raro"});
  const lanca=(fields)=>acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",...fields});
  // Rascunho: a Pontuação explica e oferece publicar (nunca tela vazia).
  let html=await (await get("/hidra/controle?aba=pontuacao",s)).text();
  assert.match(html,/Publique o campeonato para os times se inscreverem/);
  let r=await acao(s,{acao:"camp-publicar",id:String(id),aba:"resumo"});
  assert.match(msg(r).ok,/inscrições estão abertas/);
  assert.equal(PC.temAtivo(s.id),true,"publicado: trava CRIAR CAMPEONATO");
  html=await (await get("/hidra/controle?aba=pontuacao",s)).text();
  assert.match(html,/Nenhum time confirmado ainda/,"inscrições abertas sem time: explica, não fica vazio");
  r=await lanca({round:"1",q:"1"});
  assert.match(msg(r).erro,/Ainda não tem time confirmado/);
  assert.equal(msg(r).aba,"pontuacao");
  const a=time(id,"Alfa"),b=time(id,"<script>Beta</script>");
  // Regras antes da primeira queda.
  r=await acao(s,{acao:"camp-regras",id:String(id),aba:"config",p_1:"15",p_2:"10",p_3:"",abate:"2"});
  assert.equal(msg(r).ok,"Pontuação salva.");
  html=await (await get("/hidra/controle?aba=pontuacao&q=1",s)).text();
  assert.match(html,/Ao lançar, elas fecham e o campeonato começa/);
  assert.match(html,/Lançar Queda 1/);
  assert.doesNotMatch(html,/<script>Beta/);assert.match(html,/&lt;script&gt;Beta/);
  // Colocação repetida: recusa e nada muda (o campeonato nem começa).
  r=await lanca({round:"1",["pos_"+a.id]:"1",["pos_"+b.id]:"1"});
  assert.match(msg(r).erro,/ficaram em 1º/);assert.equal(store.tournament(id).status,"open");
  r=await lanca({round:"1",["pos_"+a.id]:"1",["pos_"+b.id]:"2",["kills_"+a.id]:"abc"});
  assert.match(msg(r).erro,/Abates de Alfa/);
  // Queda fora de ordem.
  r=await lanca({round:"2",["pos_"+a.id]:"1",["pos_"+b.id]:"2"});
  assert.match(msg(r).erro,/Lance primeiro a Queda 1/);
  // Lançar a Queda 1 com inscrições abertas: começa o campeonato e publica a queda.
  r=await lanca({round:"1",q:"1",["pos_"+a.id]:"2",["kills_"+a.id]:"3",["pos_"+b.id]:"1"});
  assert.match(msg(r).ok,/Campeonato iniciado\. Queda 1 lançada/);
  assert.equal(msg(r).aba,"pontuacao");
  assert.equal(store.tournament(id).status,"closed");
  assert.deepEqual(store.officialState(id).rounds.map(x=>x.round_no),[1]);
  const pts=()=>Object.fromEntries(store.standings(id).map(x=>[x.team_name,Number(x.points)]));
  assert.deepEqual(pts(),{"<script>Beta</script>":15,"Alfa":16},"Alfa 10 + 3×2; Beta 15");
  // Queda 2 sem começar: lança direto. Ajuste negativo (punição) e pontos manuais.
  r=await lanca({round:"2",["pos_"+a.id]:"1",["ajuste_"+a.id]:"-5",["pos_"+b.id]:"2",["pontos_"+b.id]:"40"});
  assert.match(msg(r).ok,/Queda 2 lançada/);
  assert.deepEqual(pts(),{"<script>Beta</script>":55,"Alfa":26},"Alfa 15-5; Beta 40 na mão");
  const m=store.row("SELECT manual_score,note,bonus FROM matches WHERE tournament_id=? AND round_no=2 AND registration_id=?",id,b.id);
  assert.equal(m.manual_score,40);assert.match(m.note,/organizador/);
  // Corrigir a Queda 1 (não é a última): no formato por pontos, pode.
  r=await lanca({round:"1",["pos_"+a.id]:"1",["kills_"+a.id]:"3",["pos_"+b.id]:"2"});
  assert.match(msg(r).ok,/Queda 1 corrigida/);
  assert.deepEqual(store.officialState(id).rounds.map(x=>x.round_no),[1,2],"as duas continuam publicadas");
  assert.deepEqual(pts(),{"<script>Beta</script>":50,"Alfa":31});
  // Valores salvos voltam preenchidos na tela da queda.
  html=await (await get("/hidra/controle?aba=pontuacao&q=2",s)).text();
  assert.match(html,new RegExp('name="pontos_'+b.id+'"[^>]*value="40"'));
  assert.match(html,new RegExp('name="ajuste_'+a.id+'"[^>]*value="-5"'));
  assert.match(html,/Salvar correção da Queda 2/);
  // Regras depois de quedas lançadas: recalcula tudo (pontos manuais continuam valendo).
  r=await acao(s,{acao:"camp-regras",id:String(id),aba:"config",p_1:"20",p_2:"10",abate:"1"});
  assert.match(msg(r).ok,/2 quedas lançadas foram recalculadas/);
  assert.deepEqual(pts(),{"<script>Beta</script>":50,"Alfa":38},"Alfa (20+3)+(20-5); Beta 10+40");
  assert.deepEqual(store.officialState(id).rounds.map(x=>x.round_no),[1,2]);
  // Todas as telas abrem e escapam o nome (abas antigas caem nas novas).
  for(const aba of ["resumo","pontuacao&q=geral","pontuacao&q=1","cronograma","times","config","resultados","dados"]){
    const p=await get("/hidra/controle?aba="+aba,s);assert.equal(p.status,200,aba);
    assert.doesNotMatch(await p.text(),/<script>Beta/,aba+" escapa o nome");
  }
  html=await (await get("/hidra/controle?aba=pontuacao&q=geral",s)).text();
  assert.match(html,/<th class="pc-c">Q2<\/th>/);
  // Dados: nome e prêmio.
  r=await acao(s,{acao:"camp-dados",id:String(id),aba:"config",titulo:"Copa Completa 2",premio1:"R$ 200",premio2:"",premio3:"",premiomvp:"Skin"});
  assert.equal(msg(r).ok,"Dados do campeonato salvos.");assert.equal(msg(r).aba,"config");
  assert.equal(store.tournament(id).title,"Copa Completa 2");assert.equal(store.tournament(id).prize_second,"A definir");
  // Cronograma: a Queda 3 (ainda agendada) muda de nome.
  r=await acao(s,{acao:"camp-cronograma",id:String(id),aba:"cronograma",label_3:"Final",map_3:"Kalahari",when_3:futuro(3)});
  assert.equal(msg(r).ok,"Cronograma salvo.");
  // Encerrar precisa da confirmação.
  r=await acao(s,{acao:"camp-encerrar",id:String(id),aba:"resumo"});
  assert.match(msg(r).erro,/confirmação/);
  r=await acao(s,{acao:"camp-encerrar",id:String(id),aba:"resumo",ack:"yes"});
  assert.match(msg(r).ok,/pódio foi publicado/);
  assert.ok(store.officialState(id).published);
  assert.equal(PC.temAtivo(s.id),false,"encerrado: libera criar outro");
  r=await acao(s,{acao:"camp-regras",id:String(id),aba:"config",p_1:"1",abate:"1"});
  assert.match(msg(r).erro,/finalizado: agora só os pagamentos/);
  // Finalizado (dono, 18 Dez 2026): nada do campeonato muda mais; só Pagamentos.
  r=await lanca({round:"2",["pos_"+a.id]:"2",["pos_"+b.id]:"1"});
  assert.match(msg(r).erro,/finalizado/);
  assert.ok(store.officialState(id).published);
  for(const a2 of ["dados","cronograma","cancelar-queda","reabrir","banner","modo","apagar","iniciar"]){
    r=await acao(s,{acao:"camp-"+a2,id:String(id),aba:"resumo",ack:"yes",confirma:"APAGAR"});
    assert.match(msg(r).erro,/finalizado/,a2+" travado depois de finalizar");
  }
  const tela=await (await get("/hidra/controle?aba=pontuacao",s)).text();
  assert.match(tela,/<h1 class="hc-h1">Pagamentos<\/h1>/,"qualquer aba do campeonato abre Pagamentos");
  assert.match(tela,/hc-nav is-locked/);
});

test("eliminatória: só a última queda lançada pode ser corrigida e a pontuação trava",async()=>{
  const s=signIn("2222222222222228810","Ugo Elimina");
  const id=await criar(s,{title:"Copa Elimina",formato:"eliminacao"});
  C.publicar(s.id,id);
  const ts=["E1","E2","E3","E4"].map(nm=>time(id,nm));
  const pos=Object.fromEntries(ts.map((x,i)=>["pos_"+x.id,String(i+1)]));
  let r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",...pos});
  assert.match(msg(r).ok,/Queda 1 lançada/);
  const vivos=require("../src/formatos").aliveTeams(store.tournament(id),2);
  const pos2=Object.fromEntries(vivos.map((x,i)=>["pos_"+x.id,String(i+1)]));
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"2",...pos2});
  assert.match(msg(r).ok,/Queda 2 lançada/);
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",...pos});
  assert.match(msg(r).erro,/só dá para corrigir a última/);
  r=await acao(s,{acao:"camp-regras",id:String(id),aba:"config",p_1:"30",abate:"1"});
  assert.match(msg(r).erro,/trava depois da primeira queda/);
  const html=await (await get("/hidra/controle?aba=pontuacao&q=1",s)).text();
  assert.match(html,/só dá para corrigir a última/,"a tela explica por que está travada");
});

test("times: recusar só antes de começar e só time do próprio campeonato",async()=>{
  const s=signIn("2222222222222228806","Mia Times");
  const id=await criar(s,{title:"Copa Times"});
  C.publicar(s.id,id);
  const a=time(id,"Gama");
  const outro=await criar(signIn("2222222222222228807","Nei"),{title:"Copa Outra"});
  C.publicar("2222222222222228807",outro);
  const x=time(outro,"Delta");
  let r=await acao(s,{acao:"camp-recusar-time",id:String(id),aba:"times",inscricao:String(x.id)});
  assert.match(msg(r).erro,/não encontrado neste campeonato/);
  r=await acao(s,{acao:"camp-recusar-time",id:String(id),aba:"times",inscricao:String(a.id)});
  assert.equal(msg(r).ok,"Time recusado.");
  assert.notEqual(store.registration(a.id).status,"confirmed");
});

test("mata-mata: marcar vencedores na chave; a final decidida encerra e libera criar outro",async()=>{
  const s=signIn("2222222222222228808","Rui Chave");
  const id=await criar(s,{title:"Copa Chave",game:"valorant",formato:"chave",modo:"solo",capacity:"16",dia:futuro(5),dia_quedas:"1"});
  assert.equal(store.tournament(id).format,"mata-mata");
  C.publicar(s.id,id);
  const ts=["A1","B2","C3","D4"].map(nm=>time(id,nm));
  let r=await acao(s,{acao:"camp-vencedor",id:String(id),aba:"chave",rodada:"1",jogo:"0",vencedor:String(ts[0].id)});
  assert.match(msg(r).erro,/Inicie o campeonato/);
  await acao(s,{acao:"camp-iniciar",id:String(id),aba:"resumo"});
  const B=require("../src/brackets");
  const jogos=B.build(id).rounds[0].matches;
  for(const m of jogos){r=await acao(s,{acao:"camp-vencedor",id:String(id),aba:"chave",rodada:"1",jogo:String(m.slot),vencedor:String(m.a.reg)});assert.equal(msg(r).ok,"Vencedor salvo.");}
  r=await acao(s,{acao:"camp-vencedor",id:String(id),aba:"chave",rodada:"1",jogo:"0",vencedor:"999999"});
  assert.match(msg(r).erro,/um dos dois times/);
  assert.equal(PC.temAtivo(s.id),true);
  const final=B.build(id).rounds[1].matches[0];
  r=await acao(s,{acao:"camp-vencedor",id:String(id),aba:"chave",rodada:"2",jogo:"0",vencedor:String(final.b.reg)});
  assert.match(msg(r).erro,/Conferi o vencedor/,"a final só decide com a confirmação");
  assert.equal(PC.temAtivo(s.id),true);
  assert.match(await (await get("/hidra/controle?aba=chave",s)).text(),/Decidir a final/);
  r=await acao(s,{acao:"camp-vencedor",id:String(id),aba:"chave",rodada:"2",jogo:"0",vencedor:String(final.b.reg),ack:"yes"});
  assert.match(msg(r).ok,/é o campeão/);
  assert.equal(PC.temAtivo(s.id),false,"final decidida: campeonato encerrado");
  const html=await (await get("/hidra/controle?aba=chave",s)).text();
  assert.match(html,/<h1 class="hc-h1">Pagamentos<\/h1>/,"final decidida: só Pagamentos");
  // Abas de quedas não existem no mata-mata.
  assert.doesNotMatch(html,/aba=pontuacao/);
});

test("anti-cheat: com o plano, um campeonato criado sem ele liga o anti-cheat pelo painel",async()=>{
  const s=signIn("2222222222222228809","Zoe Plano");
  const o=licensing.createOrder(s.id,"hidra-controle-7-dias");licensing.confirmOrderPayment(o.id,"teste-pc-"+o.id);
  const id=await criar(s,{title:"Copa Protegida"});
  let html=await (await get("/hidra/controle?aba=ao-vivo",s)).text();
  assert.match(html,/Ligar anti-cheat neste campeonato/);
  const r=await acao(s,{acao:"camp-anticheat",id:String(id),aba:"resumo"});
  assert.match(msg(r).ok,/Anti-cheat ligado/);
  const row=store.row("SELECT anticheat,sala_id FROM campeonato_jogador WHERE tournament_id=?",id);
  assert.equal(row.anticheat,1);assert.ok(row.sala_id);
  html=await (await get("/hidra/controle?aba=ao-vivo",s)).text();
  assert.match(html,/Gerar código/);
  // Rodada de testes (19 Dez 2026): criar/encerrar sala por fora não trava o anti-cheat do campeonato.
  let x=await post("/hidra/controle/acao",{acao:"encerrar",aba:"ao-vivo"},s);
  assert.match(msg(x).erro,/é do seu campeonato/);
  x=await post("/hidra/controle/acao",{acao:"criar",aba:"ao-vivo",nome:"Outra sala"},s);
  assert.match(msg(x).erro,/é do seu campeonato/);
  require("../src/hidra-painel").criarSala(s.id,"Sala avulsa antiga");
  assert.ok(PC.salaDe(s.id,PC.atual(s.id)),"a sala do campeonato continua aberta");
  // Se a sala fechou mesmo assim, ligar de novo cria outra.
  store.run("UPDATE hidra_controle_salas SET encerrada_em=1 WHERE id=?",row.sala_id);
  x=await acao(s,{acao:"camp-anticheat",id:String(id),aba:"resumo"});
  assert.match(msg(x).ok,/Anti-cheat ligado/);
  assert.notEqual(store.row("SELECT sala_id FROM campeonato_jogador WHERE tournament_id=?",id).sala_id,row.sala_id);
});

test("revisão: aviso falso por link não aparece; o prazo de 48 h conta do primeiro pódio; abates por jogador ficam",async()=>{
  const s=signIn("2222222222222228811","Ana Revisa");
  const id=await criar(s,{title:"Copa Revisada"});
  C.publicar(s.id,id);
  const a=time(id,"Rx1"),b=time(id,"Rx2");
  // Link montado por outra pessoa: sem a assinatura, nem o painel de erro nem a faixa verde aparecem.
  let html=await (await get("/hidra/controle?aba=resumo&erro=Sua%20conta%20foi%20suspensa&ok=Pague%20aqui",s)).text();
  assert.doesNotMatch(html,/Sua conta foi suspensa/);assert.doesNotMatch(html,/Pague aqui/);
  // A mensagem verdadeira (depois de uma ação) aparece.
  let r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",["pos_"+a.id]:"1",["pos_"+b.id]:"1"});
  html=await (await get(r.headers.get("location"),s)).text();
  assert.match(html,/data-pc-erro/);assert.match(html,/ficaram em 1º/);
  // Abates por jogador (como a API manda) continuam depois de corrigir só a colocação.
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",["pos_"+a.id]:"1",["kills_"+a.id]:"2",["pos_"+b.id]:"2"});
  assert.match(msg(r).ok,/Queda 1 lançada/);
  const pl=store.playersForRegistration(a.id)[0];
  const mid=store.row("SELECT id FROM matches WHERE tournament_id=? AND round_no=1 AND registration_id=?",id,a.id).id;
  store.run("INSERT INTO player_match_stats(match_id,player_id,kills,deaths) VALUES(?,?,2,0)",mid,pl.id);
  store.run("UPDATE matches SET stats_source='players' WHERE id=?",mid);
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",["pos_"+a.id]:"2",["kills_"+a.id]:"2",["pos_"+b.id]:"1"});
  assert.match(msg(r).ok,/Queda 1 corrigida/);
  assert.equal(store.playerRoundStats(id,a.id,1)[0].kills,2,"o abate do jogador continua");
  // Finalizou: vai para Pagamentos e nenhuma queda muda mais.
  r=await acao(s,{acao:"camp-encerrar",id:String(id),aba:"resumo",ack:"yes"});
  assert.match(msg(r).ok,/pódio foi publicado/);
  assert.equal(msg(r).aba,"pagamentos");
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",["pos_"+a.id]:"1",["kills_"+a.id]:"2",["pos_"+b.id]:"2"});
  assert.match(msg(r).erro,/finalizado/);
});

test("revisão: campeonato novo não herda a sala de anti-cheat do antigo; cronograma da Queda 1 move o início",async()=>{
  const s=signIn("2222222222222228812","Bia Duas Copas");
  const o=licensing.createOrder(s.id,"hidra-controle-7-dias");licensing.confirmOrderPayment(o.id,"teste-pc-"+o.id);
  const id1=await criar(s,{title:"Copa Um",anticheat:"com"});
  const sala1=store.row("SELECT sala_id FROM campeonato_jogador WHERE tournament_id=?",id1).sala_id;
  assert.ok(sala1);
  store.run("UPDATE tournaments SET status='cancelled' WHERE id=?",id1);
  const id2=await criar(s,{title:"Copa Dois"});
  let html=await (await get("/hidra/controle?aba=ao-vivo",s)).text();
  assert.match(html,/Ligar anti-cheat neste campeonato/,"a sala da Copa Um não aparece na Copa Dois");
  let r=await acao(s,{acao:"camp-anticheat",id:String(id2),aba:"ao-vivo"});
  assert.match(msg(r).ok,/Anti-cheat ligado/);
  assert.notEqual(store.row("SELECT sala_id FROM campeonato_jogador WHERE tournament_id=?",id2).sala_id,sala1);
  C.publicar(s.id,id2);
  // Queda 1 depois da Queda 2: recusado (as quedas ficam em ordem; rodada 19 Dez 2026).
  r=await acao(s,{acao:"camp-cronograma",id:String(id2),aba:"cronograma",when_1:futuro(30)});
  assert.match(msg(r).erro,/em ordem/);
  const novo=futuro(2);
  r=await acao(s,{acao:"camp-cronograma",id:String(id2),aba:"cronograma",when_1:novo});
  assert.equal(msg(r).ok,"Cronograma salvo.");
  assert.equal(new Date(Date.parse(store.tournament(id2).starts_at)-3*3600000).toISOString().slice(0,16),novo,"o início acompanha a Queda 1");
  r=await acao(s,{acao:"camp-cronograma",id:String(id2),aba:"cronograma",when_1:"2020-01-01T10:00"});
  assert.match(msg(r).erro,/ainda não passaram|precisa ficar no futuro/);
});

test("pagamentos: caixa = inscrições + Pix do bolso; liberar cada prêmio no saldo; resultado trava; sobra para o organizador",async()=>{
  const referrals=require("../src/referrals"),CP=require("../src/camp-pagamentos");
  const s=signIn("2222222222222228821","Lia Paga");
  const id=await criar(s,{title:"Copa do Dinheiro",first:"R$ 100",second:"R$ 50",third:"",mvp:"Skin"});
  C.publicar(s.id,id);
  const a=time(id,"Ouro"),b=time(id,"Prata"),c=time(id,"Bronze");
  // Inscrições pagas pela carteira (3 x R$ 20).
  [a,b,c].forEach((x,i)=>store.run("INSERT INTO squad_payments(room_id,tournament_id,discord_id,amount_cents) VALUES(?,?,?,2000)",900+i,id,"58999999999999999"+i));
  let r=await acao(s,{acao:"camp-dados",id:String(id),aba:"config",titulo:"Copa do Dinheiro",premio1:"R$ 100",premio2:"R$ 50",premio3:"",premio4:"R$ 10",premiomvp:"Skin"});
  assert.equal(msg(r).ok,"Dados do campeonato salvos.");
  let html=await (await get("/hidra/controle?aba=pagamentos",s)).text();
  assert.match(html,/Caixa do prêmio/);assert.match(html,/R\$\s60,00/);assert.match(html,/Falta/);
  assert.match(html,/Como deseja pagar os vencedores\?/,"antes da tela, a barra de vidro pergunta a forma");
  assert.match(html,/pp-sheet is-open/);
  r=await acao(s,{acao:"camp-liberar",id:String(id),aba:"pagamentos",place:"1",ack:"yes"});
  assert.match(msg(r).erro,/pódio sair/);
  r=await acao(s,{acao:"camp-forma",id:String(id),aba:"pagamentos",forma:"nada"});
  assert.match(msg(r).erro,/Escolha uma das formas/);
  r=await acao(s,{acao:"camp-forma",id:String(id),aba:"pagamentos",forma:"inscricoes"});
  assert.equal(msg(r).ok,"Forma de pagar: Valor das inscrições.");
  r=await post("/loja/premio/"+id,{valor:"50"},s);
  assert.match(await r.text(),/usa só as inscrições/,"só inscrições: sem Pix");
  r=await acao(s,{acao:"camp-forma",id:String(id),aba:"pagamentos",forma:"inscricoes_pix"});
  assert.equal(msg(r).ok,"Forma de pagar: Inscrições + Pix.");
  html=await (await get("/hidra/controle?aba=pagamentos",s)).text();
  assert.doesNotMatch(html,/pp-sheet is-open/,"forma escolhida: a tela abre direto");
  assert.match(html,/Pagando com <b>Inscrições \+ Pix/);
  assert.match(html,/\/loja\/premio\/\d+/,"Pix do bolso abre a página da loja");
  assert.match(html,/Item: entregar por fora/,"MVP só item: por fora");
  // Pix do bolso (R$ 100) aprovado: sai do saldo do organizador e entra no caixa.
  const antes=referrals.balance(s.id).available;
  const dep=Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,payment_id,approved_at,camp_id) VALUES(?,10000,'approved','t-1',CURRENT_TIMESTAMP,?)",s.id,id).lastInsertRowid);
  CP.fundoDoDeposito({id:dep,discord_id:s.id,camp_id:id,amount_cents:10000});
  CP.fundoDoDeposito({id:dep,discord_id:s.id,camp_id:id,amount_cents:10000});
  assert.equal(referrals.balance(s.id).available,antes,"o Pix entra e sai do saldo do organizador: vai inteiro para o caixa, uma vez só");
  assert.equal(CP.caixa(store.tournament(id)).saldo,16000);
  // A página do Pix (navegador) abre só para o dono.
  html=await (await get("/loja/premio/"+id,s)).text();
  assert.match(html,/Pagar com Pix/);assert.match(html,/Copa do Dinheiro/);
  assert.equal((await get("/loja/premio/"+id,signIn("2222222222222228822","Outro"))).status,404);
  r=await post("/loja/premio/"+id,{valor:"0,50"},s);
  assert.match(await r.text(),/Pix mínimo/);
  // Joga e encerra: Ouro 1º, Prata 2º, Bronze 3º.
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",["pos_"+a.id]:"1",["kills_"+a.id]:"3",["pos_"+b.id]:"2",["pos_"+c.id]:"3"});
  assert.match(msg(r).ok,/Queda 1 lançada/);
  r=await acao(s,{acao:"camp-encerrar",id:String(id),aba:"resumo",ack:"yes"});
  assert.match(msg(r).ok,/pódio/);
  r=await acao(s,{acao:"camp-liberar",id:String(id),aba:"pagamentos",place:"1"});
  assert.match(msg(r).erro,/confirmação/);
  const capA=store.row("SELECT captain_discord_id d FROM registrations WHERE id=?",a.id).d;
  r=await acao(s,{acao:"camp-liberar",id:String(id),aba:"pagamentos",place:"1",ack:"yes"});
  assert.match(msg(r).ok,/1º lugar pago: R\$\s100,00 para Ouro/);
  const bal=referrals.balance(capA);
  assert.equal(bal.available,10000,"o prêmio caiu no saldo do time");
  assert.equal(bal.withdrawable,0,"fica na carência para sacar, como doação");
  r=await acao(s,{acao:"camp-liberar",id:String(id),aba:"pagamentos",place:"1",ack:"yes"});
  assert.match(msg(r).erro,/já foi pago/);
  r=await acao(s,{acao:"camp-liberar",id:String(id),aba:"pagamentos",place:"mvp",ack:"yes"});
  assert.match(msg(r).erro,/por fora/);
  // Prêmio pago trava o resultado e o valor dele.
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",["pos_"+a.id]:"2",["pos_"+b.id]:"1",["pos_"+c.id]:"3"});
  assert.match(msg(r).erro,/finalizado/);
  r=await acao(s,{acao:"camp-cancelar-queda",id:String(id),aba:"resumo",round:"1",ack:"yes"});
  assert.match(msg(r).erro,/finalizado/);
  r=await acao(s,{acao:"camp-dados",id:String(id),aba:"config",titulo:"Copa do Dinheiro",premio1:"R$ 500",premio2:"R$ 50",premio4:"R$ 10",premiomvp:"Skin"});
  assert.match(msg(r).erro,/finalizado/,"depois do pódio os prêmios não mudam");
  assert.match(store.tournament(id).prize_first,/^R\$\s100,00$/);
  r=await acao(s,{acao:"camp-sobra",id:String(id),aba:"pagamentos",ack:"yes"});
  assert.match(msg(r).erro,/todos os prêmios/,"a sobra só depois de pagar todos");
  r=await acao(s,{acao:"camp-forma",id:String(id),aba:"pagamentos",forma:"pix"});
  assert.match(msg(r).erro,/não muda mais/,"depois do 1º pagamento a forma trava");
  r=await acao(s,{acao:"camp-liberar",id:String(id),aba:"pagamentos",place:"2",ack:"yes"});
  assert.match(msg(r).ok,/2º lugar pago/);
  r=await acao(s,{acao:"camp-liberar",id:String(id),aba:"pagamentos",place:"4",ack:"yes"});
  assert.match(msg(r).erro,/Nenhum time nesta colocação/);
  // Caixa: 60 + 100 - 150 = 10 de sobra.
  const antesSobra=referrals.balance(s.id).available;
  r=await acao(s,{acao:"camp-sobra",id:String(id),aba:"pagamentos",ack:"yes"});
  assert.match(msg(r).ok,/R\$\s10,00 da sobra/);
  assert.equal(referrals.balance(s.id).available,antesSobra+1000);
  assert.throws(()=>CP.fundoDoDeposito({id:dep+999,discord_id:s.id,camp_id:id,amount_cents:500}),/fechados/);
  r=await acao(s,{acao:"camp-apagar",id:String(id),aba:"resumo",confirma:"APAGAR"});
  assert.match(msg(r).erro,/finalizado/);
  html=await (await get("/hidra/controle?aba=pagamentos",s)).text();
  assert.match(html,/Você recebeu/);
});

test("início: reabrir inscrições com data nova, cancelar queda para refazer, apagar com R$ 1 de volta; configurar banner e modo",async()=>{
  const referrals=require("../src/referrals");
  const s=signIn("2222222222222228831","Rui Gerencia");
  const id=await criar(s,{title:"Copa Gerenciada"});
  // Modo de jogo: livre antes do primeiro time.
  let r=await acao(s,{acao:"camp-modo",id:String(id),aba:"config",modo:"duo"});
  assert.equal(msg(r).ok,"Modo de jogo: Duo.");
  assert.equal(Number(store.tournament(id).players_per_team),2);
  r=await acao(s,{acao:"camp-banner",id:String(id),aba:"config",banner_modo:"meu",banner:"http://x.com/a.png"});
  assert.match(msg(r).erro,/HTTPS/);
  r=await acao(s,{acao:"camp-banner",id:String(id),aba:"config",banner_modo:"meu",banner:"https://cdn.exemplo.com/banner.webp"});
  assert.equal(msg(r).ok,"Banner trocado.");assert.equal(store.tournament(id).banner_url,"https://cdn.exemplo.com/banner.webp");
  r=await acao(s,{acao:"camp-banner",id:String(id),aba:"config",banner_modo:"oficial"});
  assert.equal(store.tournament(id).banner_url,null);
  C.publicar(s.id,id);
  const a=time(id,"Alfa R"),b=time(id,"Beta R");
  r=await acao(s,{acao:"camp-modo",id:String(id),aba:"config",modo:"squad4"});
  assert.match(msg(r).erro,/Já tem time inscrito/);
  let html=await (await get("/hidra/controle?aba=resumo",s)).text();
  assert.match(html,/Gerenciar/);assert.match(html,/Iniciar campeonato/);assert.match(html,/Mudar a data de início/);assert.match(html,/Apagar campeonato/);
  // Inicia e reabre para uma data nova: o cronograma anda junto.
  r=await acao(s,{acao:"camp-iniciar",id:String(id),aba:"resumo"});
  assert.match(msg(r).ok,/iniciado/);
  const q2antes=store.row("SELECT scheduled_at v FROM round_settings WHERE tournament_id=? AND round_no=3",id).v;
  const novo=futuro(10);
  r=await acao(s,{acao:"camp-reabrir",id:String(id),aba:"resumo",inicio:"2020-01-01T10:00"});
  assert.match(msg(r).erro,/futuro/);
  r=await acao(s,{acao:"camp-reabrir",id:String(id),aba:"resumo",inicio:novo});
  assert.match(msg(r).ok,/Inscrições reabertas/);
  const t=store.tournament(id);
  assert.equal(t.status,"open");
  assert.equal(new Date(Date.parse(t.starts_at)-3*3600000).toISOString().slice(0,16),novo);
  assert.notEqual(store.row("SELECT scheduled_at v FROM round_settings WHERE tournament_id=? AND round_no=3",id).v,q2antes,"as quedas andaram junto");
  // Lança a Queda 1 (começa sozinho) e cancela para refazer.
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",["pos_"+a.id]:"1",["pos_"+b.id]:"2"});
  assert.match(msg(r).ok,/Queda 1 lançada/);
  r=await acao(s,{acao:"camp-reabrir",id:String(id),aba:"resumo",inicio:futuro(11)});
  assert.match(msg(r).erro,/Cancele as quedas/);
  r=await acao(s,{acao:"camp-cancelar-queda",id:String(id),aba:"resumo",round:"1"});
  assert.match(msg(r).erro,/confirmação/);
  r=await acao(s,{acao:"camp-cancelar-queda",id:String(id),aba:"resumo",round:"2",ack:"yes"});
  assert.match(msg(r).erro,/ainda não foi jogada/);
  r=await acao(s,{acao:"camp-cancelar-queda",id:String(id),aba:"resumo",round:"1",ack:"yes"});
  assert.match(msg(r).ok,/Queda 1 cancelada/);
  assert.equal(store.officialState(id).rounds.length,0);
  assert.equal(store.row("SELECT COUNT(*) n FROM matches WHERE tournament_id=?",id).n,0);
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",["pos_"+a.id]:"2",["pos_"+b.id]:"1"});
  assert.match(msg(r).ok,/Queda 1 lançada/,"refeita");
  // Apagar: confirmação escrita; inscrições voltam e a taxa de R$ 1,00 volta para o organizador.
  store.run("INSERT INTO squad_payments(room_id,tournament_id,discord_id,amount_cents) VALUES(990,?,'5899999999999999990',1500)",id);
  r=await acao(s,{acao:"camp-apagar",id:String(id),aba:"resumo",confirma:"sim"});
  assert.match(msg(r).erro,/escreva APAGAR/);
  const antes=referrals.balance(s.id).available;
  r=await acao(s,{acao:"camp-apagar",id:String(id),aba:"resumo",confirma:"apagar"});
  assert.match(msg(r).ok,/Campeonato apagado\. R\$\s1,00 da taxa/);
  assert.equal(store.tournament(id).status,"cancelled");
  assert.equal(referrals.balance(s.id).available,antes+100,"a taxa voltou");
  assert.equal(store.row("SELECT status FROM squad_payments WHERE room_id=990").status,"refunded","a inscrição voltou para o jogador");
  assert.equal(PC.temAtivo(s.id),false,"CRIAR libera de novo");
  r=await acao(s,{acao:"camp-apagar",id:String(id),aba:"resumo",confirma:"APAGAR"});
  assert.equal(msg(r).ok,"","apagar de novo não faz nada");
  assert.equal(referrals.balance(s.id).available,antes+100,"a taxa volta uma vez só");
  // Apagado no painel some do site (dono, 19 Dez 2026).
  assert.equal((await get("/torneio/"+id)).status,404,"a página do campeonato some");
  assert.equal((await get("/criar/meu/"+id,s)).status,404,"a prévia do organizador some");
  const criarHtml=await (await get("/criar",s)).text();
  assert.doesNotMatch(criarHtml,new RegExp("/criar/meu/"+id+"\""),"sai da lista Seus campeonatos");
});

test("pagamentos: Pix do bolso estornado sai do caixa; apagar devolve o Pix do bolso ao organizador",async()=>{
  const referrals=require("../src/referrals"),CP=require("../src/camp-pagamentos"),wallet=require("../src/wallet");
  const s=signIn("2222222222222228841","Teo Estorno");
  const id=await criar(s,{title:"Copa Estorno"});
  C.publicar(s.id,id);
  const mk=(v,pid)=>Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,payment_id,approved_at,camp_id) VALUES(?,?,'approved',?,CURRENT_TIMESTAMP,?)",s.id,v,pid,id).lastInsertRowid);
  const d1=mk(5000,"901"),d2=mk(3000,"902");
  CP.fundoDoDeposito({id:d1,discord_id:s.id,camp_id:id,amount_cents:5000});
  CP.fundoDoDeposito({id:d2,discord_id:s.id,camp_id:id,amount_cents:3000});
  assert.equal(CP.caixa(store.tournament(id)).fundos,8000);
  const saldo0=referrals.balance(s.id).available;
  // Estorno do 1º Pix pelo Mercado Pago (webhook): o depósito some e o valor sai do caixa junto.
  const {config}=require("../src/config");
  const out=wallet.applyVerifiedDeposit({id:901,external_reference:"wc-dep-"+d1,status:"refunded",transaction_amount:50,currency_id:"BRL",live_mode:config.mpCredentialMode==="production"});
  assert.equal(out.kind,"deposit-reversed");
  assert.equal(CP.caixa(store.tournament(id)).fundos,3000,"o Pix estornado saiu do caixa");
  assert.equal(referrals.balance(s.id).available,saldo0,"sem dívida: nada tinha sido pago");
  const r=await acao(s,{acao:"camp-apagar",id:String(id),aba:"resumo",confirma:"APAGAR"});
  assert.match(msg(r).ok,/Pix que você pôs no prêmio também voltou/);
  assert.equal(referrals.balance(s.id).available,saldo0+3000+100,"o Pix do bolso e a taxa voltaram para o saldo");
});


test("prêmio: dinheiro e item em campos separados; nada de adivinhar valor no meio do texto",async()=>{
  const CP=require("../src/camp-pagamentos");
  const f=o=>new URLSearchParams(o);
  assert.deepEqual(CP.lerPremio(f({first:"100"}),"first","1º"),{cents:10000,item:"",text:"R$\u00a0100,00"},"só o número no campo do item vira dinheiro");
  assert.equal(CP.lerPremio(f({first:"R$ 1.500,00"}),"first","1º").cents,150000);
  assert.equal(CP.lerPremio(f({first:"1000 diamantes"}),"first","1º").cents,null,"1000 diamantes é item, não R$ 1.000");
  assert.equal(CP.lerPremio(f({first:"2x skin"}),"first","1º").cents,null);
  const dois=CP.lerPremio(f({first:"Skin Dragão",first_rs:"100"}),"first","1º");
  assert.equal(dois.cents,10000);assert.equal(dois.item,"Skin Dragão");assert.match(dois.text,/R\$\s100,00 \+ Skin Dragão/);
  assert.throws(()=>CP.lerPremio(f({first_rs:"cem"}),"first","1º lugar"),/1º lugar inválido/);
  // Criar com os dois campos, e a página pública mostra "R$ 100,00 + Skin".
  const s=signIn("2222222222222228851","Gil Premio");
  const id=await criar(s,{title:"Copa Item",first:"Skin Dragão",first_rs:"100",second:"1000 diamantes",second_rs:"",third:"",mvp:""});
  const t=store.tournament(id);
  assert.match(t.prize_first,/R\$\s100,00 \+ Skin Dragão/);
  assert.equal(t.prize_second,"1000 diamantes");
  const c=CP.caixa(t);
  assert.equal(c.premios[0].cents,10000);assert.equal(c.premios[0].extra,"Skin Dragão");
  assert.equal(c.premios[1].cents,null,"2º: só item");assert.equal(c.premios[1].status,"fora");
  assert.equal(c.totalPremios,10000);
  // 1º lugar sem nada: recusado.
  pagarTaxa(s.id);
  const r=await post("/criar",campos({first:"",first_rs:""}),s);
  assert.match(await r.text(),/premiação do 1º lugar/);
  // Configurar mantém os dois campos.
  const r2=await acao(s,{acao:"camp-dados",id:String(id),aba:"config",titulo:"Copa Item",premio1:"Skin Dragão",premio1_rs:"150",premio2:"1000 diamantes",premio4_rs:"10"});
  assert.equal(msg(r2).ok,"Dados do campeonato salvos.");
  assert.equal(CP.caixa(store.tournament(id)).premios[0].cents,15000);
  assert.equal(CP.caixa(store.tournament(id)).premios[3].cents,1000);
});

test("pagamentos: forma Saldo da carteira + Pix usa o saldo do organizador; Pix sem inscrições conta só o bolso",async()=>{
  const referrals=require("../src/referrals"),CP=require("../src/camp-pagamentos");
  const s=signIn("2222222222222228861","Duda Saldo");
  const id=await criar(s,{title:"Copa Saldo",first:"R$ 100",second:"",third:"",mvp:""});
  C.publicar(s.id,id);
  store.run("INSERT INTO squad_payments(room_id,tournament_id,discord_id,amount_cents) VALUES(970,?,'5899999999999999970',4000)",id);
  let r=await acao(s,{acao:"camp-forma",id:String(id),aba:"pagamentos",forma:"pix"});
  let c=CP.caixa(store.tournament(id));
  assert.equal(c.paraPremios,0,"forma Pix: inscrição não paga prêmio");assert.equal(c.falta,10000);
  r=await acao(s,{acao:"camp-saldo",id:String(id),aba:"pagamentos",valor:"10"});
  assert.match(msg(r).erro,/Saldo da carteira \+ Pix/);
  r=await acao(s,{acao:"camp-forma",id:String(id),aba:"pagamentos",forma:"carteira"});
  assert.equal(msg(r).ok,"Forma de pagar: Saldo da carteira + Pix.");
  // Dá saldo para o organizador (depósito aprovado comum).
  store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,payment_id,approved_at) VALUES(?,6000,'approved','t-saldo',CURRENT_TIMESTAMP)",s.id);
  const antes=referrals.balance(s.id).available;
  r=await acao(s,{acao:"camp-saldo",id:String(id),aba:"pagamentos",valor:"60"});
  assert.match(msg(r).erro,/cadastre seu CPF/);
  const tela=async()=>(await get("/hidra/controle?aba=pagamentos",s)).text();
  assert.match(await tela(),/cadastre seu CPF e sua senha de saque/);assert.doesNotMatch(await tela(),/id="pp-senha"/);
  require("../src/senha-saque").cadastrar(s.id,{cpf:"529.982.247-25",senha:"739154",repetir:"739154"});
  assert.match(await tela(),/seu saldo libera em/);
  store.run("UPDATE account_senha_saque SET criada_em=0 WHERE discord_id=?",s.id);
  assert.match(await tela(),/id="pp-senha"/);
  r=await acao(s,{acao:"camp-saldo",id:String(id),aba:"pagamentos",valor:"1000",senha:"739154"});
  assert.match(msg(r).erro,/Seu saldo é/);
  r=await acao(s,{acao:"camp-saldo",id:String(id),aba:"pagamentos",valor:"60",senha:"739154"});
  assert.match(msg(r).ok,/R\$\s60,00 do seu saldo entrou no caixa/);
  assert.equal(referrals.balance(s.id).available,antes-6000);
  c=CP.caixa(store.tournament(id));
  assert.equal(c.paraPremios,6000);assert.equal(c.falta,4000);
  const html=await (await get("/hidra/controle?aba=pagamentos",s)).text();
  assert.match(html,/Do seu saldo/);assert.match(html,/Ficam para você no fim/);
  // Apagar: o saldo posto no caixa volta.
  r=await acao(s,{acao:"camp-apagar",id:String(id),aba:"resumo",confirma:"APAGAR"});
  assert.match(msg(r).ok,/apagado/);
  assert.equal(referrals.balance(s.id).available,antes+100,"o saldo e a taxa voltaram");
});


test("pontuação: lançar abre a próxima queda; a última tem Finalizar campeonato, que leva a Pagamentos",async()=>{
  const s=signIn("2222222222222228871","Nina Fluxo");
  const id=await criar(s,{title:"Copa Fluxo",rounds:"3"});
  C.publicar(s.id,id);
  const a=time(id,"Um F"),b=time(id,"Dois F");
  let r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",q:"1",["pos_"+a.id]:"1",["pos_"+b.id]:"2"});
  assert.match(msg(r).ok,/Queda 1 lançada/);
  assert.match(r.headers.get("location"),/[?&]q=2(&|$)/,"pulou para a Queda 2");
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",q:"1",["pos_"+a.id]:"2",["pos_"+b.id]:"1"});
  assert.match(r.headers.get("location"),/[?&]q=1(&|$)/,"corrigir fica na mesma queda");
  let html=await (await get("/hidra/controle?aba=pontuacao&q=3",s)).text();
  assert.match(html,/Esta é a última queda/);assert.doesNotMatch(html,/acao" value="camp-encerrar/);
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"2",q:"2",["pos_"+a.id]:"1",["pos_"+b.id]:"2"});
  assert.match(r.headers.get("location"),/[?&]q=3(&|$)/);
  r=await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"3",q:"3",["pos_"+a.id]:"1",["pos_"+b.id]:"2"});
  assert.match(r.headers.get("location"),/[?&]q=3(&|$)/,"na última fica nela");
  html=await (await get("/hidra/controle?aba=pontuacao&q=3",s)).text();
  assert.match(html,/Finalizar campeonato/);assert.match(html,/value="camp-encerrar"/);
  html=await (await get("/hidra/controle?aba=pontuacao&q=2",s)).text();
  assert.doesNotMatch(html,/Todas as quedas lançadas/,"o Finalizar fica só na última queda");
  r=await acao(s,{acao:"camp-encerrar",id:String(id),aba:"pagamentos",ack:"yes"});
  assert.match(msg(r).ok,/finalizado/);assert.equal(msg(r).aba,"pagamentos");
});

test("forma de pagar não escolhida: o painel marca o redirecionamento e Pagamentos traz o aviso sem taxas",async()=>{
  const s=signIn("2222222222222228872","Leo Aviso");
  const id=await criar(s,{title:"Copa Aviso"});
  C.publicar(s.id,id);
  let html=await (await get("/hidra/controle?aba=resumo",s)).text();
  assert.match(html,new RegExp(`data-pc-forma="${id}"`));
  assert.doesNotMatch(html,/data-pc-aviso/);
  html=await (await get("/hidra/controle?aba=pagamentos&escolher=1",s)).text();
  assert.match(html,/data-pc-aviso/);assert.match(html,/Escolha como os vencedores do seu campeonato vão receber o pagamento/);assert.match(html,/Sem taxas/);
  const r=await acao(s,{acao:"camp-forma",id:String(id),aba:"pagamentos",forma:"pix"});
  assert.match(msg(r).ok,/Forma de pagar/);
  html=await (await get("/hidra/controle?aba=resumo",s)).text();
  assert.doesNotMatch(html,/data-pc-forma=/,"escolheu: não redireciona mais");
});

test("prévia do rascunho: PUBLICAR e CANCELAR CAMPEONATO; cancelar só no rascunho",async()=>{
  const s=signIn("2222222222222228873","Rui Previa");
  const id=await criar(s,{title:"Copa Previa"});
  let html=await (await get("/criar/meu/"+id,s)).text();
  assert.match(html,/PUBLICAR CAMPEONATO/);assert.match(html,/CANCELAR CAMPEONATO/);assert.match(html,/Cronograma/);
  let r=await post("/criar/cancelar",{id:String(id),confirma:"APAGAR"},s);
  assert.equal(r.status,200);assert.match(await r.text(),/Campeonato cancelado/);
  assert.equal(store.tournament(id).status,"cancelled");
  const id2=await criar(s,{title:"Copa Previa 2"});
  C.publicar(s.id,id2);
  r=await post("/criar/cancelar",{id:String(id2),confirma:"APAGAR"},s);
  assert.equal(r.status,422);assert.match(await r.text(),/enquanto o campeonato é rascunho/);
  assert.equal(store.tournament(id2).status,"open");
});

test("código do anti-cheat por time: o mesmo para o time todo, só do time, só deste campeonato",async()=>{
  const s=signIn("2222222222222228815","Org Codigo Time");
  const o=licensing.createOrder(s.id,"hidra-controle-7-dias");licensing.confirmOrderPayment(o.id,"teste-ct-"+o.id);
  const id=await criar(s,{title:"Copa Código do Time"});
  let r=await acao(s,{acao:"camp-anticheat",id:String(id),aba:"resumo"});
  assert.match(msg(r).ok,/Anti-cheat ligado/);
  const P=require("../src/hidra-painel"),Q=require("../src/squads");
  const cj=store.row("SELECT sala_id FROM campeonato_jogador WHERE tournament_id=?",id);
  const sala=store.row("SELECT * FROM hidra_controle_salas WHERE id=?",cj.sala_id);
  const sala1=(nome,cap,amigo,st="confirmed")=>{
    const rid=store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code,status) VALUES(?,?,?,?,?)",id,cap,nome,"T"+nome.toUpperCase().slice(0,7),st).lastInsertRowid;
    store.run("INSERT INTO squad_members(room_id,discord_id,slot) VALUES(?,?,1),(?,?,2)",rid,cap,rid,amigo);
    return Number(rid);
  };
  const ids=["5811111111111111101","5811111111111111102","5811111111111111103","5811111111111111104"];
  ids.forEach((x,i)=>signIn(x,"Jogador "+i));
  const ra=sala1("Alfa",ids[0],ids[1]),rb=sala1("Bravo",ids[2],ids[3]);
  const ca=P.codigoDoTime(sala,ra),cb=P.codigoDoTime(sala,rb);
  assert.match(ca,/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(P.codigoDoTime(sala,ra),ca,"sempre o mesmo para o time");
  assert.notEqual(ca,cb,"cada time tem o seu");
  // A sala de espera manda o código para quem é do time; quem é de fora não vê.
  assert.equal(Q.view(ids[1],ra).anticheat.code,ca);
  assert.equal(Q.view(ids[0],ra).anticheat.code,ca);
  // Usar: os dois do time entram, cada um com o próprio código de conectar; outro time não usa o código.
  const u1=await P.resgatarCodigo(ids[0],ca),u2=await P.resgatarCodigo(ids[1],ca.replace("-",""));
  assert.ok(u1.parear&&u2.parear&&u1.parear!==u2.parear);
  await assert.rejects(P.resgatarCodigo(ids[2],ca),/outro time/);
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_controle_membros WHERE sala_id=?",sala.id).n,2);
  // Colado direto no app do anti-cheat, o código do time explica que é do launcher (o app mostra essa mensagem).
  const H=require("../src/hidra-ac");
  const hw={machine:"a".repeat(64),board:"b".repeat(64),disk:"c".repeat(64)};
  assert.throws(()=>H.pair({code:ca,app_version:"9.9.9",hwid:hw}),e=>e.code==="launcher_code"&&/código do time/.test(e.message)&&/launcher, em HIDRA SECURITY/.test(e.message));
  assert.throws(()=>H.pair({code:"ZZZZ-ZZZZ",app_version:"9.9.9",hwid:hw}),e=>e.code==="invalid_code");
  // O dono do campeonato não está no time: não usa. Sala do anti-cheat encerrada: o código para de valer.
  await assert.rejects(P.resgatarCodigo(s.id,ca),/outro time/);
  store.run("UPDATE hidra_controle_salas SET encerrada_em=1 WHERE id=?",sala.id);
  await assert.rejects(P.resgatarCodigo(ids[0],ca),/encerrado/);
});

"use strict";
/* Rodada de testes de 19 Dez 2026: falhas de dinheiro confirmadas e corrigidas. Cada teste reproduz o golpe. */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-rodada-")),"r.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.WALLET_PIX_IDS="*";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const licensing=require("../src/licensing");
const C=require("../src/criar-campeonato");
const PC=require("../src/painel-campeonato");
const CP=require("../src/camp-pagamentos");
const squads=require("../src/squads");

const conta=(id,name)=>{community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});return id;};
const futuro=(dias=3)=>{const d=new Date(Date.now()+dias*86400000);const p=n=>String(n).padStart(2,"0");return d.getUTCFullYear()+"-"+p(d.getUTCMonth()+1)+"-"+p(d.getUTCDate())+"T12:00";};
const form=(extra={})=>{const f=new URLSearchParams();
  for(const [k,v] of Object.entries({title:"Copa Rodada",game:"free-fire",formato:"pontos",modo:"squad4",capacity:"16",rounds:"3",fee:"0",
    first:"R$ 100",second:"R$ 50",third:"",mvp:"",dia:[futuro(3),futuro(4)],dia_quedas:["2","1"],resultado:"manual",anticheat:"sem",...extra}))
    for(const x of [].concat(v))f.append(k,x);return f;};
const pagarTaxa=id=>{const o=licensing.createOrder(id,C.SLUG);licensing.confirmOrderPayment(o.id,"teste-"+o.id);return o;};
function criar(dono,extra={}){pagarTaxa(dono);return C.criar(dono,form(extra)).tournament.id;}
let seq=0;
const sala=(tid,status,captain)=>Number(store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code,status) VALUES(?,?,?,?,?)",tid,captain,"Time "+(++seq),"COD"+seq+"X"+tid,status).lastInsertRowid);
const pagou=(room,tid,who,cents)=>{
  store.run("INSERT OR IGNORE INTO squad_members(room_id,discord_id,slot,pay_cents,paid_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)",room,who,1,cents);
  return Number(store.run("INSERT INTO squad_payments(room_id,tournament_id,discord_id,amount_cents) VALUES(?,?,?,?)",room,tid,who,cents).lastInsertRowid);
};
const vale=id=>store.row("SELECT * FROM squad_payments WHERE id=?",id);

test("inscrições fecham: o que foi pago numa sala que não virou time volta e não entra no caixa (nem na sobra)",()=>{
  const dono=conta("2222222222222226601","Org Fecha");
  const id=criar(dono);C.publicar(dono,id);
  const ok=sala(id,"confirmed","2222222222222226602"),meia=sala(id,"open","2222222222222226603");
  const p1=pagou(ok,id,"2222222222222226602",2000),p2=pagou(meia,id,"2222222222222226603",500);
  assert.equal(CP.caixa(store.tournament(id)).inscricoes,2000,"sala montando não conta no caixa");
  store.updateStatus(id,"closed","teste");
  assert.equal(vale(p1).status,"approved","time inscrito continua pago");
  assert.equal(vale(p2).status,"refunded","a parte da sala que não fechou volta para a carteira");
  assert.equal(store.row("SELECT paid_at FROM squad_members WHERE room_id=?",meia).paid_at,null);
  assert.equal(store.row("SELECT status FROM squad_rooms WHERE id=?",meia).status,"open","a sala continua (o ADM ainda pode confirmar)");
  assert.equal(CP.caixa(store.tournament(id)).inscricoes,2000);
});

test("com inscrição paga, o organizador não baixa o prêmio em dinheiro (só sobe)",()=>{
  const dono=conta("2222222222222226611","Org Premio");
  const id=criar(dono);C.publicar(dono,id);
  pagou(sala(id,"confirmed","2222222222222226612"),id,"2222222222222226612",2000);
  const dados=(p1)=>{const f=new URLSearchParams({titulo:"Copa Rodada",premio1:p1,premio2:"R$ 50",premio3:"",premio4:"",premiomvp:""});return PC.dados(dono,id,f);};
  assert.throws(()=>dados("R$ 1"),/só pode aumentar/);
  assert.throws(()=>dados("Troféu de papelão"),/só pode aumentar/,"trocar o dinheiro por item também é baixar");
  assert.equal(dados("R$ 150"),"Dados do campeonato salvos.");
});

test("valores livres: o capitão não confirma o time pagando R$ 0,01; quem sai desfaz os valores combinados",()=>{
  const dono=conta("2222222222222226621","Org Livre");
  const id=criar(dono,{modo:"duo",capacity:"16"});C.publicar(dono,id);
  store.run("UPDATE tournaments SET fee_cents=1000 WHERE id=?",id);
  const cap="2222222222222226622",laranja="2222222222222226623",amigo="2222222222222226624";
  [cap,laranja,amigo].forEach((x,i)=>conta(x,"J"+i));
  const r=sala(id,"open",cap);
  store.run("UPDATE squad_rooms SET pay_mode='custom',prize_mode='equal' WHERE id=?",r);
  store.run("INSERT INTO squad_members(room_id,discord_id,slot,pay_cents) VALUES(?,?,0,1)",r,cap);
  store.run("INSERT INTO squad_members(room_id,discord_id,slot,pay_cents) VALUES(?,?,1,999)",r,laranja);
  squads.leave(laranja,r);
  assert.equal(store.row("SELECT pay_mode FROM squad_rooms WHERE id=?",r).pay_mode,"equal","saiu alguém: volta a dividir igual");
  // Mesmo forçando o estado antigo (custom com o amigo em 0), a soma não fecha a inscrição e o time não entra.
  store.run("UPDATE squad_rooms SET pay_mode='custom' WHERE id=?",r);
  store.run("INSERT INTO squad_members(room_id,discord_id,slot,pay_cents) VALUES(?,?,1,0)",r,amigo);
  store.run("UPDATE squad_members SET paid_at=CURRENT_TIMESTAMP WHERE room_id=? AND discord_id=?",r,cap);
  assert.deepEqual(squads.tryConfirm(r),{confirmed:false});
  assert.equal(store.row("SELECT status FROM squad_rooms WHERE id=?",r).status,"open");
});

test("um campeonato rodando por vez também no servidor (criar e publicar)",()=>{
  const dono=conta("2222222222222226631","Org Dois");
  const a=criar(dono);
  const b=criar(dono);            // rascunho criado antes de publicar o primeiro
  C.publicar(dono,a);
  assert.throws(()=>C.publicar(dono,b),/já tem um campeonato em andamento/);
  pagarTaxa(dono);
  assert.throws(()=>C.criar(dono,form()),/já tem um campeonato em andamento/);
});

test("taxa paga com a carteira e campeonato apagado: o estorno do depósito não devolve a taxa de novo",()=>{
  const dono=conta("2222222222222226641","Org Taxa");
  const o=pagarTaxa(dono);
  store.run("INSERT INTO wallet_spends(discord_id,amount_cents,order_id) VALUES(?,?,?)",dono,100,o.id);
  const id=C.criar(dono,form()).tournament.id;
  const msg=PC.apagar(dono,id,new URLSearchParams({confirma:"APAGAR"}));
  assert.match(msg,/taxa de criação voltou/);
  assert.ok(store.row("SELECT reverted_at FROM wallet_spends WHERE order_id=?",o.id).reverted_at,"o próprio gasto foi desfeito");
  assert.equal(store.row("SELECT status FROM orders WHERE id=?",o.id).status,"refunded");
  assert.equal(store.row("SELECT COUNT(*) n FROM camp_dinheiro WHERE tournament_id=? AND kind='taxa' AND reverted_at IS NULL",id).n,0,"sem segunda devolução");
  licensing.revokeForOrder(o.id,"estorno do depósito");
  assert.equal(store.row("SELECT COUNT(*) n FROM wallet_spends WHERE order_id=? AND reverted_at IS NULL",o.id).n,0);
  assert.equal(store.row("SELECT COUNT(*) n FROM camp_dinheiro WHERE tournament_id=? AND kind='taxa' AND reverted_at IS NULL",id).n,0);
});

test("taxa paga por Pix, devolvida ao apagar e depois estornada: a devolução sai",()=>{
  const dono=conta("2222222222222226651","Org Pix");
  const o=pagarTaxa(dono);
  const id=C.criar(dono,form()).tournament.id;
  PC.apagar(dono,id,new URLSearchParams({confirma:"APAGAR"}));
  assert.equal(store.row("SELECT COUNT(*) n FROM camp_dinheiro WHERE tournament_id=? AND kind='taxa' AND reverted_at IS NULL",id).n,1);
  licensing.revokeForOrder(o.id,"Pix contestado");
  assert.equal(store.row("SELECT COUNT(*) n FROM camp_dinheiro WHERE tournament_id=? AND kind='taxa' AND reverted_at IS NULL",id).n,0);
});

test("prêmio que o site nunca pagaria é recusado: 3º e MVP em dinheiro no mata-mata; MVP em dinheiro sem abates por jogador",()=>{
  const p=(o)=>Object.fromEntries(Object.entries(o).map(([k,c])=>[k,{cents:c}]));
  assert.throws(()=>C.premioPagavel({chave:"mata-mata",resultado:"manual",tamanho:5},p({"3":5000})),/não tem disputa de 3º/);
  assert.throws(()=>C.premioPagavel({chave:"mata-mata",resultado:"api",tamanho:1},p({mvp:1000})),/não conta abates/);
  assert.throws(()=>C.premioPagavel({chave:"quedas",resultado:"manual",tamanho:4},p({mvp:1000})),/abates de cada jogador/);
  assert.doesNotThrow(()=>C.premioPagavel({chave:"quedas",resultado:"manual",tamanho:1},p({mvp:1000})),"SOLO: o time é o jogador");
  assert.doesNotThrow(()=>C.premioPagavel({chave:"quedas",resultado:"api",tamanho:4},p({mvp:1000})));
  assert.throws(()=>{pagarTaxa(conta("2222222222222226661","Org Mvp"));C.criar("2222222222222226661",form({mvp:"R$ 20"}));},/abates de cada jogador/);
});

test("limpeza de 7 dias não apaga campeonato de jogador com dinheiro ainda no caixa",()=>{
  const dono=conta("2222222222222226671","Org Caixa");
  const id=criar(dono);C.publicar(dono,id);
  pagou(sala(id,"confirmed","2222222222222226672"),id,"2222222222222226672",3000);
  store.run("UPDATE tournaments SET status='closed' WHERE id=?",id);
  store.run("INSERT INTO official_tournaments(tournament_id,published_at,published_by) VALUES(?,?,?)",id,"2020-01-01 00:00:00","teste");
  store.purgeFinishedTournaments();
  assert.ok(store.tournament(id),"campeonato com R$ 30 no caixa continua");
});

test("adiantar o início com times inscritos e presença ligada: precisa caber a janela de presença",()=>{
  const dono=conta("2222222222222226681","Org Hora");
  const id=criar(dono);C.publicar(dono,id);
  store.run("UPDATE tournaments SET checkin=1 WHERE id=?",id);
  sala(id,"confirmed","2222222222222226682");
  const daqui=min=>{const d=new Date(Date.now()+min*60000-3*3600000);return d.toISOString().slice(0,16);};
  assert.throws(()=>PC.cronograma(dono,id,new URLSearchParams({when_1:daqui(3)})),/pelo menos 35 minutos/);
  assert.doesNotThrow(()=>PC.cronograma(dono,id,new URLSearchParams({when_1:daqui(60)})),"uma hora depois: cabe a janela");
});

test("Match Point: bater a meta não encerra no mesmo clique; não abre queda nova; corrigir e finalizar funcionam",()=>{
  const dono=conta("2222222222222226691","Org Meta");
  const id=criar(dono,{formato:"matchpoint",match_pontos:"50",modo:"solo",rounds:"",dia:futuro(3),dia_quedas:"20"});
  C.publicar(dono,id);
  const reg=nome=>store.register({tournamentId:id,discordId:String(5810000000000000000n+BigInt(++seq)),teamName:nome,captain:nome,players:nome}).registration;
  const a=reg("Alfa"),b=reg("Beta");
  const queda=(n,ka)=>new URLSearchParams({round:String(n),["pos_"+a.id]:"1",["kills_"+a.id]:String(ka),["pos_"+b.id]:"2",["kills_"+b.id]:"0"});
  PC.salvarQueda(dono,id,queda(1,40));        // número errado: 40 abates passa a meta de 50
  require("../src/campeonato-auto").passo(id);
  assert.equal(Boolean(store.officialState(id).published),false,"ainda não encerrou");
  assert.throws(()=>PC.salvarQueda(dono,id,queda(2,1)),/bateu a meta/,"não abre a Queda 2");
  assert.equal(PC.situacao(store.tournament(id)).metaBatida,true);
  PC.salvarQueda(dono,id,queda(1,4));         // corrige a Queda 1
  assert.equal(PC.situacao(store.tournament(id)).metaBatida,false);
  PC.salvarQueda(dono,id,queda(2,9));
  assert.equal(Boolean(store.officialState(id).published),false);
  PC.encerrar(dono,id,new URLSearchParams({ack:"yes"}));
  assert.equal(Boolean(store.officialState(id).published),true,"o organizador finaliza");
});

test("o organizador não joga o próprio campeonato (nem cria sala, nem entra por código, nem é convidado)",()=>{
  const dono=conta("2222222222222226701","Org Joga"),amigo=conta("2222222222222226702","Amigo Cap");
  const id=criar(dono,{modo:"duo"});C.publicar(dono,id);
  assert.throws(()=>squads.createRoom(dono,id,"Time do Dono"),/organiza este campeonato/);
  const r=squads.createRoom(amigo,id,"Time do Amigo");
  const room=store.row("SELECT * FROM squad_rooms WHERE tournament_id=? AND captain_id=?",id,amigo);
  assert.throws(()=>squads.joinByCode(dono,room.code),/organiza este campeonato/);
  assert.ok(r);
});

test("organizador sumiu: 7 dias depois do último dia sem queda lançada, o campeonato cancela e as inscrições voltam",()=>{
  const A=require("../src/campeonato-auto");
  const dono=conta("2222222222222226711","Org Sumiu");
  const id=criar(dono);C.publicar(dono,id);
  const p=pagou(sala(id,"confirmed","2222222222222226712"),id,"2222222222222226712",2000);
  store.run("INSERT INTO camp_dinheiro(tournament_id,kind,from_id,amount_cents,actor) VALUES(?,?,?,?,?)",id,"fundo",dono,5000,"saldo");
  store.updateStatus(id,"closed","teste");
  const ultimoDia=Math.max(...store.roundsForTournament(id).map(r=>A.msDe(r.scheduled_at)).filter(Number.isFinite),A.msDe(store.tournament(id).starts_at));
  assert.ok(!A.abandonados(ultimoDia+A.ABANDONO_MS-60000).some(x=>x.id===id),"antes dos 7 dias nada muda");
  assert.equal(store.tournament(id).status,"closed");
  assert.ok(A.abandonados(ultimoDia+A.ABANDONO_MS+1000).some(x=>x.id===id&&x.r==="cancelou"));
  assert.equal(store.tournament(id).status,"cancelled");
  assert.equal(vale(p).status,"refunded","a inscrição voltou para o jogador");
  assert.ok(store.row("SELECT reverted_at FROM camp_dinheiro WHERE tournament_id=? AND kind='fundo'",id).reverted_at,"o Pix do bolso voltou ao organizador");
});

test("colega sai depois do 1º pagamento: outro entra na vaga; o capitão pode desfazer e o dinheiro volta; nomes iguais não travam",()=>{
  const dono=conta("2222222222222226721","Org Sala");
  const id=criar(dono,{modo:"duo"});C.publicar(dono,id);
  store.run("UPDATE tournaments SET fee_cents=1000 WHERE id=?",id);
  const cap=conta("2222222222222226722","Gabriel"),sai=conta("2222222222222226723","Sai"),novo=conta("2222222222222226724","Gabriel"),sobra=conta("2222222222222226725","Sobra");
  squads.createRoom(cap,id,"Time Gabriel");
  const r=store.row("SELECT * FROM squad_rooms WHERE tournament_id=? AND captain_id=?",id,cap);
  squads.joinByCode(sai,r.code);
  // O capitão pagou a parte dele (R$ 5).
  store.run("UPDATE squad_members SET paid_at=CURRENT_TIMESTAMP,pay_cents=500 WHERE room_id=? AND discord_id=?",r.id,cap);
  const p=Number(store.run("INSERT INTO squad_payments(room_id,tournament_id,discord_id,amount_cents) VALUES(?,?,?,?)",r.id,id,cap,500).lastInsertRowid);
  squads.leave(sai,r.id);
  squads.joinByCode(novo,r.code);                   // antes: "já começou o pagamento" e a sala travava
  assert.ok(store.row("SELECT 1 x FROM squad_members WHERE room_id=? AND discord_id=?",r.id,novo));
  assert.throws(()=>squads.joinByCode(sobra,r.code),/cheia|vaga de titular/);
  assert.deepEqual(squads.nomesUnicos([{id:cap,nome:"Gabriel"},{id:novo,nome:"Gabriel"},{id:"9",nome:"X"}]),["Gabriel","Gabriel (2)","X #9"]);
  // O capitão desiste: a sala fecha e a parte dele volta.
  squads.leave(cap,r.id);
  assert.equal(store.row("SELECT status FROM squad_rooms WHERE id=?",r.id).status,"cancelled");
  assert.equal(vale(p).status,"refunded");
});

test("reserva: depois do horário de início ou depois de recusado, não dá para reservar de novo e segurar a largada",()=>{
  const dono=conta("2222222222222226731","Org Reserva");
  const id=criar(dono);C.publicar(dono,id);
  const cap="2222222222222226732";conta(cap,"Cap Recusado");
  const reg=store.register({tournamentId:id,discordId:cap,teamName:"Time Recusado",captain:"Cap Recusado",players:"Cap Recusado"}).registration;
  squads.adminRefuse({registrationId:reg.id},dono);
  assert.throws(()=>store.register({tournamentId:id,discordId:cap,teamName:"Time Recusado",captain:"Cap Recusado",players:"Cap Recusado"}),/recusou a sua inscrição/);
  store.run("UPDATE tournaments SET starts_at=? WHERE id=?",new Date(Date.now()-60000).toISOString(),id);
  assert.throws(()=>store.register({tournamentId:id,discordId:"2222222222222226733",teamName:"Atrasado",captain:"Atrasado",players:"Atrasado"}),/horário de início já passou/);
});

test("mata-mata: chave congela no início, sem resultado fantasma; trocar um vencedor apaga só o caminho dele",()=>{
  const B=require("../src/brackets");
  const dono=conta("2222222222222226741","Org Chave");
  const id=criar(dono,{title:"Copa Fantasma",game:"valorant",formato:"chave",modo:"solo",capacity:"16",dia:futuro(5),dia_quedas:"1"});
  C.publicar(dono,id);
  const regs=["A","B","C","D"].map((n,i)=>store.register({tournamentId:id,discordId:String(5820000000000000000n+BigInt(i)),teamName:"Time "+n,captain:"Cap "+n,players:"Cap "+n}).registration);
  regs.forEach(r=>store.run("UPDATE registrations SET status='confirmed' WHERE id=?",r.id));
  store.updateStatus(id,"closed","teste");
  let b=B.build(id);
  const [m0,m1]=b.rounds[0].matches;
  B.setWinner(id,1,0,m0.a.reg,"t");B.setWinner(id,1,1,m1.a.reg,"t");
  B.setWinner(id,2,0,m0.a.reg,"t");
  // Um time da semifinal 2 sai depois de começar: a chave não remonta, ele só perde por W.O. e o resto fica.
  store.run("UPDATE registrations SET status='refunded' WHERE id=?",m1.b.reg);
  b=B.build(id);
  assert.equal(b.rounds[0].matches[0].winner,m0.a.reg,"resultado da semi 1 ficou");
  assert.equal(b.champion&&b.champion.reg,m0.a.reg,"campeão ficou");
  // Trocar a semi 1: apaga a final (o caminho), não a semi 2.
  B.setWinner(id,1,0,m0.b.reg,"t");
  b=B.build(id);
  assert.equal(b.rounds[0].matches[1].winner,m1.a.reg,"a outra semi não some");
  assert.equal(b.rounds[1].matches[0].winner,null,"a final volta para decidir");
  assert.equal(b.champion,null);
});

test("valor com ponto: R$ 10.50 é dez e cinquenta, não mil e cinquenta; 1.000 continua mil",()=>{
  const W=require("../src/wallet");
  assert.equal(W.cents("10.50"),1050);assert.equal(W.cents("R$ 10.50"),1050);assert.equal(W.cents("0.99"),99);
  assert.equal(W.cents("1.000"),100000);assert.equal(W.cents("1.000,50"),100050);assert.equal(W.cents("12.500"),1250000);
  assert.equal(W.cents("10,5"),1050);
  if(CP.centsDe){assert.equal(CP.centsDe("R$ 10.50"),1050);assert.equal(CP.centsDe("1000 diamantes"),null);}
});

test("cancelar pelo ADM: o Pix do bolso do organizador volta; com prêmio já pago não cancela; com caixa não exclui",()=>{
  const dono=conta("2222222222222226851","Org Admin");
  const id=criar(dono);C.publicar(dono,id);
  store.run("INSERT INTO camp_dinheiro(tournament_id,kind,from_id,amount_cents,actor) VALUES(?,?,?,?,?)",id,"fundo",dono,5000,"saldo");
  assert.throws(()=>store.deleteTournament(id,"admin"),/caixa do prêmio/);
  store.updateStatus(id,"cancelled","admin");
  assert.ok(store.row("SELECT reverted_at FROM camp_dinheiro WHERE tournament_id=? AND kind='fundo'",id).reverted_at,"o fundo voltou");
  const outro=conta("2222222222222226852","Org Pagou");
  const id2=criar(outro);C.publicar(outro,id2);
  store.run("INSERT INTO camp_dinheiro(tournament_id,kind,to_id,amount_cents,place,actor) VALUES(?,?,?,?,?,?)",id2,"premio","2222222222222226853",1000,"1",outro);
  assert.throws(()=>store.updateStatus(id2,"cancelled","admin"),/já pagou prêmio/);
  assert.notEqual(store.tournament(id2).status,"cancelled");
});

test("organizador some depois do pódio: 3 dias depois o prêmio que o caixa cobre cai sozinho na carteira dos vencedores",()=>{
  const dono=conta("2222222222222226861","Org Some Podio");
  const id=criar(dono,{modo:"solo",first:"R$ 30",second:"",third:"",dia:futuro(3),dia_quedas:"1",rounds:""});
  C.publicar(dono,id);
  const cap=n=>conta(String(5820000000000000000n+BigInt(n)),"Solo "+n);
  const reg=(nome,n)=>store.register({tournamentId:id,discordId:cap(n),teamName:nome,captain:nome,players:nome}).registration;
  const a=reg("Ganhador",1),b=reg("Vice",2);
  store.run("INSERT INTO camp_dinheiro(tournament_id,kind,from_id,amount_cents,actor) VALUES(?,?,?,?,?)",id,"fundo",dono,3000,"saldo");
  PC.salvarQueda(dono,id,new URLSearchParams({round:"1",["pos_"+a.id]:"1",["kills_"+a.id]:"3",["pos_"+b.id]:"2",["kills_"+b.id]:"1"}));
  try{PC.encerrar(dono,id,new URLSearchParams({ack:"yes"}));}catch{/* já encerrou sozinho */}
  assert.ok(store.officialState(id).published,"pódio publicado");
  const pago=()=>store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM camp_dinheiro WHERE tournament_id=? AND kind='premio' AND reverted_at IS NULL",id).v;
  const fim=CP.fimEm(store.tournament(id));
  assert.ok(Number.isFinite(fim));
  assert.deepEqual(CP.pagarAtrasados(fim+CP.PAGA_SOZINHO_MS-60000).filter(x=>x.id===id),[],"antes de 3 dias o organizador decide");
  assert.equal(pago(),0);
  const feitos=CP.pagarAtrasados(fim+CP.PAGA_SOZINHO_MS+1000).filter(x=>x.id===id);
  assert.deepEqual(feitos.map(x=>x.place),["1"]);
  assert.equal(pago(),3000);
  assert.equal(store.row("SELECT to_id FROM camp_dinheiro WHERE tournament_id=? AND kind='premio'",id).to_id,String(5820000000000000001n));
  assert.deepEqual(CP.pagarAtrasados(fim+CP.PAGA_SOZINHO_MS+5000).filter(x=>x.id===id),[],"não paga duas vezes");
  assert.equal(store.row("SELECT 1 x FROM camp_dinheiro WHERE tournament_id=? AND kind='sobra'",id),undefined,"a sobra não sai sozinha");
});

test("jogador tirado pelo capitão não volta sozinho pelo código da sala",()=>{
  const dono=conta("2222222222222226871","Org Kick");
  const id=criar(dono,{modo:"duo"});C.publicar(dono,id);
  const cap=conta("2222222222222226872","Cap Kick"),fora=conta("2222222222222226873","Tirado");
  squads.createRoom(cap,id,"Time Kick");
  const room=store.row("SELECT * FROM squad_rooms WHERE tournament_id=? AND captain_id=?",id,cap);
  squads.joinByCode(fora,room.code);
  squads.kick(cap,room.id,fora);
  assert.throws(()=>squads.joinByCode(fora,room.code),/peça a ele um convite/);
  store.run("INSERT INTO squad_invites(room_id,from_id,to_id,created_at,expires_at) VALUES(?,?,?,?,?)",room.id,cap,fora,Date.now(),Date.now()+600000);
  squads.joinByCode(fora,room.code);
  assert.ok(store.row("SELECT 1 x FROM squad_members WHERE room_id=? AND discord_id=?",room.id,fora),"com convite novo, volta");
});

test("relógio: queda cancelada fica parada até um horário novo; reabrir pelo suporte não refaz o pódio na hora",()=>{
  const A=require("../src/campeonato-auto");
  const dono=conta("2222222222222226881","Org Relogio");
  const id=criar(dono,{modo:"solo",rounds:"",dia:futuro(3),dia_quedas:"2"});C.publicar(dono,id);
  const reg=nome=>store.register({tournamentId:id,discordId:String(5830000000000000000n+BigInt(++seq)),teamName:nome,captain:nome,players:nome}).registration;
  const a=reg("Um"),b=reg("Dois");
  store.updateStatus(id,"closed","teste");
  store.run("UPDATE round_settings SET scheduled_at='2020-01-01T10:00',status='live' WHERE tournament_id=? AND round_no=1",id);
  PC.cancelarQueda(dono,id,new URLSearchParams({round:"1",ack:"yes"}));
  assert.equal(A.passo(id),"","a queda cancelada não volta ao vivo sozinha");
  assert.equal(store.roundsForTournament(id)[0].status,"scheduled");
  // Lança as duas quedas e finaliza; o suporte reabre: o relógio espera 24 h a partir da reabertura.
  const q=n=>PC.salvarQueda(dono,id,new URLSearchParams({round:String(n),["pos_"+a.id]:"1",["kills_"+a.id]:"1",["pos_"+b.id]:"2",["kills_"+b.id]:"0"}));
  q(1);q(2);
  PC.encerrar(dono,id,new URLSearchParams({ack:"yes"}));
  assert.ok(store.officialState(id).published);
  store.run("UPDATE official_rounds SET published_at='2020-01-01 10:00:00' WHERE tournament_id=?",id);
  store.reopenTournament(id,"andamento","admin");
  assert.equal(A.passo(id),"","logo depois de reabrir, o relógio não finaliza de novo");
  assert.equal(Boolean(store.officialState(id).published),false);
});

test("mata-mata: final decidida no painel vira resultado oficial; o perfil mostra campeão e vice",()=>{
  const B=require("../src/brackets"),community=require("../src/community");
  const dono=conta("2222222222222226891","Org Final");
  const id=criar(dono,{title:"Copa Final",game:"valorant",formato:"chave",modo:"solo",capacity:"16",dia:futuro(5),dia_quedas:"1"});
  C.publicar(dono,id);
  const caps=["A","B","C","D"].map((n,i)=>conta(String(5840000000000000000n+BigInt(i)),"Cap "+n));
  const regs=caps.map((c,i)=>store.register({tournamentId:id,discordId:c,teamName:"Fin "+i,captain:"Cap "+i,players:"Cap "+i}).registration);
  regs.forEach(r=>store.run("UPDATE registrations SET status='confirmed' WHERE id=?",r.id));
  store.updateStatus(id,"closed","teste");
  const [m0,m1]=B.build(id).rounds[0].matches;
  PC.vencedor(dono,id,new URLSearchParams({rodada:"1",jogo:"0",vencedor:String(m0.a.reg)}));
  PC.vencedor(dono,id,new URLSearchParams({rodada:"1",jogo:"1",vencedor:String(m1.b.reg)}));
  assert.throws(()=>PC.vencedor(dono,id,new URLSearchParams({rodada:"2",jogo:"0",vencedor:String(m0.a.reg)})),/Conferi o vencedor/);
  assert.match(PC.vencedor(dono,id,new URLSearchParams({rodada:"2",jogo:"0",vencedor:String(m0.a.reg),ack:"yes"})),/resultado oficial/);
  assert.ok(store.officialState(id).published,"oficial");
  const capDe=reg=>caps[regs.findIndex(r=>Number(r.id)===Number(reg))];
  const meu=c=>community.championshipsFor(c).find(x=>Number(x.id)===id);
  assert.equal(meu(capDe(m0.a.reg)).result,"campeao");
  assert.equal(meu(capDe(m1.b.reg)).placement,2);
  assert.equal(meu(capDe(m0.b.reg)).result,"derrota");
});

test("chat da sala: link estranho recusado, palavrão mascarado, silenciado não fala",()=>{
  const dono=conta("2222222222222226895","Org Chat");
  const id=criar(dono,{modo:"duo"});C.publicar(dono,id);
  const cap=conta("2222222222222226896","Cap Chat");
  squads.createRoom(cap,id,"Time Chat");
  const room=store.row("SELECT * FROM squad_rooms WHERE tournament_id=? AND captain_id=?",id,cap);
  let t=Date.now();
  assert.throws(()=>squads.sendChat(cap,room.id,"olha isso https://golpe-pix.xyz/premio",t),/só aceita links/);
  squads.sendChat(cap,room.id,"que porra é essa",t+=1000);
  assert.equal(store.row("SELECT body FROM squad_messages WHERE room_id=? ORDER BY id DESC LIMIT 1",room.id).body,"que ***** é essa");
  store.run("INSERT INTO chat_mutes(discord_id,until,muted_by,created_at) VALUES(?,?,?,?)",cap,t+3600000,"teste",t);
  assert.throws(()=>squads.sendChat(cap,room.id,"oi",t+=1000),/silenciado/);
});

test("queda com W.O.: quem não jogou fica com 0 ponto, depois do último; colocações vão só até quem jogou",()=>{
  const dono=conta("2222222222222226901","Org WO");
  const id=criar(dono,{first:"Skin",second:"Emote"});C.publicar(dono,id);
  const regs=[0,1,2].map(i=>store.register({tournamentId:id,discordId:String(5850000000000000000n+BigInt(i)),teamName:"WO "+i,captain:"Cap "+i,players:"Cap "+i}).registration);
  regs.forEach(r=>store.run("UPDATE registrations SET status='confirmed' WHERE id=?",r.id));
  const [a,b,c]=regs.map(r=>r.id);
  // Colocação 3 recusada: só 2 jogaram.
  assert.throws(()=>PC.salvarQueda(dono,id,new URLSearchParams({round:"1",["pos_"+a]:"3",["pos_"+b]:"1",["wo_"+c]:"1"})),/de 1 a 2/);
  PC.salvarQueda(dono,id,new URLSearchParams({round:"1",["pos_"+a]:"1",["pos_"+b]:"2",["kills_"+a]:"4",["wo_"+c]:"1"}));
  const m=store.row("SELECT placement,score,note FROM matches WHERE tournament_id=? AND round_no=1 AND registration_id=?",id,c);
  assert.equal(m.placement,3);assert.equal(m.score,0);assert.match(m.note,/W\.O\./);
  assert.equal(PC.quadro(store.tournament(id),1).times.find(x=>x.id===c).wo,true);
  // Ninguém jogou: recusado.
  assert.throws(()=>PC.salvarQueda(dono,id,new URLSearchParams({round:"2",["wo_"+a]:"1",["wo_"+b]:"1",["wo_"+c]:"1"})),/Pelo menos um time/);
});

test("desclassificar: só com o campeonato rolando, com motivo e confirmação; o time sai da classificação sem devolução",()=>{
  const dono=conta("2222222222222226911","Org Desc");
  const id=criar(dono,{first:"Skin",second:"Emote"});C.publicar(dono,id);
  const regs=[0,1].map(i=>store.register({tournamentId:id,discordId:String(5851000000000000000n+BigInt(i)),teamName:"DQ "+i,captain:"Cap "+i,players:"Cap "+i}).registration);
  regs.forEach(r=>store.run("UPDATE registrations SET status='confirmed' WHERE id=?",r.id));
  const alvo=regs[1].id;
  assert.throws(()=>PC.executar(dono,"desclassificar",new URLSearchParams({id:String(id),inscricao:String(alvo),motivo:"teaming na queda 1",ack:"yes"})),/ainda não começou/);
  PC.salvarQueda(dono,id,new URLSearchParams({round:"1",["pos_"+regs[0].id]:"2",["pos_"+alvo]:"1"}));
  assert.throws(()=>PC.executar(dono,"desclassificar",new URLSearchParams({id:String(id),inscricao:String(alvo),motivo:"x",ack:"yes"})),/motivo/);
  assert.throws(()=>PC.executar(dono,"desclassificar",new URLSearchParams({id:String(id),inscricao:String(alvo),motivo:"teaming na queda 1"})),/Confirmo/);
  PC.executar(dono,"desclassificar",new URLSearchParams({id:String(id),inscricao:String(alvo),motivo:"teaming na queda 1",ack:"yes"}));
  assert.equal(store.row("SELECT status FROM registrations WHERE id=?",alvo).status,"cancelled");
  assert.deepEqual(store.standings(id).map(r=>r.registration_id),[regs[0].id],"some da classificação");
  assert.equal(PC.situacao(store.tournament(id)).times.find(r=>r.id===alvo).status,"desclassificado");
});

test("vale dinheiro: a tabela de pontos trava depois da primeira queda; sem dinheiro continua livre",()=>{
  const dono=conta("2222222222222226921","Org Trava");
  const id=criar(dono);C.publicar(dono,id); // R$ 100 / R$ 50
  const r=store.register({tournamentId:id,discordId:"5852000000000000001",teamName:"Trava",captain:"Cap",players:"Cap"}).registration;
  store.run("UPDATE registrations SET status='confirmed' WHERE id=?",r.id);
  PC.salvarQueda(dono,id,new URLSearchParams({round:"1",["pos_"+r.id]:"1"}));
  assert.throws(()=>PC.executar(dono,"regras",new URLSearchParams({id:String(id),p_1:"50",abate:"2"})),/vale dinheiro/);
});

test("desempate: empatados em pontos, vitórias e abates, ganha quem foi melhor na última queda (não quem se inscreveu antes)",()=>{
  const dono=conta("2222222222222226931","Org Empate");
  const id=criar(dono,{first:"Skin",second:"Emote"});C.publicar(dono,id);
  const regs=[0,1,2].map(i=>store.register({tournamentId:id,discordId:String(5853000000000000000n+BigInt(i)),teamName:"E"+i,captain:"Cap "+i,players:"Cap "+i}).registration);
  regs.forEach(r=>store.run("UPDATE registrations SET status='confirmed' WHERE id=?",r.id));
  const [a,b,c]=regs.map(r=>r.id);
  // Pontos manuais iguais para A e B nas duas quedas; na última, B ficou à frente de A.
  PC.salvarQueda(dono,id,new URLSearchParams({round:"1",["pos_"+a]:"2",["pos_"+b]:"3",["pos_"+c]:"1",["pontos_"+a]:"10",["pontos_"+b]:"10"}));
  PC.salvarQueda(dono,id,new URLSearchParams({round:"2",["pos_"+a]:"3",["pos_"+b]:"2",["pos_"+c]:"1",["pontos_"+a]:"10",["pontos_"+b]:"10"}));
  const ordem=store.standings(id).map(r=>r.registration_id);
  assert.ok(ordem.indexOf(b)<ordem.indexOf(a),"B (2º na última queda) passa A (inscrito antes)");
});

test("presença: o chat do time recebe o aviso quando a confirmação abre e 10 min antes de fechar, uma vez cada",()=>{
  const dono=conta("2222222222222226941","Org Presenca");
  const id=criar(dono,{first:"Skin",second:"Emote"});C.publicar(dono,id);
  const cap=conta("2222222222222226942","Cap Presenca");
  store.run("UPDATE tournaments SET checkin=1 WHERE id=?",id);
  const t=store.tournament(id);
  const reg=store.register({tournamentId:id,discordId:cap,teamName:"Presenca",captain:"Cap",players:"Cap"}).registration;
  store.run("UPDATE registrations SET status='confirmed',created_at='2020-01-01 00:00:00' WHERE id=?",reg.id);
  const room=Number(store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code,status,registration_id) VALUES(?,?,?,?,?,?)",id,cap,"Presenca","PRES"+id,"confirmed",reg.id).lastInsertRowid);
  store.run("INSERT INTO squad_members(room_id,discord_id,slot) VALUES(?,?,1)",room,cap);
  const inicio=Date.parse(t.starts_at);
  const st=squads.checkinState(squads.room?squads.room(room):store.row("SELECT * FROM squad_rooms WHERE id=?",room),t,inicio-20*60000);
  assert.ok(st&&st.phase==="open","janela aberta 20 min antes");
  squads.sweepNoShows(inicio-20*60000);squads.sweepNoShows(inicio-19*60000);
  squads.sweepNoShows(inicio-14*60000);squads.sweepNoShows(inicio-13*60000);
  const msgs=store.all("SELECT body FROM squad_messages WHERE room_id=? AND discord_id='sistema' ORDER BY id",room).map(x=>x.body);
  assert.equal(msgs.length,2);
  assert.match(msgs[0],/confirmação de presença abriu/);assert.match(msgs[1],/Faltam 10 minutos.*Cap/);
});

test("página do campeonato mostra as regras: pontos, desempate, W.O. e quem organiza",()=>{
  const dono=conta("2222222222222226951","Org Regras");
  const id=criar(dono,{first:"Skin",second:"Emote"});C.publicar(dono,id);
  const html=require("../web/components/tournament").tournamentPage(id);
  const txt=String(html&&html.body||html);
  assert.match(txt,/aria-label="Regras"/);
  assert.match(txt,/Organizado por/);assert.match(txt,/Org Regras/);
  assert.match(txt,/melhor colocação na última queda/);assert.match(txt,/W\.O\./);
});

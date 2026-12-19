"use strict";
/* Criar campeonato pelo jogador (dono, 17 Dez 2026): taxa de R$ 1,00, rascunho, anti-cheat, API presa ao campeonato. */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-criar-")),"c.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const licensing=require("../src/licensing");
const C=require("../src/criar-campeonato");
const {createHttp}=require("../src/http");

const ana="2222222222222227701",bia="2222222222222227702";
let server,base,sAna,sBia;
function signIn(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,false);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=(url,s)=>fetch(base+url,{redirect:"manual",headers:s?{Cookie:s.cookie}:{}});
const post=(url,fields,s)=>{
  const body=new URLSearchParams({csrf:s.csrf});
  for(const [k,v] of Object.entries(fields))for(const x of [].concat(v))body.append(k,x);
  return fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:s.cookie,"Content-Type":"application/x-www-form-urlencoded"},body});
};
const futuro=(dias=3)=>{const d=new Date(Date.now()+dias*86400000);const p=n=>String(n).padStart(2,"0");return d.getUTCFullYear()+"-"+p(d.getUTCMonth()+1)+"-"+p(d.getUTCDate())+"T12:00";};
const campos=(extra={})=>({title:"Copa dos Players",game:"free-fire",formato:"pontos",modo:"squad4",capacity:"16",rounds:"3",fee:"0",
  first:"R$ 100",second:"R$ 50",third:"",mvp:"",dia:[futuro(3),futuro(4)],auto_inicio:"1",resultado:"manual",anticheat:"sem",...extra});
const pagarTaxa=id=>{const o=licensing.createOrder(id,C.SLUG);licensing.confirmOrderPayment(o.id,"teste-"+o.id);return o.id;};

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sAna=signIn(ana,"Ana Criadora");sBia=signIn(bia,"Bia Criadora");
});
test.after(()=>server.close());

test("a taxa existe: produto de R$ 1,00",()=>{
  const p=licensing.product(C.SLUG);
  assert.ok(p&&p.active);assert.equal(Number(p.price_cents),100);
});

test("a tela /criar pede login e abre para quem entrou, com as duas abas",async()=>{
  const anon=await get("/criar");
  assert.equal(anon.status,302,"visitante vai para o login");
  const r=await get("/criar",sAna);
  assert.equal(r.status,200);
  const html=await r.text();
  // Sem a taxa paga: só o cartão de pagar com o vidro do PRO, sem a barra do lado (dono, 19 Dez 2026).
  assert.match(html,/class="cr is-locked"/);assert.doesNotMatch(html,/<aside class="cr-side"/);assert.doesNotMatch(html,/data-tab="anticheat"/);
  assert.match(html,/cr-pro-glass/);assert.match(html,/HIDRA ANT CHEATER/);
  assert.match(html,/Partida Única/);assert.match(html,/Série por Pontos/);assert.match(html,/Duelo 1x1/);
  assert.match(html,/Squad vs Squad/);assert.match(html,/Battle Royale/);assert.match(html,/name="modo" value="squad5"/);assert.doesNotMatch(html,/Quem joga<\/legend>/);
  assert.match(html,/Pague a taxa para criar/,"sem crédito o botão final fica travado");
  assert.match(html,/name="csrf"/);
});

test("sem pagar a taxa não cria campeonato",async()=>{
  const antes=store.row("SELECT COUNT(*) n FROM campeonato_jogador").n;
  const r=await post("/criar",campos(),sAna);
  assert.equal(r.status,402);
  assert.match(await r.text(),/taxa de R\$ 1,00/);
  assert.equal(store.row("SELECT COUNT(*) n FROM campeonato_jogador").n,antes);
});

test("com a taxa paga cria como rascunho e o crédito é gasto uma vez só",async()=>{
  const order=pagarTaxa(ana);
  assert.equal(C.creditoLivre(ana),order);
  const r=await post("/criar",campos(),sAna);
  assert.equal(r.status,200);
  const html=await r.text();
  assert.match(html,/Copa dos Players/);assert.match(html,/PUBLICAR CAMPEONATO/);
  const row=store.row("SELECT * FROM campeonato_jogador WHERE owner_id=?",ana);
  assert.equal(row.order_id,order);assert.equal(row.formato,"pontos");assert.equal(JSON.parse(row.dias_json).length,2);
  const t=store.row("SELECT * FROM tournaments WHERE id=?",row.tournament_id);
  assert.equal(t.status,"draft");assert.equal(String(t.owner_id),ana);assert.equal(t.game_id,"free-fire");
  assert.equal(t.mode,"squad");assert.equal(Number(t.players_per_team),4);assert.equal(Number(t.capacity),16);
  assert.equal(t.prize_third,"A definir","prêmio vazio vira A definir");
  assert.equal(C.creditoLivre(ana),null,"o crédito acabou");
  const de=await post("/criar",campos({title:"Segunda copa"}),sAna);
  assert.equal(de.status,402,"não dá para criar duas com um pagamento");
});

test("só o dono vê e publica o rascunho",async()=>{
  const row=store.row("SELECT tournament_id id FROM campeonato_jogador WHERE owner_id=?",ana);
  assert.equal((await get("/criar/meu/"+row.id,sBia)).status,404);
  const fora=await post("/criar/publicar",{id:String(row.id)},sBia);
  assert.equal(fora.status,404);
  assert.equal(store.row("SELECT status FROM tournaments WHERE id=?",row.id).status,"draft");
  const ok=await post("/criar/publicar",{id:String(row.id)},sAna);
  assert.equal(ok.status,302);
  assert.equal(store.row("SELECT status FROM tournaments WHERE id=?",row.id).status,"open");
});

test("validação: nome, banner, datas e formato errados são recusados sem gastar a taxa",async()=>{
  pagarTaxa(bia);
  for(const [extra,re] of [
    [{title:"ab"},/nome do campeonato/],
    [{banner:"http://x.com/a.png"},/HTTPS/],
    [{dia:[]},/data e a hora/],
    [{dia:[futuro(5),futuro(4)]},/em ordem/],
    [{dia:["2020-01-01T12:00"]},/futuro/],
    [{formato:"duelo",game:"free-fire"},/formato/],
    [{modulo:"br",formato:"chave"},/não existe em Battle Royale/],
    [{modulo:"svs",formato:"eliminacao"},/não existe em Squad vs Squad/],
    [{modulo:"svs",formato:"chave",modo:"solo"},/2x2 a 5x5/],
    [{modulo:"xx"},/Squad vs Squad ou Battle Royale/],
    [{formato:"matchpoint",match_pontos:"5"},/Match Point/],
    [{modulo:"svs",formato:"matchpoint"},/não existe em Squad vs Squad/],
    [{pontuacao:"xx"},/pontuação/],
    [{pontuacao:"personalizada",tabela:"1-12",pontos_abate:"1"},/Pontuação personalizada/],
    [{pontuacao:"personalizada",tabela:"1:12",pontos_abate:"500"},/abate/],
    [{formato:"vence",modo:"solo",capacity:"1"},/Vagas/],
    [{first:"   "},/premiação do 1º lugar/],
    [{fee:"abc"},/inscrição inválido/]
  ]){
    const r=await post("/criar",campos(extra),sBia);
    assert.equal(r.status,400,JSON.stringify(extra));
    assert.match(await r.text(),re,JSON.stringify(extra));
  }
  assert.ok(C.creditoLivre(bia),"o crédito continua inteiro");
});

test("anti-cheat: sem assinatura do HIDRA Security recusa e não gasta a taxa; sem anti-cheat passa",async()=>{
  const r=await post("/criar",campos({anticheat:"com"}),sBia);
  assert.equal(r.status,402);
  assert.match(await r.text(),/HIDRA Security/);
  assert.ok(C.creditoLivre(bia));
});

test("anti-cheat: com o HIDRA Security ativo o campeonato nasce ligado a uma sala do painel",async()=>{
  const dani="2222222222222227704",s=signIn(dani,"Dani");
  const o=licensing.createOrder(dani,"hidra-controle-7-dias");licensing.confirmOrderPayment(o.id,"teste-ac-"+o.id);
  pagarTaxa(dani);
  const page=await (await get("/criar?aba=anticheat",s)).text();
  assert.match(page,/HIDRA Security ativo até/);
  const r=await post("/criar",campos({anticheat:"com",title:"Copa limpa"}),s);
  assert.equal(r.status,200);
  const row=store.row("SELECT * FROM campeonato_jogador WHERE owner_id=?",dani);
  assert.equal(row.anticheat,1);assert.ok(row.sala_id,"sala criada no painel");
  assert.match(await r.text(),/Anti-cheat<\/span><b>HIDRA Security/);
});

test("solo = 16 vagas de jogador; valorant só mata-mata/duelo e duelo trava em solo",async()=>{
  const r=await post("/criar",campos({game:"valorant",formato:"duelo",modo:"squad5",capacity:"16"}),sBia);
  assert.equal(r.status,400);assert.match(await r.text(),/só Solo/);
  const ok=await post("/criar",campos({game:"valorant",formato:"duelo",modo:"solo",capacity:"16",dia:futuro(6)}),sBia);
  assert.equal(ok.status,200);
  const t=store.row("SELECT t.* FROM tournaments t JOIN campeonato_jogador c ON c.tournament_id=t.id WHERE c.owner_id=? ORDER BY t.id DESC",bia);
  assert.equal(t.mode,"solo");assert.equal(t.category,"duelo");assert.equal(Number(t.capacity),16);
});

test("API: a chave do jogador só enxerga o campeonato dele e usa a API de resultados que já existia",async()=>{
  const cara=signIn("2222222222222227703","Caio");
  pagarTaxa("2222222222222227703");pagarTaxa("2222222222222227703");
  const um=await post("/criar",campos({resultado:"api",title:"Copa com API"}),cara);
  assert.equal(um.status,200);
  const html=await um.text();
  const token=/value="(bhr_[A-Za-z0-9_-]{43})"/.exec(html);
  assert.ok(token,"a chave aparece na tela, uma vez");
  assert.match(html,/Authorization: Bearer bhr_/);
  assert.match(html,/\/api\/v1\/campeonatos\/\d+\/times/);
  const row=store.row("SELECT * FROM campeonato_jogador WHERE owner_id=? ORDER BY tournament_id DESC","2222222222222227703");
  assert.ok(!JSON.stringify(store.row("SELECT * FROM game_api_keys WHERE id=?",row.api_key_id)).includes(token[1]),"só o hash fica no banco");
  const outro=await post("/criar",campos({resultado:"api",title:"Outra copa"}),cara);
  assert.equal(outro.status,200);
  const rows=store.all("SELECT tournament_id id FROM campeonato_jogador WHERE owner_id=? ORDER BY tournament_id","2222222222222227703");
  const [a,b]=rows.map(r=>r.id);
  const view=id=>fetch(base+"/api/v1/campeonatos/"+id+"/times",{headers:{Authorization:"Bearer "+token[1]}});
  assert.equal((await view(a)).status,200,"o campeonato da chave");
  assert.equal((await view(b)).status,404,"outro campeonato do mesmo jogador e jogo");
  // Campeonato do site, de outro dono, no mesmo jogo.
  const oficial=store.createTournament({guildId:"3333333333333333333",ownerId:"5555555555555555555",title:"Copa oficial",gameId:"free-fire",
    startsAt:"2027-03-01T00:00:00.000Z",mode:"squad",teamSize:2,capacity:16,feeCents:0,rounds:1});
  assert.equal((await view(oficial.id)).status,404,"não vê campeonato oficial");
});

test("girar a chave invalida a anterior",async()=>{
  const cara="2222222222222227703",s=signIn(cara,"Caio");
  const row=store.row("SELECT tournament_id id FROM campeonato_jogador WHERE owner_id=? ORDER BY tournament_id",cara);
  const antes=store.row("SELECT api_key_id k FROM campeonato_jogador WHERE tournament_id=?",row.id).k;
  const r=await post("/criar/chave",{id:String(row.id)},s);
  assert.equal(r.status,200);
  const depois=store.row("SELECT api_key_id k FROM campeonato_jogador WHERE tournament_id=?",row.id).k;
  assert.notEqual(antes,depois);
  assert.ok(store.row("SELECT revoked_at FROM game_api_keys WHERE id=?",antes).revoked_at,"a antiga foi revogada");
});

test("pagar a taxa pela carteira: sem saldo volta para /criar com erro, e o produto passa pela rota",async()=>{
  const r=await post("/loja/carteira",{slug:C.SLUG,origem:"criar"},sBia);
  assert.equal(r.status,302);
  assert.match(r.headers.get("location"),/^\/criar\?(erro|pago)/);
});

test("porcentagem do organizador: 0 a 100, guardada com o campeonato",async()=>{
  const eva="2222222222222227705",s=signIn(eva,"Eva");
  pagarTaxa(eva);
  const ruim=await post("/criar",campos({organizador_pct:"150"}),s);
  assert.equal(ruim.status,400);assert.match(await ruim.text(),/0 a 100/);
  assert.ok(C.creditoLivre(eva),"a taxa não foi gasta");
  const ok=await post("/criar",campos({organizador_pct:"15",fee:"5"}),s);
  assert.equal(ok.status,200);
  assert.equal(store.row("SELECT organizador_pct p FROM campeonato_jogador WHERE owner_id=?",eva).p,15);
});

test("pontuação e Match Point (dono, 18 Dez 2026): gravados no campeonato e usados pelo motor de pontos",async()=>{
  const scoring=require("../src/scoring"),F=require("../src/formatos");
  const quem="2222222222222227705";const s=signIn(quem,"Caio Pontos");
  const criarCom=async extra=>{pagarTaxa(quem);const r=await post("/criar",campos(extra),s);assert.equal(r.status,200,JSON.stringify(extra));
    const row=store.row("SELECT tournament_id FROM campeonato_jogador WHERE owner_id=? ORDER BY tournament_id DESC LIMIT 1",quem);
    return store.row("SELECT * FROM tournaments WHERE id=?",row.tournament_id);};
  // padrão Free Fire: 1º 12, 3º 8, 10º 1, 11º 0, +1 por abate
  const ff=await criarCom({});
  const rf=scoring.scoringRules(ff);
  assert.equal(rf.placements[1],12);assert.equal(rf.placements[3],8);assert.equal(rf.placements[10],1);assert.equal(rf.placements[11]||0,0);assert.equal(rf.killPoints,1);
  assert.equal(F.kindOf(ff),null,"série por pontos não é match point");
  // kill race: só abate conta
  const kr=await criarCom({pontuacao:"kill",title:"Copa Kill Race"});
  assert.equal(scoring.computeScore(kr,{placement:1,kills:7}).score,7);
  // personalizada
  const pz=await criarCom({pontuacao:"personalizada",tabela:"1:20\n2:10",pontos_abate:"2",title:"Copa Própria"});
  assert.equal(scoring.computeScore(pz,{placement:2,kills:3}).score,16);
  // match point: meta gravada e reconhecida
  const mp=await criarCom({formato:"matchpoint",modulo:"br",match_pontos:"80",title:"Copa Match Point"});
  assert.equal(F.matchPointOf(mp),80);assert.equal(F.kindOf(mp),"matchpoint");
  assert.ok(Number(mp.rounds)>=10,"match point não tem limite curto de quedas");
  // mata-mata não tem tabela de pontos
  const mm=await criarCom({formato:"chave",modulo:"svs",modo:"squad4",title:"Copa Chave"});
  assert.notEqual(scoring.scoringRules(mm).placements[3],8,"a tabela do passo Pontuação não é aplicada no mata-mata");
});

test("cronograma: quedas de cada dia precisam somar o total (dono, 18 Dez 2026)",()=>{
  const f=x=>new URLSearchParams(x);
  const dias=[{s:"a"},{s:"b"}];
  assert.deepEqual(C.quedasPorDia(f(""),dias,3,true),[2,1],"sem escolha divide igual");
  assert.deepEqual(C.quedasPorDia(f("dia_quedas=1&dia_quedas=2"),dias,3,true),[1,2]);
  assert.throws(()=>C.quedasPorDia(f("dia_quedas=2&dia_quedas=2"),dias,3,true),/somam 4/);
  assert.throws(()=>C.quedasPorDia(f("dia_quedas=0&dia_quedas=3"),dias,3,true),/de 1 a 20/);
  assert.throws(()=>C.quedasPorDia(f(""),[{},{},{}],2,true),/mais dias do que quedas/);
  assert.deepEqual(C.quedasPorDia(f(""),dias,20,false),[10,10],"Match Point divide o limite");
});

test("campeonato anda sozinho: começa na hora, abre a queda do dia, espera o dia seguinte e encerra no fim",async()=>{
  const eva="2222222222222227706",s=signIn(eva,"Eva Auto");pagarTaxa(eva);
  const auto=require("../src/campeonato-auto");
  const d1=futuro(3),d2=futuro(4),ms=x=>auto.msDe(x);
  let r=await post("/criar",campos({title:"Copa Auto",dia:[d1,d2],dia_quedas:["2","2"]}),s);
  assert.equal(r.status,400);assert.match(await r.text(),/somam 4/);
  r=await post("/criar",campos({title:"Copa Auto",dia:[d1,d2],dia_quedas:["2","1"],auto_inicio:"0"}),s);
  assert.equal(r.status,200);
  const row=store.row("SELECT * FROM campeonato_jogador WHERE owner_id=?",eva),id=row.tournament_id;
  assert.equal(row.auto_inicio,1,"quem cria pelo jogador sempre anda sozinho");
  assert.deepEqual(store.all("SELECT scheduled_at s FROM round_settings WHERE tournament_id=? ORDER BY round_no",id).map(x=>x.s),[d1,d1,d2]);
  assert.equal(auto.passo(id,ms(d1)+1000),"","rascunho não começa");
  C.publicar(eva,id);
  assert.equal(auto.passo(id,ms(d1)-60000),"","antes da hora nada muda");
  assert.equal(auto.passo(id,ms(d1)+1000),"","sem time confirmado não começa");
  const [a,b]=["5900000000000000001","5900000000000000002"].map((d,i)=>store.register({tournamentId:id,discordId:d,teamName:"Auto "+(i+1),captain:"Cap "+(i+1),players:"Cap "+(i+1)}).registration);
  assert.equal(auto.passo(id,ms(d1)+1000),"iniciou,queda:1");
  assert.equal(store.tournament(id).status,"closed");
  assert.equal(auto.passo(id,ms(d1)+2000),"","a queda ao vivo espera o resultado");
  // Só o dono lança; colocação faltando é recusada.
  r=await post("/criar/queda",{id:String(id),round:"1",["pos_"+a.id]:"1",["pos_"+b.id]:"2"},sBia);
  assert.equal(r.status,404);
  r=await post("/criar/queda",{id:String(id),round:"1",["pos_"+a.id]:"1"},s);
  assert.equal(r.status,422);assert.match(await r.text(),/Falta a colocação de Auto 2/);
  r=await post("/criar/queda",{id:String(id),round:"1",["pos_"+a.id]:"1",["kills_"+a.id]:"5",["pos_"+b.id]:"2"},s);
  assert.equal(r.status,302);assert.match(r.headers.get("location"),/queda=1/);
  assert.equal(store.officialState(id).rounds.length,1);
  assert.equal(auto.passo(id,ms(d1)+3000),"queda:2","mesmo dia: a próxima abre na hora");
  C.lancarQueda(eva,id,new URLSearchParams({round:"2",["pos_"+a.id]:"2",["pos_"+b.id]:"1"}));
  assert.equal(auto.passo(id,ms(d1)+4000),"","a queda do Dia 2 espera o horário dele");
  assert.throws(()=>C.lancarQueda(eva,id,new URLSearchParams({round:"3",["pos_"+a.id]:"1",["pos_"+b.id]:"2"})),/ainda não começou/,"queda que não está ao vivo não é lançada");
  assert.equal(auto.passo(id,ms(d2)+1000),"queda:3");
  C.lancarQueda(eva,id,new URLSearchParams({round:"3",["pos_"+a.id]:"1",["pos_"+b.id]:"2"}));
  assert.ok(!store.officialState(id).published,"a última queda espera o organizador finalizar");
  assert.equal(auto.passo(id,Date.now()+60000),"","antes de 24 h o relógio não finaliza");
  assert.equal(auto.passo(id,Date.now()+25*3600*1000),"encerrou","esqueceu: 24 h depois o relógio finaliza");
  assert.ok(store.officialState(id).published);
  const page=await (await get("/criar/meu/"+id,s)).text();
  assert.match(page,/Campeonato encerrado/);
  assert.ok(!store.all(`SELECT c.tournament_id id FROM campeonato_jogador c JOIN tournaments t ON t.id=c.tournament_id
    WHERE c.auto_inicio=1 AND t.status IN ('open','closed') AND NOT EXISTS(SELECT 1 FROM official_tournaments o WHERE o.tournament_id=t.id)`).some(x=>x.id===id),"encerrado sai da volta do relógio");
});

test("publicar depois do horário do Dia 1 adia todos os dias pelo mesmo tanto (rodada de segurança, 18 Dez 2026)",async()=>{
  const ivo="2222222222222227707",s=signIn(ivo,"Ivo Tarde");pagarTaxa(ivo);
  const d1=futuro(3),d2=futuro(4);
  const r=await post("/criar",campos({title:"Copa Tarde",dia:[d1,d2],dia_quedas:["2","1"]}),s);
  assert.equal(r.status,200);
  const id=store.row("SELECT * FROM campeonato_jogador WHERE owner_id=?",ivo).tournament_id;
  // Simula o dono publicando 2 h depois do horário que escolheu.
  const atraso=Date.parse(store.tournament(id).starts_at)-(Date.now()-2*3600000);
  const menos=x=>new Date(Date.parse(x+":00-03:00")-atraso-3*3600000).toISOString().slice(0,16);
  store.run("UPDATE tournaments SET starts_at=? WHERE id=?",new Date(Date.now()-2*3600000).toISOString(),id);
  for(const x of store.all("SELECT round_no,scheduled_at FROM round_settings WHERE tournament_id=?",id))
    store.run("UPDATE round_settings SET scheduled_at=? WHERE tournament_id=? AND round_no=?",menos(x.scheduled_at),id,x.round_no);
  const antes=store.all("SELECT scheduled_at s FROM round_settings WHERE tournament_id=? ORDER BY round_no",id).map(x=>Date.parse(x.s+":00-03:00"));
  const out=C.publicar(ivo,id);
  assert.ok(out.adiouMin>=120,"adiou pelo menos as 2 h de atraso");
  const inicio=Date.parse(store.tournament(id).starts_at);
  assert.ok(inicio>=Date.now()+9*60000,"Dia 1 fica para daqui a ~10 min");
  const depois=store.all("SELECT scheduled_at s FROM round_settings WHERE tournament_id=? ORDER BY round_no",id).map(x=>Date.parse(x.s+":00-03:00"));
  assert.deepEqual(depois.map((x,i)=>x-antes[i]),antes.map(()=>out.adiouMin*60000),"todos os dias andam o mesmo tanto");
});

test("Pagar com Pix: o CRIAR leva a uma página da loja que faz o pagamento de verdade (dono, 19 Dez 2026)",async()=>{
  // No launcher o botão é um link: a loja abre no navegador da pessoa, que não leva os dados de um formulário.
  const fonte=fs.readFileSync(path.join(__dirname,"../web/components/criar.js"),"utf8");
  assert.match(fonte,/<a class="cr-btn is-ghost" href="\/loja\/pix-criar">Pagar com Pix<\/a>/);
  assert.doesNotMatch(fonte,/pay\("\/loja\/comprar"/,"o CRIAR não posta mais direto para /loja/comprar");
  const zeca="2222222222222227790",s=signIn(zeca,"Zeca Pix");
  assert.equal((await get("/loja/pix-criar")).status,302,"sem conta, vai para o login");
  assert.match(await (await get("/loja/pix-criar",s)).text(),/Pix indisponível/,"com o Pix desligado não oferece pagar");
  const pg=require("../web/components/criar").pixCriarPage({csrf:"x".repeat(32)},{preco:100,ligado:true});
  assert.match(pg,/action="\/loja\/comprar"/);assert.match(pg,/name="slug" value="campeonato-1-real"/);
  assert.match(pg,/name="origem" value="criar"/);assert.match(pg,/name="csrf"/);assert.match(pg,/Pagar R\$\s?1,00 com Pix/);
  pagarTaxa(zeca);
  assert.match(await (await get("/loja/pix-criar",s)).text(),/Taxa já paga/,"com a taxa paga não cobra de novo");
});

test("El Rush cria sem a taxa de R$ 1,00 (dono, 19 Dez 2026); os outros jogos continuam pagando",async()=>{
  const cid="2222222222222227799",sCid=signIn(cid,"Cid ElRush");
  const pagou=await post("/criar",campos({title:"Copa sem taxa FF"}),sCid);
  assert.equal(pagou.status,402,"Free Fire ainda pede a taxa");
  const r=await post("/criar",campos({title:"Copa El Rush",game:"el-rush"}),sCid);
  assert.equal(r.status,200);
  const row=store.row("SELECT * FROM campeonato_jogador WHERE owner_id=?",cid);
  assert.ok(row,"criou o campeonato");
  assert.equal(row.order_id,-Number(row.tournament_id),"sem pedido: o lugar do pedido fica com o -id do campeonato");
  assert.equal(C.creditoLivre(cid),null,"não existe crédito pago nem gasto");
  const tela=await(await get("/crie-seu-campeonato",sCid)).text();
  assert.match(tela,/Grátis para criar/);assert.doesNotMatch(tela,/R\$ 1,00 para criar/);
  assert.match(tela,/href="\/criar\?jogo=el-rush"/);
  const form=await(await get("/criar?jogo=el-rush",sCid)).text();
  assert.match(form,/data-credito="1"/,"o formulário do El Rush não fica travado no pagamento");
  assert.match(form,/value="el-rush" required checked/);
  assert.doesNotMatch(form,/value="free-fire"/,"pelo site só aparece o El Rush");
});

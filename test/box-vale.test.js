"use strict";
// Box ganha jogando e vale-inscrição (dono, 2 Jan 2027). O medo do dono: "duplicar esse voucher com bugs".
// Aqui cada caminho tenta usar o mesmo vale duas vezes, abrir a mesma Box duas vezes ou virar dinheiro.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-box-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
delete process.env.BH_PAGAMENTO_SIMULADO;
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const referrals=require("../src/referrals");
const squads=require("../src/squads");
const pv=require("../src/partida-valendo");
const vales=require("../src/vales");
const boxes=require("../src/boxes");
const missions=require("../src/missions");
const hub=require("../src/player-hub");
missions.prepara();

const DIA=864e5;
let n=0;
function user(saldo=0){
  const id=String(970000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"bx"+n,global_name:"Box "+n});
  if(saldo)store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,?,'approved',datetime('now','-30 days'),datetime('now','-30 days'))",id,saldo);
  return id;
}
const bal=id=>referrals.balance(id).available;
/** Box fechada de teste, e o vale dela. */
function caixa(id,raridade="rara"){return Number(store.run("INSERT INTO boxes(discord_id,raridade,motivo,ganha_em) VALUES(?,?,?,?)",id,raridade,"teste:"+(++n),Date.now()).lastInsertRowid);}
const darVale=(id,cents=500)=>vales.criar(id,cents,caixa(id));
const val=id=>store.row("SELECT * FROM vales WHERE id=?",id);
/** Dois jogadores acham partida x1 na fila. */
function acha(a,b,{valeA=false,valor="5"}={}){
  const sa=pv.montarSquad(a,{gameId:"el-rush",porTime:1,valor,vale:valeA});void sa;
  pv.montarSquad(b,{gameId:"el-rush",porTime:1,valor});
  return store.row("SELECT p.* FROM pv_partidas p JOIN pv_jogadores j ON j.partida_id=p.id WHERE j.discord_id=? ORDER BY p.id DESC LIMIT 1",a);
}
function cup(fee=500){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa "+(++n),startsAt:"2027-12-05T20:00",mode:"solo",teamSize:1,capacity:4,feeCents:fee,rounds:3});
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);return store.tournament(t.id);
}
function sala(id,t){
  if(!community.inGuildOfGame(id,"free-fire"))community.createGuild(id,"Guilda "+id.slice(-7),"G"+id.slice(-4),"","free-fire");
  const r=squads.createRoom(id,t.id,"T"+id.slice(-5));squads.setPrize(id,r.id,"equal");return r;
}

test("fila: o vale paga a parte, a carteira não mexe e o prêmio é o mesmo",()=>{
  const a=user(0),b=user(2000),v=darVale(a);
  const p=acha(a,b,{valeA:true});
  const eu=store.row("SELECT * FROM pv_jogadores WHERE partida_id=? AND discord_id=?",p.id,a);
  assert.equal(eu.vale_id,v);assert.equal(eu.pago_cents,500);
  assert.equal(val(v).usado_ref,eu.id);assert.equal(val(v).usado_onde,"valendo");
  assert.equal(bal(a),0,"quem usou vale não fica devendo");assert.equal(bal(b),1500);
  assert.equal(pv.partida(p.id).status,"liberada");
  assert.throws(()=>pv.pagar(a,p.id,{vale:true}),"pagar outra vez não passa");
  assert.equal(vales.livres(a).length,0);
});

test("o mesmo vale não entra na fila e no campeonato",()=>{
  const a=user(0),b=user(2000),v=darVale(a),t=cup(),r=sala(a,t);
  acha(a,b,{valeA:true});
  assert.throws(()=>squads.pay(a,r.id,{vale:true}),/não tem um vale/);
  assert.equal(store.row("SELECT COUNT(*) n FROM squad_payments WHERE discord_id=?",a).n,0,"nada gravado");
  assert.equal(val(v).usado_onde,"valendo");
});

test("dois pedidos com o mesmo vale lido antes: só o primeiro leva, o segundo desfaz tudo",()=>{
  const a=user(0),v=darVale(a),t1=cup(),t2=cup(),r1=sala(a,t1);
  const lido=val(v);
  squads.pay(a,r1.id,{vale:true});
  const pid=()=>Number(store.run("INSERT INTO squad_payments(room_id,tournament_id,discord_id,amount_cents) VALUES(?,?,?,500)",r1.id,t2.id,a).lastInsertRowid);
  const antes=store.row("SELECT COUNT(*) n FROM squad_payments").n;
  assert.throws(()=>store.tx(()=>vales.prender(lido,a,"campeonato",pid())),/já foi usado|UNIQUE/);
  assert.equal(store.row("SELECT COUNT(*) n FROM squad_payments").n,antes,"o pagamento caiu junto");
});

test("o banco recusa o atalho por fora: INSERT com vale, trocar dono, valor ou apontar para outro pagamento",()=>{
  const a=user(0),c=user(0),b=user(2000),v=darVale(a),livre=darVale(c);
  const p=acha(a,b,{valeA:true}),outro=store.row("SELECT id FROM pv_jogadores WHERE partida_id=? AND discord_id=?",p.id,b);
  assert.throws(()=>store.run("UPDATE vales SET discord_id=? WHERE id=?",c,v));
  assert.throws(()=>store.run("UPDATE vales SET valor_cents=5000 WHERE id=?",v));
  assert.throws(()=>store.run("UPDATE vales SET usado_ref=? WHERE id=?",outro.id,v),"vale usado não muda de lugar");
  assert.throws(()=>store.run("UPDATE pv_jogadores SET vale_id=? WHERE id=?",v,outro.id),"vale de outra pessoa");
  assert.throws(()=>store.run("UPDATE pv_jogadores SET vale_id=? WHERE id=?",livre,outro.id),"vale que não aponta para ele");
  assert.throws(()=>vales.prender(val(livre),b,"valendo",outro.id),/já foi usado ou venceu/,"vale alheio");
  assert.throws(()=>vales.criar(a,500,val(v).box_id),"uma Box só cria um vale");
});

test("partida cancelada: o vale volta uma vez só, e o dinheiro não aparece na carteira",()=>{
  const a=user(0),b=user(0),v=darVale(a);
  const p=acha(a,b,{valeA:true});
  assert.equal(pv.partida(p.id).status,"pagando");assert.notEqual(val(v).usado_ref,null);
  store.run("UPDATE pv_partidas SET prazo_pagar=datetime('now','-1 minute') WHERE id=?",p.id);
  pv.expirar(true);pv.expirar(true);
  assert.equal(pv.partida(p.id).status,"cancelada");
  assert.equal(val(v).usado_ref,null,"livre de novo");assert.equal(vales.livres(a).length,1);
  assert.equal(bal(a),0,"vale devolvido não vira saldo");
  const linha=store.row("SELECT id FROM pv_jogadores WHERE partida_id=? AND discord_id=?",p.id,a);
  assert.throws(()=>store.run("UPDATE pv_jogadores SET devolvido_em=NULL WHERE id=?",linha.id),"pagamento devolvido não ressuscita");
  const t=cup(),r=sala(a,t);squads.pay(a,r.id,{vale:true});
  store.run("UPDATE pv_jogadores SET devolvido_em=CURRENT_TIMESTAMP WHERE id=?",linha.id);
  assert.equal(val(v).usado_onde,"campeonato","devolver de novo a partida velha não solta o vale que já está em outro lugar");
});

test("campeonato: paga, cancela, usa de novo; nunca vira saldo",()=>{
  const a=user(0),v=darVale(a),t=cup(),r=sala(a,t);
  assert.equal(squads.pay(a,r.id,{vale:true}).status,"paid");
  assert.equal(bal(a),0);assert.equal(vales.livres(a).length,0);
  squads.cancelRegistration(a,r.id,{});
  assert.equal(bal(a),0,"cancelar não devolve dinheiro que não saiu");assert.equal(vales.livres(a).length,1);
  squads.refundRoom(r.id,"de novo");assert.equal(vales.livres(a).length,1);
  assert.equal(val(v).usado_ref,null);
});

test("vale não entra em campeonato de jogador, em sala criada nem com valor maior que ele",()=>{
  const a=user(2000),b=user(2000);darVale(a,500);
  const t=cup(),r=sala(a,t);
  const col=store.all("PRAGMA table_info(campeonato_jogador)");
  const dados={tournament_id:t.id,owner_id:b};
  const usa=col.filter(c=>c.name in dados||(c.notnull&&c.dflt_value===null&&!c.pk));
  store.db.exec("PRAGMA foreign_keys=OFF");
  store.run(`INSERT INTO campeonato_jogador(${usa.map(c=>c.name)}) VALUES(${usa.map(()=>"?")})`,...usa.map(c=>c.name in dados?dados[c.name]:/INT/i.test(c.type)?1:"x"));
  store.db.exec("PRAGMA foreign_keys=ON");
  assert.throws(()=>squads.pay(a,r.id,{vale:true}),/só entra nos campeonatos da BLACK HOLE/);
  const caro=user(0);darVale(caro,200);
  assert.throws(()=>squads.pay(caro,sala(caro,cup()).id,{vale:true}),/não tem um vale/);
  const p=pv.criarSala(a,{gameId:"el-rush",porTime:1,valor:"5",senha:"abc"});
  const antes=bal(b);darVale(b,500);pv.entrar(b,p.id,2);pv.darPronto(b,p.id,true,"500:=");assert.equal(bal(b),antes-500,"na sala é sempre a carteira");assert.equal(vales.livres(b).length,1);
  assert.equal(vales.livres(a).length,1);
});

test("inscrição paga com vale não conta como gasto (bônus em dinheiro de quem convidou)",()=>{
  const t=cup();store.run("INSERT INTO official_tournaments(tournament_id,published_by) VALUES(?,'1')",t.id);
  const a=user(),b=user(500);darVale(a);
  squads.pay(a,sala(a,t).id,{vale:true});squads.pay(b,sala(b,t).id,{});
  assert.equal(referrals.entrySpent(b),500,"com dinheiro conta");assert.equal(referrals.entrySpent(a),0,"com vale não conta");
});
test("vale vencido não paga, e quem marcou o vale não é cobrado na carteira sem querer",()=>{
  const a=user(2000),b=user(2000),v=darVale(a);
  const sa=pv.montarSquad(a,{gameId:"el-rush",porTime:1,valor:"5",vale:true});void sa;
  store.run("UPDATE vales SET expira_em=? WHERE id=?",Date.now()-1,v);
  pv.montarSquad(b,{gameId:"el-rush",porTime:1,valor:"5"});
  const p=store.row("SELECT p.* FROM pv_partidas p JOIN pv_jogadores j ON j.partida_id=p.id WHERE j.discord_id=?",a);
  assert.equal(p.status,"pagando");assert.equal(bal(a),2000);
  assert.throws(()=>pv.pagar(a,p.id,{vale:true}),/não tem um vale/);
  pv.pagar(a,p.id);assert.equal(bal(a),1500,"pela carteira, só quando a pessoa manda");
});

test("abrir a mesma Box 20 vezes entrega um prêmio só; Box de outro não abre",()=>{
  const a=user(),b=user(),id=caixa(a,"comum");
  const um=boxes.abrir(a,id);
  for(let i=0;i<20;i++){const r=boxes.abrir(a,id);assert.deepEqual(r.premio,um.premio);assert.equal(r.repetida,true);}
  assert.equal(store.row("SELECT COUNT(*) n FROM itens_conta WHERE box_id=?",id).n,1);
  assert.equal(hub.temItemDeCaixa(a,um.premio.campo,um.premio.item),true);assert.equal(missions.trava(a,um.premio.campo,um.premio.item),0,"já pode equipar");
  const c=caixa(a,"comum");assert.throws(()=>boxes.abrir(b,c),/não encontrada/);
  boxes.abrir(a,c);assert.throws(()=>store.run("UPDATE boxes SET aberta_em=NULL,premio=NULL WHERE id=?",c),"Box aberta não fecha");
});

test("HIDRA nas Box baixas: no máximo 7 dias por conta no mês; sem venda, não sai vale",()=>{
  const a=user();let dias=0,val0=0;
  for(let i=0;i<30;i++)for(const r of ["comum","rara"]){const p=boxes.abrir(a,caixa(a,r)).premio;if(p.tipo==="hidra"){dias+=p.valor;assert.ok(p.valor<=7);}if(p.tipo==="vale")val0++;}
  assert.ok(dias>0&&dias<=7,"deu "+dias);assert.equal(val0,0,"fundo vazio");
  let grandes=0;for(let k=0;k<12;k++){const u=user();for(let i=0;i<9;i++){const p=boxes.abrir(u,caixa(u,"epica")).premio;if(p.tipo==="hidra"&&p.valor>boxes.TETO_HIDRA_CONTA)grandes++;}}
  assert.ok(grandes<=boxes.TETO_HIDRA_GRANDE,"15 e 30 dias no mês: "+grandes);
});

test("dias da Box não sobrevivem à compra reembolsada, e contam uma vez no painel",()=>{
  const H=require("../src/hermes-licenca"),D=864e5,a=user(),agora=Date.now();
  const p=store.row("SELECT id FROM products WHERE slug LIKE 'hermes-%' AND slug!='hermes-max' LIMIT 1")?.id;
  const id=caixa(a,"rara");
  store.run("UPDATE boxes SET aberta_em=?,aberta_mes='2027-01',premio_tipo='hidra',premio_valor=3,premio=? WHERE id=?",agora,JSON.stringify({tipo:"hidra",valor:3}),id);
  const so=H.licenseOf(a,agora).endsAt;assert.ok(Math.abs(so-agora-3*D)<2000,"3 dias da Box");
  assert.equal(H.adminList({q:a,now:agora}).length,1);
  assert.ok(p,"produto hermes no banco");
  const cols=store.all("PRAGMA table_info(orders)").filter(c=>c.notnull&&c.dflt_value==null&&!c.pk).map(c=>c.name);
  const base={discord_id:a,product_id:p,status:"paid",paid_at:new Date(agora-1000).toISOString()};
  for(const c of cols)if(!(c in base))base[c]=c.includes("cents")?100:"x"+a;
  const o=store.run(`INSERT INTO orders(${Object.keys(base)}) VALUES(${Object.keys(base).map(()=>"?")})`,...Object.values(base)).lastInsertRowid;
  assert.ok(H.licenseOf(a,agora).endsAt>so+20*D,"compra soma com a Box");
  store.run("UPDATE orders SET status='refunded' WHERE id=?",o);
  assert.ok(Math.abs(H.licenseOf(a,agora).endsAt-so)<2000,"reembolsou: sobram só os dias da Box");
});
test("vale não limpa o aviso de depósito sem jogar, e segue quem recebeu o prêmio por doação",()=>{
  const F=require("../src/financeiro"),Q=require("../src/saque-na-hora"),a=user(),b=user(2000),c=user();darVale(a);
  store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,2000,'approved',datetime('now','-1 hours'),datetime('now','-1 hours'))",a);
  const p=acha(a,b,{valeA:true});const w=id=>({discord_id:id,created_at:store.row("SELECT datetime('now','+1 minutes') d").d});
  assert.ok(store.row("SELECT vale_id v FROM pv_jogadores WHERE partida_id=? AND discord_id=?",p.id,a).v,"a pagou com vale");
  assert.ok(F.sacouSemJogar(w(a)),"vale não é gasto");
  const lado=store.row("SELECT lado v FROM pv_jogadores WHERE partida_id=? AND discord_id=?",p.id,b).v;
  store.run("UPDATE pv_partidas SET status='finalizada',vencedor=?,finalizada_em=CURRENT_TIMESTAMP WHERE id=?",lado,p.id);
  const tem=id=>Q.avisos(w(id)).some(x=>x.code==="vale");
  assert.equal(tem(b),true);assert.equal(tem(c),false);
  store.run("INSERT INTO wallet_donations(from_id,to_id,amount_cents) VALUES(?,?,500)",b,c);assert.equal(tem(c),true,"recebeu de quem ganhou com vale");
});
test("capitão não paga a parte do time com vale",()=>{
  const a=user();darVale(a,2000);const t=cup(),r=sala(a,t);
  store.run("UPDATE tournaments SET players_per_team=4,mode='squad',fee_cents=2000 WHERE id=?",t.id);store.run("UPDATE squad_rooms SET pay_mode='captain' WHERE id=?",r.id);
  for(let i=0;i<3;i++)store.run("INSERT INTO squad_members(room_id,discord_id,slot) VALUES(?,?,?)",r.id,user(),i+2);
  assert.throws(()=>squads.pay(a,r.id,{vale:true}),/só a sua parte normal/);
  assert.equal(vales.livres(a).length,1,"vale intacto");
  store.run("UPDATE squad_rooms SET pay_mode='equal' WHERE id=?",r.id);assert.equal(squads.pay(a,r.id,{vale:true}).status,"paid","a parte normal (R$ 5) entra");
});

test("fundo: 60% do Passe Elite banca os vales e nunca passa disso",()=>{
  const livre0=vales.fundo().livre;assert.equal(livre0,0);
  const comprador=user(900000);let preso=vales.fundo().preso;
  const cols=store.all("PRAGMA table_info(passe_elite)").map(c=>c.name);
  const precisa=Math.ceil((preso+1000)/0.6);
  store.run(`INSERT INTO passe_elite(discord_id,amount_cents${cols.includes("temporada")?",temporada":""}) VALUES(?,?${cols.includes("temporada")?",'t1'":""})`,comprador,precisa);
  assert.ok(vales.fundo().livre>=1000&&vales.fundo().livre<1002);
  let soma=0;for(let k=0;k<20;k++){const u=user();for(let i=0;i<3;i++){const p=boxes.abrir(u,caixa(u,"rara")).premio;if(p.tipo==="vale")soma+=p.valor;}}
  assert.equal(soma,1000);assert.ok(vales.fundo().livre<200);
});

test("Box dos níveis do passe: uma por nível, a trilha Elite só com o passe; conferir de novo não cria outra",()=>{
  const a=user(5000),q=r=>store.row("SELECT COUNT(*) n FROM boxes WHERE discord_id=? AND raridade=?",a,r).n;
  store.run("INSERT INTO mission_claims(discord_id,mission_id,periodo,xp) VALUES(?,'x','sempre',2800)",a);
  assert.equal(boxes.conferir(a),8,"níveis 3, 5, 7, 10, 12, 15, 17 e 20");assert.equal(boxes.conferir(a),0);
  assert.equal(q("comum"),8);assert.equal(q("rara"),0);
  missions.comprarElite(a);assert.equal(boxes.conferir(a),7);assert.equal(q("epica"),1,"nível 20 do Elite");assert.equal(q("rara"),3);assert.equal(boxes.conferir(a),0);
});

test("Singularidade: uma por temporada, só pela organização, e dá o permanente",()=>{
  const a=user(),b=user();
  assert.throws(()=>boxes.entregar("1",a,"epica"),/Lendária ou Singularidade/);
  const id=boxes.entregar("1",a,"singularidade");
  assert.throws(()=>boxes.entregar("1",b,"singularidade"),/já foi entregue/);assert.throws(()=>boxes.entregar("1",a,"singularidade"));
  boxes.abrir(a,id);
  const H=require("../src/hermes-licenca");assert.ok(H.licenseOf(a).endsAt>=H.LIFETIME_END);
  assert.equal(require("../src/selo").verificado({discord_id:a}),"box","selo para sempre");
  assert.equal(missions.trava(a,"moldura","horizonte"),0);assert.equal(missions.trava(a,"titulo","antimateria"),0);assert.equal(missions.trava(b,"titulo","antimateria"),"caixa");
});

test("cupom da Box: só o dono usa, uma vez, e tela da Box carrega",()=>{
  const a=user(),b=user(),af=require("../src/afiliados-hh");
  boxes.abrir(a,caixa(a,"comum"));const p=boxes.abrir(a,caixa(a,"comum")).premio;assert.equal(p.tipo,"cupom");
  const c=store.row("SELECT * FROM cupons_conta WHERE discord_id=?",a),slug=store.row("SELECT slug FROM products WHERE price_cents>1000 LIMIT 1").slug;
  const q=af.quote(a,slug,c.codigo);assert.equal(q.discountPct,5);assert.ok(q.price<q.base);
  assert.match(af.quote(b,slug,c.codigo).error,/não encontrado/);
  const painel=boxes.painel(a);assert.equal(painel.cupons.length,1);assert.equal(painel.abertas.length,2);
});

test("o + ao lado do valor põe e tira o vale e o Sem Taxa",()=>{
  const {hubPage}=require("../web/components/valendo"),id=user(2000),s={userId:id,csrf:"x"};
  const abre=o=>hubPage(s,"el-rush",{modo:"1",valor:"5",saldo:2000,...o});
  let t=abre({});
  assert.match(t,/class="bh-lob-mais" data-pv-open="pv-itens"/);assert.match(t,/Ver Boxes/);assert.match(t,/Sem Taxa[\s\S]*Ver o passe/);
  darVale(id,200);assert.match(abre({}),/não cobre/);assert.doesNotMatch(abre({comVale:true}),/name="vale" value="1"/,"vale menor nunca vai com o Jogar");
  darVale(id,500);t=abre({});assert.match(t,/vale=1">Adicionar/);assert.doesNotMatch(t,/name="vale" value="1"/);
  t=abre({comVale:true});assert.match(t,/bh-lob-mais is-on/);assert.match(t,/name="vale" value="1"/);assert.match(t,/>Tirar</);
  assert.match(abre({modo:"2",comVale:true}),/Monte o squad primeiro/);
  const e=user(5000),se={userId:e,csrf:"x"},ve=o=>hubPage(se,"el-rush",{modo:"1",valor:"5",saldo:2000,...o});missions.comprarElite(e);
  t=ve({});assert.match(t,/Você tem 10/);assert.match(t,/semtaxa=1">Adicionar/);assert.doesNotMatch(t,/name="sem_taxa" value="1"/);
  t=ve({semTaxa:true});assert.match(t,/name="sem_taxa" value="1"/);assert.match(t,/bh-lob-mais is-on/);
  assert.doesNotMatch(ve({semTaxa:true,valor:"20"}),/name="sem_taxa" value="1"/,"acima de R$ 10 não entra");
});

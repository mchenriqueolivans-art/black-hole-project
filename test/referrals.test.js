"use strict";
// Programa de afiliados (dono, 2026-11-28): convite, níveis, recompensas, saque e a aba.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-aff-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const referrals=require("../src/referrals");
const requestContext=require("../src/request-context");
const convite=require("../src/convite");
const rank=require("../src/rank");
const {SENHA,comSenha}=require("./apoio-senha");

let n=0,tid=9000;
function user(name="Jogador"){
  const id=String(930000000000000000n+BigInt(++n));
  community.syncDiscordProfile({id,username:"aff"+n,global_name:name+" "+n});
  return id;
}
/** Simula um campeonato homologado em que a conta venceu todas as quedas: 4 partidas = Prata, +3 vitórias = Esmeralda... */
function vence(discordId,quedas){
  const t=++tid;
  const a=Number(store.run("INSERT INTO tournament_archive(tournament_id,game_id,title,starts_at,finished_at,total_teams,champion_team) VALUES(?,?,?,?,?,?,?)",
    t,"valorant","Copa "+t,"2026-11-01T20:00","2026-11-01T23:00",12,"T").lastInsertRowid);
  store.run("INSERT INTO tournament_archive_teams(archive_id,position,team_name,wins,rounds_played) VALUES(?,1,'T',?,?)",a,quedas,quedas);
  store.run("INSERT INTO tournament_archive_players(archive_id,position,discord_id,game_name,team_name,team_position,kills,deaths,games) VALUES(?,?,?,?,?,?,?,?,?)",a,1,discordId,"p","T",1,3,1,quedas);
}
/** Compra na loja paga com a carteira (sem taxa de pagamento): vira lucro do site depois de 7 dias. Devolve o pedido. */
function compra(discordId,cents,dias=8){
  const produto=store.row("SELECT id FROM products WHERE slug='hermes-30-dias'").id;
  return Number(store.run("INSERT INTO orders(product_id,discord_id,status,price_cents,payment_id,created_at,paid_at) VALUES(?,?,'paid',?,?,datetime('now',?),datetime('now',?))",
    produto,discordId,cents,"carteira-teste-"+(++tid),"-"+dias+" days","-"+dias+" days").lastInsertRowid);
}
/** Tudo que já foi pago por causa de um convidado (para quem convidou e para ele). */
const pagoPor=id=>Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM referral_rewards WHERE source_discord_id=?",id).v);
function convidado(){
  const inviter=user("Padrinho"),p=user("Convidado");
  assert.equal(referrals.attachReferral(p,referrals.inviteCode(inviter)),true);
  return {inviter,p};
}
const session=id=>({userId:id,csrf:"c".repeat(64),avatar:"",isAdmin:false,username:"Jogador"});
/** Simula inscrições pagas (gasto em centavos) por uma conta: uma sala confirmada com a parte dela paga. */
let cfg=null,camp=null,roomN=0;
function spend(discordId,cents){
  cfg=cfg||require("../src/config").config;
  camp=camp||store.createTournament({guildId:cfg.guildId,gameId:"superhero",ownerId:discordId,title:"Copa Elo",startsAt:"2026-11-20T22:00",mode:"squad",teamSize:2,capacity:200,feeCents:1000,rounds:1,vehicle:"Livre",first:"-",second:"-",mvp:"-",banner:null});
  const cap=user("Capitão");
  const rid=Number(store.run("INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status) VALUES(?,?,?,?,'confirmed')",camp.id,cap,"Cap","T"+(++roomN)).lastInsertRowid);
  const room=Number(store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code,status,prize_mode,registration_id) VALUES(?,?,?,?,'confirmed','equal',?)",camp.id,discordId,"T"+roomN,"E"+roomN+"X"+rid,rid).lastInsertRowid);
  store.run("INSERT INTO squad_members(room_id,discord_id,slot,pay_cents,paid_at) VALUES(?,?,1,?,CURRENT_TIMESTAMP)",room,discordId,cents);
}
function deposit(discordId,cents){
  store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,payment_id,approved_at) VALUES(?,?,'approved',?,CURRENT_TIMESTAMP)",discordId,cents,String(Date.now())+String(++roomN));
}

test("código de convite: 6 caracteres, estável e único por conta",()=>{
  const a=user(),b=user();
  const ca=referrals.inviteCode(a);
  assert.match(ca,/^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(referrals.inviteCode(a),ca,"o mesmo código sempre");
  assert.notEqual(referrals.inviteCode(b),ca);
  assert.equal(referrals.ownerOfCode(ca.toLowerCase()),a);
  assert.equal(referrals.ownerOfCode("ZZZZZZ"),null);
});

test("convite liga a conta nova uma única vez e nunca a própria conta",()=>{
  const inviter=user(),other=user(),fresh=user();
  const code=referrals.inviteCode(inviter);
  assert.equal(referrals.attachReferral(inviter,code),false,"não convida a si mesmo");
  assert.equal(referrals.attachReferral(fresh,code),true);
  assert.equal(referrals.attachReferral(fresh,referrals.inviteCode(other)),false,"não troca de padrinho");
  assert.equal(store.row("SELECT referred_by r FROM user_accounts WHERE discord_id=?",fresh).r,inviter);
});

// Bônus por elo com trava de lucro (dono, 2 Jan 2027: "de uma forma que é impossível dar prejuízo para o site").
test("convite: um bônus por elo de verdade, e dinheiro não compra elo",()=>{
  assert.deepEqual(convite.ELOS.map(e=>[e.name,e.voce,e.ele]),
    [["Prata",200,100],["Esmeralda",500,100],["Diamante",1000,200],["Vazio",2000,200],["Antimatéria",10000,500]]);
  assert.equal(convite.PARTE_PCT,30);assert.equal(convite.ESPERA_DIAS,7);
  const {inviter,p}=convidado();
  spend(p,500000);deposit(p,500000);compra(p,500000);referrals.syncPlayer(p);
  assert.equal(rank.de(p).name,"Sem classificação","dinheiro não dá rank");
  assert.equal(referrals.balance(inviter).earned,0,"gastou muito, mas não chegou em elo nenhum: nada");
});

test("convite: elo sem lucro não paga; com lucro paga os dois, uma vez só, e nunca passa de 30% do lucro",()=>{
  const {inviter,p}=convidado();
  vence(p,3);referrals.syncPlayer(p);
  assert.equal(rank.de(p).name,"Bronze");
  vence(p,1);referrals.syncPlayer(p);
  assert.equal(rank.de(p).name,"Prata");
  assert.equal(referrals.balance(inviter).earned,0,"subir jogando de graça não paga nada");
  compra(p,999);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,0,"30% de R$ 9,99 não cobre os R$ 3 do Prata");
  compra(p,1);referrals.syncPlayer(p);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,200,"Prata: R$ 2 para quem convidou");
  assert.equal(referrals.balance(p).earned,100,"o convidado também ganha");
  compra(p,100000,1);vence(p,23);referrals.syncPlayer(p);
  assert.equal(rank.de(p).name,"Antimatéria");
  assert.equal(pagoPor(p),300,"compra de ontem ainda está na espera de 7 dias");
  let lucro=1000;
  for(const cents of [1999,1,2000,9000,35000]){ // passa por cima e por baixo de cada degrau
    compra(p,cents);lucro+=cents;referrals.syncPlayer(p);referrals.syncPlayer(p);
    assert.ok(pagoPor(p)<=Math.floor(lucro*.3),`pago ${pagoPor(p)} com lucro ${lucro}`);
  }
  assert.equal(referrals.balance(inviter).earned,200+500+1000+2000,"até o Vazio; R$ 490 de lucro ainda não cobrem o Antimatéria");
  const {inviter:outro,p:q}=convidado();
  vence(q,27);compra(q,49333);referrals.syncPlayer(q);
  assert.equal(referrals.balance(outro).earned,3700,"falta 1 centavo de lucro para o Antimatéria");
  compra(q,1);referrals.syncPlayer(q);referrals.syncPlayer(q);
  assert.equal(referrals.balance(outro).earned,13700,"todos os elos: R$ 137");
  assert.equal(referrals.balance(q).earned,1100,"e o convidado, R$ 11");
});

test("convite: compra devolvida tira o bônus que ela pagou",()=>{
  const {inviter,p}=convidado();
  vence(p,7);
  compra(p,1000);const grande=compra(p,2000);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,700,"Prata e Esmeralda");
  store.run("UPDATE orders SET status='refunded' WHERE id=?",grande);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,200,"sai o do elo mais alto; o Prata continua coberto");
  assert.equal(referrals.balance(p).earned,100);
});

test("quem não entrou por convite não gera recompensa",()=>{
  const solo=user();vence(solo,27);compra(solo,100000);spend(solo,50000);deposit(solo,5000);
  assert.equal(referrals.syncPlayer(solo),0);
  assert.equal(referrals.balance(solo).earned,0);
});

test("saque via Pix: mínimo, saldo, um pedido aberto por vez e decisão no painel",()=>{
  const {inviter,p}=convidado(),pixKey="529.982.247-25";
  vence(p,12);compra(p,7000);referrals.syncPlayer(p);
  const bal=referrals.balance(inviter).available;
  assert.equal(bal,1700,"Prata, Esmeralda e Diamante");
  const pede=(amount,extra={})=>referrals.requestWithdrawal(inviter,{amount,pixKey,senha:SENHA,...extra});
  // Dono, 29 Dez 2026: sem CPF e senha de saque cadastrados, nada sai.
  assert.throws(()=>pede("10"),/Primeiro cadastre seu CPF e sua senha de saque/);
  comSenha(inviter,pixKey);
  assert.throws(()=>pede("10",{senha:undefined}),/Digite sua senha de saque/);
  assert.throws(()=>pede("10",{senha:"000000"}),/Senha errada/);
  assert.throws(()=>pede("4,99"),/mínimo/,"mínimo de R$ 5");
  assert.throws(()=>pede("99999"),/maior que o seu saldo/);
  assert.throws(()=>pede("10",{pixKey:"123"}),/chave Pix/);
  assert.throws(()=>pede("10",{pixKey:"111.444.777-35"}),/já está ligada ao CPF 529\.\*\*\*\.\*\*\*-25/,"só para o CPF da conta");
  assert.equal(referrals.balance(inviter).available,bal,"pedido recusado não mexe no saldo");
  const id=pede("10,00");
  assert.equal(referrals.balance(inviter).available,bal-1000);
  assert.throws(()=>pede("5"),/em andamento/);
  referrals.decideWithdrawal(id,"rejected","admin");
  assert.equal(referrals.balance(inviter).available,bal,"recusado volta ao saldo");
  const id2=pede("10");
  referrals.decideWithdrawal(id2,"paid","admin");
  assert.equal(referrals.balance(inviter).paid,1000);
  assert.throws(()=>referrals.decideWithdrawal(id2,"paid","admin"),/já foi resolvido/);
});

test("aba Afiliados: escada de ganhos, link, lista única de movimentações e saque",()=>{
  const {referralsPage}=require("../web/components/referrals");
  const inviter=user("Dono do link"),code=referrals.inviteCode(inviter);
  const p=user("Amigo");referrals.attachReferral(p,code);vence(p,7);compra(p,1234);
  const html=requestContext.run({session:session(inviter),path:"/afiliados"},()=>referralsPage(session(inviter)));
  assert.match(html,/data-aff-eye aria-pressed="false" aria-label="Esconder saldo"/,"olhinho para esconder o saldo");
  assert.match(html,/class="bh-aff-mask" aria-hidden="true">R\$ ••••</,"máscara do saldo");
  assert.match(html,new RegExp(`/c/${code}"`),"link de convite");
  assert.match(html,/Quanto você ganha por convidado/);
  const escada=/<ul class="bh-af-elos"[^>]*>([\s\S]*?)<\/ul>/.exec(html)[1];
  assert.deepEqual([...escada.matchAll(/<b>([^<]+)<\/b><em>\+ R\$\s?([\d.,]+)<\/em>/g)].map(m=>[m[1],m[2]]),
    [["Prata","2"],["Esmeralda","5"],["Diamante","10"],["Vazio","20"],["Antimatéria","100"]],"os valores da tela são os que o site paga");
  assert.doesNotMatch(html,/Histórico de convidados/,"uma lista só");
  assert.match(html,/Amigo \d+ entrou com o seu link/);
  assert.match(html,/Amigo \d+ chegou no Prata/);
  assert.doesNotMatch(html,/Amigo \d+ chegou no Esmeralda/,"o que ainda não foi pago não entra nas movimentações");
  assert.match(html,/data-aff-filter="convidado"/);assert.match(html,/data-aff-filter="saque"/);
  const conv=/<li class="bh-af-conv">[\s\S]*?<\/li>/.exec(html)[0]; // aba Convite mostra os convidados (dono, 2026-12-06)
  assert.match(conv,/1 de 5 bônus recebidos/);
  assert.match(conv,/class="is-pago"[^>]*title="Prata"/,"elo pago aceso");
  assert.match(conv,/class="is-espera"[^>]*title="Esmeralda"/,"chegou no elo, mas o lucro ainda não cobre");
  assert.match(conv,/Liberando <b>\+ R\$\s?5<\/b>/);
  assert.doesNotMatch(html,/12,34|em inscrições/,"não mostra quanto o convidado gastou nem quanto falta gastar");
  assert.match(html,/data-src="\/c\/[A-Z0-9]{6}\/qr\.svg"/,"QR do convite");
  // O saque abre a janela da carteira (a mesma do menu), que pede a senha de saque; abaixo do mínimo o botão fica travado.
  const sacar=x=>/<button [^>]*data-wallet-open data-wallet-tab="saq"[^>]*>Sacar via Pix</.exec(x)[0];
  assert.match(sacar(html),/ disabled>/,"R$ 2 não chega no mínimo de R$ 5");
  compra(p,2000);
  const comSaldo=requestContext.run({session:session(inviter),path:"/afiliados"},()=>referralsPage(session(inviter)));
  assert.doesNotMatch(sacar(comSaldo),/ disabled/,"R$ 7 já pode sacar");
  assert.match(html,/ui\/afiliados\.js/);
  assert.doesNotMatch(html,/ style="/,"sem style inline (CSP)");
});

test("menu do perfil: rank por partidas, sem dinheiro",()=>{
  const c=require("../web/components/index");
  const id=user();spend(id,4000);
  const menu=requestContext.run({session:session(id),path:"/"},()=>c.header());
  assert.match(menu,/class="bh-elo bh-elo--sem"/);
  assert.match(menu,/<progress class="bh-elo-bar" max="100" value="0"/);
  assert.match(menu,/<span>Falta 1 partida<\/span><b>Ferro<\/b>/);
  assert.doesNotMatch(menu,/R\$\s?(40|100),00/);
});

test("menu do perfil tem Afiliados",()=>{
  const c=require("../web/components/index");
  const id=user();
  const menu=requestContext.run({session:session(id),path:"/afiliados"},()=>c.header());
  assert.match(menu,/<a href="\/afiliados"[^>]*aria-current="page">Afiliados<\/a>/);
});

test("HTTP: /c/CODIGO guarda o convite por 30 dias; código desconhecido não; /afiliados pede login",async()=>{
  const inviter=user(),code=referrals.inviteCode(inviter);
  const server=require("../src/http").createHttp();
  await new Promise(r=>server.listening?r():server.once("listening",r));
  const base="http://127.0.0.1:"+server.address().port;
  try{
    const ok=await fetch(base+"/c/"+code.toLowerCase(),{redirect:"manual",signal:AbortSignal.timeout(5000)});
    assert.equal(ok.status,302);
    assert.match(ok.headers.get("set-cookie")||"",new RegExp(`^bh_ref=${code};.*Max-Age=2592000.*HttpOnly`));
    const bad=await fetch(base+"/c/ZZZZZZ",{redirect:"manual",signal:AbortSignal.timeout(5000)});
    assert.equal(bad.status,302);
    assert.equal(bad.headers.get("set-cookie"),null);
    const page=await fetch(base+"/afiliados",{redirect:"manual",signal:AbortSignal.timeout(5000)});
    assert.equal(page.status,302,"sem sessão vai para o login");
  }finally{server.close();}
});

test("QR do convite responde sem login",async()=>{
  const inviter=user(),code=referrals.inviteCode(inviter);
  const server=require("../src/http").createHttp();
  await new Promise(r=>server.listening?r():server.once("listening",r));
  const base="http://127.0.0.1:"+server.address().port;
  try{
    const svg=await fetch(base+"/c/"+code+"/qr.svg",{redirect:"manual",signal:AbortSignal.timeout(5000)});
    assert.equal(svg.status,200);assert.match(svg.headers.get("content-type"),/image\/svg\+xml/);
    const png=await fetch(base+"/c/"+code+"/qr.png",{redirect:"manual",signal:AbortSignal.timeout(5000)});
    assert.equal(png.status,200);assert.match(png.headers.get("content-disposition")||"",/convite-blackhole\.png/);
  }finally{server.close();}
});

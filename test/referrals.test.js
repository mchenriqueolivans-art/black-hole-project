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

let n=0,tid=9000;
function user(name="Jogador"){
  const id=String(930000000000000000n+BigInt(++n));
  community.syncDiscordProfile({id,username:"aff"+n,global_name:name+" "+n});
  return id;
}
/** Simula campeonatos homologados jogados por uma conta. */
function play(discordId,times){
  for(let i=0;i<times;i++){
    const t=++tid;
    const a=Number(store.run("INSERT INTO tournament_archive(tournament_id,game_id,title,starts_at,finished_at,total_teams,champion_team) VALUES(?,?,?,?,?,?,?)",
      t,"valorant","Copa "+t,"2026-11-01T20:00","2026-11-01T23:00",12,"X").lastInsertRowid);
    store.run("INSERT INTO tournament_archive_players(archive_id,position,discord_id,game_name,team_name,team_position,kills,deaths,games) VALUES(?,?,?,?,?,?,?,?,?)",a,1,discordId,"p","T",2,3,1,1);
  }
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

test("elo do jogador pelo gasto em inscrições: começa no Bronze, Ferro R$ 100, Ouro R$ 300, Diamante R$ 5.000",()=>{
  assert.deepEqual(referrals.LEVELS.map(l=>l.name),["Bronze","Ferro","Ouro","Diamante"]);
  assert.deepEqual(referrals.PLAYER_STEPS,[0,10000,30000,500000]);
  const p=user();
  assert.equal(referrals.playerElo(p).name,"Bronze","todo mundo começa no Bronze");
  assert.equal(referrals.playerElo(p).pct,0);
  spend(p,4000);
  assert.deepEqual(referrals.playerElo(p),{level:0,name:"Bronze",key:"bronze",pct:40,next:"Ferro"});
  spend(p,6000);assert.equal(referrals.playerElo(p).name,"Ferro");
  spend(p,20000);assert.equal(referrals.playerElo(p).name,"Ouro");
  spend(p,470000);assert.equal(referrals.playerElo(p).name,"Diamante");assert.equal(referrals.playerElo(p).next,null);
});

test("afiliado: R$ 4 no depósito de R$ 20 e R$ 10 / R$ 20 / R$ 100 em Ferro / Ouro / Diamante, uma vez só",()=>{
  assert.deepEqual(referrals.AFFILIATE_REWARD,[400,1000,2000,10000]);
  const inviter=user("Padrinho"),code=referrals.inviteCode(inviter);
  const p=user("Convidado");referrals.attachReferral(p,code);
  deposit(p,1500);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,0,"depósito abaixo de R$ 20: nada");
  deposit(p,500);referrals.syncPlayer(p);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,400,"somou R$ 20: R$ 4");
  spend(p,9999);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,400,"ainda Bronze");
  spend(p,1);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,1400,"Ferro: + R$ 10");
  assert.equal(referrals.balance(p).earned,referrals.PLAYER_REWARD[0],"o convidado também ganha");
  spend(p,490000);referrals.syncPlayer(p);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,400+1000+2000+10000,"Ouro e Diamante");
});

test("quem não entrou por convite não gera recompensa",()=>{
  const solo=user();spend(solo,50000);deposit(solo,5000);
  assert.equal(referrals.syncPlayer(solo),0);
  assert.equal(referrals.balance(solo).earned,0);
});

test("saque via Pix: mínimo, saldo, um pedido aberto por vez e decisão no painel",()=>{
  const inviter=user(),code=referrals.inviteCode(inviter);
  for(let i=0;i<2;i++){const x=user();referrals.attachReferral(x,code);spend(x,10000);referrals.syncPlayer(x);}
  const bal=referrals.balance(inviter).available;
  assert.ok(bal>=1000,"saldo suficiente para o teste");
  assert.throws(()=>referrals.requestWithdrawal(inviter,{amount:"5",pixKey:"529.982.247-25"}),/mínimo/);
  assert.throws(()=>referrals.requestWithdrawal(inviter,{amount:"99999",pixKey:"529.982.247-25"}),/maior que o seu saldo/);
  assert.throws(()=>referrals.requestWithdrawal(inviter,{amount:"10",pixKey:"x"}),/chave Pix/);
  const id=referrals.requestWithdrawal(inviter,{amount:"10,00",pixKey:"529.982.247-25"});
  assert.equal(referrals.balance(inviter).available,bal-1000);
  assert.throws(()=>referrals.requestWithdrawal(inviter,{amount:"10",pixKey:"529.982.247-25"}),/em andamento/);
  referrals.decideWithdrawal(id,"rejected","admin");
  assert.equal(referrals.balance(inviter).available,bal,"recusado volta ao saldo");
  const id2=referrals.requestWithdrawal(inviter,{amount:"10",pixKey:"529.982.247-25"});
  referrals.decideWithdrawal(id2,"paid","admin");
  assert.equal(referrals.balance(inviter).paid,1000);
  assert.throws(()=>referrals.decideWithdrawal(id2,"paid","admin"),/já foi resolvido/);
});

test("aba Afiliados: escada de ganhos, link, lista única de movimentações e saque",()=>{
  const {referralsPage}=require("../web/components/referrals");
  const inviter=user("Dono do link"),code=referrals.inviteCode(inviter);
  const p=user("Amigo");referrals.attachReferral(p,code);spend(p,10000);deposit(p,2000);
  const html=requestContext.run({session:session(inviter),path:"/afiliados"},()=>referralsPage(session(inviter)));
  assert.match(html,/data-aff-eye aria-pressed="false" aria-label="Esconder saldo"/,"olhinho para esconder o saldo");
  assert.match(html,/class="bh-aff-mask" aria-hidden="true">R\$ ••••</,"máscara do saldo");
  assert.match(html,new RegExp(`/c/${code}"`),"link de convite");
  assert.match(html,/Quanto você ganha por convidado/);assert.match(html,/\+ R\$\s?100,00/,"Diamante paga R$ 100");
  assert.doesNotMatch(html,/Histórico de convidados/,"uma lista só");
  assert.match(html,/Amigo \d+ entrou com o seu link/);
  assert.match(html,/Amigo \d+ chegou em Ferro/);assert.match(html,/Amigo \d+ depositou R\$\s?20,00/);
  assert.match(html,/data-aff-filter="convidado"/);assert.match(html,/data-aff-filter="saque"/);
  assert.match(html,/class="bh-aff-inv"/,"aba Convite mostra os convidados (dono, 2026-12-06)");
  assert.match(html,/bh-aff-dot bh-aff-dot--ferro is-on/,"bolinha do Ferro acesa para quem chegou");
  assert.doesNotMatch(html.slice(html.indexOf("data-aff>"),html.indexOf('id="aff-qr"')),/Hidra/,"Hidra fora da página por enquanto");
  assert.doesNotMatch(html,/R\$\s?(300,00|5\.000,00)|em inscrições/,"não mostra quanto falta gastar para cada elo");
  assert.match(html,/data-src="\/c\/[A-Z0-9]{6}\/qr\.svg"/,"QR do convite");
  assert.match(html,/action="\/afiliados\/saque"/);
  assert.match(html,/ui\/afiliados\.js/);
  assert.doesNotMatch(html,/ style="/,"sem style inline (CSP)");
});

test("menu do perfil: barrinha de elo em %",()=>{
  const c=require("../web/components/index");
  const id=user();spend(id,4000);
  const menu=requestContext.run({session:session(id),path:"/"},()=>c.header());
  assert.match(menu,/class="bh-elo bh-elo--bronze"/);
  assert.match(menu,/<progress class="bh-elo-bar" max="100" value="40"/);
  assert.match(menu,/<span>40%<\/span><b>Ferro<\/b>/);
  assert.doesNotMatch(menu,/R\$\s?(40|100),00/,"só %, sem valores");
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

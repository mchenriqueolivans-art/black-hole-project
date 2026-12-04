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
const session=id=>({userId:id,csrf:"c".repeat(64),avatar:"",isAdmin:false});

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

test("níveis: jogador por campeonatos, afiliado por convidados ativos",()=>{
  assert.deepEqual(referrals.LEVELS.map(l=>l.name),["Bronze","Ferro","Ouro","Diamante"]);
  assert.equal(referrals.levelFor(9,referrals.PLAYER_STEPS),0);
  assert.equal(referrals.levelFor(10,referrals.PLAYER_STEPS),1);
  assert.equal(referrals.levelFor(50,referrals.PLAYER_STEPS),3);
  const inviter=user(),code=referrals.inviteCode(inviter);
  const a=user(),b=user();referrals.attachReferral(a,code);referrals.attachReferral(b,code);
  assert.equal(referrals.activeInvitees(inviter),0,"convidado sem campeonato não conta");
  play(a,1);
  assert.equal(referrals.activeInvitees(inviter),1);
});

test("convidado sobe de nível: afiliado e jogador ganham, uma vez só por nível",()=>{
  const inviter=user("Padrinho"),code=referrals.inviteCode(inviter);
  const p=user("Convidado");referrals.attachReferral(p,code);
  play(p,9);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,0,"ainda Bronze: nada");
  play(p,1);referrals.syncPlayer(p);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,referrals.AFFILIATE_REWARD[0][0],"chegou em Ferro: valor do afiliado Bronze");
  assert.equal(referrals.balance(p).earned,referrals.PLAYER_REWARD[0],"o convidado também ganha");
  play(p,15);referrals.syncPlayer(p);
  assert.equal(referrals.balance(inviter).earned,referrals.AFFILIATE_REWARD[0][0]+referrals.AFFILIATE_REWARD[0][1]);
  assert.equal(store.row("SELECT COUNT(*) n FROM referral_rewards WHERE source_discord_id=?",p).n,4,"2 níveis × (afiliado + jogador)");
});

test("quem não entrou por convite não gera recompensa",()=>{
  const solo=user();play(solo,12);
  assert.equal(referrals.syncPlayer(solo),0);
  assert.equal(referrals.balance(solo).earned,0);
});

test("nível de afiliado maior paga mais pela mesma subida",()=>{
  const inviter=user("Afiliado Ferro"),code=referrals.inviteCode(inviter);
  for(let i=0;i<5;i++){const x=user();referrals.attachReferral(x,code);play(x,1);}
  assert.equal(referrals.affiliateLevel(inviter),1,"5 convidados ativos: Ferro");
  const star=user();referrals.attachReferral(star,code);play(star,10);referrals.syncPlayer(star);
  assert.equal(store.row("SELECT amount_cents v FROM referral_rewards WHERE kind='affiliate' AND source_discord_id=?",star).v,referrals.AFFILIATE_REWARD[1][0]);
});

test("saque via Pix: mínimo, saldo, um pedido aberto por vez e decisão no painel",()=>{
  const inviter=user(),code=referrals.inviteCode(inviter);
  for(let i=0;i<4;i++){const x=user();referrals.attachReferral(x,code);play(x,50);referrals.syncPlayer(x);}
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

test("aba Afiliados: carteira com olhinho, link, níveis e saque",()=>{
  const {referralsPage}=require("../web/components/referrals");
  const inviter=user("Dono do link"),code=referrals.inviteCode(inviter);
  const p=user("Amigo");referrals.attachReferral(p,code);play(p,10);
  const html=requestContext.run({session:session(inviter),path:"/afiliados"},()=>referralsPage(session(inviter)));
  assert.match(html,/data-aff-eye aria-pressed="false" aria-label="Esconder saldo"/,"olhinho para esconder o saldo");
  assert.match(html,/class="bh-aff-mask" aria-hidden="true">R\$ ••••</,"máscara do saldo");
  assert.match(html,new RegExp(`/c/${code}"`),"link de convite");
  assert.match(html,/class="bh-aff-steps"/,"escada de níveis");assert.match(html,/Você está aqui/);
  assert.doesNotMatch(html,/Você como jogador/,"nível de jogador saiu da aba (foi para o Meu perfil)");
  assert.match(html,/Histórico de convidados/);assert.match(html,/data-aff-guest="ativo"/,"amigo que jogou é ativo");
  assert.match(html,/10\/25 campeonatos para Ouro/,"progresso do convidado");
  assert.match(html,/data-aff-filter="novo"/);assert.match(html,/data-src="\/c\/[A-Z0-9]{6}\/qr\.svg"/,"QR do convite");
  assert.match(html,/Subiu para Ferro/,"movimentação da subida do convidado");
  assert.match(html,/action="\/afiliados\/saque"/);
  assert.match(html,/ui\/afiliados\.js/);
  assert.doesNotMatch(html,/ style="/,"sem style inline (CSP)");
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

test("Meu perfil mostra o nível de jogador; QR do convite responde sem login",async()=>{
  const {playerLevelCard}=require("../web/components/referrals");
  const p=user("Jogador");play(p,3);
  const card=playerLevelCard(p);
  assert.match(card,/Nível de jogador/);assert.match(card,/3 campeonatos · faltam 7 para Ferro/);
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

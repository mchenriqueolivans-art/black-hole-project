"use strict";
// Fora do teste local (sem BH_PAGAMENTO_SIMULADO), a parte da inscrição é paga de verdade (dono, 12 Dez 2026):
// com o saldo da carteira ou por Pix (depósito do valor exato que paga a parte quando cai). Sem saldo, nada é cobrado.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-sala2-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
delete process.env.BH_PAGAMENTO_SIMULADO;
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const squads=require("../src/squads");
const referrals=require("../src/referrals");
const wallet=require("../src/wallet");

function room(captain,tid,name){
  const game=store.tournament(tid).game_id;
  if(!community.inGuildOfGame(String(captain),game))community.createGuild(String(captain),"Guilda "+String(captain).slice(-7),"G"+String(captain).slice(-4),"",game);
  return squads.createRoom(captain,tid,name);
}
function cup(title,fee=500){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title,startsAt:"2027-12-05T20:00",
    mode:"solo",teamSize:1,capacity:4,feeCents:fee,rounds:3});
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
  return store.tournament(t.id);
}
const deposit=(id,cents)=>store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,payment_id,approved_at) VALUES(?,?,'approved',?,CURRENT_TIMESTAMP)",id,cents,"t-"+id+"-"+cents);
const saldo=id=>referrals.balance(id).available;

test("sem saldo não cobra nada; com saldo paga na hora e confirma o time",()=>{
  assert.equal(config.simulatedPayments,false);
  const id="950000000000000001";
  community.syncDiscordProfile({id,username:"solo",global_name:"Solo"});
  const t=cup("Copa Paga");
  const r=room(id,t.id,"Solo");
  squads.setPrize(id,r.id,"equal");
  assert.throws(()=>squads.pay(id,r.id),/Saldo insuficiente/);
  assert.equal(store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=?",t.id).n,0);
  deposit(id,800);
  assert.equal(saldo(id),800);
  const out=squads.pay(id,r.id);
  assert.equal(out.status,"paid");
  assert.equal(saldo(id),300,"desconta só a parte");
  assert.equal(store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=? AND status='confirmed'",t.id).n,1,"time confirmado");
  assert.throws(()=>squads.pay(id,r.id),/j\u00e1 confirmada/,"sala confirmada n\u00e3o paga de novo");
  assert.equal(saldo(id),300,"não cobra duas vezes");
  // Cancelar dentro da janela: o valor volta para a carteira.
  squads.cancelRegistration(id,r.id,{});
  assert.equal(saldo(id),800,"devolvido na carteira");
  assert.equal(store.row("SELECT status FROM squad_payments WHERE room_id=?",r.id).status,"refunded");
});

test("Pix: o depósito da sala, ao cair, paga a parte sozinho",()=>{
  const id="950000000000000002";
  community.syncDiscordProfile({id,username:"pix",global_name:"Pix"});
  const t=cup("Copa Pix",700);
  const r=room(id,t.id,"PixTeam");
  squads.setPrize(id,r.id,"equal");
  // MP desligado neste teste: o checkout não abre, nada é gravado como pago.
  return squads.payWithPix(id,r.id).then(()=>assert.fail("não devia abrir"),e=>{
    assert.match(String(e.message),/Pagamentos desativados/);
    const dep=store.row("SELECT * FROM wallet_deposits WHERE discord_id=? ORDER BY id DESC LIMIT 1",id);
    assert.equal(dep.room_id,r.id);assert.equal(dep.amount_cents,700);
    // Webhook confirma o Pix (mesmo valor, BRL, modo certo): saldo entra e a parte é paga.
    const res=wallet.applyVerifiedDeposit({id:987654,external_reference:"wc-dep-"+dep.id,status:"approved",transaction_amount:7,currency_id:"BRL",
      live_mode:config.mpCredentialMode==="production",collector_id:config.mpCollectorId||undefined});
    assert.equal(res.kind,"deposit-credited");
    assert.equal(saldo(id),0,"o Pix virou a inscrição");
    assert.ok(store.row("SELECT paid_at FROM squad_members WHERE room_id=? AND discord_id=?",r.id,id).paid_at,"parte paga");
    assert.equal(store.row("SELECT status FROM registrations WHERE tournament_id=?",t.id).status,"confirmed");
  });
});

test("recusado pela organização: o que foi pago volta para a carteira",()=>{
  const id="950000000000000003";
  community.syncDiscordProfile({id,username:"rec",global_name:"Rec"});
  const t=cup("Copa Recusa",300);
  const r=room(id,t.id,"Recusa");
  squads.setPrize(id,r.id,"equal");
  deposit(id,300);
  squads.pay(id,r.id);
  assert.equal(saldo(id),0);
  squads.adminRefuse({roomId:r.id},"1");
  assert.equal(saldo(id),300);
});

test("campeonato cancelado devolve; excluir com inscrição paga é recusado",()=>{
  const id="950000000000000004";
  community.syncDiscordProfile({id,username:"can",global_name:"Can"});
  const t=cup("Copa Cancela",400);
  const r=room(id,t.id,"Cancela");
  squads.setPrize(id,r.id,"equal");
  deposit(id,400);
  squads.pay(id,r.id);
  assert.equal(saldo(id),0);
  assert.throws(()=>store.deleteTournament(t.id,"1"),/carteira/);
  store.updateStatus(t.id,"cancelled","1");
  assert.equal(saldo(id),400,"cancelado devolve");
});

test("estorno do Pix da inscrição: a parte volta a ficar em aberto e o time sai da lista",()=>{
  const id="950000000000000005";
  community.syncDiscordProfile({id,username:"est",global_name:"Est"});
  const t=cup("Copa Estorno",600);
  const r=room(id,t.id,"Estorno");
  squads.setPrize(id,r.id,"equal");
  store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,room_id) VALUES(?,?,?)",id,600,r.id);
  const dep=store.row("SELECT * FROM wallet_deposits WHERE discord_id=? ORDER BY id DESC LIMIT 1",id);
  const pay={id:555111,external_reference:"wc-dep-"+dep.id,transaction_amount:6,currency_id:"BRL",live_mode:config.mpCredentialMode==="production",collector_id:config.mpCollectorId||undefined};
  wallet.applyVerifiedDeposit({...pay,status:"approved"});
  assert.equal(store.row("SELECT status FROM registrations WHERE tournament_id=?",t.id).status,"confirmed");
  wallet.applyVerifiedDeposit({...pay,status:"charged_back"});
  assert.equal(saldo(id),0,"saldo não fica negativo");
  assert.equal(store.row("SELECT status FROM registrations WHERE tournament_id=?",t.id).status,"cancelled","time sai da lista");
  assert.equal(store.row("SELECT paid_at FROM squad_members WHERE room_id=? AND discord_id=?",r.id,id).paid_at,null,"parte em aberto");
  assert.equal(store.row("SELECT status FROM squad_rooms WHERE id=?",r.id).status,"open","sala volta a montar");
});

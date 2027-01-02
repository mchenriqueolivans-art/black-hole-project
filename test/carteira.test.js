"use strict";
// Carteira (dono, 2026-12-03): depósito por Pix, saque e histórico de partidas.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-wallet-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const wallet=require("../src/wallet");
const referrals=require("../src/referrals");
const mp=require("../src/mercadopago");
const {SENHA,comSenha}=require("./apoio-senha");

let n=0;
const user=()=>{const id="64000000000000"+(1000+(++n));community.syncDiscordProfile({id,username:"w"+n,global_name:"Carteira "+n});return id;};
const fakeMp={checkoutDeposit:async dep=>({preferenceId:"pref-"+dep.id,url:"https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref-"+dep.id})};
const pay=(dep,extra={})=>({id:9000+dep,external_reference:"wc-dep-"+dep,status:"approved",transaction_amount:50,currency_id:"BRL",live_mode:false,...extra});
// Depósito só pode ser sacado depois da carência (WALLET_HOLD_DAYS, padrão 7): aqui o depósito "envelhece".
const aged=dep=>store.run("UPDATE wallet_deposits SET approved_at=datetime('now','-8 days') WHERE id=?",dep);

test("depósito: só entra no saldo depois do Pix confirmado, uma vez só, e sai se for estornado",async()=>{
  const me=user();
  await assert.rejects(wallet.startDeposit(me,"2",{mp:fakeMp}),/mínimo/);
  await assert.rejects(wallet.startDeposit(me,"abc",{mp:fakeMp}),/Valor inválido/);
  await assert.rejects(wallet.startDeposit(me,"5000",{mp:fakeMp}),/máximo/);
  const r=await wallet.startDeposit(me,"50,00",{mp:fakeMp});
  assert.match(r.url,/^https:\/\//);
  assert.equal(referrals.balance(me).available,0,"pendente não conta");
  assert.equal(wallet.applyVerifiedDeposit(pay(r.id,{transaction_amount:5})).kind,"review","valor diferente vai para revisão");
  const r2=await wallet.startDeposit(me,"50",{mp:fakeMp});
  assert.equal(wallet.applyVerifiedDeposit(pay(r2.id)).kind,"deposit-credited");
  assert.equal(wallet.applyVerifiedDeposit(pay(r2.id)).kind,"unchanged","webhook repetido não soma de novo");
  assert.equal(referrals.balance(me).available,5000);
  assert.equal(wallet.applyVerifiedDeposit(pay(r2.id,{id:12345})).kind,"review","segundo pagamento no mesmo pedido");
  assert.equal(wallet.applyVerifiedDeposit(pay(r2.id,{status:"refunded"})).kind,"deposit-reversed");
  assert.equal(referrals.balance(me).available,0,"estorno tira o valor");
  assert.equal(wallet.applyVerifiedDeposit({...pay(r2.id),external_reference:"wc-reg-1"}).kind,"ignored");
});

test("preferência do depósito: só Pix, referência wc-dep e volta para a carteira",()=>{
  const p=mp.buildDepositPreference({id:7,amount_cents:2550});
  assert.equal(p.body.external_reference,"wc-dep-7");
  assert.equal(p.body.items[0].unit_price,25.5);
  assert.ok(p.body.payment_methods.excluded_payment_types.some(x=>x.id==="credit_card"));
  assert.match(p.body.back_urls.success,/carteira=deposito/);
});

test("saque: até o saldo, um pedido por vez, e a carteira mostra o pedido em andamento",async()=>{
  const me=user();
  const r=await wallet.startDeposit(me,"30",{mp:fakeMp});
  wallet.applyVerifiedDeposit(pay(r.id,{transaction_amount:30}));
  aged(r.id);
  assert.throws(()=>wallet.withdraw(me,{amount:"20",pixKey:"529.982.247-25"}),/cadastre seu CPF e sua senha/);
  comSenha(me,"529.982.247-25");
  assert.throws(()=>wallet.withdraw(me,{amount:"40",pixKey:"529.982.247-25",senha:SENHA}),/maior que o seu saldo/);
  assert.throws(()=>wallet.withdraw(me,{amount:"4,99",pixKey:"529.982.247-25",senha:SENHA}),/mínimo/);
  wallet.withdraw(me,{amount:"20",pixKey:"529.982.247-25",senha:SENHA});
  assert.throws(()=>wallet.withdraw(me,{amount:"10",pixKey:"529.982.247-25",senha:SENHA}),/já tem um saque/);
  const s=wallet.summary(me);
  assert.equal(s.available,1000);
  assert.equal(s.pendingWithdrawal.amount_cents,2000);
  assert.equal(s.cpf,"529.***.***-25","CPF ligado à conta, mascarado");
});

test("histórico: campeão ganha a parte do prêmio menos a inscrição; quem perdeu fica com o − da inscrição",()=>{
  const owner=user();
  const t=store.createTournament({guildId:config.guildId,gameId:"superhero",ownerId:owner,title:"Copa da Carteira",startsAt:"2026-11-20T22:00",mode:"squad",teamSize:2,capacity:8,feeCents:1000,rounds:1,vehicle:"Livre",first:"R$ 100,00",second:"R$ 40",mvp:"-",banner:null});
  // Campeonato pago não abre sem o Mercado Pago homologado: aqui só importa o resultado.
  const team=(name,mode)=>{
    const ids=[user(),user()];
    const rid=Number(store.run("INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status) VALUES(?,?,?,?,'confirmed')",t.id,ids[0],"Cap",name).lastInsertRowid);
    ids.forEach((d,k)=>store.run("INSERT INTO players(registration_id,game_name,role,discord_id) VALUES(?,?,?,?)",rid,name+k,"jogador",d));
    const room=Number(store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code,status,prize_mode,registration_id) VALUES(?,?,?,?,'confirmed',?,?)",t.id,ids[0],name,"C"+rid+"X"+n,mode,rid).lastInsertRowid);
    ids.forEach((d,k)=>store.run("INSERT INTO squad_members(room_id,discord_id,slot,pay_cents,paid_at) VALUES(?,?,?,500,CURRENT_TIMESTAMP)",room,d,k+1));
    return {rid,ids};
  };
  const a=team("Alfa","equal"),b=team("Beta","captain");
  store.run("UPDATE tournaments SET status='closed' WHERE id=?",t.id);
  store.saveRound(t.id,1,[{registrationId:a.rid,placement:1,kills:"5",players:[]},{registrationId:b.rid,placement:2,kills:"2",players:[]}],owner);
  let m=wallet.matches(a.ids[0])[0];
  assert.equal(m.result,"Em andamento · 1º agora");
  assert.equal(m.net,-500,"antes da final, só a inscrição");
  store.publishFinal(t.id,owner);
  m=wallet.matches(a.ids[1])[0];
  assert.equal(m.result,"1º lugar");
  assert.equal(m.prize,5000,"metade de R$ 100 (divisão igual)");
  assert.equal(m.net,4500);
  assert.equal(wallet.matches(b.ids[0])[0].net,4000-500,"2º lugar: capitão leva tudo");
  assert.equal(wallet.matches(b.ids[1])[0].net,-500,"não capitão no modo capitão");
  assert.equal(wallet.summary(a.ids[0]).matches.length,1);
});

test("saque: o jogador cancela o próprio pedido em andamento (antes do Cofre travar) e o valor volta ao saldo",async()=>{
  const me=user(),other=user();
  const r=await wallet.startDeposit(me,"30",{mp:fakeMp});
  wallet.applyVerifiedDeposit(pay(r.id,{transaction_amount:30}));
  aged(r.id);
  comSenha(me,"111.444.777-35");
  const {id}=wallet.withdraw(me,{amount:"25",pixKey:"111.444.777-35",senha:SENHA});
  assert.equal(wallet.summary(me).available,500);
  assert.throws(()=>wallet.cancelWithdrawal(other,id),/não pode mais ser cancelado/,"só o dono cancela");
  wallet.cancelWithdrawal(me,id);
  const s=wallet.summary(me);
  assert.equal(s.available,3000,"valor voltou");
  assert.equal(s.pendingWithdrawal,null);
  assert.equal(s.withdrawals[0].status,"cancelled");
  assert.equal(s.withdrawals[0].pix_key,"111.***.***-35","CPF mascarado");
  assert.throws(()=>wallet.cancelWithdrawal(me,id),/não pode mais/);
  assert.throws(()=>referrals.decideWithdrawal(id,"paid","admin"),/já foi resolvido/,"painel não paga saque cancelado");
});

test("saque só por CPF válido, um CPF por conta e o mesmo CPF não serve para outra conta",async()=>{
  const a=user(),b=user();
  for(const who of [a,b]){const r=await wallet.startDeposit(who,"50",{mp:fakeMp});wallet.applyVerifiedDeposit(pay(r.id));aged(r.id);}
  assert.throws(()=>comSenha(a,"meu@email.com"),/CPF válido/,"e-mail não");
  assert.throws(()=>comSenha(a,"111.111.111-11"),/CPF válido/,"CPF inválido");
  comSenha(a,"390.533.447-05");
  assert.throws(()=>wallet.withdraw(a,{amount:"10",pixKey:"111.111.111-11",senha:SENHA}),/CPF válido/,"CPF inválido também não no saque");
  const {id}=wallet.withdraw(a,{amount:"10",pixKey:"390.533.447-05",senha:SENHA});
  wallet.cancelWithdrawal(a,id);
  assert.throws(()=>wallet.withdraw(a,{amount:"10",pixKey:"529.982.247-25",senha:SENHA}),/já está ligada ao CPF 390\.\*\*\*/,"conta presa ao primeiro CPF");
  wallet.withdraw(a,{amount:"10",pixKey:"",senha:SENHA});
  assert.equal(wallet.summary(a).withdrawals[0].pix_key,"390.***.***-05","sem digitar, usa o CPF ligado");
  assert.throws(()=>comSenha(b,"39053344705"),/outra conta/);
  comSenha(b);
  assert.throws(()=>wallet.withdraw(b,{amount:"10",pixKey:"39053344705",senha:SENHA}),/ligada ao CPF/,"nem com senha própria saca para o CPF do outro");
});

test("depositar e sacar: só a lista liberada (dono + ADM), os outros só veem",()=>{
  const old=process.env.WALLET_PIX_IDS;
  const outro=user();
  delete process.env.WALLET_PIX_IDS;
  assert.equal(wallet.canMove("1005627760485597236"),true,"dono");
  assert.equal(wallet.canMove(outro),false);
  assert.throws(()=>wallet.requireMove(outro),e=>e.status===403);
  assert.equal(wallet.summary(outro).canMove,false);
  process.env.WALLET_PIX_IDS="  "+outro+" ,lixo";
  assert.equal(wallet.canMove(outro),true,"WALLET_PIX_IDS troca a lista");
  assert.equal(wallet.canMove("1005627760485597236"),false);
  process.env.WALLET_PIX_IDS="*";
  assert.equal(wallet.canMove(outro),true,"* abre para todas as contas");
  assert.equal(wallet.canMove("1005627760485597236"),true);
  assert.equal(wallet.canMove(""),false,"sem conta n\u00e3o movimenta");
  assert.equal(wallet.canMove("abc"),false);
  process.env.WALLET_PIX_IDS="'*'";
  assert.equal(wallet.canMove(outro),true,"aspas da Square n\u00e3o atrapalham");
  if(old===undefined)delete process.env.WALLET_PIX_IDS;else process.env.WALLET_PIX_IDS=old;
});

test("pagar com a carteira: desconta o saldo, cria pedido pago e o estorno devolve",async()=>{
  const me=user();
  const licensing=require("../src/licensing");
  if(!licensing.product("hermes-15-dias"))licensing.createProduct({slug:"hermes-15-dias",name:"Hermes Optimizer · 15 dias",priceCents:2190});
  const allowed=slug=>/^hermes-/.test(slug);
  assert.throws(()=>wallet.buyWithWallet(me,"hermes-15-dias",{allowed}),/Saldo insuficiente/);
  const r=await wallet.startDeposit(me,"25",{mp:fakeMp});
  wallet.applyVerifiedDeposit(pay(r.id,{transaction_amount:25}));
  assert.throws(()=>wallet.buyWithWallet(me,"hermes-15-dias",{allowed:()=>false}),/indisponível/);
  const got=wallet.buyWithWallet(me,"hermes-15-dias",{allowed});
  assert.equal(referrals.balance(me).available,2500-2190);
  assert.equal(licensing.order(got.order).status,"paid");
  assert.throws(()=>wallet.buyWithWallet(me,"hermes-15-dias",{allowed}),/Saldo insuficiente/,"não compra de novo sem saldo");
  licensing.revokeForOrder(got.order);
  assert.equal(referrals.balance(me).available,2500,"estorno devolve o saldo");
});

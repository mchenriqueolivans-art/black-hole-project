"use strict";
// Segurança do dinheiro (2026-12-06): saque travado no Cofre antes do Pix manual, carência do
// depósito para saque, estorno que recusa saques abertos e depósito em análise conferido no Mercado Pago.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-saque-"));
process.env.DB_PATH=path.join(temp,"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
delete process.env.WALLET_HOLD_DAYS;delete process.env.SAQUE_NA_HORA;delete process.env.SENHA_SAQUE_ESPERA_HORAS;delete process.env.COFRE_IDS;delete process.env.COFRE_REDEFINIR_SENHA;
const store=require("../src/store");
const community=require("../src/community");
const wallet=require("../src/wallet");
const referrals=require("../src/referrals");
const cofre=require("../src/cofre");
const licensing=require("../src/licensing");
const {SENHA:SAQUE,cpf,comSenha}=require("./apoio-senha");

const DONO="1005627760485597236",SENHA="Cofre-Seguro-2026!";
let n=0;
const user=()=>{const id="65000000000000"+(1000+(++n));community.syncDiscordProfile({id,username:"s"+n,global_name:"Seg "+n});return id;};
const fakeMp={checkoutDeposit:async dep=>({preferenceId:"pref-"+dep.id,url:"https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref-"+dep.id})};
const pay=(dep,extra={})=>({id:9000+dep,external_reference:"wc-dep-"+dep,status:"approved",transaction_amount:50,currency_id:"BRL",live_mode:false,...extra});
const aged=dep=>store.run("UPDATE wallet_deposits SET approved_at=datetime('now','-8 days') WHERE id=?",dep);
async function deposit(who,reais,{old=true}={}){
  const r=await wallet.startDeposit(who,String(reais),{mp:fakeMp});
  assert.equal(wallet.applyVerifiedDeposit(pay(r.id,{transaction_amount:reais})).kind,"deposit-credited");
  if(old)aged(r.id);
  return r.id;
}
const code=fn=>{try{fn();}catch(e){return e.code||e.message;}return "ok";};
const status=id=>store.row("SELECT * FROM referral_withdrawals WHERE id=?",id);
const audited=event=>store.row("SELECT 1 x FROM audit_logs WHERE event=?",event);

test.before(()=>{cofre.setPassword(DONO,SENHA,SENHA);});
test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("itens 1/2: \"Vou pagar agora\" trava o saque; o jogador não cancela mais e só então dá para marcar pago",async()=>{
  const me=user(),k=comSenha(me);
  await deposit(me,30);
  const {id}=wallet.withdraw(me,{amount:"25",pixKey:k,senha:SAQUE});
  assert.equal(code(()=>cofre.decideWithdrawal(DONO,SENHA,id,"pagar")),"sem-trava","sem trava não marca pago");
  assert.equal(status(id).status,"requested");
  cofre.decideWithdrawal(DONO,SENHA,id,"iniciar");
  assert.ok(status(id).paying_at,"travado");
  assert.equal(status(id).paying_by,DONO);
  assert.ok(audited("cofre.saque.em_pagamento"),"trava auditada");
  assert.throws(()=>wallet.cancelWithdrawal(me,id),/já está pagando/);
  assert.equal(status(id).status,"requested","cancelamento recusado");
  assert.equal(referrals.balance(me).available,500,"valor continua reservado");
  const s=wallet.summary(me);
  assert.equal(s.pendingWithdrawal.paying,true);
  assert.equal(s.withdrawals[0].paying,true);
  assert.equal(code(()=>cofre.decideWithdrawal(DONO,SENHA,id,"iniciar")),"ja-travado");
  assert.equal(code(()=>cofre.decideWithdrawal(DONO,"senha-errada-123",id,"pagar")),"senha","cada decisão pede a senha");
  cofre.decideWithdrawal(DONO,SENHA,id,"pagar");
  assert.equal(status(id).status,"paid");
  assert.equal(referrals.balance(me).paid,2500);
});

test("itens 1/2: saque cancelado pelo jogador antes da trava: o Cofre avisa NÃO faça o Pix",async()=>{
  const me=user(),k=comSenha(me);
  await deposit(me,30);
  const {id}=wallet.withdraw(me,{amount:"20",pixKey:k,senha:SAQUE});
  wallet.cancelWithdrawal(me,id);
  for(const action of ["iniciar","pagar"]){
    let err=null;
    try{cofre.decideWithdrawal(DONO,SENHA,id,action);}catch(e){err=e;}
    assert.equal(err.code,"cancelado-jogador");
    assert.match(err.message,/NÃO faça o Pix/);
  }
  assert.equal(code(()=>cofre.decideWithdrawal(DONO,SENHA,id,"recusar")),"resolvido");
  assert.equal(status(id).status,"cancelled");
  assert.equal(referrals.balance(me).available,3000);
});

test("itens 1/2: recusar continua valendo depois da trava e devolve o valor",async()=>{
  const me=user(),k=comSenha(me);
  await deposit(me,30);
  const {id}=wallet.withdraw(me,{amount:"30",pixKey:k,senha:SAQUE});
  cofre.decideWithdrawal(DONO,SENHA,id,"iniciar");
  cofre.decideWithdrawal(DONO,SENHA,id,"recusar","dados errados");
  assert.equal(status(id).status,"rejected");
  assert.equal(referrals.balance(me).available,3000);
});

test("saque na hora (dono, 27 Dez 2026): ligado por padrão, todo o saldo pode ser pedido, só com a senha de saque",async()=>{
  const me=user(),k=cpf();
  await deposit(me,50,{old:false});
  assert.equal(referrals.balance(me).requestable,5000);
  assert.throws(()=>wallet.withdraw(me,{amount:"50",pixKey:k,senha:SAQUE}),/cadastre seu CPF e sua senha/,"sem cadastro não sai");
  comSenha(me,k);
  assert.throws(()=>wallet.withdraw(me,{amount:"50",pixKey:k}),/Digite sua senha/);
  assert.throws(()=>wallet.withdraw(me,{amount:"50",pixKey:k,senha:"739164"}),/Senha errada/);
  assert.equal(referrals.balance(me).available,5000,"senha errada não tira nada");
  assert.throws(()=>wallet.withdraw(me,{amount:"50,01",pixKey:k,senha:SAQUE}),/maior que o seu saldo/);
  const {id}=wallet.withdraw(me,{amount:"50",pixKey:k,senha:SAQUE});
  assert.equal(status(id).status,"requested");
  assert.equal(referrals.balance(me).available,0);
});

test("senha de saque: 5 erros seguidos travam por 1 hora, até para a senha certa",async()=>{
  const me=user(),k=comSenha(me);
  await deposit(me,20);
  for(let i=0;i<5;i++)assert.throws(()=>wallet.withdraw(me,{amount:"10",pixKey:k,senha:"739164"}),/Senha errada/);
  assert.throws(()=>wallet.withdraw(me,{amount:"10",pixKey:k,senha:SAQUE}),/Muitas senhas erradas/);
  assert.equal(referrals.balance(me).available,2000);
});

test("item 7: com SAQUE_NA_HORA=0, depósito recente pode ser gasto, mas só sai depois da carência; ganho de afiliado não espera",async()=>{
  process.env.SAQUE_NA_HORA="0";
  try{
  const me=user(),other=user(),k=comSenha(me);
  assert.equal(referrals.holdDays(),7,"padrão de 7 dias");
  store.run("INSERT INTO referral_rewards(discord_id,kind,source_discord_id,level,affiliate_level,amount_cents) VALUES(?,?,?,?,?,?)",me,"affiliate",other,1,null,1500);
  await deposit(me,50,{old:false});
  const b=referrals.balance(me);
  assert.equal(b.available,6500);
  assert.equal(b.withdrawable,1500,"só o ganho de afiliado sai agora");
  assert.equal(wallet.summary(me).withdrawable,1500);
  assert.throws(()=>wallet.withdraw(me,{amount:"20",pixKey:k,senha:SAQUE}),/7 dias depois do depósito/);
  assert.throws(()=>referrals.requestWithdrawal(me,{amount:"16",pixKey:k,senha:SAQUE}),/sacar até R\$\s?15,00/,"caminho dos afiliados também confere");
  const {id}=wallet.withdraw(me,{amount:"15",pixKey:k,senha:SAQUE});
  wallet.cancelWithdrawal(me,id);
  // Gastar no site continua liberado na hora.
  if(!licensing.product("hermes-teste-carencia"))licensing.createProduct({slug:"hermes-teste-carencia",name:"Hermes teste",priceCents:4000});
  wallet.buyWithWallet(me,"hermes-teste-carencia");
  assert.equal(referrals.balance(me).available,2500);
  process.env.WALLET_HOLD_DAYS="0";
  try{assert.equal(referrals.balance(me).withdrawable,2500,"WALLET_HOLD_DAYS=0 desliga a carência");}
  finally{delete process.env.WALLET_HOLD_DAYS;}
  }finally{delete process.env.SAQUE_NA_HORA;}
});

test("item 7: estorno do depósito recusa os saques abertos não travados, com auditoria",async()=>{
  const me=user(),k=comSenha(me);
  await deposit(me,50);
  const dep=await deposit(me,30);
  const {id}=wallet.withdraw(me,{amount:"60",pixKey:k,senha:SAQUE});
  const out=wallet.applyVerifiedDeposit(pay(dep,{status:"refunded",transaction_amount:30}));
  assert.equal(out.kind,"deposit-reversed");
  assert.deepEqual(out.rejectedWithdrawals,[id]);
  assert.equal(status(id).status,"rejected");
  assert.equal(status(id).decided_by,"sistema:estorno");
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='referral.withdrawal.rejected' AND metadata LIKE ?",`%estorno do depósito #${dep}%`));
  assert.equal(referrals.balance(me).available,5000);
  assert.equal(wallet.applyVerifiedDeposit(pay(dep,{status:"refunded",transaction_amount:30})).kind,"unchanged","webhook repetido");
  // Novo saque da mesma conta: o Cofre recusa pagar por causa do estorno e mostra o motivo.
  const {id:id2}=wallet.withdraw(me,{amount:"40",pixKey:k,senha:SAQUE});
  let err=null;try{cofre.decideWithdrawal(DONO,SENHA,id2,"iniciar");}catch(e){err=e;}
  assert.equal(err.code,"estorno");
  assert.match(err.message,/estornado/);
  assert.equal(status(id2).paying_at,null,"não travou");
  assert.ok(audited("cofre.saque.bloqueado"),"bloqueio auditado");
  const row=cofre.overview().withdrawals.find(w=>w.id===id2);
  assert.match(row.risk,/estornado/,"a linha do Cofre mostra o motivo");
});

test("item 7: saque já travado não é recusado pelo estorno; saldo negativo trava o pagamento",async()=>{
  const me=user(),k=comSenha(me);
  const dep=await deposit(me,50);
  const {id}=wallet.withdraw(me,{amount:"50",pixKey:k,senha:SAQUE});
  cofre.decideWithdrawal(DONO,SENHA,id,"iniciar");
  const out=wallet.applyVerifiedDeposit(pay(dep,{status:"charged_back"}));
  assert.deepEqual(out.rejectedWithdrawals,[],"o Pix pode já ter saído: o travado fica para o dono decidir");
  assert.equal(status(id).status,"requested");
  assert.equal(referrals.balance(me).available,-5000);
  // Conta sem estorno, mas com saque maior que o saldo: saldo negativo.
  const other=user();
  const wid=Number(store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key) VALUES(?,?,?)",other,9999,"111.444.777-35").lastInsertRowid);
  assert.equal(code(()=>cofre.decideWithdrawal(DONO,SENHA,wid,"iniciar")),"saldo-negativo");
});

test("item 26: depósito em análise guarda o que o Mercado Pago informou; Pix não aprovado não vai para análise",async()=>{
  const me=user(),k=cpf();
  const r=await wallet.startDeposit(me,"50",{mp:fakeMp});
  assert.equal(wallet.applyVerifiedDeposit(pay(r.id,{status:"pending",transaction_amount:1})).kind,"review");
  let d=store.row("SELECT * FROM wallet_deposits WHERE id=?",r.id);
  assert.equal(d.status,"pending","Pix ainda não pago fica fora da análise");
  assert.equal(d.payment_id,null);
  assert.equal(wallet.applyVerifiedDeposit(pay(r.id,{transaction_amount:60})).kind,"review");
  d=store.row("SELECT * FROM wallet_deposits WHERE id=?",r.id);
  assert.equal(d.status,"review");
  assert.equal(d.payment_id,String(9000+r.id));
  assert.equal(d.paid_cents,6000);
  assert.equal(d.mp_status,"approved");
  assert.equal(d.review_reason,"amount-currency-or-mode");
});

test("item 26: aceitar no Cofre confere o Pix no Mercado Pago na hora e credita o menor valor; o estorno depois desconta",async()=>{
  const me=user(),k=cpf();
  const r=await wallet.startDeposit(me,"50",{mp:fakeMp});
  wallet.applyVerifiedDeposit(pay(r.id,{transaction_amount:60}));
  const ready=()=>true;
  const mpWith=p=>({payment:async id=>({...pay(r.id,{transaction_amount:60}),id:Number(id),...p})});
  const fails=async(opts)=>{try{await cofre.decideDeposit(DONO,SENHA,r.id,"aceitar","",opts);}catch(e){return e.code;}return "ok";};
  assert.equal(await fails({ready:()=>false,mp:mpWith({})}),"mp-desligado","Mercado Pago desligado: aceitar indisponível");
  assert.equal(await fails({ready,mp:mpWith({status:"pending"})}),"mp-recusado");
  assert.equal(await fails({ready,mp:mpWith({external_reference:"wc-dep-999999"})}),"mp-recusado","referência de outro depósito");
  assert.equal(await fails({ready,mp:{payment:async()=>{throw new Error("Falha no Mercado Pago (HTTP 500).");}}}),"mp-erro");
  assert.equal(store.row("SELECT status FROM wallet_deposits WHERE id=?",r.id).status,"review","nada entrou no saldo");
  assert.equal(referrals.balance(me).available,0);
  await cofre.decideDeposit(DONO,SENHA,r.id,"aceitar","conferido",{ready,mp:mpWith({})});
  const d=store.row("SELECT * FROM wallet_deposits WHERE id=?",r.id);
  assert.equal(d.status,"approved");
  assert.equal(d.amount_cents,5000,"credita o menor entre pago (R$ 60) e pedido (R$ 50)");
  assert.equal(d.paid_cents,6000);
  assert.equal(d.payment_id,String(9000+r.id),"payment_id gravado para o estorno");
  assert.equal(referrals.balance(me).available,5000);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='cofre.deposito.aceito' AND metadata LIKE '%\"pago\":6000%'"));
  // Estorno do mesmo pagamento: sai do saldo mesmo com o valor diferente do pedido.
  assert.equal(wallet.applyVerifiedDeposit(pay(r.id,{status:"refunded",transaction_amount:60})).kind,"deposit-reversed");
  assert.equal(referrals.balance(me).available,0);
});

test("item 26: Cofre mostra o valor pago e o motivo do depósito em análise",async()=>{
  const me=user(),k=cpf();
  const r=await wallet.startDeposit(me,"20",{mp:fakeMp});
  wallet.applyVerifiedDeposit(pay(r.id,{transaction_amount:12.5}));
  const views=require("../web/components/cofre");
  const html=views.dashboard({userId:DONO,csrf:"a".repeat(64),isAdmin:true,name:"Dono"},cofre.overview(),{});
  assert.match(html,/Pago no Mercado Pago: R\$\s?12,50/);
  assert.match(html,/motivo: valor, moeda ou modo diferente/);
});

test("rodada 2, item 2: estorno de depósito já gasto na loja revoga os pedidos pagos com ele até o saldo voltar a 0 ou mais",async()=>{
  const me=user();
  const mk=(slug,price)=>{if(!licensing.product(slug))licensing.createProduct({slug,name:"Plano "+slug,priceCents:price});};
  mk("r2-antigo",2000);mk("r2-medio",6000);mk("r2-novo",4000);
  await deposit(me,30);                                  // depósito antigo (fora da carência)
  const antigo=wallet.buyWithWallet(me,"r2-antigo").order;
  store.run("UPDATE wallet_spends SET created_at=datetime('now','-5 days') WHERE order_id=?",antigo);
  const dep=await deposit(me,100,{old:false});            // depósito de hoje, gasto na hora
  const medio=wallet.buyWithWallet(me,"r2-medio").order;
  const novo=wallet.buyWithWallet(me,"r2-novo").order;
  assert.equal(referrals.balance(me).available,1000);
  const out=wallet.applyVerifiedDeposit(pay(dep,{status:"charged_back",transaction_amount:100}));
  assert.equal(out.kind,"deposit-reversed");
  assert.deepEqual(out.revokedOrders,[novo,medio],"do mais novo para o mais antigo, até cobrir");
  assert.equal(referrals.balance(me).available,1000,"saldo voltou a ficar positivo");
  const orderStatus=id=>store.row("SELECT status FROM orders WHERE id=?",id).status;
  const codeStatus=id=>store.row("SELECT status FROM license_codes WHERE order_id=?",id).status;
  assert.equal(orderStatus(novo),"refunded");assert.equal(codeStatus(novo),"revoked");
  assert.equal(orderStatus(medio),"refunded");assert.equal(codeStatus(medio),"revoked");
  assert.equal(orderStatus(antigo),"paid","compra feita antes do depósito fica");
  assert.notEqual(codeStatus(antigo),"revoked");
  const log=store.row("SELECT metadata FROM audit_logs WHERE event='wallet.deposit.reversed.spent' AND metadata LIKE ?",`%"orders":[${novo},${medio}]%`);
  assert.ok(log,"auditoria lista os pedidos revogados");
  // Estorno de depósito que não foi gasto: nada é revogado.
  const other=user();
  const dep2=await deposit(other,40,{old:false});
  const out2=wallet.applyVerifiedDeposit(pay(dep2,{status:"refunded",transaction_amount:40}));
  assert.deepEqual(out2.revokedOrders,[]);
});

test("rodada 2, item 3: a trava 'estorno' do Cofre vale só para estorno dos últimos 90 dias",async()=>{
  const me=user(),k=comSenha(me);
  await deposit(me,50);
  const dep=await deposit(me,20);
  wallet.applyVerifiedDeposit(pay(dep,{status:"refunded",transaction_amount:20}));
  const {id}=wallet.withdraw(me,{amount:"30",pixKey:k,senha:SAQUE});
  assert.equal(code(()=>cofre.decideWithdrawal(DONO,SENHA,id,"iniciar")),"estorno","estorno recente trava");
  // 91 dias depois o estorno antigo não trava mais (o saldo já desconta o depósito estornado).
  store.run("UPDATE audit_logs SET created_at=datetime('now','-91 days') WHERE event='wallet.deposit.reversed' AND actor=?",me);
  assert.equal(cofre.payoutRisk(me),null);
  cofre.decideWithdrawal(DONO,SENHA,id,"iniciar");
  assert.ok(status(id).paying_at,"travado para pagamento");
  cofre.decideWithdrawal(DONO,SENHA,id,"pagar");
  assert.equal(status(id).status,"paid");
  // Saldo negativo continua travando, mesmo sem estorno recente.
  store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key) VALUES(?,?,?)",me,5000,"111.444.777-35");
  assert.equal(cofre.payoutRisk(me).code,"saldo-negativo");
});

test("rodada 2, item 2: o webhook avisa a staff quando um depósito é estornado",async()=>{
  const {createWebhookProcessor}=require("../src/webhook-processor");
  const sent=[];
  const fakeStore={claimWebhook:()=>({id:1,topic:"payment",resource_id:"77"}),completeWebhook:()=>({status:"done"}),failWebhook:()=>{}};
  const fakeWallet={applyVerifiedDeposit:()=>({kind:"deposit-reversed",deposit:5,revokedOrders:[9],rejectedWithdrawals:[]})};
  const run=createWebhookProcessor({store:fakeStore,mp:{payment:async()=>({external_reference:"wc-dep-5"})},wallet:fakeWallet,notifyPayment:async r=>{sent.push(r.kind);}});
  await run("ev-1");
  assert.deepEqual(sent,["deposit-reversed"]);
});

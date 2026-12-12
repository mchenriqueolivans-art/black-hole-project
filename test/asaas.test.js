"use strict";
// Asaas (dono, 2026-12-12): cartão só na loja do HIDRA, saque pelo Cofre e a trava de validação de saque.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-asaas-")),"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup.com.br";
const store=require("../src/store");
const community=require("../src/community");
const lic=require("../src/licensing");
const asaas=require("../src/asaas");

const TOKEN="t".repeat(40);
function ligar(){process.env.ASAAS_ENABLED="true";process.env.ASAAS_API_KEY="$aact_prod_teste123";process.env.ASAAS_WEBHOOK_TOKEN=TOKEN;delete process.env.ASAAS_ENV;}
const ana="6500000000000000001";
community.syncDiscordProfile({id:ana,username:"ana",global_name:"Ana"});
lic.createProduct({slug:"hidra-teste",name:"HIDRA teste",priceCents:2000});
const CPF="52998224725"; // CPF válido de exemplo
const saque=(cents,locked=true)=>{
  const id=Number(store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key) VALUES(?,?,?)",ana,cents,"529.982.247-25").lastInsertRowid);
  if(locked)store.run("UPDATE referral_withdrawals SET paying_at=CURRENT_TIMESTAMP,paying_by='dono' WHERE id=?",id);
  return store.row("SELECT * FROM referral_withdrawals WHERE id=?",id);
};
const fake=(status,data)=>async()=>({ok:status<400,status,json:async()=>data});

test("desligado por padrão; liga só com chave de produção e token longo",()=>{
  delete process.env.ASAAS_ENABLED;
  assert.equal(asaas.ready(),false);
  ligar();
  assert.equal(asaas.ready(),true);
  process.env.ASAAS_API_KEY="$aact_hmlg_x";
  assert.equal(asaas.ready(),false,"chave de sandbox em produção");
  ligar();process.env.ASAAS_WEBHOOK_TOKEN="curto";
  assert.equal(asaas.ready(),false);
  ligar();
});

test("token do webhook: só o exato passa",()=>{
  ligar();
  assert.equal(asaas.tokenOk(TOKEN),true);
  assert.equal(asaas.tokenOk(TOKEN+"x"),false);
  assert.equal(asaas.tokenOk(""),false);
  assert.equal(asaas.tokenOk("u".repeat(40)),false);
});

test("cartão: devolve a página do Asaas e recusa link de fora",async()=>{
  ligar();
  const o=lic.createOrder(ana,"hidra-teste");
  let calls=[];
  const fetcher=async(url,init)=>{calls.push([init.method,url,init.body&&JSON.parse(init.body)]);
    if(url.includes("/customers?"))return {ok:true,status:200,json:async()=>({data:[]})};
    if(url.endsWith("/customers"))return {ok:true,status:200,json:async()=>({id:"cus_1"})};
    return {ok:true,status:200,json:async()=>({id:"pay_abc123",invoiceUrl:"https://www.asaas.com/i/abc123"})};};
  const r=await asaas.checkoutOrderCard(lic.product("hidra-teste"),o,{discordId:ana,name:"Ana",cpf:"529.982.247-25"},{fetcher});
  assert.equal(r.url,"https://www.asaas.com/i/abc123");
  const pay=calls.find(c=>c[1].endsWith("/payments"))[2];
  assert.equal(pay.billingType,"CREDIT_CARD");
  assert.equal(pay.value,20);
  assert.equal(pay.externalReference,"wc-order-"+o.id);
  assert.equal(calls[0][1].includes("access_token"),false,"a chave vai no cabeçalho, nunca na URL");
  const evil=async(url)=>url.includes("/customers?")?{ok:true,status:200,json:async()=>({data:[{id:"cus_1",cpfCnpj:CPF}]})}
    :{ok:true,status:200,json:async()=>({id:"pay_abc124",invoiceUrl:"https://golpe.com/i/1"})};
  await assert.rejects(asaas.checkoutOrderCard(lic.product("hidra-teste"),o,{discordId:ana,name:"Ana",cpf:CPF},{fetcher:evil}));
  await assert.rejects(asaas.checkoutOrderCard(lic.product("hidra-teste"),o,{discordId:ana,name:"Ana",cpf:"111.111.111-11"},{fetcher}),/CPF/);
});

test("pagamento: confirmado com valor certo libera; valor errado vai para revisão; contestação revoga",()=>{
  const o=lic.createOrder(ana,"hidra-teste");
  const ref="wc-order-"+o.id;
  assert.equal(asaas.applyVerifiedPayment({id:"pay_x1",status:"CONFIRMED",value:19.99,externalReference:ref}).kind,"review");
  assert.equal(asaas.applyVerifiedPayment({id:"pay_x1",status:"CONFIRMED",value:20,externalReference:ref}).kind,"code-issued");
  assert.equal(asaas.applyVerifiedPayment({id:"pay_x1",status:"RECEIVED",value:20,externalReference:ref}).kind,"unchanged","repetido não gera 2º código");
  assert.equal(asaas.applyVerifiedPayment({id:"pay_x2",status:"CONFIRMED",value:20,externalReference:ref}).reason,"second-payment");
  assert.equal(asaas.applyVerifiedPayment({id:"pay_x2",status:"CHARGEBACK_REQUESTED",value:20,externalReference:ref}).kind,"review","contestação de outro pagamento não revoga");
  assert.equal(asaas.applyVerifiedPayment({id:"pay_x1",status:"CHARGEBACK_REQUESTED",value:20,externalReference:ref}).kind,"revoked");
  assert.equal(lic.order(o.id).status,"refunded");
});

test("saque: reserva antes, Asaas recusou libera; sem resposta fica incerto e não reenviar",async()=>{
  ligar();
  const w=saque(1500);
  asaas.reservePayout(w,"dono");
  assert.throws(()=>asaas.reservePayout(w,"dono"),/já foi enviado/,"clique duplo não manda 2 Pix");
  await assert.rejects(asaas.sendPayout(w,"dono",{fetcher:fake(400,{errors:[{code:"invalid_value"}]})}),e=>e.code==="asaas-erro");
  assert.equal(asaas.payoutState(w.id),null,"recusado: pode tentar de novo");
  asaas.reservePayout(w,"dono");
  await assert.rejects(asaas.sendPayout(w,"dono",{fetcher:async()=>{throw new Error("rede");}}),e=>e.code==="asaas-incerto");
  assert.equal(asaas.payoutState(w.id).state,"incerto");
  assert.throws(()=>asaas.reservePayout(w,"dono"),/já foi enviado/);
});

test("validação de saque: só aprova o que o Cofre pediu, travado, mesmo valor e CPF",async()=>{
  ligar();
  const w=saque(2500);
  asaas.reservePayout(w,"dono");
  const sent=await asaas.sendPayout(w,"dono",{fetcher:fake(200,{id:"tr-0001-aaaa",status:"PENDING",bankAccount:{ownerName:"Ana Silva"}})});
  assert.equal(sent.tid,"tr-0001-aaaa");
  assert.equal(asaas.payoutState(w.id).owner,"Ana Silva");
  const t=(extra={})=>({type:"TRANSFER",transfer:{id:"tr-0001-aaaa",value:25,externalReference:"wc-saque-"+w.id,bankAccount:{cpfCnpj:CPF},...extra}});
  assert.equal(asaas.validateWithdrawal({type:"BILL",transfer:{}}).status,"REFUSED","pagar boleto com o dinheiro: não");
  assert.equal(asaas.validateWithdrawal({type:"TRANSFER",transfer:{id:"tr-9999-zzzz",value:25}}).status,"REFUSED","transferência que o site não pediu");
  assert.equal(asaas.validateWithdrawal(t({value:250})).status,"REFUSED","valor diferente");
  assert.equal(asaas.validateWithdrawal(t({bankAccount:{cpfCnpj:"11144477735"}})).status,"REFUSED","CPF diferente");
  assert.equal(asaas.validateWithdrawal(t()).status,"APPROVED");
  assert.equal(asaas.validateWithdrawal(t({id:"tr-0002-bbbb"})).status,"REFUSED","segunda transferência do mesmo saque");
  // saque não travado no Cofre
  const solto=saque(1000,false);
  store.run("INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,?,?)","asaas:saque:"+solto.id,JSON.stringify({wid:solto.id,cents:1000,cpf:CPF,state:"enviando"}),"x",Date.now());
  assert.equal(asaas.validateWithdrawal({type:"TRANSFER",transfer:{id:"tr-0003-cccc",value:10,externalReference:"wc-saque-"+solto.id}}).status,"REFUSED");
});

test("transferência caiu: saque vira pago; falhou: libera para tentar de novo",async()=>{
  ligar();
  const w=saque(3000);
  asaas.reservePayout(w,"dono");
  await asaas.sendPayout(w,"dono",{fetcher:fake(200,{id:"tr-0004-dddd",status:"PENDING"})});
  assert.equal(asaas.applyVerifiedTransfer({id:"tr-0004-dddd",status:"DONE",value:30,externalReference:"wc-saque-"+w.id}).kind,"payout-done");
  assert.equal(store.row("SELECT status FROM referral_withdrawals WHERE id=?",w.id).status,"paid");
  assert.equal(asaas.applyVerifiedTransfer({id:"tr-0004-dddd",status:"DONE",value:30,externalReference:"wc-saque-"+w.id}).reason,"already-resolved");
  const w2=saque(1200);
  asaas.reservePayout(w2,"dono");
  await asaas.sendPayout(w2,"dono",{fetcher:fake(200,{id:"tr-0005-eeee",status:"PENDING"})});
  assert.equal(asaas.applyVerifiedTransfer({id:"tr-0005-eeee",status:"FAILED",value:12,externalReference:"wc-saque-"+w2.id,failReason:"Chave inexistente"}).kind,"payout-failed");
  assert.equal(asaas.payoutState(w2.id),null);
  assert.equal(store.row("SELECT status FROM referral_withdrawals WHERE id=?",w2.id).status,"requested","continua aberto e travado");
});

test("webhook: confere na API antes de aplicar (corpo do evento não vale como prova)",async()=>{
  ligar();
  const o=lic.createOrder(ana,"hidra-teste");
  // O evento diz CONFIRMED, mas a API diz PENDING: nada é liberado.
  const r=await asaas.processEvent({id:"evt_1",event:"PAYMENT_CONFIRMED",payment:{id:"pay_y1234567",status:"CONFIRMED",value:20,externalReference:"wc-order-"+o.id}},
    {fetcher:fake(200,{id:"pay_y1234567",status:"PENDING",value:20,externalReference:"wc-order-"+o.id})});
  assert.equal(r.kind,"unchanged");
  assert.equal(lic.order(o.id).status,"pending");
  assert.equal(asaas.firstTime("evt_dup"),true);
  assert.equal(asaas.firstTime("evt_dup"),false);
});

test("valida\u00e7\u00e3o fecha por padr\u00e3o: chave vazada n\u00e3o aproveita a refer\u00eancia de um saque travado",async()=>{
  ligar();
  const w=saque(4000);
  asaas.reservePayout(w,"dono");
  await asaas.sendPayout(w,"dono",{fetcher:fake(200,{id:"tr-0006-ffff",status:"PENDING"})});
  const base={value:40,externalReference:"wc-saque-"+w.id};
  // Ladr\u00e3o cria outra transfer\u00eancia com a mesma refer\u00eancia e o mesmo valor, para a chave dele.
  assert.equal(asaas.validateWithdrawal({type:"TRANSFER",transfer:{...base,id:"tr-6666-ladrao",pixAddressKey:"ladrao@x.com",operationType:"PIX"}}).status,"REFUSED");
  // A transfer\u00eancia certa, mas com chave de e-mail: recusa.
  assert.equal(asaas.validateWithdrawal({type:"TRANSFER",transfer:{...base,id:"tr-0006-ffff",pixAddressKey:"ladrao@x.com"}}).status,"REFUSED");
  // Sem chave e sem CPF: recusa (n\u00e3o d\u00e1 para conferir o destino).
  assert.equal(asaas.validateWithdrawal({type:"TRANSFER",transfer:{...base,id:"tr-0006-ffff"}}).status,"REFUSED");
  // CPF mascarado com d\u00edgitos de outro: recusa. Mascarado certo: aprova.
  assert.equal(asaas.validateWithdrawal({type:"TRANSFER",transfer:{...base,id:"tr-0006-ffff",bankAccount:{cpfCnpj:"***.111.222-**"}}}).status,"REFUSED");
  assert.equal(asaas.validateWithdrawal({type:"TRANSFER",transfer:{...base,id:"tr-0006-ffff",operationType:"PIX",bankAccount:{cpfCnpj:"***.982.247-**"}}}).status,"APPROVED");
});

test("conferência sozinha: pedido de cartão aberto que o Asaas diz pago vira licença, sem webhook",async()=>{
  ligar();
  const o=lic.createOrder(ana,"hidra-teste");
  lic.attachCheckout(o.id,{checkoutUrl:"https://www.asaas.com/i/abc123"});
  const fetcher=async url=>{
    if(String(url).includes("/payments?externalReference=wc-order-"+o.id))
      return {ok:true,status:200,json:async()=>({data:[{id:"pay_rc12345678",status:"CONFIRMED",value:20,externalReference:"wc-order-"+o.id}]})};
    return {ok:true,status:200,json:async()=>({data:[]})};
  };
  const r=await asaas.reconcile({opts:{fetcher}});
  assert.ok(r.results.some(x=>x.kind==="code-issued"),"emitiu a licença");
  assert.equal(lic.order(o.id).status,"paid");
  const again=await asaas.reconcile({opts:{fetcher}});
  assert.ok(!again.results.some(x=>x.kind==="code-issued"),"não repete");
});

test("pagamento: id do Asaas com _ ou - (formato real, 12 Dez 2026) é aceito",()=>{
  const o=lic.createOrder(ana,"hidra-teste");
  assert.equal(asaas.applyVerifiedPayment({id:"pay_0_7ab3cd9ef01gh2",status:"CONFIRMED",value:20,externalReference:"wc-order-"+o.id}).kind,"code-issued");
});

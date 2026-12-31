"use strict";
/*
 * Asaas (dono, 2026-12-12): segundo meio de pagamento, ao lado do Mercado Pago.
 *  - Cartão (crédito/débito) SÓ na loja do HIDRA: o comprador paga na página do próprio Asaas
 *    (invoiceUrl). O site nunca vê dado de cartão. Cartão nunca vira saldo da carteira.
 *  - Saque da carteira: no Cofre, depois de "Vou pagar agora", o botão "Pagar pelo Asaas" manda
 *    um Pix para o CPF preso à conta.
 *  - Trava anti-roubo: o "mecanismo de validação de saque" do Asaas chama /webhooks/asaas/saque
 *    antes de QUALQUER saque sair. O site só aprova um saque que ele mesmo pediu (reservado aqui,
 *    travado no Cofre, mesmo valor). Chave da API vazada não tira dinheiro.
 * Variáveis na Square: ASAAS_ENABLED=true, ASAAS_API_KEY ($aact_prod_...), ASAAS_WEBHOOK_TOKEN
 * (32+ caracteres, o mesmo nos webhooks do Asaas). ASAAS_ENV=sandbox só para teste.
 */
const crypto=require("node:crypto");
const store=require("./store");
const {config}=require("./config");

const env=()=>String(process.env.ASAAS_ENV||"production").trim().toLowerCase()==="sandbox"?"sandbox":"production";
const API=()=>env()==="sandbox"?"https://api-sandbox.asaas.com/v3":"https://api.asaas.com/v3";
const apiKey=()=>String(process.env.ASAAS_API_KEY||"").trim();
const hookToken=()=>String(process.env.ASAAS_WEBHOOK_TOKEN||"").trim();
const ORDER_REF=/^wc-order-(\d{1,15})$/;
const SAQUE_REF=/^wc-saque-(\d{1,15})$/;
// Id de cobran\u00e7a do Asaas: "pay_" + letras, n\u00fameros e _ ou - (12 Dez 2026: ids reais trazem "_").
const PAY_ID=/^pay_[A-Za-z0-9_-]{4,64}$/;
// Forma do valor sem o valor (para log): letra vira a, n\u00famero vira 9.
const shape=v=>String(v||"").slice(0,40).replace(/[a-z]/g,"a").replace(/[A-Z]/g,"A").replace(/[0-9]/g,"9");
const TRANSFER_ID=/^[A-Za-z0-9-]{8,64}$/;

/** O que falta para o Asaas funcionar (lista vazia = pronto). */
function issues(){
  const out=[];
  if(process.env.ASAAS_ENABLED!=="true")out.push("ASAAS_ENABLED não está ativo.");
  const prefix=env()==="sandbox"?"$aact_hmlg_":"$aact_prod_";
  if(!apiKey().startsWith(prefix))out.push("ASAAS_API_KEY ausente ou de outro ambiente.");
  if(hookToken().length<32||/\s/.test(hookToken()))out.push("ASAAS_WEBHOOK_TOKEN ausente (mínimo 32 caracteres, sem espaço).");
  if(!/^https:\/\//.test(config.publicBaseUrl||""))out.push("PUBLIC_BASE_URL HTTPS ausente.");
  return out;
}
const ready=()=>issues().length===0;
/** Saque automático pelo Asaas (dono, 29 Dez 2026): SAQUE_AUTOMATICO_ASAAS=1. Ambiente de teste nunca paga saque de verdade. */
const saqueLigado=()=>String(process.env.SAQUE_AUTOMATICO_ASAAS||"").trim()==="1"&&ready()&&!(env()==="sandbox"&&config.mpCredentialMode==="production");
/** Saldo da conta do Asaas em centavos (confere antes de mandar o Pix sozinho). */
async function saldoCents(opts={}){
  const v=cents((await request("GET","/finance/balance",null,opts))?.balance);
  if(!Number.isSafeInteger(v))throw new AsaasError("Asaas não informou o saldo.");
  return v;
}

class AsaasError extends Error{constructor(message,{status=0,uncertain=false}={}){super(message);this.status=status;this.uncertain=uncertain;}}

async function request(method,endpoint,body,{fetcher=fetch}={}){
  if(!apiKey())throw new AsaasError("Asaas sem chave configurada.");
  let response;
  try{
    response=await fetcher(API()+endpoint,{method,headers:{access_token:apiKey(),"Content-Type":"application/json","User-Agent":"BLACK HOLE CUP"},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(16000)});
  }catch(error){
    // Sem resposta: não dá para saber se o Asaas recebeu (importa no saque).
    throw new AsaasError("Asaas não respondeu.",{uncertain:true});
  }
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
    const code=String(data?.errors?.[0]?.code||"").slice(0,60);
    // Descrição do erro do Asaas (sem dados da pessoa: CPF/nome não aparecem nas mensagens de validação).
    // Sem dados pessoais: e-mails e qualquer sequência de números (CPF, telefone, conta, com ou sem pontuação) saem.
    const desc=String(data?.errors?.[0]?.description||"").replace(/[^\s@]+@[^\s@]+/g,"[email]").replace(/[\d][\d.\-\/ ]{3,}[\d]/g,"***").slice(0,140);
    console.error("[Asaas]",method,endpoint.split("?")[0],"HTTP",response.status,code,desc);
    throw new AsaasError(`Falha no Asaas (HTTP ${response.status}${code?" "+code:""}).`,{status:response.status,uncertain:response.status>=500});
  }
  return data;
}

const cpfDigits=v=>String(v??"").replace(/\D/g,"");
const cents=v=>typeof v==="number"&&Number.isFinite(v)?Math.round(v*100):NaN;
function today(offsetDays=0){
  // Data no fuso de Brasília (o Asaas trabalha em datas BR).
  const d=new Date(Date.now()-3*3600000+offsetDays*86400000);
  return d.toISOString().slice(0,10);
}

/** Cliente do Asaas para este CPF (reaproveita se já existir). */
async function customerFor({discordId,name,cpf},opts){
  const doc=cpfDigits(cpf);
  const found=await request("GET","/customers?cpfCnpj="+doc+"&limit=1",null,opts);
  const hit=Array.isArray(found?.data)?found.data.find(c=>!c.deleted&&cpfDigits(c.cpfCnpj)===doc):null;
  if(hit&&hit.id)return String(hit.id);
  const made=await request("POST","/customers",{name:String(name||"Jogador BLACK HOLE").slice(0,90),cpfCnpj:doc,
    externalReference:"discord-"+String(discordId),notificationDisabled:true},opts);
  if(!made?.id)throw new AsaasError("Asaas não criou o cliente.");
  return String(made.id);
}

/** Cobrança no cartão de um pedido da loja: devolve a página de pagamento do Asaas. */
async function checkoutOrderCard(product,orderRow,{discordId,name,cpf},opts={}){
  if(!ready())throw new Error("Cartão pelo Asaas ainda não está ligado.");
  if(!require("./referrals").validCpf(cpfDigits(cpf)))throw new Error("Informe um CPF válido para pagar no cartão.");
  const customer=await customerFor({discordId,name,cpf},opts);
  const body={customer,billingType:"CREDIT_CARD",value:Number(orderRow.price_cents)/100,dueDate:today(1),
    description:String(product.name||"HIDRA").replace(/^Hermes Optimizer/,"HIDRA Optimizer").slice(0,200),externalReference:"wc-order-"+Number(orderRow.id),
    callback:{successUrl:config.publicBaseUrl+"/pagamento/sucesso",autoRedirect:true}};
  let pay;
  try{pay=await request("POST","/payments",body,opts);}
  catch(error){
    // successUrl precisa ser o domínio cadastrado no Asaas; sem ele, cobra sem redirecionar.
    if(error.status!==400)throw error;
    delete body.callback;pay=await request("POST","/payments",body,opts);
  }
  const url=String(pay?.invoiceUrl||"");
  let host="";try{host=new URL(url).hostname;}catch{}
  if(!PAY_ID.test(String(pay?.id||""))||!/^https:\/\//.test(url)||!(host==="asaas.com"||host.endsWith(".asaas.com")))
  {console.error("[Asaas] cobran\u00e7a com formato inesperado: id",shape(pay?.id),"host",host||"(sem link)");
    throw new AsaasError("Asaas devolveu uma cobrança inválida.");}
  store.audit("asaas.cobranca.criada",Number(orderRow.id),String(discordId),String(pay.id));
  return {paymentId:String(pay.id),url};
}

/* ---------- Webhook de pagamentos e transferências ---------- */

function tokenOk(header){
  const want=hookToken(),got=String(header||"");
  if(want.length<32||got.length!==want.length)return false;
  return crypto.timingSafeEqual(Buffer.from(got),Buffer.from(want));
}

const PAID=new Set(["CONFIRMED","RECEIVED"]);
// Qualquer estado de estorno/contestação revoga (revokeForOrder não repete se já revogou). Se a disputa for
// ganha, o pagamento volta a RECEIVED e o site avisa o dono para religar ("chargeback-revertido").
const UNDO=new Set(["REFUNDED","REFUND_IN_PROGRESS","CHARGEBACK_REQUESTED","CHARGEBACK_DISPUTE","AWAITING_CHARGEBACK_REVERSAL"]);

/** Aplica uma cobrança do Asaas JÁ conferida na API (nunca o corpo do webhook). */
function applyVerifiedPayment(pay){
  const licensing=require("./licensing");
  const m=ORDER_REF.exec(String(pay?.externalReference||""));
  if(!m)return require("./asaas-carteira").aplicar(pay); // Pix de depósito da carteira (29 Dez 2026)
  const o=licensing.order(Number(m[1]));
  if(!o)return {kind:"review",reason:"unknown-order"};
  const pid="asaas-"+String(pay.id);
  if(PAID.has(pay.status)){
    if(pay.deleted||cents(pay.value)!==Number(o.price_cents)){
      store.audit("order.payment.review",o.id,pid,JSON.stringify({asaas:true,valor:pay.value}));
      return {kind:"review",reason:"amount",order:o};
    }
    if(o.status==="refunded"||o.status==="cancelled"){
      // Mesmo pagamento que tinha sido contestado voltou a valer (disputa ganha): avisa o dono para religar a licença.
      const won=o.payment_id===pid;
      store.audit("order.payment.review",o.id,pid,won?"chargeback-revertido":"stale-after-reversal");
      return {kind:"review",reason:won?"chargeback-revertido":"stale-after-reversal",order:o};}
    if(o.payment_id&&o.payment_id!==pid){store.audit("order.payment.review",o.id,pid,"second-payment");return {kind:"review",reason:"second-payment",order:o};}
    const res=licensing.confirmOrderPayment(o.id,pid);
    if(res.generated){
      try{const pr=store.row("SELECT slug FROM products WHERE id=?",o.product_id);
        require("./afiliados-hh").recordSale(res.order,{buyerId:o.discord_id,affiliateId:o.affiliate_discord_id||null,slug:pr&&pr.slug});}
      catch(e){store.audit("afiliado.comissao.erro",o.id,"system",String(e&&e.message||e).slice(0,120));}
    }
    return res.generated?{kind:"code-issued",order:res.order,code:res.code}:{kind:"unchanged",order:res.order};
  }
  if(UNDO.has(pay.status)){
    // Contestação ou estorno do pagamento que pagou o pedido: a licença cai na hora.
    if(o.payment_id!==pid){store.audit("order.payment.review",o.id,pid,"undo-of-other-payment:"+pay.status);return {kind:"review",reason:"undo-of-other-payment",order:o};}
    const revoked=licensing.revokeForOrder(o.id,"asaas:"+String(pay.status).toLowerCase());
    return {kind:revoked?"revoked":"unchanged",order:licensing.order(o.id)};
  }
  return {kind:"unchanged",order:o};
}

/* ---------- Saque pelo Asaas ---------- */

const resKey=wid=>"asaas:saque:"+Number(wid);
const tidKey=tid=>"asaas:transf:"+String(tid);
function setting(key){const r=store.row("SELECT value FROM hidra_settings WHERE key=?",key);if(!r)return null;try{return JSON.parse(r.value);}catch{return null;}}
function putSetting(key,value,actor){store.run("INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at",key,JSON.stringify(value),String(actor||"system"),Date.now());}
const delSetting=key=>store.run("DELETE FROM hidra_settings WHERE key=?",key);
/** Situação do saque no Asaas (para o Cofre): null = nunca foi enviado. */
const payoutState=wid=>setting(resKey(wid));

/**
 * Reserva (dentro da transação do Cofre): grava ANTES de chamar o Asaas, assim clique duplo não manda 2 Pix
 * e a validação de saque só aprova o que está aqui.
 */
function reservePayout(w,actor){
  if(setting(resKey(w.id)))throw Object.assign(new Error("Esse saque já foi enviado ao Asaas."),{code:"asaas-ja-enviado",expose:true});
  const cpf=cpfDigits(w.pix_key);
  if(cpf.length!==11)throw Object.assign(new Error("Saque sem CPF válido."),{code:"invalido",expose:true});
  putSetting(resKey(w.id),{wid:Number(w.id),cents:require("./referrals").payoutCents(w),cpf,state:"enviando",at:Date.now()},actor);
}
async function sendPayout(w,actor,opts={}){
  const r=setting(resKey(w.id));
  if(!r||r.state!=="enviando")throw new Error("Reserva do saque não encontrada.");
  let t;
  try{
    t=await request("POST","/transfers",{value:r.cents/100,operationType:"PIX",pixAddressKey:r.cpf,pixAddressKeyType:"CPF",
      description:"Saque BLACK HOLE #"+Number(w.id),externalReference:"wc-saque-"+Number(w.id)},opts);
  }catch(error){
    if(error.uncertain){
      putSetting(resKey(w.id),{...r,state:"incerto"},actor);
      store.audit("asaas.saque.incerto",null,actor,JSON.stringify({id:Number(w.id)}));
      throw Object.assign(new Error("O Asaas não confirmou. Confira no painel do Asaas antes de tentar de novo."),{code:"asaas-incerto",expose:true});
    }
    delSetting(resKey(w.id)); // recusado de cara: nada saiu, pode tentar de novo ou pagar na mão
    store.audit("asaas.saque.recusado",null,actor,JSON.stringify({id:Number(w.id),erro:String(error.message).slice(0,120)}));
    throw Object.assign(new Error("O Asaas recusou o envio: "+String(error.message).slice(0,120)),{code:"asaas-erro",expose:true});
  }
  const tid=String(t?.id||"");
  if(!TRANSFER_ID.test(tid)){putSetting(resKey(w.id),{...r,state:"incerto"},actor);throw Object.assign(new Error("Resposta estranha do Asaas."),{code:"asaas-incerto",expose:true});}
  putSetting(resKey(w.id),{...r,tid,state:"enviado",owner:String(t?.bankAccount?.ownerName||"").slice(0,90)},actor);
  putSetting(tidKey(tid),{wid:Number(w.id)},actor);
  store.audit("asaas.saque.enviado",null,actor,JSON.stringify({id:Number(w.id),transferencia:tid}));
  return {tid,status:String(t?.status||""),authorized:t?.authorized!==false};
}

/** CPF do destino confere com o reservado? Aceita o CPF mascarado (***.143.689-**) conferindo cada dígito visível. */
function sameCpf(raw,cpf){
  const v=String(raw||"").replace(/[^0-9*]/g,"");
  if(v.length!==11)return false;
  let seen=0;
  for(let i=0;i<11;i++){if(v[i]==="*")continue;seen++;if(v[i]!==cpf[i])return false;}
  return seen>=4;
}
/**
 * Validação de saque: o Asaas pergunta antes de mandar o dinheiro. Fecha por padrão (segurança, 2026-12-12):
 * só aprova a transferência cujo id o próprio site recebeu em sendPayout, Pix, mesmo valor e mesmo CPF,
 * com o saque ainda travado no Cofre. Chave da API vazada não consegue criar uma transferência aprovada.
 */
function validateWithdrawal(body){
  const refuse=reason=>{store.audit("asaas.validacao.recusada",null,"asaas",String(reason).slice(0,160));return {status:"REFUSED",refuseReason:String(reason).slice(0,120)};};
  if(!body||body.type!=="TRANSFER"||!body.transfer)return refuse("Só saques pedidos pelo Cofre do site.");
  const t=body.transfer;
  const tid=String(t.id||"");
  if(!TRANSFER_ID.test(tid))return refuse("Transferência sem id.");
  const wid=setting(tidKey(tid))?.wid;
  if(!wid)return refuse("Transferência que o Cofre não enviou: "+tid);
  const r=setting(resKey(wid));
  if(!r||r.tid!==tid||r.state!=="enviado")return refuse("Sem reserva no Cofre: saque #"+wid);
  if(r.approved&&r.approved!==tid)return refuse("Saque #"+wid+" já aprovado antes");
  if(t.operationType&&t.operationType!=="PIX")return refuse("Saque #"+wid+" não é Pix");
  if(cents(t.value)!==r.cents)return refuse("Valor diferente no saque #"+wid);
  const ref=SAQUE_REF.exec(String(t.externalReference||""));
  if(ref&&Number(ref[1])!==Number(wid))return refuse("Referência diferente no saque #"+wid);
  const key=t.pixAddressKey||t.bankAccount?.pixAddressKey;
  if(key&&cpfDigits(key)!==r.cpf)return refuse("Chave Pix diferente no saque #"+wid);
  const doc=t.bankAccount?.cpfCnpj;
  if(!key&&!sameCpf(doc,r.cpf))return refuse("CPF diferente (ou ausente) no saque #"+wid);
  if(doc&&!sameCpf(doc,r.cpf))return refuse("CPF do recebedor diferente no saque #"+wid);
  const w=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
  if(!w||w.status!=="requested"||!w.paying_at||require("./referrals").payoutCents(w)!==r.cents)return refuse("Saque #"+wid+" não está travado no Cofre");
  putSetting(resKey(wid),{...r,approved:tid},"asaas");
  store.audit("asaas.validacao.aprovada",null,"asaas",JSON.stringify({id:wid,transferencia:tid}));
  return {status:"APPROVED"};
}

/** Transferência conferida na API: DONE marca o saque pago; falha libera para tentar de novo ou pagar na mão. */
function applyVerifiedTransfer(t){
  const ref=SAQUE_REF.exec(String(t?.externalReference||""));
  const wid=ref?Number(ref[1]):setting(tidKey(String(t?.id||"")))?.wid;
  if(!wid)return {kind:"ignored"};
  const r=setting(resKey(wid));
  if(!r||(r.tid&&r.tid!==String(t.id)))return {kind:"review",reason:"transfer-unknown",wid};
  if(t.status==="DONE"){
    if(cents(t.value)!==r.cents){store.audit("asaas.saque.revisar",null,"asaas",JSON.stringify({id:wid,valor:t.value}));return {kind:"review",reason:"amount",wid};}
    const w=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
    putSetting(resKey(wid),{...r,state:"pago"},"asaas");
    if(w&&w.status==="requested"){
      require("./referrals").decideWithdrawal(wid,"paid","asaas");
      store.audit("cofre.saque.pago",null,"asaas",JSON.stringify({id:wid,quem:w.discord_id,valor:w.amount_cents,via:"asaas",transferencia:String(t.id)}));
      return {kind:"payout-done",wid,discordId:w.discord_id,amountCents:w.amount_cents};
    }
    // Já estava resolvido (pago na mão?): o Pix saiu de novo. Avisa.
    store.audit("asaas.saque.duplicado",null,"asaas",JSON.stringify({id:wid,status:w&&w.status}));
    return {kind:"review",reason:"already-resolved",wid};
  }
  if(t.status==="FAILED"||t.status==="CANCELLED"){
    delSetting(resKey(wid));
    store.audit("asaas.saque.falhou",null,"asaas",JSON.stringify({id:wid,status:t.status,motivo:String(t.failReason||"").slice(0,120)}));
    // O saque continua travado no Cofre, com o motivo à vista, e a equipe é avisada (29 Dez 2026).
    const motivo=String(t.failReason||t.status).slice(0,120);
    store.run("UPDATE referral_withdrawals SET revisao=? WHERE id=? AND status='requested'",JSON.stringify(["O Pix pelo Asaas falhou: "+motivo]),wid);
    try{const w=store.row("SELECT discord_id FROM referral_withdrawals WHERE id=?",wid);
      const u=w&&store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",w.discord_id);
      const p=require("./discord").notifyPayment({kind:"saque-mp-falhou",id:wid,nome:u&&(u.display_name||u.username),motivo});if(p&&p.catch)p.catch(()=>{});}catch{/* bot fora do ar */}
    return {kind:"payout-failed",wid,reason:String(t.failReason||t.status).slice(0,120)};
  }
  return {kind:"unchanged",wid};
}

/** Webhook: confere tudo na API do Asaas antes de mexer em pedido ou saque. */
async function processEvent(body,opts={}){
  const ev=String(body?.event||"");
  if(ev.startsWith("PAYMENT_")){
    const id=String(body?.payment?.id||"");
    if(!PAY_ID.test(id))return {kind:"ignored"};
    const pay=await request("GET","/payments/"+id,null,opts);
    return applyVerifiedPayment(pay);
  }
  if(ev.startsWith("TRANSFER_")){
    const id=String(body?.transfer?.id||"");
    if(!TRANSFER_ID.test(id))return {kind:"ignored"};
    const t=await request("GET","/transfers/"+id,null,opts);
    return applyVerifiedTransfer(t);
  }
  return {kind:"ignored"};
}

// Entrega "pelo menos uma vez": o mesmo evento não roda duas vezes seguidas.
const seen=new Map();
function firstTime(eventId){
  const id=String(eventId||"");if(!id)return true;
  if(seen.has(id))return false;
  seen.set(id,Date.now());
  if(seen.size>2000)for(const k of [...seen.keys()].slice(0,1000))seen.delete(k);
  return true;
}
/*
 * Conferência sozinha (2026-12-12): mesmo sem webhook (ou se um aviso se perder), o site pergunta ao Asaas
 * a cada 5 minutos pelos pedidos de cartão abertos (3 dias) e pelos saques enviados; a cada hora, pelos pedidos
 * pagos no cartão nos últimos 120 dias (estorno/contestação). Tudo lido na API oficial, nunca do navegador.
 */
/*
 * Envio sem resposta clara (29 Dez 2026): procura no Asaas a transferência com a referência do saque. Achou uma só, nova,
 * Pix e do mesmo valor: liga ao saque e a conferência segue. Não achou: continua incerto (nunca libera por conta própria,
 * porque liberar um Pix que saiu pagaria duas vezes).
 */
async function acharIncerto(r,opts={}){
  const dia=new Date(Number(r.at||Date.now())-27*3600000).toISOString().slice(0,10);
  const achadas=new Map();
  for(let offset=0;offset<500;offset+=100){
    const l=await request("GET","/transfers?dateCreated%5Bge%5D="+dia+"&limit=100&offset="+offset,null,opts);
    const data=Array.isArray(l?.data)?l.data:[];
    for(const t of data)if(String(t?.externalReference||"")==="wc-saque-"+Number(r.wid)&&TRANSFER_ID.test(String(t.id||""))&&!setting(tidKey(t.id)))achadas.set(String(t.id),t);
    if(!l?.hasMore||!data.length)break;
  }
  if(achadas.size!==1)return null;
  const t=[...achadas.values()][0];
  if(cents(t.value)!==r.cents||(t.operationType&&t.operationType!=="PIX"))return null;
  const atual=setting(resKey(r.wid));
  if(!atual||atual.state!=="incerto")return null;
  putSetting(resKey(r.wid),{...atual,tid:String(t.id),state:"enviado"},"asaas");
  putSetting(tidKey(t.id),{wid:Number(r.wid)},"asaas");
  store.audit("asaas.saque.achado",null,"asaas",JSON.stringify({id:Number(r.wid),transferencia:String(t.id)}));
  return String(t.id);
}
async function reconcile({full=false,opts={}}={}){
  if(!ready())return {skipped:true};
  const out=[];
  const pend=store.all(`SELECT id FROM orders WHERE status='pending' AND checkout_url LIKE 'https://%asaas.com/%'
    AND created_at>datetime('now','-3 days') ORDER BY id DESC LIMIT 50`);
  for(const o of pend){
    try{
      const r=await request("GET","/payments?externalReference=wc-order-"+Number(o.id)+"&limit=10",null,opts);
      for(const pay of (r&&Array.isArray(r.data)?r.data:[]))if(PAID.has(pay.status))out.push(applyVerifiedPayment(pay));
    }catch(e){console.error("[Asaas] conferir pedido",o.id,String(e&&e.message||e).slice(0,120));}
  }
  if(full){
    const paid=store.all(`SELECT payment_id p FROM orders WHERE payment_id LIKE 'asaas-pay_%'
      AND COALESCE(paid_at,created_at)>datetime('now','-120 days') ORDER BY id DESC LIMIT 200`);
    for(const row of paid){
      const id=String(row.p).slice(6);if(!PAY_ID.test(id))continue;
      try{const pay=await request("GET","/payments/"+id,null,opts);if(UNDO.has(pay.status))out.push(applyVerifiedPayment(pay));}
      catch(e){console.error("[Asaas] conferir pago",id,String(e&&e.message||e).slice(0,120));}
    }
  }
  const sent=store.all("SELECT value FROM hidra_settings WHERE key LIKE 'asaas:saque:%'");
  for(const s of sent){
    let r;try{r=JSON.parse(s.value);}catch{continue;}
    // Site caiu no meio do envio: depois de 2 minutos ninguém mais está enviando, então o resultado é incerto.
    if(r&&r.state==="enviando"&&Date.now()-Number(r.at||0)>120000){r={...r,state:"incerto"};putSetting(resKey(r.wid),r,"asaas");store.audit("asaas.saque.incerto",null,"asaas",JSON.stringify({id:Number(r.wid)}));}
    if(r&&r.state==="incerto"){
      try{const tid=await acharIncerto(r,opts);if(tid)r={...r,tid,state:"enviado"};}
      catch(e){console.error("[Asaas] procurar saque",r.wid,String(e&&e.message||e).slice(0,120));}
    }
    if(!r||r.state!=="enviado"||!r.tid||!TRANSFER_ID.test(String(r.tid)))continue;
    try{const t=await request("GET","/transfers/"+String(r.tid),null,opts);if(["DONE","FAILED","CANCELLED"].includes(t.status))out.push(applyVerifiedTransfer(t));}
    catch(e){console.error("[Asaas] conferir saque",r.wid,String(e&&e.message||e).slice(0,120));}
  }
  out.push(...await require("./asaas-carteira").reconcile({full,opts}));
  return {results:out.filter(Boolean)};
}
let timers=null;
function startReconcile(notify){
  if(timers)return timers;
  let busy=false,n=0;
  const tick=async()=>{
    if(busy||!ready())return;busy=true;
    try{
      const {results=[]}=await reconcile({full:n++%12===0});
      for(const r of results){
        if((r.order&&["code-issued","revoked","review"].includes(r.kind)||r.kind==="deposit-reversed")&&notify)await notify(r).catch(()=>{});
        if(String(r.kind||"").startsWith("payout-"))console.info("[Asaas] saque",r.wid,r.kind);
      }
    }catch(e){console.error("[Asaas] conferência",String(e&&e.message||e).slice(0,160));}
    finally{busy=false;}
  };
  const first=setTimeout(tick,20000);first.unref();
  const t=setInterval(tick,5*60000);t.unref();
  timers={stop(){clearTimeout(first);clearInterval(t);}};
  return timers;
}
/** Falhou ao processar: esquece o evento para o reenvio do Asaas rodar de novo. */
function forget(eventId){seen.delete(String(eventId||""));}

module.exports={issues,ready,saqueLigado,saldoCents,request,checkoutOrderCard,tokenOk,applyVerifiedPayment,reservePayout,sendPayout,payoutState,
  validateWithdrawal,applyVerifiedTransfer,processEvent,firstTime,forget,reconcile,startReconcile,AsaasError,_test:{today,cpfDigits,cents}};

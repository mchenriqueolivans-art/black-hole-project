"use strict";
/*
 * Depósito da carteira pelo Asaas (dono, 29 Dez 2026: "todo depósito de carteira ir pra lá"). O dinheiro entra na
 * mesma conta de onde sai o saque automático. O jogador vê o QR e o copia e cola numa página do próprio site.
 *  - QR Pix estático do Asaas: valor fixo, um pagamento só, vence em 30 minutos.
 *  - O saldo só entra com a cobrança RECEIVED (dinheiro disponível), lida na API do Asaas, nunca do navegador nem do
 *    corpo do aviso. CONFIRMED pode ser retenção preventiva do banco: espera.
 *  - Estorno e contestação tiram o valor pelo mesmo caminho do Mercado Pago (wallet.applyVerifiedDeposit).
 * Ligar: CARTEIRA_ASAAS=1 (com o Asaas pronto e uma chave Pix ativa na conta). ASAAS_PIX_KEY é opcional: sem ela o site
 * usa a chave Pix ativa da conta. Desligar volta ao Mercado Pago; o que já foi aberto no Asaas continua sendo conferido.
 */
const store=require("./store");
const {config}=require("./config");
const asaas=require("./asaas");

const VALIDADE_MS=30*60000;
const PREF="asaasqr:";
const QR_ID=/^[A-Za-z0-9_-]{4,100}$/;
const PAY_ID=/^pay_[A-Za-z0-9_-]{4,64}$/;
const DEP_REF=/^wc-dep-(\d{1,15})$/;
const DESFEITO=new Set(["REFUNDED","REFUND_IN_PROGRESS","CHARGEBACK_REQUESTED","CHARGEBACK_DISPUTE","AWAITING_CHARGEBACK_REVERSAL"]);
const pixKey=id=>"asaas:pix:"+Number(id);
const sandbox=()=>String(process.env.ASAAS_ENV||"").trim().toLowerCase()==="sandbox";

/** Depósito novo vai pelo Asaas? Ambiente de teste do Asaas nunca credita no site de verdade. */
function ligado(){
  return String(process.env.CARTEIRA_ASAAS||"").trim()==="1"&&asaas.ready()&&!(sandbox()&&config.mpCredentialMode==="production");
}

let chave=null;
/** Chave Pix que recebe: ASAAS_PIX_KEY ou a chave ativa da conta (aleatória primeiro: não mostra dado pessoal). */
async function chavePix(opts){
  const fixa=String(process.env.ASAAS_PIX_KEY||"").trim();
  if(fixa)return fixa;
  if(chave&&Date.now()-chave.at<10*60000)return chave.key;
  const r=await asaas.request("GET","/pix/addressKeys?status=ACTIVE&limit=20",null,opts);
  const ativas=(Array.isArray(r&&r.data)?r.data:[]).filter(k=>k&&k.key&&(!k.status||k.status==="ACTIVE"));
  const k=ativas.find(x=>x.type==="EVP")||ativas[0];
  if(!k)throw new Error("Asaas sem chave Pix ativa na conta.");
  chave={key:String(k.key),at:Date.now()};
  return chave.key;
}

/** Cria o Pix do depósito. Mesmo formato do Mercado Pago: {preferenceId,url}; a url é a página do QR no site. */
async function checkoutDeposit(dep,opts={}){
  const r=await asaas.request("POST","/pix/qrCodes/static",{addressKey:await chavePix(opts),value:dep.amount_cents/100,format:"ALL",
    description:dep.donate_to?"Doacao BLACK HOLE":dep.room_id?"Inscricao BLACK HOLE":"Carteira BLACK HOLE",
    expirationSeconds:VALIDADE_MS/1000,allowsMultiplePayments:false,externalReference:"wc-dep-"+Number(dep.id)},opts);
  const id=String(r&&r.id||""),copia=String(r&&r.payload||"").trim(),img=String(r&&r.encodedImage||"").replace(/\s+/g,"");
  if(!QR_ID.test(id)||!/^000201[\x20-\x7e]{20,1000}$/.test(copia)||!/^[A-Za-z0-9+/]{100,200000}={0,2}$/.test(img))
    throw new Error("Asaas devolveu um Pix inválido.");
  const ate=Date.now()+VALIDADE_MS;
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'asaas',?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,pixKey(dep.id),JSON.stringify({copia,img,ate}),Date.now());
  return {preferenceId:PREF+id,url:config.publicBaseUrl.replace(/\/$/,"")+"/carteira/pix/"+Number(dep.id),pix:{copia,img,ate}};
}
function pix(depId){
  const r=store.row("SELECT value FROM hidra_settings WHERE key=?",pixKey(depId));
  try{return r?JSON.parse(r.value):null;}catch{return null;}
}

const deposito=(id,userId)=>store.row("SELECT * FROM wallet_deposits WHERE id=? AND discord_id=? AND preference_id LIKE 'asaasqr:%'",Number(id),String(userId||""))||null;

/** Depósito dono desta cobrança: pelo QR que a gerou ou pela referência; os dois precisam bater quando vierem juntos. */
function depositoDe(pay){
  const qr=String(pay&&pay.pixQrCodeId||""),ref=DEP_REF.exec(String(pay&&pay.externalReference||""));
  const doQr=qr?store.row("SELECT * FROM wallet_deposits WHERE preference_id=?",PREF+qr):null;
  const daRef=ref?store.row("SELECT * FROM wallet_deposits WHERE id=? AND preference_id LIKE 'asaasqr:%'",Number(ref[1])):null;
  if(qr&&ref&&(!doQr||!daRef||doQr.id!==daRef.id))return null;
  return doQr||daRef||null;
}
/** Cobrança do Asaas no formato que a carteira já entende. */
function comoPagamento(pay,depId){
  const taxa=Number(pay.value)-Number(pay.netValue);
  return {id:"asaas-"+String(pay.id),external_reference:"wc-dep-"+Number(depId),currency_id:"BRL",
    transaction_amount:typeof pay.value==="number"?pay.value:null,
    fee_details:typeof pay.netValue==="number"&&taxa>=0?[{amount:Math.round(taxa*100)/100}]:null,
    status:DESFEITO.has(pay.status)?"refunded":pay.status==="RECEIVED"&&!pay.deleted&&pay.billingType==="PIX"?"approved":"pending"};
}
/** Aplica uma cobrança JÁ lida na API do Asaas. */
function aplicar(pay){
  if(!PAY_ID.test(String(pay&&pay.id||"")))return {kind:"ignored",reason:"bad-payment-id"};
  const dep=depositoDe(pay);
  if(!dep)return {kind:"ignored",reason:"unknown-reference"};
  const p=comoPagamento(pay,dep.id);
  if(p.status==="pending")return {kind:"unchanged"};
  return require("./wallet").applyVerifiedDeposit(p,{asaas:true});
}

const conferindo=new Map(),ultima=new Map();
/** Pergunta ao Asaas se o Pix deste depósito caiu. Várias abas juntas viram uma consulta só, no máximo uma a cada 4 s. */
function conferir(dep,opts={}){
  const id=Number(dep.id);
  if(conferindo.has(id))return conferindo.get(id);
  if(!opts.agora&&Date.now()-(ultima.get(id)||0)<4000)return Promise.resolve([]);
  if(ultima.size>2000)ultima.clear();
  ultima.set(id,Date.now());
  const qr=String(dep.preference_id||"").slice(PREF.length);
  const p=(async()=>{
    if(!String(dep.preference_id||"").startsWith(PREF)||!QR_ID.test(qr)||!asaas.ready())return [];
    const r=await asaas.request("GET","/payments?pixQrCodeId="+encodeURIComponent(qr)+"&limit=10",null,opts);
    return (Array.isArray(r&&r.data)?r.data:[]).map(aplicar);
  })().finally(()=>conferindo.delete(id));
  conferindo.set(id,p);
  return p;
}

/** Rede de segurança (a cada 5 min, junto da conferência do Asaas): Pix abertos e, na rodada cheia, estornos de 120 dias. */
async function reconcile({full=false,opts={}}={}){
  const out=[];
  const erro=(id,e)=>console.error("[Asaas] conferir depósito",id,String(e&&e.message||e).slice(0,120));
  for(const d of store.all(`SELECT * FROM wallet_deposits WHERE status='pending' AND preference_id LIKE 'asaasqr:%'
    AND created_at>datetime('now',?) ORDER BY id DESC LIMIT 200`,full?"-3 days":"-2 hours"))
    try{out.push(...await conferir(d,{...opts,agora:true}));}catch(e){erro(d.id,e);}
  if(full){
    for(const d of store.all(`SELECT id,payment_id p FROM wallet_deposits WHERE status='approved' AND payment_id LIKE 'asaas-pay_%'
      AND approved_at>datetime('now','-120 days') ORDER BY id DESC LIMIT 500`)){
      const id=String(d.p).slice(6);if(!PAY_ID.test(id))continue;
      try{const pay=await asaas.request("GET","/payments/"+id,null,opts);if(DESFEITO.has(pay.status))out.push(aplicar(pay));}catch(e){erro(d.id,e);}
    }
    // As imagens dos QR vencidos não ficam guardadas.
    store.run("DELETE FROM hidra_settings WHERE key LIKE 'asaas:pix:%' AND CAST(updated_at AS INTEGER)<?",Date.now()-2*86400000);
  }
  return out;
}
module.exports={ligado,deposito,checkoutDeposit,pix,aplicar,conferir,reconcile,comoPagamento,depositoDe,VALIDADE_MS,_test:{esquecer(){chave=null;ultima.clear();}}};

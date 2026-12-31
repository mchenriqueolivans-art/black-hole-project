"use strict";
/*
 * Pix do depósito com o QR dentro do site (dono, 29 Dez 2026: "em vez de gerar ali o QR code leva pra tela do Mercado
 * Pago"). O pagamento Pix é criado direto na API do Mercado Pago, com a mesma referência wc-dep-N de sempre: o aviso e as
 * conferências de valor, conta e estorno continuam os de wallet.applyVerifiedDeposit. Se a API recusar, o depósito abre a
 * página do Mercado Pago, como antes. PIX_NO_SITE=0 desliga.
 */
const store=require("./store");
const {config,paymentReadiness}=require("./config");
const mercadopago=require("./mercadopago");
const PREF="mppix:";
const VALIDADE_MS=31*60000;                                 // o Mercado Pago pede pelo menos 30 minutos
const ligado=()=>String(process.env.PIX_NO_SITE??"").trim()!=="0";
const brasilia=ms=>new Date(ms-3*3600000).toISOString().replace("Z","-03:00");

function corpo(dep,ate){
  return {transaction_amount:dep.amount_cents/100,payment_method_id:"pix",
    description:dep.donate_to?"Doação para jogador Black Hole":dep.room_id?"Inscrição de campeonato Black Hole":"Depósito na carteira Black Hole",
    external_reference:`wc-dep-${Number(dep.id)}`,metadata:{deposit_id:String(dep.id)},
    notification_url:config.mpWebhookUrl||config.publicBaseUrl+"/webhooks/mercadopago",
    // O site não guarda e-mail de jogador: vai um endereço do próprio site, sem dado pessoal.
    payer:{email:`deposito-${Number(dep.id)}@blackholecup.com.br`},date_of_expiration:brasilia(ate)};
}
/** QR e copia e cola de um pagamento lido na API. Formato estranho: null. */
function dados(p){
  const t=p&&p.point_of_interaction&&p.point_of_interaction.transaction_data||{};
  const copia=String(t.qr_code||"").trim(),img=String(t.qr_code_base64||"").replace(/\s+/g,"");
  if(!/^000201[\x20-\x7e]{20,1000}$/.test(copia)||!/^[A-Za-z0-9+/]{100,200000}={0,2}$/.test(img))return null;
  return {copia,img,ate:Date.parse(p.date_of_expiration)||0};
}
/** Mesmo formato do checkout: {preferenceId,url}; a url é a página do QR no site. pix = para mostrar na hora. */
async function checkoutDeposit(dep,{mp=mercadopago}={}){
  if(!ligado())return mp.checkoutDeposit(dep);
  const pronto=paymentReadiness();
  if(!pronto.ready)throw new Error("Pagamentos desativados: "+pronto.issues.join(" "));
  try{
    const ate=Date.now()+VALIDADE_MS;
    const p=await mp.request("POST","/v1/payments",corpo(dep,ate),{idempotencyKey:`wc-dep-pix-v1-${Number(dep.id)}`});
    const pix=dados(p);
    if(!/^\d{1,32}$/.test(String(p.id||""))||p.status!=="pending"||!pix)throw new Error("Mercado Pago devolveu um Pix inválido.");
    return {preferenceId:PREF+p.id,url:config.publicBaseUrl.replace(/\/$/,"")+"/carteira/pix/"+Number(dep.id),pix:{...pix,ate:pix.ate||ate}};
  }catch(error){
    console.error("[Pix no site] depósito",dep.id,String(error&&error.message||error).slice(0,120));
    return mp.checkoutDeposit(dep);
  }
}
const ultima=new Map(),lendo=new Map();
/** Lê o Pix no Mercado Pago (no máximo uma vez a cada 4 s por depósito) e credita se caiu. */
function conferir(dep,{mp=mercadopago,agora=Date.now()}={}){
  const id=Number(dep.id);
  if(lendo.has(id))return lendo.get(id);
  const u=ultima.get(id);
  if(u&&agora-u.at<4000)return Promise.resolve(u.pix);
  const job=(async()=>{
    const p=await mp.payment(String(dep.preference_id||"").slice(PREF.length));
    if(p.status==="approved")require("./wallet").applyVerifiedDeposit(p);
    const pix=["pending","in_process"].includes(p.status)?dados(p):null;
    if(ultima.size>1000)ultima.clear();
    ultima.set(id,{at:agora,pix});
    return pix;
  })().finally(()=>lendo.delete(id));
  lendo.set(id,job);
  return job;
}
const deposito=(id,userId)=>store.row("SELECT * FROM wallet_deposits WHERE id=? AND discord_id=? AND preference_id LIKE 'mppix:%'",Number(id),String(userId||""))||null;
module.exports={PREF,VALIDADE_MS,ligado,corpo,dados,checkoutDeposit,conferir,deposito};

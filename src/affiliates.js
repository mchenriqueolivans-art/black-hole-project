"use strict";
/*
 * Pedido de afiliado do P3ninha (loja). A pessoa preenche o formulário na /loja e o
 * bot publica a ficha num canal do Discord da organização (AFFILIATE_CHANNEL_ID).
 *
 * Os dados pessoais (WhatsApp e e-mail) NÃO são gravados no banco: vão só para o
 * canal. No banco fica apenas o registro de auditoria "quem pediu e quando".
 *
 * validate() e buildMessage() são puras (testáveis sem Discord). O envio usa um
 * "sender" trocável: em produção é o bot; nos testes, um dublê.
 */
const {config}=require("./config");

const COOLDOWN_MS=10*60*1000; // um pedido por conta a cada 10 minutos
const lastSent=new Map();
let sender=null;

const clean=value=>String(value??"").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim();
// Sem markdown nem menção: o texto do formulário entra "cru" na mensagem do bot.
const safe=value=>clean(value).replace(/([\\*_~`|>#@\[\]()])/g,"\\$1");

function validate(input={}){
  const name=clean(input.name),social=clean(input.social),email=clean(input.email).toLowerCase();
  const digits=String(input.whatsapp??"").replace(/\D/g,"");
  if(name.length<2||name.length>60)throw new Error("Informe o seu nome (de 2 a 60 caracteres).");
  if(social.length<3||social.length>100)throw new Error("Informe a sua rede social principal (o @ ou o link).");
  if(digits.length<10||digits.length>13)throw new Error("Informe o WhatsApp com DDD (só números).");
  if(email.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))throw new Error("Informe um e-mail válido.");
  if(!["1","on","true"].includes(String(input.consent??"")))throw new Error("Marque que concorda em enviar os seus dados para a equipe.");
  return {name,social,whatsapp:digits,email};
}

function checkCooldown(userId,now=Date.now()){
  const last=lastSent.get(String(userId));
  if(last&&now-last<COOLDOWN_MS){
    const minutes=Math.ceil((COOLDOWN_MS-(now-last))/60000);
    throw new Error(`Você já enviou um pedido. Tente de novo em ${minutes} min.`);
  }
}
function markSent(userId,now=Date.now()){
  lastSent.set(String(userId),now);
  // não deixa o mapa crescer para sempre
  if(lastSent.size>5000)for(const [k,t] of lastSent)if(now-t>COOLDOWN_MS)lastSent.delete(k);
}

// Teto global: no máximo 30 pedidos por hora no canal, somando todas as contas.
const GLOBAL_MAX=30,GLOBAL_WINDOW_MS=60*60*1000;
let recent=[];
/** Checa e reserva o envio de uma vez (síncrono): pedidos simultâneos não passam juntos. */
function reserve(userId,now=Date.now()){
  checkCooldown(userId,now);
  recent=recent.filter(t=>now-t<GLOBAL_WINDOW_MS);
  if(recent.length>=GLOBAL_MAX)throw new Error("Muitos pedidos de afiliado agora. Tente de novo mais tarde.");
  markSent(userId,now);
  recent.push(now);
  return now;
}
/** Desfaz uma reserva cujo envio falhou, sem apagar uma reserva mais nova. */
function release(userId,stamp){
  const key=String(userId);
  if(lastSent.get(key)===stamp)lastSent.delete(key);
  const index=recent.indexOf(stamp);
  if(index>=0)recent.splice(index,1);
}

function buildMessage(data,who={}){
  const id=/^\d{5,25}$/.test(String(who.userId||""))?String(who.userId):"";
  return {
    title:"Novo pedido de afiliado — P3ninha",
    fields:[
      ["Nome",safe(data.name)],
      ["Rede social principal",safe(data.social)],
      ["WhatsApp",safe(data.whatsapp)],
      ["E-mail",safe(data.email)],
      ["Conta no site",(who.displayName?safe(who.displayName)+" ":"")+(id?`(<@${id}> · ${id})`:"")||"—"]
    ],
    footer:"Enviado pela loja da BLACK HOLE"
  };
}

function setSender(fn){sender=fn;}
async function send(data,who){
  if(!config.affiliateChannel)throw new Error("O canal de afiliados não está configurado.");
  const deliver=sender||require("./discord").sendAffiliateApplication;
  await deliver(buildMessage(data,who),config.affiliateChannel);
}
function resetForTests(){lastSent.clear();recent=[];sender=null;}

module.exports={validate,checkCooldown,markSent,reserve,release,buildMessage,send,setSender,resetForTests,COOLDOWN_MS};

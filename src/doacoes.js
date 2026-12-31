"use strict";
/*
 * Doações (dono, 13 Dez 2026): botão DOAR no perfil público. Abre o cartão HIDRA BANK do jogador e
 * dois jeitos de doar: SALDO DA CARTEIRA (na hora) ou PIX (depósito do valor exato que, ao cair, vira
 * doação sozinho, wallet.donateAfterDeposit). Quem recebe vê o valor no saldo; para sacar, espera a
 * mesma carência dos depósitos (o Pix pode ser contestado). Estorno do depósito desfaz a doação.
 */
const store=require("./store");
const referrals=require("./referrals");

const MIN_CENTS=100;       // R$ 1 pelo saldo
const MIN_PIX_CENTS=500;   // R$ 5 pelo Pix (taxa do Pix)
const MAX_CENTS=100000;    // R$ 1.000 por doação
const MAX_PER_HOUR=10;

function fail(message,status=400){const e=new Error(message);e.expose=true;e.status=status;throw e;}
function target(fromId,toId){
  const to=String(toId||"");
  if(!/^\d{16,22}$/.test(to))fail("Jogador não encontrado.");
  if(to===String(fromId))fail("Você não pode doar para você mesmo.");
  if(!store.row("SELECT 1 x FROM user_accounts WHERE discord_id=?",to))fail("Jogador não encontrado.");
  return to;
}
function amount(value,min){
  const v=typeof value==="number"?value:require("./wallet").cents(value);
  if(!Number.isSafeInteger(v)||v<min)fail(`A doação mínima é ${referrals.money(min)}.`);
  if(v>MAX_CENTS)fail(`A doação máxima é ${referrals.money(MAX_CENTS)} por vez.`);
  return v;
}

/** Passa o valor do saldo de quem doa para o de quem recebe, numa transação. */
function give(fromId,toId,value,{depositId=null,senha}={}){
  const to=target(fromId,toId);
  const v=amount(value,MIN_CENTS);
  if(!depositId)require("./senha-saque").exigir(fromId,senha);   // doar o saldo pede a mesma senha do saque
  return store.tx(()=>{
    if(!depositId){
      require("./situacoes").exigeSaqueLivre(fromId);        // saldo pausado não sai por doação (29 Dez 2026)
      const n=Number(store.row("SELECT COUNT(*) n FROM wallet_donations WHERE from_id=? AND created_at>=datetime('now','-1 hour')",String(fromId)).n);
      if(n>=MAX_PER_HOUR)fail("Você fez muitas doações agora. Espere um pouco.");
    }
    // Seguran\u00e7a: doa\u00e7\u00e3o recebida ainda na car\u00eancia n\u00e3o pode ser doada adiante (o estorno n\u00e3o seguiria a corrente).
    const heldIn=referrals.heldIncoming(fromId);
    if(referrals.balance(String(fromId)).available-heldIn<v)
      fail(`Saldo insuficiente para doar ${referrals.money(v)}. Doe por Pix ou deposite na carteira.`);
    const id=Number(store.run("INSERT INTO wallet_donations(from_id,to_id,amount_cents,deposit_id) VALUES(?,?,?,?)",String(fromId),to,v,depositId).lastInsertRowid);
    store.audit("wallet.donation",id,String(fromId),JSON.stringify({to,amount_cents:v,deposit:depositId}));
    return {id,amount:v};
  });
}

/** Pix: cria o depósito do valor exato marcado para doar; o checkout do Mercado Pago mostra o QR e o copia e cola. */
async function startPix(fromId,toId,value,opts={}){
  const to=target(fromId,toId);
  const v=amount(value,MIN_PIX_CENTS);
  return require("./wallet").startDeposit(String(fromId),v,{...opts,donateTo:to,minCents:MIN_PIX_CENTS});
}

module.exports={give,startPix,MIN_CENTS,MIN_PIX_CENTS,MAX_CENTS};

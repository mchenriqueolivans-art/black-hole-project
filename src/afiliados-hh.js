"use strict";
/*
 * Afiliados HH — Hermes + Hidra (dono, 2026-12-06).
 * Um código só por conta (o @ do Discord, criado uma vez e nunca muda) vale para os dois produtos.
 * Quem compra com o código ganha desconto; o dono do código ganha comissão sobre o valor pago,
 * que fica "a liberar" nos 7 dias de arrependimento e depois cai no saldo da carteira.
 * (src/affiliates.js é outra coisa: o formulário de pedido de afiliado do P3ninha.)
 */
const store=require("./store");

const CODE_RE=/^[a-z0-9_.]{3,20}$/;
/** "@Nick.Pro " → "nick.pro". Devolve "" se não der um código válido. */
function normalize(code){
  const v=String(code??"").trim().replace(/^@+/,"").toLowerCase().replace(/[^a-z0-9_.]/g,"").slice(0,20);
  return CODE_RE.test(v)?v:"";
}

/** Código HH da conta: criado na 1ª vez a partir do @ do Discord; colisão ganha número. */
function codeOf(discordId){
  const id=String(discordId);
  const acc=store.row("SELECT affiliate_code,username,display_name FROM user_accounts WHERE discord_id=?",id);
  if(!acc)throw new Error("Conta não encontrada.");
  if(acc.affiliate_code)return acc.affiliate_code;
  const base=(normalize(acc.username)||normalize(acc.display_name)||("bh"+id.slice(-4))).slice(0,17);
  for(let i=1;i<1000;i++){
    const code=i===1?base:base+i;
    try{
      const done=store.run("UPDATE user_accounts SET affiliate_code=? WHERE discord_id=? AND affiliate_code IS NULL",code,id);
      return done.changes?code:store.row("SELECT affiliate_code c FROM user_accounts WHERE discord_id=?",id).c;
    }catch(error){if(!/UNIQUE/i.test(String(error?.message)))throw error;}
  }
  throw new Error("Não foi possível criar o código de afiliado.");
}

function ownerOf(code){
  const v=normalize(code);
  if(!v)return null;
  return store.row("SELECT discord_id FROM user_accounts WHERE affiliate_code=?",v)?.discord_id||null;
}

module.exports={normalize,codeOf,ownerOf};

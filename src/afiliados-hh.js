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

// Regras de dinheiro (dono, 2026-12-06). Desconto para quem compra com código; comissão sobre o valor PAGO.
const DISCOUNT_PCT=Object.freeze({"hermes-15-dias":3,"hermes-30-dias":5,"hermes-3-meses":8,"hermes-6-meses":8,"hermes-1-ano":8,"hermes-max":5});
const RATE_PCT=Object.freeze({"hermes-15-dias":30,"hermes-30-dias":30,"hermes-3-meses":30,"hermes-6-meses":30,"hermes-1-ano":30,"hermes-max":15,hidra:30});
const BONUS_DAYS=10;
const DAY=86400000;
const HOLD_MS=7*DAY; // os 7 dias de arrependimento (REFUND_WINDOW do Hermes)
const pct=(cents,p)=>Math.floor(Number(cents)*p/100);

/**
 * Preço com o código. Sem código: preço cheio e sem afiliado.
 * error: "Este código é seu." / "Código não encontrado." (a compra não segue com erro).
 */
function quote(buyerId,slug,code){
  const p=store.row("SELECT slug,price_cents FROM products WHERE slug=?",String(slug||""));
  const base=Number(p?.price_cents||0);
  const raw=String(code??"").trim();
  const none={base,price:base,discountPct:0,discount:0,affiliate:null,code:"",error:""};
  if(!raw)return none;
  const owner=ownerOf(raw);
  if(!owner)return {...none,error:"Código não encontrado."};
  if(owner===String(buyerId))return {...none,error:"Este código é seu."};
  const discountPct=DISCOUNT_PCT[p?.slug]||0;
  const discount=pct(base,discountPct);
  return {base,price:base-discount,discountPct,discount,affiliate:owner,code:normalize(raw),error:""};
}

/** Quem ganha a comissão: o dono do código usado; sem código, quem convidou a conta. Nunca a própria conta. */
function beneficiary(buyerId,affiliateId){
  const buyer=String(buyerId);
  const id=affiliateId?String(affiliateId):store.row("SELECT referred_by r FROM user_accounts WHERE discord_id=?",buyer)?.r;
  return id&&id!==buyer?String(id):null;
}

/** Grava a comissão de uma compra do Hermes já paga (chamar dentro da transação da compra). */
function recordSale(order,{buyerId,affiliateId=null,slug,now=Date.now()}){
  const rate=RATE_PCT[slug];
  const aff=beneficiary(buyerId,affiliateId);
  if(!rate||!aff)return null;
  const paid=Number(order.price_cents);
  const first=!store.row("SELECT 1 FROM affiliate_commissions WHERE discord_id=? AND buyer_discord_id=? AND status!='cancelada'",aff,String(buyerId));
  const r=store.run(`INSERT INTO affiliate_commissions(discord_id,buyer_discord_id,product,order_id,paid_cents,rate_pct,amount_cents,bonus_days,release_at)
    VALUES(?,?,'hermes',?,?,?,?,?,?)`,aff,String(buyerId),order.id,paid,rate,pct(paid,rate),first?BONUS_DAYS:0,now+HOLD_MS);
  store.audit("afiliado.comissao",order.id,aff,JSON.stringify({comprador:String(buyerId),pago:paid,taxa:rate}));
  return Number(r.lastInsertRowid);
}

module.exports={normalize,codeOf,ownerOf,quote,recordSale,beneficiary,DISCOUNT_PCT,RATE_PCT,BONUS_DAYS,HOLD_MS};

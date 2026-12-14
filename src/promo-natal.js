"use strict";
// Promoção de Natal do HIDRA MAX (vitalício) — pedido do dono, 14 Dez 2026.
// Durante a promoção o vitalício sai por R$ 600 e o site mostra o valor cheio (R$ 830) riscado.
// Para o "de R$ 830" ser verdade, quando a promoção acaba o preço volta sozinho para R$ 830
// (só se ainda estiver nos R$ 600 da promoção: preço mexido no painel não é tocado).
// PROMO_NATAL_FIM (data ISO) muda o fim sem mexer no código.
const PRECO_PROMO=60000,PRECO_CHEIO=83000,SLUG="hermes-max";
const FIM=(()=>{const t=Date.parse(process.env.PROMO_NATAL_FIM||"");return Number.isFinite(t)?t:Date.parse("2026-12-26T03:00:00Z");})(); // 25 Dez, 23h59 de Brasília
const ativa=(agora=Date.now())=>agora<FIM;
function fimCurto(){const d=new Date(FIM-1);const b=new Date(d.getTime()-3*3600e3);return `${b.getUTCDate()} ${["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"][b.getUTCMonth()]}`;}
// Cartão do vitalício: valor cheio riscado só enquanto a promoção vale e o preço é o da promoção.
function riscado(p,agora=Date.now()){return p?.slug===SLUG&&ativa(agora)&&Number(p.price_cents)===PRECO_PROMO?PRECO_CHEIO:0;}
function encerrarSeAcabou(store,agora=Date.now()){
  if(ativa(agora))return false;
  try{
    const r=store.run("UPDATE products SET price_cents=? WHERE slug=? AND price_cents=?",PRECO_CHEIO,SLUG,PRECO_PROMO);
    if(r.changes){store.audit?.("product.promo_natal_fim",SLUG,"sistema",JSON.stringify({de:PRECO_PROMO,para:PRECO_CHEIO}));console.info("[PROMO] Natal acabou: HIDRA MAX voltou para R$ 830");return true;}
  }catch(e){console.warn("[PROMO] fim da promoção de Natal",e.message);}
  return false;
}
function iniciar(store){encerrarSeAcabou(store);const t=setInterval(()=>encerrarSeAcabou(store),10*60*1000);t.unref?.();return t;}
module.exports={ativa,riscado,encerrarSeAcabou,iniciar,fimCurto,PRECO_PROMO,PRECO_CHEIO,FIM};

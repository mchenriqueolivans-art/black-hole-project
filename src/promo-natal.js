"use strict";
// Promoção do HIDRA MAX (vitalício). 14 Dez 2026: Natal, R$ 600 até 25 Dez.
// 16 Dez 2026 (dono): R$ 380 até 10 Fev 2027. O preço que estava na promoção antiga (R$ 600) desce sozinho para R$ 380.
// Durante a promoção o vitalício sai por R$ 600 e o site mostra o valor cheio (R$ 830) riscado.
// Para o "de R$ 830" ser verdade, quando a promoção acaba o preço volta sozinho para R$ 830
// (só se ainda estiver nos R$ 600 da promoção: preço mexido no painel não é tocado).
// PROMO_NATAL_FIM (data ISO) muda o fim sem mexer no código.
const PRECO_PROMO=38000,PRECO_CHEIO=83000,SLUG="hermes-max";
const PROMOS_ANTIGAS=[60000]; // preço da promoção de Natal: vira o novo preço da promoção
const FIM=(()=>{const t=Date.parse(process.env.PROMO_NATAL_FIM||"");return Number.isFinite(t)?t:Date.parse("2027-02-11T03:00:00Z");})(); // 10 Fev 2027, 23h59 de Brasília
const ativa=(agora=Date.now())=>agora<FIM;
function fimCurto(){const d=new Date(FIM-1);const b=new Date(d.getTime()-3*3600e3);return `${b.getUTCDate()} ${["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"][b.getUTCMonth()]}`;}
// Cartão do vitalício: valor cheio riscado só enquanto a promoção vale e o preço é o da promoção.
// HIDRA Security vital\u00edcio (dono, 16 Dez 2026): R$ 300 com R$ 700 riscado, mesmo fim; depois volta sozinho para R$ 700.
const SEC={slug:"hidra-controle-vitalicio",promo:30000,cheio:70000};
function riscado(p,agora=Date.now()){
  if(!ativa(agora)||!p)return 0;
  if(p.slug===SLUG&&Number(p.price_cents)===PRECO_PROMO)return PRECO_CHEIO;
  if(p.slug===SEC.slug&&Number(p.price_cents)===SEC.promo)return SEC.cheio;
  return 0;
}
function encerrarSeAcabou(store,agora=Date.now()){
  if(ativa(agora))return false;
  try{
    const r=store.run("UPDATE products SET price_cents=? WHERE slug=? AND price_cents=?",PRECO_CHEIO,SLUG,PRECO_PROMO);
    const s=store.run("UPDATE products SET price_cents=? WHERE slug=? AND price_cents=?",SEC.cheio,SEC.slug,SEC.promo);
    if(s.changes)store.audit?.("product.promo_natal_fim",SEC.slug,"sistema",JSON.stringify({de:SEC.promo,para:SEC.cheio}));
    if(r.changes){store.audit?.("product.promo_natal_fim",SLUG,"sistema",JSON.stringify({de:PRECO_PROMO,para:PRECO_CHEIO}));console.info("[PROMO] promoção acabou: HIDRA MAX voltou para R$ 830");return true;}
    if(s.changes)return true;
  }catch(e){console.warn("[PROMO] fim da promoção",e.message);}
  return false;
}
// Enquanto vale: o preço da promoção anterior passa para o desta (preço trocado à mão no painel não é tocado).
function aplicarPromo(store,agora=Date.now()){
  if(!ativa(agora))return false;
  try{
    const r=store.run(`UPDATE products SET price_cents=? WHERE slug=? AND price_cents IN (${PROMOS_ANTIGAS.map(()=>"?").join(",")})`,PRECO_PROMO,SLUG,...PROMOS_ANTIGAS);
    if(r.changes){store.audit?.("product.promo_preco",SLUG,"sistema",JSON.stringify({para:PRECO_PROMO}));console.info("[PROMO] HIDRA MAX agora R$ 380 até 10 Fev");return true;}
  }catch(e){console.warn("[PROMO] preço da promoção",e.message);}
  return false;
}
function iniciar(store){aplicarPromo(store);encerrarSeAcabou(store);const t=setInterval(()=>encerrarSeAcabou(store),10*60*1000);t.unref?.();return t;}
module.exports={SEC,ativa,riscado,aplicarPromo,encerrarSeAcabou,iniciar,fimCurto,PRECO_PROMO,PRECO_CHEIO,FIM};

"use strict";
const test=require("node:test");
const assert=require("node:assert");
const promo=require("../src/promo-natal");

const antes=promo.FIM-1000,depois=promo.FIM+1000;
const max={slug:"hermes-max",price_cents:38000};

test("promoção: R$ 830 riscado só no vitalício, só durante a promoção e só no preço de R$ 380",()=>{
  assert.equal(promo.riscado(max,antes),83000);
  assert.equal(promo.riscado(max,depois),0,"acabou: sem riscado");
  assert.equal(promo.riscado({slug:"hermes-30-dias",price_cents:60000},antes),0,"outro plano não");
  assert.equal(promo.riscado({slug:"hermes-max",price_cents:70000},antes),0,"preço mexido no painel: não inventa desconto");
  assert.equal(promo.fimCurto(),"10 Fev");
});

test("quando acaba, o vitalício volta sozinho para R$ 830 (e não mexe em preço trocado no painel)",()=>{
  const runs=[];const store={run:(sql,...a)=>{runs.push(a);return {changes:1};},audit(){}};
  assert.equal(promo.encerrarSeAcabou(store,antes),false);assert.equal(runs.length,0,"durante a promoção não toca");
  assert.equal(promo.encerrarSeAcabou(store,depois),true);
  assert.deepEqual(runs[0],[83000,"hermes-max",38000],"só troca se ainda estiver em R$ 380");
});

test("durante a promoção, o preço da promoção de Natal (R$ 600) desce para R$ 380; depois do fim não mexe",()=>{
  const runs=[];const store={run:(sql,...a)=>{runs.push(a);return {changes:1};},audit(){}};
  assert.equal(promo.aplicarPromo(store,antes),true);
  assert.deepEqual(runs[0],[38000,"hermes-max",60000],"só troca quem estava em R$ 600");
  assert.equal(promo.aplicarPromo(store,depois),false);assert.equal(runs.length,1);
});

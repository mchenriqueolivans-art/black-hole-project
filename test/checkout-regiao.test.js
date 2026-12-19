"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {buyerRegion}=require("../web/components/checkout");

test("checkout: escolha na tela vence o pais e o idioma",()=>{
  assert.equal(buyerRegion("br","US","en-US"),"br");
  assert.equal(buyerRegion("int","BR","pt-BR"),"int");
});
test("checkout: pais da Cloudflare decide antes do idioma",()=>{
  assert.equal(buyerRegion(null,"BR","en-US"),"br");
  assert.equal(buyerRegion(null,"us","pt-BR"),"int");
  assert.equal(buyerRegion(null,"PT","pt-PT"),"int");
});
test("checkout: sem pais (ou XX/T1) usa o idioma; sem nada fica Brasil",()=>{
  assert.equal(buyerRegion(null,"","en-US,en;q=0.9"),"int");
  assert.equal(buyerRegion(null,"XX","pt-BR,pt;q=0.9"),"br");
  assert.equal(buyerRegion(null,"T1","es"),"int");
  assert.equal(buyerRegion(null,"",""),"br");
  assert.equal(buyerRegion("lixo","",""),"br");
});

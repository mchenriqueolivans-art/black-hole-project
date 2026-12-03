"use strict";
// O balão do chat não aparece na página inicial (dono, 2026-12-03).
const test=require("node:test");
const assert=require("node:assert/strict");
process.env.MP_PAYMENTS_ENABLED="false";
const requestContext=require("../src/request-context");
const {page}=require("../web/components/index");
const sessao={userId:"1",csrf:"x"};
const render=path=>requestContext.run({session:sessao,path},()=>page({title:"t",body:"<main></main>",motion:false}));

test("chat some no início e aparece nas outras páginas",()=>{
  assert.doesNotMatch(render("/"),/ui\/chat\.js/);
  assert.match(render("/"),/ui\/convites\.js/,"convite de sala continua no início");
  assert.match(render("/jogo/superhero"),/ui\/chat\.js/);
});

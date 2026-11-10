"use strict";
// Contexto da requisição em andamento (Plano Mestre, Fase 3).
// Permite que o layout saiba quem está vendo a página (visitante, membro ou
// organização) sem passar a sessão por todas as funções de template.
// Fora de uma requisição (testes que renderizam uma página direto) não há contexto.
const {AsyncLocalStorage}=require("node:async_hooks");
const storage=new AsyncLocalStorage();
module.exports={
  run:(value,fn)=>storage.run(value,fn),
  current:()=>storage.getStore()||null
};

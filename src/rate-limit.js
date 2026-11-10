"use strict";
// Limite de requisições em memória, por janela fixa (Plano Mestre, Fase 2).
// Suficiente para instância única (como roda hoje na Square Cloud). Com mais
// de uma instância seria preciso um armazenamento compartilhado.
function createLimiter({limit,windowMs=60000,maxKeys=10000,now=()=>Date.now()}={}){
  if(!Number.isInteger(limit)||limit<1)throw new Error("limit deve ser um inteiro >= 1.");
  const buckets=new Map();
  function sweep(t){
    for(const [key,b] of buckets)if(t>=b.resetAt)buckets.delete(key);
  }
  /** Conta uma requisição. ok=false quando o limite da janela foi excedido. */
  function hit(key){
    const t=now();
    let b=buckets.get(key);
    if(!b||t>=b.resetAt){
      if(buckets.size>=maxKeys){
        sweep(t);
        // Sob enxurrada de chaves novas, descarta as mais antigas em vez de crescer sem limite.
        while(buckets.size>=maxKeys)buckets.delete(buckets.keys().next().value);
      }
      b={count:0,resetAt:t+windowMs};
      buckets.set(key,b);
    }
    b.count++;
    return {ok:b.count<=limit,remaining:Math.max(0,limit-b.count),retryAfter:Math.max(1,Math.ceil((b.resetAt-t)/1000))};
  }
  return {hit,sweep:()=>sweep(now()),size:()=>buckets.size};
}
module.exports={createLimiter};

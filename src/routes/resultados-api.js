"use strict";
/*
 * HTTP da API de resultados dos jogos (dono, 2026-12-12). Sem cookie: a chave do jogo vai em
 * Authorization: Bearer <chave>.
 *   GET  /api/v1/campeonatos/:id/times  -> times, jogadores (ids) e a queda da vez
 *   POST /api/v1/resultados             -> publica o resultado de uma queda (JSON)
 * Regras e validações em src/resultados-api.js.
 */
const {json,readBody,clientIp}=require("../http-kit");
const {config}=require("../config");
const {createLimiter}=require("../rate-limit");
const api=require("../resultados-api");

const ipLimiter=createLimiter({limit:60});   // por IP, por minuto (inclui chave errada)
const keyLimiter=createLimiter({limit:30});  // por chave, por minuto
const TIMES_RE=/^\/api\/v1\/campeonatos\/(\d{1,9})\/times$/;

async function handle(req,res,u){
  const p=u.pathname;
  const timesMatch=TIMES_RE.exec(p);
  if(p!=="/api/v1/resultados"&&!timesMatch)return false;
  const ip=clientIp(req,config.trustProxy);
  try{
    if(!ipLimiter.hit("ip:"+ip).ok)return json(res,429,{ok:false,erro:"calma",mensagem:"Muitas requisições. Espere um minuto."}),true;
    const key=api.keyFrom(req.headers.authorization);
    if(!key)return json(res,401,{ok:false,erro:"chave",mensagem:"Chave inválida ou revogada. Mande em Authorization: Bearer <chave>."}),true;
    if(!keyLimiter.hit("key:"+key.id).ok)return json(res,429,{ok:false,erro:"calma",mensagem:"Muitos envios com esta chave. Espere um minuto."}),true;
    if(timesMatch){
      if(req.method!=="GET")return json(res,405,{ok:false,erro:"metodo",mensagem:"Use GET."}),true;
      return json(res,200,{ok:true,...api.teamsFor(key,timesMatch[1])}),true;
    }
    if(req.method!=="POST")return json(res,405,{ok:false,erro:"metodo",mensagem:"Use POST com JSON."}),true;
    if(!/^application\/json\b/i.test(String(req.headers["content-type"]||"")))return json(res,415,{ok:false,erro:"tipo",mensagem:"Mande Content-Type: application/json."}),true;
    const raw=await readBody(req,64000);
    const r=api.submit(key,raw,ip);
    return json(res,r.status,r.body),true;
  }catch(error){
    if(error instanceof api.ApiError)return json(res,error.status,{ok:false,erro:error.code,mensagem:error.message}),true;
    if(error&&error.status===413)return json(res,413,{ok:false,erro:"grande",mensagem:"Corpo muito grande."}),true;
    console.error("[API resultados HTTP]",error&&error.message);
    return json(res,500,{ok:false,erro:"erro",mensagem:"Erro interno."}),true;
  }
}
module.exports={handle,sweep:()=>{ipLimiter.sweep();keyLimiter.sweep();}};

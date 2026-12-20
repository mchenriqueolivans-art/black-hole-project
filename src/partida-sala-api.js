"use strict";
/*
 * API de salas da Partida Valendo (dono, 20 Dez 2026: "libera a senha da sala via API que irei configurar depois").
 *
 * Quando todos os jogadores de uma partida da fila pagam, o site chama esta API para criar a sala no jogo.
 * Enquanto as variáveis abaixo não existem, nada é chamado: a staff coloca a senha em /admin/valendo.
 *
 *   PV_SALA_API_URL    endereço que cria a sala (POST, JSON)
 *   PV_SALA_API_TOKEN  enviado em "Authorization: Bearer ..."
 *
 * Corpo enviado:   {partida, codigo, jogo, formato, por_time, valor_cents, jogadores:[{discord_id, lado, capitao}]}
 * Resposta aceita: {senha:"...", sala:"..."}   (sala é opcional: o ID/nome da sala no jogo)
 */
const TIMEOUT_MS=15000;

function configurada(){return Boolean(process.env.PV_SALA_API_URL&&/^https:\/\//i.test(process.env.PV_SALA_API_URL));}

async function pedirSala(p,jogadores){
  if(!configurada()||!p)return false;
  const pv=require("./partida-valendo");
  const body={partida:p.id,codigo:p.codigo,jogo:p.game_id,formato:pv.NOME_FORMATO[p.por_time],por_time:p.por_time,valor_cents:p.valor_cents,
    jogadores:(jogadores||[]).map(j=>({discord_id:j.discord_id,lado:j.lado,capitao:Boolean(j.capitao)}))};
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),TIMEOUT_MS);
  try{
    const r=await fetch(process.env.PV_SALA_API_URL,{method:"POST",signal:ctl.signal,
      headers:{"Content-Type":"application/json",...(process.env.PV_SALA_API_TOKEN?{Authorization:"Bearer "+process.env.PV_SALA_API_TOKEN}:{})},body:JSON.stringify(body)});
    const j=await r.json().catch(()=>({}));
    if(!r.ok||!j||typeof j.senha!=="string"||!j.senha.trim())throw new Error("resposta sem senha (HTTP "+r.status+")");
    pv.definirSenha("api",p.id,j.senha,typeof j.sala==="string"?j.sala:"");
    return true;
  }catch(error){
    require("./store").audit("valendo.api.falhou",p.id,null,String(error&&error.message||error).slice(0,160));
    return false;
  }finally{clearTimeout(timer);}
}

module.exports={configurada,pedirSala};

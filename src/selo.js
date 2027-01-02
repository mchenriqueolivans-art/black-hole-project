"use strict";
/*
 * Selo de verificado e título do perfil (dono, 2 Jan 2027). O selo aparece para quem:
 *   - a organização verificou (profile.verified, /admin/verificados);
 *   - está com o Passe Elite ativo;
 *   - é líder de guilda com o Pro em dia;
 *   - ganhou numa Box: 30 dias na Lendária, para sempre na Singularidade (itens_conta, campo "verificado").
 */
const store=require("./store");

const DIA=864e5;
/** Motivo do selo ("" = sem selo). account precisa de discord_id; profile já lido é aproveitado. */
function verificado(account,now=Date.now()){
  const p=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  if(p.verified===true)return "organizacao";
  const id=account&&account.discord_id?String(account.discord_id):"";
  if(!id)return "";
  for(const r of store.all("SELECT item,criado_em FROM itens_conta WHERE discord_id=? AND campo='verificado'",id))
    if(r.item==="sempre"||Number(r.criado_em)+Number(r.item)*DIA>now)return "box";
  if(require("./missions").elite(id,now))return "elite";
  return require("./guild-teams").proLeader(id)?"guilda":"";
}
const DICA=Object.freeze({organizacao:"Perfil verificado",box:"Perfil verificado",elite:"Verificado com o Passe Elite",guilda:"Verificado, líder de guilda Pro"});

module.exports={verificado,DICA};

"use strict";
/*
 * Sala ativa do jogador (dono, 17 Dez 2026): o launcher mostra o troféu animado abaixo do CRIAR só enquanto a pessoa
 * está num campeonato que não acabou; clicar abre a sala de espera (/launcher/sala). Campeonato acabou = cancelado,
 * chave com campeão ou começou há mais de 2 dias (folga para campeonato de vários dias sem chave).
 */
const store=require("./store");
const DIAS=2;
function salaAtiva(userId,now=Date.now()){
  if(!userId)return null;
  const limite=new Date(now-DIAS*86400000).toISOString();
  const rows=store.all(`SELECT r.id room_id,t.id tid,t.title,t.starts_at,t.status FROM squad_rooms r
      JOIN squad_members m ON m.room_id=r.id JOIN tournaments t ON t.id=r.tournament_id
    WHERE m.discord_id=? AND r.status IN ('open','confirmed') AND t.status NOT IN ('draft','cancelled') AND t.starts_at>=?
    ORDER BY t.starts_at ASC LIMIT 5`,String(userId),limite);
  for(const x of rows){
    let acabou=false;
    try{acabou=Boolean(require("./brackets").build(x.tid).champion);}catch(_){acabou=false;}
    if(!acabou)return {roomId:Number(x.room_id),tournamentId:Number(x.tid),titulo:String(x.title||"")};
  }
  // Organizador (dono, 18 Dez 2026): publicou o campeonato, o troféu aparece para ele também. A sala dele é a do
  // campeonato inteiro: os times que entram, os que já confirmaram e as vagas livres.
  try{
    const PC=require("./painel-campeonato");
    const t=require("./criar-campeonato").meus(userId).find(x=>(x.status==="open"||x.status==="closed")&&!PC.encerrado(x));
    if(t)return {organizador:true,tournamentId:Number(t.id),titulo:String(t.title||"")};
  }catch(_){}
  return null;
}
module.exports={salaAtiva,DIAS};
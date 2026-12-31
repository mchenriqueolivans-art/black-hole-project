"use strict";
/*
 * Emojis do servidor da Black Hole nas mensagens do bot (dono, 30 Dez 2026). Pega pelo nome no servidor oficial: se alguém
 * apagar ou renomear o emoji, a mensagem sai com o emoji comum no lugar, sem quebrar.
 */
const NOMES={galaxia:["BlackHole1","🌌"],dinheiro:["neko_cash","💰"],premio:["pp_coroacdw_cdw","🏆"],jogo:["9504_purple_flame","🎮"],
  certo:["golden_verified_aoc","✅"],rival:["b_blacksaturn_cdw","⚔️"],estrela:["blue_star","👥"]};
function emoji(chave){
  const [nome,comum]=NOMES[chave];
  try{
    const g=require("../discord").client.guilds.cache.get(String(process.env.CARTEIRA_GUILD_ID??"1543646911444291637").trim());
    const e=g?.emojis.cache.find(x=>x.name===nome&&x.available!==false&&!x.roles?.cache.size);
    return e?`<${e.animated?"a":""}:${e.name}:${e.id}>`:comum;
  }catch{return comum;}
}
module.exports={emoji,NOMES};

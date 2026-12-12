"use strict";
/*
 * Campeonatos de 9 de janeiro de 2027 (dono, 2026-12-09: "coloque 5 campeonatos em cada jogo e publique").
 * Roda uma vez ao subir o site: 5 campeonatos grátis, com prêmio "A definir", em cada jogo (menos o GTA 6, que
 * ainda está "Em breve"), já com inscrições abertas. Não cria de novo depois de feito (marca no audit_logs),
 * então apagar ou editar um deles pelo painel não faz ele voltar.
 */
require("./community"); // roda as migrações (colunas format e category)
const store=require("./store");
const {config}=require("./config");
const {GAMES}=require("./games");
const {parseLocalDate}=require("./security");

const MARK="seed.campeonatos.2027-01-09";
const OWNER="1005627760485597236";
const DAY="2027-01-09";
// [título, formato, tipo, vagas, horário]
const BR=[["Eliminatória de Janeiro","mata-mata","eliminatoria",12,"14:00"],["Copa por Quedas","quedas","quedas",16,"16:00"],
  ["Relâmpago de Sábado","quedas","relampago",12,"18:00"],["Liga de Verão","quedas","liga",8,"20:00"],["Treino Aberto","quedas","treino",16,"22:00"]];
const FPS=[["Copa 5x5 de Janeiro","mata-mata","eliminatoria",16,"14:00"],["Relâmpago MD1","mata-mata","relampago",8,"16:00"],
  ["Liga de Verão","quedas","liga",8,"18:00"],["Duelo de Mira","mata-mata","duelo",16,"20:00"],["Scrim Aberta","quedas","treino",8,"22:00"]];

function seedJaneiro2027(){
  if(!config.guildId)return 0;
  if(store.row("SELECT 1 FROM audit_logs WHERE event=? LIMIT 1",MARK))return 0;
  let made=0;
  for(const g of GAMES){
    if(g.id==="gta-vi")continue;
    const fps=require("./tournament-types").genreOf(g.id)==="fps";
    const team=fps?5:4;
    for(const [name,format,category,capacity,hour] of (fps?FPS:BR)){
      const title=`${name} · ${g.name}`;
      if(store.row("SELECT 1 FROM tournaments WHERE guild_id=? AND game_id=? AND title=? LIMIT 1",config.guildId,g.id,title))continue;
      try{
        const t=store.createTournament({guildId:config.guildId,gameId:g.id,ownerId:OWNER,title,startsAt:parseLocalDate(`${DAY}T${hour}`),
          mode:"squad",teamSize:team,capacity,feeCents:0,rounds:3,format,category});
        store.updateStatus(t.id,"open",OWNER);
        made++;
      }catch(error){console.error("[campeonatos 09/01/2027]",g.id,name,error?.message);}
    }
  }
  store.audit(MARK,null,OWNER,`${made} campeonatos criados`);
  console.info(`[BLACK HOLE CUP] Campeonatos de 09/01/2027: ${made} criados`);
  return made;
}
module.exports={seedJaneiro2027,MARK};

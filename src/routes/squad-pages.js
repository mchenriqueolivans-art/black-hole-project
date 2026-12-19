"use strict";
// Páginas da sala do time e da chave (2026-12-01). Exigem login (portão de src/http.js).
const {config}=require("../config");
const store=require("../store");
const squads=require("../squads");
const pages=require("../../web/components/squad");
const {canWatch}=require("../../web/components/tournament");

function createSquadPages({send,redirect,errorPage}){
  function handle(req,res,u,session){
    if(req.method!=="GET"&&req.method!=="HEAD")return false;
    const path=u.pathname;
    let m=/^\/(?:sala\/nova|inscricao)\/(\d{1,15})$/.exec(path);
    if(m){
      if(!session){redirect(res,"/entrar?next="+encodeURIComponent(path));return true;}
      const t=store.tournamentInGuild(Number(m[1]),config.guildId);
      if(!t||t.status==="draft"||t.status==="cancelled"){errorPage(res,404,"Campeonato não disponível.");return true;}
      const mine=squads.activeRoomFor(session.userId,t.id);
      if(mine){redirect(res,"/sala/"+mine.id);return true;}
      // Já tem vaga confirmada por outro caminho: mostra a vaga na página do campeonato.
      if(store.activeRegistration(t.id,session.userId)){redirect(res,"/torneio/"+t.id+"#minha-vaga");return true;}
      if(path.startsWith("/inscricao/")){redirect(res,"/sala/nova/"+t.id);return true;}
      if(t.status!=="open"){redirect(res,"/torneio/"+t.id);return true;}
      send(res,200,pages.newRoomPage(session,t));
      return true;
    }
    // Sala de espera do launcher (dono, 17 Dez 2026): a mesma sala, no layout de lobby (5 vagas e ABRIR CAMPEONATO).
    // Só abre dentro do launcher (src/launcher-gate.js).
    if(path==="/launcher/sala"){
      if(!session){redirect(res,"/entrar?next=%2Flauncher%2Fsala");return true;}
      const ativa=require("../sala-ativa").salaAtiva(session.userId);
      if(!ativa){send(res,200,pages.semSalaPage(session));return true;}
      if(ativa.organizador){
        const t=store.tournament(ativa.tournamentId);
        if(!t){send(res,200,pages.semSalaPage(session));return true;}
        send(res,200,pages.salaOrgPage(session,t,(config.publicBaseUrl||"https://blackholecup.com.br")+"/torneio/"+Number(t.id)));
        return true;
      }
      // Troféu do launcher (dono, 18 Dez 2026): com o time confirmado e o campeonato já começado, abre direto a
      // chave/painel do campeonato; a sala continua em "Minha sala" (?ver=sala).
      if(u.searchParams.get("ver")!=="sala"){
        const room=store.row("SELECT status FROM squad_rooms WHERE id=?",ativa.roomId),t=store.tournament(ativa.tournamentId);
        const comecou=t&&(t.status==="closed"||Date.parse(t.starts_at)<=Date.now());
        if(room&&room.status==="confirmed"&&comecou){redirect(res,"/torneio/"+Number(ativa.tournamentId)+"/chave");return true;}
      }
      try{send(res,200,pages.roomPage(session,ativa.roomId,{lobby:true}));}
      catch(error){if(error.expose)send(res,200,pages.semSalaPage(session));else throw error;}
      return true;
    }
    m=/^\/sala\/(\d{1,15})$/.exec(path);
    if(m){
      if(!session){redirect(res,"/entrar?next="+encodeURIComponent(path));return true;}
      try{send(res,200,pages.roomPage(session,m[1]));}
      catch(error){if(error.expose)errorPage(res,404,"Sala não encontrada ou você não faz parte dela.");else throw error;}
      return true;
    }
    m=/^\/torneio\/(\d{1,15})\/chave$/.exec(path);
    if(m){
      const t=store.tournamentInGuild(Number(m[1]),config.guildId);
      if(!t||t.status==="draft"){errorPage(res,404,"Campeonato não publicado.");return true;}
      send(res,200,pages.bracketPage(session,t,{canWatch:canWatch(t,session)||Boolean(session&&squads.activeRoomFor(session.userId,t.id)),demo:require("../cup-demo").isDemo(t.id,u),app:require("../launcher-gate").doApp(req)}));
      return true;
    }
    return false;
  }
  return {handle};
}
module.exports={createSquadPages};

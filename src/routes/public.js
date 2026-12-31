"use strict";
// Páginas de leitura do site e a API pública antiga (/api/public/*), movidas de
// src/http.js na Fase 2 sem mudar URLs nem respostas.
// Rascunhos nunca aparecem; resultados só depois de homologados pela organização.
const {config}=require("../config");
const store=require("../store");
const games=require("../games");
const pages=require("../../web/views");
const blackHoleFinal=require("../../web/final");
const {gameArea}=require("../../web/components/game");
const {tournamentPage,canWatch}=require("../../web/components/tournament");
const requestContext=require("../request-context");
const {publicScore}=require("../../web/components/score");

function createPublicRoutes({send,json,errorPage,redirect}){
  const published=id=>{
    const t=store.tournamentInGuild(Number(id),config.guildId);
    if(!t||t.status==="draft")return null;
    // Campeonato de jogador apagado no painel some do site (dono, 19 Dez 2026: "apagado no app n apaga no site").
    if(t.status==="cancelled"){try{if(store.row("SELECT 1 x FROM campeonato_jogador WHERE tournament_id=?",t.id))return null;}catch{/* sem a tabela */}}
    return t;
  };
  /** Retorna true quando a rota foi tratada. */
  function handle(req,res,u){
    if(req.method!=="GET")return false;
    const path=u.pathname;
    if(path.startsWith("/pagamento/")){
      send(res,200,pages.message("Pagamento recebido para análise",
        "Confira o Discord: avisamos lá assim que o pagamento for confirmado. A compra (ou a vaga no campeonato) só vale depois que a cobrança for aprovada e o nosso sistema validar a transação."));
      return true;
    }
    if(path==="/api/public/tournaments"){
      const requestedGame=u.searchParams.get("game");
      if(requestedGame&&!games.findGame(requestedGame,{includeLegacy:true})){json(res,400,{error:"invalid_game"});return true;}
      const records=requestedGame?store.tournamentsByGame(requestedGame):store.tournaments();
      const viewer=requestContext.current()?.session||null;
      const salaDe=(v,tid)=>{try{return v?Number(require("../squads").activeRoomFor(v.userId,tid)?.id)||null:null;}catch{return null;}};
      const data=records.filter(t=>t.status!=="draft").map(t=>({
        id:t.id,title:t.title,game_id:t.game_id||"legacy",
        starts_at:t.starts_at,status:t.status,mode:t.mode,capacity:t.capacity,
        confirmed:store.counts(t.id).confirmed,pending:store.counts(t.id).pending,fee_cents:t.fee_cents,
        // Tela de Campeonatos do launcher: "closed" pode ser em andamento ou terminado; e a sala de quem já está inscrito.
        encerrado:Boolean(store.officialState(t.id).published),sala:salaDe(viewer,t.id),
        // Classificação só para quem pode ver o campeonato por dentro (inscritos e organização).
        standings:canWatch(t,viewer)?store.standings(t.id).slice(0,20).map((r,i)=>({rank:i+1,team:r.team_name,points:r.points,wins:r.wins,kills:r.kills,deaths:r.deaths,games:r.rounds_played})):[]
      }));
      json(res,200,{tournaments:data});
      return true;
    }
    // Fase 7: area de jogo no visual novo. 'legacy' continua no renderizador antigo
    // (arquivo historico, sem area publica propria).
    // A lista vem do registro (src/games.js): jogo novo ganha página sem mexer aqui.
    const gameRoute=/^\/jogo\/([a-z0-9-]{1,40})$/.exec(path);
    if(gameRoute&&games.findGame(gameRoute[1])){
      // Guildas têm página própria (dono, 2026-12-01): link antigo com ?guilda= vai para ela.
      const q=u.searchParams.get("guilda");
      if(q!=null){redirect(res,"/jogo/"+gameRoute[1]+"/guildas"+(q?"?guilda="+encodeURIComponent(q.slice(0,40)):""));return true;}
      const oldType=u.searchParams.get("tipo");
      if(oldType!=null){redirect(res,"/jogo/"+gameRoute[1]+"/campeonatos?tipo="+encodeURIComponent(oldType.slice(0,40)));return true;}
      send(res,200,gameArea(gameRoute[1],{view:"chooser"}));return true;}
    const cupsRoute=/^\/jogo\/([a-z0-9-]{1,40})\/campeonatos$/.exec(path);
    if(cupsRoute&&games.findGame(cupsRoute[1])){const q=u.searchParams;send(res,200,gameArea(cupsRoute[1],{type:q.get("tipo")||"",filtros:{modo:q.get("modo")||"",tipo:q.get("tipo")||"",quando:q.get("quando")||"",preco:q.get("preco")||""}}));return true;}
    const guildsRoute=/^\/jogo\/([a-z0-9-]{1,40})\/guildas$/.exec(path);
    if(guildsRoute&&guildsRoute[1]!=="legacy"&&games.findGame(guildsRoute[1])){send(res,200,gameArea(guildsRoute[1],{view:"guildas",guildSearch:u.searchParams.get("guilda")||""}));return true;}
    const apiOfficial=/^\/api\/public\/tournaments\/(\d+)\/results$/.exec(path);
    if(apiOfficial){
      const t=published(apiOfficial[1]);
      if(!t){errorPage(res,404,"Campeonato indisponível.");return true;}
      const report=store.finalReport(t.id);
      if(!report.publication){json(res,404,{error:"result_not_published"});return true;}
      json(res,200,{tournament_id:t.id,title:t.title,official:true,published_at:report.publication.published_at,
        teams:report.rows.map((r,i)=>({rank:i+1,team:r.team_name,points:r.points,kills:r.kills,deaths:r.deaths,games:r.rounds_played})),
        mvp:report.topPlayer?{player:report.topPlayer.game_name,team:report.topPlayer.team_name,kills:report.topPlayer.kills}:null});
      return true;
    }
    // As telas antigas de resultado (final e por queda) saíram: o resultado vive na página do campeonato.
    const oldResult=/^\/torneio\/(\d+)\/(?:resultado-final|queda\/\d+\/resultado)$/.exec(path);
    if(oldResult){
      const t=published(oldResult[1]);
      if(!t){errorPage(res,404,"Campeonato indisponível.");return true;}
      redirect(res,"/torneio/"+t.id+"?aba=quedas#arena");
      return true;
    }
    const publicScores=/^\/torneio\/(\d+)\/pontuacao$/.exec(path);
    if(publicScores){
      const t=published(publicScores[1]);
      if(!t)errorPage(res,404,"Campeonato não publicado.");
      // Placar por quedas: só para quem está inscrito e para a organização.
      else if(!canWatch(t,requestContext.current()?.session||null))redirect(res,"/torneio/"+t.id);
      else redirect(res,"/torneio/"+t.id+"?aba=quedas#arena");
      return true;
    }
    const publicMatch=/^\/torneio\/(\d+)$/.exec(path);
    if(publicMatch){
      const t=published(publicMatch[1]);
      if(!t){errorPage(res,404,"Campeonato não encontrado. Ele pode ter sido apagado pelo organizador.");return true;}
      // Antes de começar, o campeonato vive no card da página do jogo (dono, 2026-12-01: "essa aba
      // não era pra ter mais, manter o padrão do Free Fire"). Quem já tem sala vai para a sala.
      // Em andamento e encerrado continuam aqui (arena, quedas e resultado).
      const preStart=t.status==="open"; // "closed" = iniciado pelo ADM (em andamento): fica na página
      const cups=t.game_id!=="gta-vi"&&games.findGame(t.game_id);
      // Ao vivo (iniciado pelo ADM, sem resultado oficial): abre a chave espelhada / pontos por queda
      // (dono, 2026-12-02: "o botão ao vivo está mandando pro layout antigo").
      if(t.status==="closed"&&!u.searchParams.get("aba")&&!store.officialState(t.id).published){
        redirect(res,"/torneio/"+t.id+"/chave");
        return true;
      }
      if(preStart&&cups&&!u.searchParams.get("aba")){
        const session=requestContext.current()?.session||null;
        let room=null;
        if(session){try{room=require("../squads").activeRoomFor(session.userId,t.id);}catch{room=null;}}
        const type=require("../tournament-types").typeOf(t).id;
        redirect(res,room?`/sala/${Number(room.id)}`:`/jogo/${encodeURIComponent(t.game_id)}/campeonatos?tipo=${encodeURIComponent(type)}#campeonatos`);
        return true;
      }
      send(res,200,tournamentPage(t.id,{tab:u.searchParams.get("aba")||""})); // abas: guildas, classificação, quedas
      return true;
    }
    return false;
  }
  return {handle};
}
module.exports={createPublicRoutes};

"use strict";
/*
 * API JSON da plataforma (Plano Mestre, Fase 2). Base para o novo frontend.
 *
 * Contrato:
 *  - Sucesso: objeto JSON com a chave do recurso (ex.: {"guild":{...}}).
 *  - Erro:    {"error":"codigo_estavel","message":"texto para a pessoa"}.
 *  - Cada rota declara seu acesso: "member" (exige sessão) ou "admin".
 *    Leituras também exigem login no portal fechado. A checagem é feita AQUI, no
 *    servidor, independentemente do portão geral de src/http.js.
 *  - Escritas exigem JSON, cabeçalho X-CSRF-Token da sessão e mesma origem.
 *  - Só campos escolhidos saem nas respostas (nunca SELECT * direto): nada de
 *    invite_hash, tokens, sessões ou dados de pagamento.
 *
 * /api/public/* é a API antiga e continua em routes/public.js.
 */
const crypto=require("node:crypto");
const {config}=require("../config");
const store=require("../store");
const games=require("../games");
const community=require("../community");
const profiles=require("../profiles");
const licensing=require("../licensing");
const v=require("../validate");
const {HttpError}=v;

const avatar=row=>community.avatarUrl({discord_id:row.discord_id,avatar_hash:row.avatar_hash});
const gameView=g=>({id:g.id,name:g.name,tag:g.tag,type:g.type,intro:g.intro});
const profileView=p=>({game_id:p.game_id,nickname:p.nickname,ingame_id:p.ingame_id,platform:p.platform,region:p.region,updated_at:p.updated_at});
const guildView=g=>({id:g.id,name:g.name,tag:g.tag,game_id:g.game_id,description:g.description,
  owner:{discord_id:g.owner_discord_id,display_name:g.owner_name},member_count:g.member_count});
const membershipView=g=>({id:g.id,name:g.name,tag:g.tag,game_id:g.game_id,role:g.role,member_count:g.member_count});
function tournamentView(t){
  const counts=store.counts(t.id);
  return {id:t.id,title:t.title,game_id:t.game_id||"legacy",starts_at:t.starts_at,status:t.status,mode:t.mode,
    players_per_team:t.players_per_team,capacity:t.capacity,rounds:t.rounds,fee_cents:t.fee_cents,
    prizes:{first:t.prize_first,second:t.prize_second,mvp:t.prize_mvp},banner_url:t.banner_url||null,
    confirmed:counts.confirmed,pending:counts.pending};
}
const visible=t=>t&&t.status!=="draft";
const publicTournaments=gameId=>(gameId?store.tournamentsByGame(gameId):store.tournaments()).filter(visible);
const notFound=what=>new HttpError(404,"not_found",`${what} não encontrado(a).`);

function createApiRoutes({json,readBody,getSession,limiter}){
  // ---- leituras ----------------------------------------------------------
  function listGames(){
    return {games:games.GAMES.map(g=>({...gameView(g),
      tournaments:publicTournaments(g.id).length,guilds:community.guildsByGame(g.id).length}))};
  }
  function showGame(ctx){
    const game=games.findGame(ctx.params[0]);
    if(!game)throw notFound("Jogo");
    return {game:gameView(game),tournaments:publicTournaments(game.id).map(tournamentView),
      guilds:community.guildsByGame(game.id).map(guildView)};
  }
  function listGuilds(ctx){
    const filter=v.optionalGame(ctx.query.get("game"),{allowLegacy:true});
    const ids=filter?[filter]:games.GAMES.map(g=>g.id);
    return {guilds:ids.flatMap(id=>community.guildsByGame(id)).map(guildView)};
  }
  function showGuild(ctx){
    const g=community.guild(v.positiveId(ctx.params[0]));
    if(!g)throw notFound("Guilda");
    const members=community.guildMembers(g.id);
    return {guild:{...guildView({...g,member_count:members.length}),created_at:g.created_at,
      members:members.map(m=>({discord_id:m.discord_id,display_name:m.display_name,avatar_url:avatar(m),role:m.role,joined_at:m.joined_at}))}};
  }
  function listTournaments(ctx){
    const filter=v.optionalGame(ctx.query.get("game"),{allowLegacy:true});
    return {tournaments:publicTournaments(filter).map(tournamentView)};
  }
  function showTournament(ctx){
    const t=store.tournamentInGuild(v.positiveId(ctx.params[0]),config.guildId);
    if(!visible(t))throw notFound("Campeonato");
    // Mesma regra da página: classificação só para inscritos (guilda inscrita) e organização.
    const allowed=require("../../web/components/tournament").canWatch(t,ctx.session);
    const standings=allowed?store.standings(t.id).map((r,i)=>({rank:i+1,team:r.team_name,points:r.points,wins:r.wins,
      kills:r.kills,deaths:r.deaths,games:r.rounds_played})):[];
    return {tournament:{...tournamentView(t),standings,official:Boolean(store.officialState(t.id).published)}};
  }
  function showPlayer(ctx){
    const account=community.account(v.discordId(ctx.params[0]));
    if(!account)throw notFound("Jogador");
    return {player:{discord_id:account.discord_id,display_name:account.display_name,avatar_url:avatar(account),bio:account.bio,
      profiles:profiles.profilesFor(account.discord_id).map(profileView),
      guilds:community.guildsFor(account.discord_id).map(membershipView)}};
  }
  function showMe(ctx){
    const s=ctx.session;
    return {user:{discord_id:s.userId,display_name:s.username,avatar_url:s.avatar,is_admin:s.isAdmin},
      // O front precisa do token para enviar em X-CSRF-Token nas escritas.
      csrf:s.csrf,
      profiles:profiles.profilesFor(s.userId).map(profileView),
      guilds:community.guildsFor(s.userId).map(membershipView),
      registrations:community.registrationsFor(s.userId).map(r=>({id:r.id,status:r.status,team:r.team_name,
        tournament:{id:r.tournament_id,title:r.title,game_id:r.game_id,starts_at:r.starts_at}}))};
  }
  // ---- escritas ----------------------------------------------------------
  function saveMyProfile(ctx){
    const game=v.gameId(ctx.params[0]);
    try{
      const saved=profiles.saveProfile(ctx.session.userId,game,{nickname:ctx.body.nickname,ingameId:ctx.body.ingame_id,
        platform:ctx.body.platform,region:ctx.body.region});
      return {profile:profileView(saved)};
    }catch(error){
      // profiles.js só lança mensagens de validação escritas para a pessoa.
      throw new HttpError(400,"invalid_profile",String(error.message).slice(0,200));
    }
  }
  function removeMyProfile(ctx){
    if(!profiles.removeProfile(ctx.session.userId,v.gameId(ctx.params[0])))throw notFound("Perfil");
    return {removed:true};
  }

  /** Subida de rank: a tela pergunta logo antes de comemorar. Ver web/ui/elo.js. */
  function eloVisto(ctx){
    const n=ctx.body.nivel,rank=require("../rank");
    if(!Number.isInteger(n)||n<0||n>=rank.RANKS.length)throw new HttpError(400,"invalid_level","Rank inválido.");
    return {mostra:rank.comemora(ctx.session.userId,n)};
  }

  const ROUTES=[
    {method:"GET",pattern:/^\/api\/games$/,access:"member",run:listGames},
    {method:"GET",pattern:/^\/api\/games\/([a-z0-9-]{1,40})$/,access:"member",run:showGame},
    {method:"GET",pattern:/^\/api\/guilds$/,access:"member",run:listGuilds},
    {method:"GET",pattern:/^\/api\/guilds\/(\d{1,15})$/,access:"member",run:showGuild},
    {method:"GET",pattern:/^\/api\/tournaments$/,access:"member",run:listTournaments},
    {method:"GET",pattern:/^\/api\/tournaments\/(\d{1,15})$/,access:"member",run:showTournament},
    {method:"GET",pattern:/^\/api\/players\/(\d{16,22})$/,access:"member",run:showPlayer},
    {method:"GET",pattern:/^\/api\/me$/,access:"member",run:showMe},
    {method:"PUT",pattern:/^\/api\/me\/profiles\/([a-z0-9-]{1,40})$/,access:"member",write:true,run:saveMyProfile},
    {method:"DELETE",pattern:/^\/api\/me\/profiles\/([a-z0-9-]{1,40})$/,access:"member",write:true,run:removeMyProfile},
    {method:"POST",pattern:/^\/api\/me\/elo$/,access:"member",write:true,run:eloVisto},
    // Sala do time, amigos por jogo, chat e convites (routes/social-api.js).
    ...require("./social-api").SOCIAL_ROUTES,
    ...require("./wallet-api").WALLET_ROUTES
  ];

  function checkCsrf(req,session){
    const token=String(req.headers["x-csrf-token"]||"");
    if(!/^[a-f0-9]{64}$/.test(token)||!crypto.timingSafeEqual(Buffer.from(token,"hex"),Buffer.from(session.csrf,"hex")))
      throw new HttpError(403,"invalid_csrf","Token de segurança inválido ou sessão expirada.");
    if(req.headers["sec-fetch-site"]==="cross-site")
      throw new HttpError(403,"cross_site","Solicitação externa não permitida.");
  }

  /** Trata /api/* (exceto /api/public/*). Retorna true quando respondeu. */
  async function handle(req,res,u){
    const path=u.pathname;
    if(!path.startsWith("/api/")||path.startsWith("/api/public/"))return false;
    try{
      const candidates=ROUTES.map(route=>({route,match:route.pattern.exec(path)})).filter(c=>c.match);
      if(!candidates.length)throw new HttpError(404,"not_found","Rota de API inexistente.");
      const found=candidates.find(c=>c.route.method===req.method);
      if(!found){
        json(res,405,{error:"method_not_allowed",message:"Método não permitido."},{Allow:candidates.map(c=>c.route.method).join(", ")});
        return true;
      }
      const {route,match}=found;
      const session=getSession(req);
      if(!session)throw new HttpError(401,"authentication_required","Entre com Discord para continuar.");
      if(route.access==="admin"&&!session.isAdmin)throw new HttpError(403,"forbidden","Acesso exclusivo da organização.");
      const ctx={params:match.slice(1),query:u.searchParams,session,body:null};
      if(route.write){
        checkCsrf(req,session);
        const limit=limiter.hit("write:"+session.userId);
        if(!limit.ok){
          json(res,429,{error:"rate_limited",message:"Muitas alterações em pouco tempo. Aguarde e tente de novo."},{"Retry-After":String(limit.retryAfter)});
          return true;
        }
        if(req.method!=="DELETE"){
          if(!String(req.headers["content-type"]||"").toLowerCase().startsWith("application/json"))
            throw new HttpError(415,"unsupported_media_type","Envie o corpo como application/json.");
          ctx.body=v.jsonObject(await readBody(req,8000));
        }
      }
      json(res,200,await route.run(ctx));
    }catch(error){
      // error.headers: só cabeçalhos postos pelo próprio servidor (ex.: Retry-After do limite da busca).
      if(error instanceof HttpError)json(res,error.status,{error:error.code,message:error.message},error.headers);
      else if(error.status===413)json(res,413,{error:"payload_too_large",message:"Requisição muito grande."});
      else{
        // Log sem dados pessoais nem corpo da requisição; o cliente não vê detalhes internos.
        console.error("[API]",JSON.stringify({method:req.method,path,error:String(error.message||error).slice(0,200)}));
        json(res,500,{error:"internal_error",message:"Houve uma falha ao processar a solicitação."});
      }
    }
    return true;
  }
  return {handle,ROUTES};
}
module.exports={createApiRoutes};

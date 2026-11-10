"use strict";
const http=require("node:http");
const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const {URL,URLSearchParams}=require("node:url");
const {config,requirePaymentsReady}=require("./config");
const {serveAsset}=require("./static-assets");
const store=require("./store");
const mp=require("./mercadopago");
const {verifiedWebhook,parseLocalDate}=require("./security");
const pages=require("../web/views");
const loginPage=require("../web/login");
const games=require("./games");
const blackHoleFinal=require("../web/final");
const {refreshAnnouncement,notifyPayment}=require("./discord");
const {createWebhookProcessor}=require("./webhook-processor");
const {createAccountRoutes}=require("./account-http");
const sessions=new Map(),oauthStates=new Map();
const COOKIE="winnerscup_session";
const OAUTH_COOKIE="winnerscup_oauth";
const API_DISCORD="https://discord.com/api/v10";
function random() {return crypto.randomBytes(32).toString("hex");}
function cookie(name,value,age) {return `${name}=${encodeURIComponent(value)}; Max-Age=${age}; Path=/; HttpOnly; Secure; SameSite=Lax`;}
function headers(extra={}) {return {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY",
  "Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' https: data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", ...extra};}
function send(res,code,body,contentType="text/html; charset=utf-8",additional={}) {
  res.writeHead(code,headers({"Content-Type":contentType,...additional}));res.end(body);
}
function redirect(res,target,additional={}) {res.writeHead(302,headers({Location:target,...additional}));res.end();}
function errorPage(res,code,message) {send(res,code,pages.message(code===403?"Acesso negado":"Não foi possível concluir",message));}
function cookies(req) {return Object.fromEntries((req.headers.cookie||"").split(";").map(s=>s.trim()).filter(Boolean).map(v=>{const i=v.indexOf("=");return [v.slice(0,i),decodeURIComponent(v.slice(i+1))];}));}
function session(req) {return accountRoutes.getSession(req);}
async function readBody(req,max=65536) {
  let size=0,chunks=[];
  for await (const chunk of req) {size+=chunk.length;if(size>max){const e=new Error("Requisição muito grande.");e.status=413;throw e;}chunks.push(chunk);}
  return Buffer.concat(chunks).toString("utf8");
}
const accountRoutes=createAccountRoutes({send,redirect,errorPage,readBody,cookies,cookie,refreshAnnouncement});
async function authorize(req,res,u) {
  if(!config.clientSecret||!config.publicBaseUrl) return errorPage(res,503,"Configure DISCORD_CLIENT_SECRET e PUBLIC_BASE_URL para usar login no painel.");
  if(u.pathname==="/admin/login") {
    const state=random();oauthStates.set(state,Date.now()+5*60*1000);
    const qp=new URLSearchParams({client_id:config.clientId,redirect_uri:config.publicBaseUrl+"/admin/callback",
      response_type:"code",scope:"identify guilds",state,prompt:"consent"});
    return redirect(res,"https://discord.com/oauth2/authorize?"+qp,{"Set-Cookie":cookie(OAUTH_COOKIE,state,300)});
  }
  if(u.pathname==="/admin/callback") {
    const state=u.searchParams.get("state"),deadline=oauthStates.get(state);
    if(!state||cookies(req)[OAUTH_COOKIE]!==state) return errorPage(res,403,"Login não iniciado neste navegador.");
    oauthStates.delete(state);
    if(!deadline||Date.now()>deadline||!u.searchParams.has("code")) return errorPage(res,403,"Autenticação expirou ou foi recusada.");
    const response=await fetch(API_DISCORD+"/oauth2/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,grant_type:"authorization_code",
        code:u.searchParams.get("code"),redirect_uri:config.publicBaseUrl+"/admin/callback"}),signal:AbortSignal.timeout(10000)});
    if(!response.ok) return errorPage(res,403,"Discord não autorizou a sessão.");
    const token=(await response.json()).access_token;
    const auth={Authorization:`Bearer ${token}`};
    const [userResult,guildResult]=await Promise.all([
      fetch(API_DISCORD+"/users/@me",{headers:auth,signal:AbortSignal.timeout(10000)}),
      fetch(API_DISCORD+"/users/@me/guilds",{headers:auth,signal:AbortSignal.timeout(10000)})
    ]);
    if(!userResult.ok||!guildResult.ok) return errorPage(res,403,"Não foi possível verificar sua conta e as permissões no Discord.");
    const user=await userResult.json(),guilds=await guildResult.json();
    const guild=guilds.find(g=>g.id===config.guildId);
    const permissions=guild?BigInt(guild.permissions||"0"):0n;
    const canManage=Boolean(guild)&&(Boolean(guild.owner)||(permissions & 0x20n)!==0n||(permissions & 0x8n)!==0n);
    if(!canManage && !config.adminIds.has(user.id)) return errorPage(res,403,"Sua conta não tem permissão de Gerenciar Servidor.");
    const id=random();sessions.set(id,{userId:user.id,username:user.global_name||user.username,csrf:random(),expiresAt:Date.now()+12*3600*1000});
    return redirect(res,"/admin",{"Set-Cookie":[cookie(COOKIE,id,12*3600),cookie(OAUTH_COOKIE,"",0)]});
  }
}
function eventForm(form,sess,forEdit=false) {
  const mode=form.get("mode");
  const teamSize=Number(form.get("team_size"));
  const capacity=Number(form.get("capacity"));
  const rounds=Number(form.get("rounds"));
  const feeString=String(form.get("fee")||"").replace(",",".");
  if(!/^\d+(?:\.\d{1,2})?$/.test(feeString)) throw new Error("Valor incorreto. Use reais com até 2 casas decimais.");
  const feeCents=Math.round(Number(feeString)*100);
  if(!["solo","duo","squad"].includes(mode)||!Number.isInteger(teamSize)||teamSize<1||teamSize>10||
      (mode==="solo"&&teamSize!==1)||(mode==="duo"&&teamSize!==2)) throw new Error("Formato e quantidade de jogadores incompatíveis.");
  if(!Number.isInteger(capacity)||capacity<2||capacity>512||!Number.isInteger(rounds)||rounds<1||rounds>50||
      !Number.isSafeInteger(feeCents)||feeCents<0||feeCents>10000000) throw new Error("Vagas, rodadas ou valor inválidos.");
  // Campeonatos pagos podem ser preparados como rascunho; abertura exige homologação financeira.
  const banner=String(form.get("banner")||"").trim();
  if(banner && (!/^https:\/\//i.test(banner)||banner.length>1000)) throw new Error("Banner deve ser URL HTTPS com até 1000 caracteres.");
  return {guildId:config.guildId,gameId:games.requireGame(form.get("game")),ownerId:sess.userId,title:form.get("title"),startsAt:parseLocalDate(form.get("starts_at")),
    mode,teamSize,capacity,feeCents,rounds,vehicle:form.get("vehicle")||"Livre",
    first:String(form.get("first")||"A definir").slice(0,90),second:String(form.get("second")||"A definir").slice(0,90),
    mvp:String(form.get("mvp")||"A definir").slice(0,90),banner:banner||null};
}
async function onPost(req,res,u,sess) {
  if(!sess) return errorPage(res,403,"Faça login no painel primeiro.");
  if(!["/admin/status","/admin/resultado","/admin/cancelar-inscricao","/admin/criar","/admin/editar","/admin/escalacao",
    "/admin/pontuacao/regras","/admin/pontuacao/resultado","/admin/pontuacao/apagar","/admin/pontuacao/jogador","/admin/pontuacao/partida","/admin/oficial"].includes(u.pathname)) return errorPage(res,404,"Ação não encontrada.");
  const raw=await readBody(req,20000),form=new URLSearchParams(raw);
  const presented=form.get("csrf")||"";
  if(!/^[a-f0-9]{64}$/.test(presented)||!crypto.timingSafeEqual(Buffer.from(presented,"hex"),Buffer.from(sess.csrf,"hex"))) {
    return errorPage(res,403,"Token de formulário inválido ou sessão expirada.");
  }
  const id=Number(form.get("id"));
  if(u.pathname!=="/admin/criar"&&(!Number.isSafeInteger(id)||id<1)) return errorPage(res,400,"Identificador inválido.");
  try {
    if(u.pathname==="/admin/oficial") {
      const t=store.tournamentInGuild(id,config.guildId);
      if(!t) throw new Error('Campeonato não encontrado neste servidor.');
      const operation=String(form.get('operation')||'');
      if(form.get('ack')!=='yes') throw new Error('Confirme a revisão do resultado antes de alterar a publicação oficial.');
      const round=Number(form.get('round'));
      if(operation==='publish-round') store.publishRound(id,round,sess.userId);
      else if(operation==='reopen-round') store.reopenRound(id,round,sess.userId);
      else if(operation==='publish-final') store.publishFinal(id,sess.userId);
      else if(operation==='reopen-final') store.reopenFinal(id,sess.userId);
      else throw new Error('Ação oficial desconhecida.');
      await refreshAnnouncement(id);
      return redirect(res,'/admin/torneio/'+id+'/pontuacao'+(Number.isInteger(round)&&round>0?'?queda='+round:''));
    }
    if(u.pathname==="/admin/criar") {
      const event=store.createTournament(eventForm(form,sess));
      return redirect(res,"/admin/torneio/"+event.id);
    }
    if(u.pathname==="/admin/editar") {
      const t=store.tournamentInGuild(id,config.guildId);
      if(!t) throw new Error("Campeonato não encontrado.");
      store.editTournament(id,eventForm(form,sess,true),sess.userId);
      await refreshAnnouncement(id);
      return redirect(res,"/admin/torneio/"+id);
    }
    if(u.pathname==="/admin/escalacao") {
      const reg=store.registration(Number(form.get("registration_id")));
      if(!reg||reg.tournament_id!==id||!store.tournamentInGuild(id,config.guildId)) throw new Error("Inscrição não pertence ao campeonato.");
      store.editRoster(reg.id,form.get("players"),sess.userId);
      return redirect(res,"/admin/torneio/"+id);
    }
    if(u.pathname==="/admin/status") {
      const t=store.tournamentInGuild(id,config.guildId);
      if(!t) throw new Error("Campeonato inexistente.");
      if(!["open","closed"].includes(form.get("status"))) throw new Error("Estado inválido.");
      store.updateStatus(t.id,form.get("status"),sess.userId);
      await refreshAnnouncement(t.id);
      return redirect(res,"/admin/torneio/"+id);
    }
    if(u.pathname==="/admin/cancelar-inscricao") {
      const reg=store.registration(id);
      if(!reg||!store.tournamentInGuild(reg.tournament_id,config.guildId)) throw new Error("Inscrição não encontrada.");
      if(!store.cancelUnpaid(reg.id,sess.userId)) throw new Error("Só é possível liberar reservas ainda pendentes; pagas exigem reembolso no Mercado Pago.");
      await refreshAnnouncement(reg.tournament_id);
      return redirect(res,"/admin/torneio/"+reg.tournament_id);
    }
    if(u.pathname.startsWith("/admin/pontuacao/")) {
      const t=store.tournamentInGuild(id,config.guildId);
      if(!t) throw new Error("Campeonato não encontrado neste servidor.");
      const rid=Number(form.get("registration_id"));
      const round=Number(form.get("round"));
      if(u.pathname==="/admin/pontuacao/partida") {
        store.editRound(id,round,{label:form.get("label"),mapName:form.get("map_name"),status:form.get("status"),scheduledAt:form.get("scheduled_at")},sess.userId);
        return redirect(res,"/admin/torneio/"+id+"/pontuacao?queda="+round);
      }
      if(u.pathname==="/admin/pontuacao/regras") {
        store.editScoring(id,{killPoints:form.get("kill_points"),deathPenalty:form.get("death_penalty"),placements:form.get("placements")},sess.userId);
        return redirect(res,"/admin/torneio/"+id+"/pontuacao");
      }
      if(u.pathname==="/admin/pontuacao/resultado") {
        store.result(id,rid,round,Number(form.get("placement")),Number(form.get("kills")),sess.userId,
          Number(form.get("deaths")),Number(form.get("bonus")),form.get("manual_score"),form.get("note"));
      } else if(u.pathname==="/admin/pontuacao/apagar") {
        store.deleteResult(id,rid,round,sess.userId);
      } else if(u.pathname==="/admin/pontuacao/jogador") {
        store.setPlayerResult(id,rid,round,Number(form.get("player_id")),Number(form.get("kills")),Number(form.get("deaths")),sess.userId,form.get("replace_team")==="yes");
      }
      return redirect(res,"/admin/torneio/"+id+"/pontuacao?queda="+round);
    }
    if(u.pathname==="/admin/resultado") {
      const t=store.tournamentInGuild(id,config.guildId);
      if(!t) throw new Error("Campeonato inexistente.");
      store.result(t.id,Number(form.get("registration_id")),Number(form.get("round")),Number(form.get("placement")),Number(form.get("kills")),sess.userId);
      return redirect(res,"/admin/torneio/"+id);
    }
  } catch(error) {return errorPage(res,400,error.message);}
}
const processMercadoPagoEvent=createWebhookProcessor({store,mp,notifyPayment});
async function onWebhook(req,res,u) {
  if(!config.paymentsEnabled || !config.mpSecret) return send(res,503,"Pagamento não configurado.","text/plain");
  let body,verified;
  try {
    body=JSON.parse(await readBody(req,12000));
    verified=verifiedWebhook({signature:req.headers["x-signature"],requestId:req.headers["x-request-id"],
      queryId:u.searchParams.get("data.id")||u.searchParams.get("data_id"),body,secret:config.mpSecret});
  } catch(error) {
    return send(res,401,"Invalid webhook","text/plain");
  }
  const event=store.enqueueWebhook({...verified,payload:body});
  send(res,200,"OK","text/plain");
  if(!event.deduplicated) queueMicrotask(()=>processMercadoPagoEvent(event.id));
}
function createHttp() {
  const server=http.createServer(async(req,res)=>{
    try {
      const u=new URL(req.url,"http://localhost");
      const method=req.method;
      if(method==="GET"&&u.pathname==="/health") return send(res,200,JSON.stringify({status:"ok"}),"application/json; charset=utf-8");
      // One allowlisted handler for all versioned public CSS/JS files.
      if(serveAsset(req,res,u.pathname,u.searchParams,send))return;
      if(method==="POST"&&u.pathname==="/webhooks/mercadopago") return await onWebhook(req,res,u);
      // Portal privado: só a tela de recepção e o OAuth ficam abertos.
      if(method==="GET"&&u.pathname==="/")
        return send(res,200,session(req)?pages.home():loginPage.loginLanding());
      const authGateway=new Set(["/entrar","/login","/cadastrar","/admin/login","/admin/callback",
        "/recuperar-conta","/sair","/admin/logout"]);
      if(!session(req)&&!authGateway.has(u.pathname)) {
        if(u.pathname.startsWith("/api/"))
          return send(res,401,JSON.stringify({error:"authentication_required"}),"application/json; charset=utf-8");
        return redirect(res,"/");
      }
      if(method==="GET"&&u.pathname.startsWith("/pagamento/")) return send(res,200,pages.message("Pagamento recebido para análise",
        "Confira o Discord. A vaga só estará confirmada quando o Mercado Pago aprovar a cobrança e nosso sistema validar a transação."));
      if(method==="GET"&&u.pathname==="/api/public/tournaments") {
        const requestedGame=u.searchParams.get("game");
        if(requestedGame&&!games.findGame(requestedGame,{includeLegacy:true}))
          return send(res,400,JSON.stringify({error:"invalid_game"}),"application/json; charset=utf-8");
        const records=requestedGame?store.tournamentsByGame(requestedGame):store.tournaments();
        const data=records.filter(t=>t.status!=="draft").map(t=>({
          id:t.id,title:t.title,game_id:t.game_id||"legacy",
          starts_at:t.starts_at,status:t.status,mode:t.mode,capacity:t.capacity,
          confirmed:store.counts(t.id).confirmed,pending:store.counts(t.id).pending,fee_cents:t.fee_cents,
          standings:store.standings(t.id).slice(0,20)
        }));
        return send(res,200,JSON.stringify({tournaments:data}),"application/json; charset=utf-8");
      }
      // Só expõe resultados oficiais após homologação explícita da organização.
      const gameRoute=/^\/jogo\/(fate-trigger|valorant|superhero|legacy)$/.exec(u.pathname);
      if(method==="GET"&&gameRoute)return send(res,200,pages.gameHub(gameRoute[1]));
      const apiOfficial=/^\/api\/public\/tournaments\/(\d+)\/results$/.exec(u.pathname);
      if(method==='GET'&&apiOfficial) {
        const t=store.tournamentInGuild(Number(apiOfficial[1]),config.guildId);
        if(!t || t.status==='draft') return errorPage(res,404,'Campeonato indisponível.');
        const report=store.finalReport(t.id);
        if(!report.publication) return send(res,404,JSON.stringify({error:'result_not_published'}),'application/json; charset=utf-8');
        return send(res,200,JSON.stringify({tournament_id:t.id,title:t.title,official:true,published_at:report.publication.published_at,
          teams:report.rows.map((r,i)=>({rank:i+1,team:r.team_name,points:r.points,kills:r.kills,deaths:r.deaths,games:r.rounds_played})),
          mvp:report.topPlayer?{player:report.topPlayer.game_name,team:report.topPlayer.team_name,kills:report.topPlayer.kills}:null}),
          'application/json; charset=utf-8');
      }
      const finalUrl=/^\/torneio\/(\d+)\/resultado-final$/.exec(u.pathname);
      if(method==='GET'&&finalUrl) {
        const t=store.tournamentInGuild(Number(finalUrl[1]),config.guildId);
        if(!t || t.status==='draft') return errorPage(res,404,'Campeonato indisponível.');
        const report=store.finalReport(t.id);
        if(!report.publication) return errorPage(res,404,'Resultado final ainda não homologado.');
        return send(res,200,blackHoleFinal.resultPage(report));
      }
      const roundUrl=/^\/torneio\/(\d+)\/queda\/(\d+)\/resultado$/.exec(u.pathname);
      if(method==='GET'&&roundUrl) {
        const t=store.tournamentInGuild(Number(roundUrl[1]),config.guildId);
        if(!t || t.status==='draft') return errorPage(res,404,'Campeonato indisponível.');
        const report=store.roundReport(t.id,Number(roundUrl[2]));
        if(!report.publication) return errorPage(res,404,'Resultado da queda ainda não homologado.');
        return send(res,200,blackHoleFinal.resultPage(report));
      }
      const publicScores=/^\/torneio\/(\d+)\/pontuacao$/.exec(u.pathname);
      if(method==="GET"&&publicScores) {
        const t=store.tournamentInGuild(Number(publicScores[1]),config.guildId);
        if(!t||t.status==="draft") return errorPage(res,404,"Campeonato não publicado.");
        return send(res,200,pages.scorePublic(t));
      }
      const publicMatch=/^\/torneio\/(\d+)$/.exec(u.pathname);
      if(method==="GET"&&publicMatch) {
        const t=store.tournamentInGuild(Number(publicMatch[1]),config.guildId);
        if(!t||t.status==="draft") return errorPage(res,404,"Campeonato não publicado.");
        return send(res,200,pages.eventDetails(t));
      }
      if(await accountRoutes.handle(req,res,u)) return;

      if(u.pathname.startsWith("/admin")) {
        const s=session(req);
        if(!s) return redirect(res,"/admin/login");
        if(!s.isAdmin) return errorPage(res,403,"Acesso exclusivo da organização. Seu perfil pessoal está em Minha conta.");
        if(method==="POST") return await onPost(req,res,u,s);
        if(method==="GET"&&u.pathname==="/admin") return send(res,200,pages.admin(s));
        const detail=/^\/admin\/torneio\/(\d+)$/.exec(u.pathname);
        if(method==="GET"&&detail) {
          const t=store.tournamentInGuild(Number(detail[1]),config.guildId);
          if(!t) return errorPage(res,404,"Campeonato não encontrado.");
          return send(res,200,pages.manageEvent(t,s));
        }
        const previewFinal=/^\/admin\/torneio\/(\d+)\/resultado-final$/.exec(u.pathname);
        if(method==='GET'&&previewFinal) {
          const t=store.tournamentInGuild(Number(previewFinal[1]),config.guildId);
          if(!t) return errorPage(res,404,'Campeonato não encontrado.');
          const round=u.searchParams.has('queda')?Number(u.searchParams.get('queda')):null;
          return send(res,200,blackHoleFinal.resultPage(round?store.roundReport(t.id,round):store.finalReport(t.id),{preview:true}));
        }
        const scoreAdmin=/^\/admin\/torneio\/(\d+)\/pontuacao$/.exec(u.pathname);
        if(method==="GET"&&scoreAdmin) {
          const t=store.tournamentInGuild(Number(scoreAdmin[1]),config.guildId);
          if(!t) return errorPage(res,404,"Campeonato não encontrado.");
          return send(res,200,pages.scoreAdmin(t,s,u.searchParams.get("queda")));
        }
        const scoreExport=/^\/admin\/score\/export\/(\d+)$/.exec(u.pathname);
        if(method==="GET"&&scoreExport) {
          const t=store.tournamentInGuild(Number(scoreExport[1]),config.guildId);
          if(!t) return errorPage(res,404,"Campeonato não encontrado.");
          return send(res,200,store.scoreCsv(t.id),"text/csv; charset=utf-8",{"Content-Disposition":`attachment; filename="quedas-${t.id}.csv"`});
        }
        const rankingExport=/^\/admin\/ranking\/export\/(\d+)$/.exec(u.pathname);
        if(method==="GET"&&rankingExport) {
          const t=store.tournamentInGuild(Number(rankingExport[1]),config.guildId);
          if(!t) return errorPage(res,404,"Campeonato não encontrado.");
          return send(res,200,store.standingsCsv(t.id),"text/csv; charset=utf-8",{"Content-Disposition":`attachment; filename="classificacao-${t.id}.csv"`});
        }
        const download=/^\/admin\/export\/(\d+)$/.exec(u.pathname);
        if(method==="GET"&&download) {
          const t=store.tournamentInGuild(Number(download[1]),config.guildId);
          if(!t) return errorPage(res,404,"Campeonato não encontrado.");
          return send(res,200,store.csvRows(t.id),"text/csv; charset=utf-8",{"Content-Disposition":`attachment; filename="inscritos-${t.id}.csv"`});
        }
        const financeDownload=/^\/admin\/export-financeiro\/(\d+)$/.exec(u.pathname);
        if(method==="GET"&&financeDownload) {
          const t=store.tournamentInGuild(Number(financeDownload[1]),config.guildId);
          if(!t) return errorPage(res,404,"Campeonato não encontrado.");
          return send(res,200,store.financialCsv(t.id),"text/csv; charset=utf-8",{"Content-Disposition":`attachment; filename="financeiro-${t.id}.csv"`});
        }
      }
      return errorPage(res,404,"Página não encontrada.");
    } catch(error) {
      console.error("[HTTP]",error.message);
      if(!res.headersSent) return errorPage(res,error.status||500,error.status===413?error.message:"Houve uma falha ao processar a solicitação.");
      return res.end();
    }
  });
  server.listen(config.port,config.bindHost,()=>console.info(`[HTTP] http://${config.bindHost}:${config.port}`));
  const clear=setInterval(()=>{
    store.expirePending();
    for(const [key,val] of sessions) if(Date.now()>val.expiresAt) sessions.delete(key);
    for(const [key,deadline] of oauthStates) if(Date.now()>deadline) oauthStates.delete(key);
  },60000);
  clear.unref();
  return server;
}
module.exports={createHttp,processMercadoPagoEvent};

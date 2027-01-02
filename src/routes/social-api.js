"use strict";
/*
 * Rotas JSON da sala do time, dos amigos por jogo, do chat e dos convites (2026-12-01).
 * Entram na mesma tabela de rotas de routes/api.js: mesma sessão obrigatória, mesmo
 * CSRF e limite nas escritas. Erros de regra (texto para a pessoa) viram 400/403/404.
 */
const social=require("../social");
const squads=require("../squads");
const brackets=require("../brackets");
const store=require("../store");
const {config}=require("../config");
const {HttpError}=require("../validate");

const GAME="([a-z0-9-]{1,40})";
const ID="(\\d{1,15})";
const USER="(\\d{16,22})";

/** Converte o erro de regra dos módulos (expose) em resposta com a mensagem para a pessoa. */
function safe(fn){
  return ctx=>{
    social.touch(ctx.session.userId);
    try{return fn(ctx);}
    catch(error){
      if(error instanceof HttpError)throw error;
      if(error&&(error.expose||/^[A-ZÀ-Úa-zà-ú]/.test(String(error.message||""))&&!/SQLITE|constraint|undefined|null|TypeError/i.test(String(error.message))))
        throw new HttpError(error.status||400,"rule",String(error.message).slice(0,200));
      throw error;
    }
  };
}
const body=ctx=>ctx.body||{};
const valendoConvites=id=>{try{return require("../partida-valendo").convitesPara(id);}catch(error){console.error("[convites-valendo]",String(error&&error.message||error).slice(0,200));return [];}};
const me=ctx=>ctx.session.userId;

/*
 * Entrar na sala por código (auditoria, 2026-12-06): tentativas ERRADAS têm limite próprio, por conta
 * (10 a cada 15 min) e por IP (30 a cada 15 min; o IP é mais folgado porque muita gente divide o mesmo
 * IP na internet do celular). Assim ninguém sai testando códigos até achar a sala de outro time.
 */
const CODE_WINDOW_MS=15*60*1000;
const CODE_FAILS={user:10,ip:30};
const codeFails=new Map();
function codeKeys(ctx){
  const keys=[["u:"+me(ctx),CODE_FAILS.user]];
  const ip=require("../request-context").current()?.ip;
  if(ip)keys.push(["ip:"+ip,CODE_FAILS.ip]);
  return keys;
}
function codeWait(keys,now){
  let wait=0;
  for(const [key,limit] of keys){
    const b=codeFails.get(key);
    if(b&&now<b.resetAt&&b.count>=limit)wait=Math.max(wait,b.resetAt-now);
  }
  return wait;
}
function codeFailed(keys,now){
  if(codeFails.size>=20000)for(const [key,b] of codeFails)if(now>=b.resetAt)codeFails.delete(key);
  while(codeFails.size>=20000)codeFails.delete(codeFails.keys().next().value);
  for(const [key] of keys){
    let b=codeFails.get(key);
    if(!b||now>=b.resetAt){b={count:0,resetAt:now+CODE_WINDOW_MS};codeFails.set(key,b);}
    b.count++;
  }
}
function joinWithCode(ctx){
  const keys=codeKeys(ctx),now=Date.now();
  const wait=codeWait(keys,now);
  if(wait)throw new HttpError(429,"rate_limited",`Muitas tentativas de código erradas. Aguarde ${Math.max(1,Math.ceil(wait/60000))} min e tente de novo.`);
  try{return {room_id:squads.joinByCode(me(ctx),body(ctx).codigo).id};}
  // Só código inexistente conta: "sala cheia", "já está em outra sala" etc. vêm com o código CERTO.
  catch(error){if(error&&error.badCode)codeFailed(keys,now);throw error;}
}

/*
 * Busca de jogadores (auditoria, 2026-12-06): no máximo 30 por minuto por conta, nas duas rotas
 * (global e por jogo), para ninguém varrer a lista de contas.
 */
const searchLimiter=require("../rate-limit").createLimiter({limit:30,maxKeys:20000});
function searchPlayers(ctx,gameId){
  const limit=searchLimiter.hit(String(me(ctx)));
  if(!limit.ok){
    const error=new HttpError(429,"rate_limited","Muitas buscas em pouco tempo. Aguarde um minuto e tente de novo.");
    error.headers={"Retry-After":String(limit.retryAfter)};
    throw error;
  }
  return {players:social.searchPlayers(me(ctx),gameId,ctx.query.get("q"))};
}

const SOCIAL_ROUTES=[
  // Chat global (dono, 2026-12-02): amigos valem para todos os jogos; a lista traz também cada guilda da pessoa.
  {method:"GET",pattern:/^\/api\/social\/resumo$/,access:"member",run:safe(ctx=>({summary:social.summary(me(ctx))}))},
  {method:"GET",pattern:/^\/api\/social\/conversas$/,access:"member",run:safe(ctx=>({...social.friends(me(ctx)),guilds:social.myGuilds(me(ctx))}))},
  {method:"GET",pattern:/^\/api\/social\/buscar$/,access:"member",run:safe(ctx=>searchPlayers(ctx,null))},
  {method:"POST",pattern:/^\/api\/social\/amigos$/,access:"member",write:true,run:safe(ctx=>social.requestFriend(me(ctx),null,String(body(ctx).alvo||"")))},
  {method:"POST",pattern:new RegExp(`^/api/social/amigos/${USER}/responder$`),access:"member",write:true,run:safe(ctx=>social.answerFriend(me(ctx),null,ctx.params[0],body(ctx).aceitar===true))},
  {method:"DELETE",pattern:new RegExp(`^/api/social/amigos/${USER}$`),access:"member",write:true,run:safe(ctx=>({removed:social.removeFriend(me(ctx),null,ctx.params[0])}))},
  {method:"GET",pattern:new RegExp(`^/api/social/conversa/(g\\d{1,12}|\\d{16,22})$`),access:"member",run:safe(ctx=>({messages:social.messages(me(ctx),null,ctx.params[0],ctx.query.get("depois")),invite:social.inviteInfo(me(ctx),null,ctx.params[0])}))},
  {method:"POST",pattern:new RegExp(`^/api/social/conversa/(g\\d{1,12}|\\d{16,22})$`),access:"member",write:true,run:safe(ctx=>social.send(me(ctx),null,ctx.params[0],body(ctx).texto))},
  {method:"POST",pattern:new RegExp(`^/api/social/conversa/${USER}/convite-guilda/${ID}$`),access:"member",write:true,run:safe(ctx=>social.inviteToGuild(me(ctx),ctx.params[1],ctx.params[0]))},
  // Bolha do chat: resumo leve (não lidas e pedidos) para o número na bolha.
  {method:"GET",pattern:new RegExp(`^/api/social/${GAME}/resumo$`),access:"member",run:safe(ctx=>({summary:social.summary(me(ctx),ctx.params[0])}))},
  // Tempo real (servidor do chat): senha de 2 minutos para abrir a conexão; sem configuração, enabled:false.
  {method:"GET",pattern:/^\/api\/social\/tempo-real$/,access:"member",run:safe(ctx=>{const t=require("../realtime").token(me(ctx));return t?{enabled:true,...t}:{enabled:false};})},
  {method:"GET",pattern:new RegExp(`^/api/social/${GAME}/amigos$`),access:"member",run:safe(ctx=>({...social.friends(me(ctx),ctx.params[0]),...social.guildRoster(me(ctx),ctx.params[0])}))},
  {method:"GET",pattern:new RegExp(`^/api/social/${GAME}/buscar$`),access:"member",run:safe(ctx=>searchPlayers(ctx,ctx.params[0]))},
  {method:"POST",pattern:new RegExp(`^/api/social/${GAME}/amigos$`),access:"member",write:true,run:safe(ctx=>social.requestFriend(me(ctx),ctx.params[0],String(body(ctx).alvo||"")))},
  {method:"POST",pattern:new RegExp(`^/api/social/${GAME}/amigos/${USER}/responder$`),access:"member",write:true,run:safe(ctx=>social.answerFriend(me(ctx),ctx.params[0],ctx.params[1],body(ctx).aceitar===true))},
  {method:"DELETE",pattern:new RegExp(`^/api/social/${GAME}/amigos/${USER}$`),access:"member",write:true,run:safe(ctx=>({removed:social.removeFriend(me(ctx),ctx.params[0],ctx.params[1])}))},
  {method:"GET",pattern:new RegExp(`^/api/social/${GAME}/chat/(guild|\\d{16,22})$`),access:"member",run:safe(ctx=>({messages:social.messages(me(ctx),ctx.params[0],ctx.params[1],ctx.query.get("depois")),invite:social.inviteInfo(me(ctx),ctx.params[0],ctx.params[1])}))},
  // Convite de guilda pela conversa privada (dono, 2026-12-01): líder/staff convida, o amigo aceita ou recusa.
  {method:"POST",pattern:new RegExp(`^/api/social/${GAME}/chat/${USER}/convite-guilda$`),access:"member",write:true,run:safe(ctx=>social.inviteToGuild(me(ctx),ctx.params[0],ctx.params[1]))},
  {method:"POST",pattern:new RegExp(`^/api/social/convites-guilda/${ID}$`),access:"member",write:true,run:safe(ctx=>social.answerGuildInvite(me(ctx),ctx.params[0],body(ctx).aceitar===true))},
  // Denunciar mensagem: vai para o Painel da organização.
  {method:"POST",pattern:new RegExp(`^/api/social/mensagens/${ID}/denunciar$`),access:"member",write:true,run:safe(ctx=>social.report(me(ctx),ctx.params[0],body(ctx).motivo))},
  {method:"POST",pattern:new RegExp(`^/api/social/${GAME}/chat/(guild|\\d{16,22})$`),access:"member",write:true,run:safe(ctx=>social.send(me(ctx),ctx.params[0],ctx.params[1],body(ctx).texto))},
  {method:"POST",pattern:new RegExp(`^/api/bloqueios/${USER}$`),access:"member",write:true,run:safe(ctx=>({blocked:social.block(me(ctx),ctx.params[0])}))},
  {method:"DELETE",pattern:new RegExp(`^/api/bloqueios/${USER}$`),access:"member",write:true,run:safe(ctx=>({blocked:!social.unblock(me(ctx),ctx.params[0])}))},
  {method:"GET",pattern:/^\/api\/bloqueios$/,access:"member",run:safe(ctx=>({blocked:social.blockedList(me(ctx))}))},
  // Popup de convite (15 s): consultado de poucos em poucos segundos em qualquer página.
  // Junto vêm os convites de squad da Partida Valendo (dono, 20 Dez 2026), com kind:"valendo".
  {method:"GET",pattern:/^\/api\/convites$/,access:"member",run:safe(ctx=>({invites:[...squads.pendingInvites(me(ctx)),...valendoConvites(me(ctx))]}))},
  {method:"POST",pattern:new RegExp(`^/api/convites-valendo/${ID}$`),access:"member",write:true,run:safe(ctx=>require("../partida-valendo").responderConvite(me(ctx),ctx.params[0],String(body(ctx).acao||"")))},
  {method:"POST",pattern:new RegExp(`^/api/convites/${ID}$`),access:"member",write:true,run:safe(ctx=>squads.respond(me(ctx),ctx.params[0],String(body(ctx).acao||"")))},
  // Sala do time
  {method:"POST",pattern:/^\/api\/salas$/,access:"member",write:true,run:safe(ctx=>{
    const b=body(ctx);
    if(b.salvo===true){const r=squads.createFromSaved(me(ctx),b.torneio);return {room_id:r.room.id,invites:r.invites};}
    if(b.time_guilda!=null){const r=squads.createFromGuildTeam(me(ctx),b.torneio,b.time_guilda);return {room_id:r.room.id,invites:r.invites};}
    return {room_id:squads.createRoom(me(ctx),b.torneio,b.nome).id};
  })},
  {method:"POST",pattern:/^\/api\/salas\/entrar$/,access:"member",write:true,run:safe(joinWithCode)},
  {method:"GET",pattern:new RegExp(`^/api/salas/${ID}$`),access:"member",run:safe(ctx=>squads.view(me(ctx),ctx.params[0],ctx.session))},
  {method:"GET",pattern:new RegExp(`^/api/salas/${ID}/lista$`),access:"member",run:safe(ctx=>{
    squads.view(me(ctx),ctx.params[0],ctx.session);
    return squads.invitables(me(ctx),ctx.params[0],ctx.query.get("aba")==="guilda"?"guild":"friends");
  })},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/convidar$`),access:"member",write:true,run:safe(ctx=>squads.invite(me(ctx),ctx.params[0],body(ctx).ids))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/premio$`),access:"member",write:true,run:safe(ctx=>squads.setPrize(me(ctx),ctx.params[0],String(body(ctx).modo||""),body(ctx).dono))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/pagamento-modo$`),access:"member",write:true,run:safe(ctx=>squads.setPayMode(me(ctx),ctx.params[0],String(body(ctx).modo||""),body(ctx).valores))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/pagar$`),access:"member",write:true,run:safe(ctx=>squads.pay(me(ctx),ctx.params[0],{vale:body(ctx).vale===true}))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/confirmar$`),access:"member",write:true,run:safe(ctx=>squads.confirmFree(me(ctx),ctx.params[0]))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/sair$`),access:"member",write:true,run:safe(ctx=>squads.leave(me(ctx),ctx.params[0]))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/cancelar-inscricao$`),access:"member",write:true,run:safe(ctx=>squads.cancelRegistration(me(ctx),ctx.params[0],{remove:body(ctx).excluir===true}))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/presenca$`),access:"member",write:true,run:safe(ctx=>squads.checkIn(me(ctx),ctx.params[0]))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/chat$`),access:"member",write:true,run:safe(ctx=>squads.sendChat(me(ctx),ctx.params[0],body(ctx).texto))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/remover$`),access:"member",write:true,run:safe(ctx=>squads.kick(me(ctx),ctx.params[0],String(body(ctx).id||"")))},
  // Código do Hidra AC do próprio jogador (campeonato começou): copiado sem aparecer na tela.
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/hidra-codigo$`),access:"member",write:true,run:safe(ctx=>squads.hidraCode(me(ctx),ctx.params[0]))},
  {method:"POST",pattern:new RegExp(`^/api/salas/${ID}/nome$`),access:"member",write:true,run:safe(ctx=>squads.rename(me(ctx),ctx.params[0],body(ctx).nome))},
  // Chave de mata-mata: a organização marca o vencedor de cada jogo.
  {method:"POST",pattern:new RegExp(`^/api/torneios/${ID}/chave$`),access:"admin",write:true,run:safe(ctx=>{
    const t=store.tournamentInGuild(Number(ctx.params[0]),config.guildId);
    if(!t)throw new HttpError(404,"not_found","Campeonato não encontrado.");
    const b=body(ctx);
    const bracket=b.limpar===true?brackets.clearWinner(t.id,b.rodada,b.jogo,me(ctx)):brackets.setWinner(t.id,b.rodada,b.jogo,b.vencedor,me(ctx));
    return {champion:bracket.champion};
  })}
];
module.exports={SOCIAL_ROUTES};

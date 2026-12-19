"use strict";
/*
 * API de resultados dos jogos (dono, 2026-12-12 — reforma do painel, Fase 2).
 * O jogo manda o resultado de uma queda com a própria chave e o resultado PUBLICA SOZINHO
 * (decisão do dono). Para não ter falha:
 *  - chave por jogo, gerada no painel e mostrada uma vez; no banco só o hash (sha256). Revogável.
 *  - a chave só vale para campeonatos do mesmo jogo, já iniciados e ainda não finalizados.
 *  - "envio" (id único do jogo) torna o envio idempotente: repetir o mesmo envio devolve o mesmo
 *    recibo; o mesmo id com outro conteúdo é recusado (409).
 *  - a gravação usa store.saveRound: todos os times confirmados, colocações únicas, jogador do
 *    próprio time, só a queda da vez — tudo ou nada numa transação.
 *  - cada envio (aceito ou recusado) fica registrado, com IP e hash do corpo; a auditoria anota quem publicou.
 * Reabrir a queda pelo painel desfaz a publicação e libera um envio novo (com outro id).
 */
const crypto=require("node:crypto");
const store=require("./store");

class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}
const sha=s=>crypto.createHash("sha256").update(String(s)).digest("hex");
const TOKEN_RE=/^bhr_[A-Za-z0-9_-]{43}$/;
const ENVIO_RE=/^[A-Za-z0-9_.:-]{6,64}$/;

/** tournamentId (opcional): chave presa a UM campeonato (campeonato criado pelo jogador, 17 Dez 2026). Sem ele, vale o jogo todo. */
function createKey(gameId,label,actor,tournamentId=null){
  const games=require("./games");
  const game=games.findGame(String(gameId||""));
  if(!game)throw new Error("Escolha um jogo.");
  const name=String(label||"").trim().slice(0,60)||game.name;
  const token="bhr_"+crypto.randomBytes(32).toString("base64url");
  const r=store.db.prepare("INSERT INTO game_api_keys(game_id,label,key_hash,prefix,created_by,tournament_id) VALUES(?,?,?,?,?,?)").run(game.id,name,sha(token),token.slice(0,12),String(actor),tournamentId==null?null:Number(tournamentId));
  store.audit("api.key.created",Number(r.lastInsertRowid),actor,JSON.stringify({game:game.id,label:name}));
  return {id:Number(r.lastInsertRowid),token,game:game.id,label:name};
}
function revokeKey(id,actor){
  const r=store.db.prepare("UPDATE game_api_keys SET revoked_at=CURRENT_TIMESTAMP WHERE id=? AND revoked_at IS NULL").run(Number(id));
  if(!r.changes)throw new Error("Chave não encontrada ou já revogada.");
  store.audit("api.key.revoked",Number(id),actor,"");
}
function listKeys(){
  return store.all(`SELECT k.id,k.game_id,k.label,k.prefix,k.created_at,k.last_used_at,k.revoked_at,
    (SELECT COUNT(*) FROM api_submissions s WHERE s.key_id=k.id AND s.status='published') published,
    (SELECT COUNT(*) FROM api_submissions s WHERE s.key_id=k.id AND s.status='rejected') rejected
    FROM game_api_keys k ORDER BY k.revoked_at IS NOT NULL,k.id DESC`);
}
function recentSubmissions(limit=20){
  return store.all(`SELECT s.id,s.envio,s.tournament_id,s.round_no,s.status,s.http_status,s.response,s.created_at,k.label,k.game_id
    FROM api_submissions s JOIN game_api_keys k ON k.id=s.key_id ORDER BY s.id DESC LIMIT ?`,Math.max(1,Math.min(100,Number(limit)||20)));
}
/** Envio da API que publicou a queda (só se a publicação atual veio dele; relançada à mão não conta). */
function apiOriginFor(tid){
  const rows=store.all(`SELECT s.round_no,s.official_at,o.published_at FROM api_submissions s
    JOIN official_rounds o ON o.tournament_id=s.tournament_id AND o.round_no=s.round_no
    WHERE s.tournament_id=? AND s.status='published'`,tid);
  return new Set(rows.filter(r=>r.official_at&&r.official_at===r.published_at).map(r=>Number(r.round_no)));
}

function keyFrom(authorization){
  const m=/^Bearer\s+(\S+)$/i.exec(String(authorization||""));
  if(!m||!TOKEN_RE.test(m[1]))return null;
  return store.row("SELECT * FROM game_api_keys WHERE key_hash=? AND revoked_at IS NULL",sha(m[1]))||null;
}

function tournamentFor(key,tid){
  const id=Number(tid);
  if(!Number.isSafeInteger(id)||id<1)throw new ApiError(400,"campeonato","Informe o número do campeonato.");
  // S\u00f3 campeonatos deste servidor (revis\u00e3o de seguran\u00e7a, 12 Dez) e do mesmo jogo da chave;
  // o resto responde igual a inexistente: a chave n\u00e3o enxerga o que n\u00e3o \u00e9 dela.
  const t=store.tournamentInGuild(id,require("./config").config.guildId);
  if(!t||t.game_id!==key.game_id)throw new ApiError(404,"campeonato","Campeonato não encontrado para este jogo.");
  // Chave de jogador: só o campeonato dela (mesma resposta de inexistente para os outros).
  if(key.tournament_id!=null&&Number(key.tournament_id)!==t.id)throw new ApiError(404,"campeonato","Campeonato não encontrado para este jogo.");
  if(t.format==="mata-mata")throw new ApiError(409,"mata_mata","Campeonato mata-mata n\u00e3o tem quedas: o resultado sai da chave no painel.");
  return t;
}
function nextRound(t){
  const done=new Set(store.officialState(t.id).rounds.map(r=>Number(r.round_no)));
  let n=1;while(done.has(n)&&n<=t.rounds)n++;
  return n>t.rounds?null:n;
}

/** GET: times e jogadores (com os ids que o jogo deve mandar) e a queda da vez. */
function teamsFor(key,tid){
  const t=tournamentFor(key,tid);
  const official=store.officialState(t.id);
  const round=t.status==="closed"&&!official.published?nextRound(t):null;
  // Eliminat\u00f3ria BR (12 Dez): s\u00f3 os times vivos jogam a queda da vez.
  const list=round?require("./formatos").aliveTeams(t,round):store.registrations(t.id,true);
  return {campeonato:t.id,titulo:t.title,status:t.status,finalizado:Boolean(official.published),quedas:Number(t.rounds),
    queda_da_vez:round,
    times:list.map(r=>({inscricao:r.id,nome:r.team_name,
      jogadores:store.playersForRegistration(r.id).map(p=>({jogador:p.id,nick:p.game_name}))}))};
}

function int(v,label,min,max){
  const n=typeof v==="string"&&/^\d+$/.test(v)?Number(v):v;
  if(!Number.isSafeInteger(n)||n<min||n>max)throw new ApiError(422,"dados",`${label}: informe um inteiro entre ${min} e ${max}.`);
  return n;
}
function rowsFrom(body){
  if(!Array.isArray(body.times)||!body.times.length||body.times.length>512)throw new ApiError(422,"dados","Mande a lista de times em \"times\".");
  const seen=new Set();
  return body.times.map((x,i)=>{
    if(!x||typeof x!=="object")throw new ApiError(422,"dados",`Time ${i+1} inválido.`);
    const registrationId=int(x.inscricao,`times[${i}].inscricao`,1,Number.MAX_SAFE_INTEGER);
    if(seen.has(registrationId))throw new ApiError(422,"dados",`A inscrição ${registrationId} veio duas vezes.`);
    seen.add(registrationId);
    const placement=int(x.colocacao,`times[${i}].colocacao`,1,512);
    const players=x.jogadores==null?[]:Array.isArray(x.jogadores)?x.jogadores:null;
    if(!players||players.length>20)throw new ApiError(422,"dados",`times[${i}].jogadores deve ser uma lista.`);
    const pl=players.map((p,j)=>({playerId:int(p&&p.jogador,`times[${i}].jogadores[${j}].jogador`,1,Number.MAX_SAFE_INTEGER),kills:int(p&&p.kills,`times[${i}].jogadores[${j}].kills`,0,999)}));
    if(new Set(pl.map(p=>p.playerId)).size!==pl.length)throw new ApiError(422,"dados",`times[${i}]: jogador repetido.`);
    const kills=pl.length?pl.reduce((a,p)=>a+p.kills,0):int(x.kills,`times[${i}].kills`,0,999);
    if(pl.length&&x.kills!=null&&int(x.kills,`times[${i}].kills`,0,999)!==kills)
      throw new ApiError(422,"dados",`times[${i}]: kills do time (${x.kills}) não bate com a soma dos jogadores (${kills}).`);
    return {registrationId,placement,kills,players:pl};
  });
}

/**
 * POST: publica o resultado de uma queda. Devolve {status, body} para o HTTP responder.
 * Idempotente por (chave, envio).
 */
function submit(key,raw,ip){
  const bodyHash=sha(raw);
  let body;
  try{body=JSON.parse(raw);}catch{throw new ApiError(400,"json","Corpo não é JSON válido.");}
  if(!body||typeof body!=="object"||Array.isArray(body))throw new ApiError(400,"json","Mande um objeto JSON.");
  const envio=String(body.envio||"");
  if(!ENVIO_RE.test(envio))throw new ApiError(422,"envio","\"envio\" é obrigatório: um id único deste envio (6 a 64 letras, números, _ . : -).");
  const prev=store.row("SELECT * FROM api_submissions WHERE key_id=? AND envio=?",key.id,envio);
  // Envio já PUBLICADO: devolve o mesmo recibo. Envio RECUSADO não mudou nada: o mesmo envio pode ser mandado de novo
  // (rodada de testes, 19 Dez 2026: o manual manda esperar e reenviar no "409 nao_iniciado", e o reenvio nunca publicava).
  if(prev&&prev.status==="published"){
    if(prev.body_hash!==bodyHash)throw new ApiError(409,"envio_repetido","Este \"envio\" já foi usado com outro conteúdo. Use um id novo.");
    // A organização cancelou essa queda depois: o recibo antigo diria "publicado" para uma queda vazia (rodada 19 Dez).
    if(prev.round_no!=null&&!store.row("SELECT 1 x FROM official_rounds WHERE tournament_id=? AND round_no=?",prev.tournament_id,prev.round_no))
      throw new ApiError(409,"envio_reaberto","A organização reabriu esta queda. Mande o resultado de novo com um \"envio\" novo.");
    return {status:prev.http_status,body:{...JSON.parse(prev.response),repetido:true}};
  }
  const record=(status,http,response,t,round,officialAt=null)=>{
    store.db.prepare(`INSERT INTO api_submissions(key_id,envio,tournament_id,round_no,body_hash,status,http_status,response,official_at,ip) VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(key_id,envio) DO UPDATE SET tournament_id=excluded.tournament_id,round_no=excluded.round_no,body_hash=excluded.body_hash,status=excluded.status,
      http_status=excluded.http_status,response=excluded.response,official_at=excluded.official_at,ip=excluded.ip,created_at=CURRENT_TIMESTAMP`)
      .run(key.id,envio,t||null,round||null,bodyHash,status,http,JSON.stringify(response),officialAt,String(ip||"").slice(0,64));
    store.db.prepare("UPDATE game_api_keys SET last_used_at=CURRENT_TIMESTAMP WHERE id=?").run(key.id);
  };
  let tid=null,round=null;
  try{
    const t=tournamentFor(key,body.campeonato);tid=t.id;
    round=int(body.queda,"queda",1,50);
    if(t.status==="cancelled")throw new ApiError(409,"cancelado","Campeonato cancelado.");
    if(t.status!=="closed")throw new ApiError(409,"nao_iniciado","O campeonato ainda não foi iniciado pela organização.");
    if(store.officialState(t.id).published)throw new ApiError(409,"finalizado","O campeonato já foi finalizado.");
    if(round>t.rounds)throw new ApiError(422,"queda",`Este campeonato tem ${t.rounds} quedas.`);
    // Match Point com a meta batida: o campeonato está esperando o organizador finalizar (rodada 19 Dez 2026).
    const F=require("./formatos");
    if(F.kindOf(t)==="matchpoint"&&store.officialState(t.id).rounds.length&&F.matchPointReached(t).size>0)
      throw new ApiError(409,"meta_batida","Um time já bateu a meta de pontos: a organização finaliza o campeonato. Nenhuma queda nova entra.");
    const next=nextRound(t);
    if(round!==next)throw new ApiError(409,"queda_fora_de_ordem",next?`A queda da vez é a ${next}. Quedas já publicadas só mudam se a organização reabrir.`:"Todas as quedas já foram publicadas.");
    const rows=rowsFrom(body);
    const response={ok:true,publicado:true,campeonato:t.id,queda:round,envio,times:rows.length};
    // Publicar e registrar o envio na MESMA transa\u00e7\u00e3o: ou os dois ficam, ou nenhum.
    store.tx(()=>{
      try{store.saveRound(t.id,round,rows,"api:"+key.id);}
      catch(error){throw new ApiError(422,"resultado",String(error.message||error));}
      const pub=store.row("SELECT published_at FROM official_rounds WHERE tournament_id=? AND round_no=?",t.id,round);
      record("published",200,response,t.id,round,pub?pub.published_at:null);
    });
    store.audit("api.result.published",t.id,"api:"+key.id,JSON.stringify({round,envio,teams:rows.length,ip:String(ip||"").slice(0,64)}));
    return {status:200,body:response};
  }catch(error){
    const e=error instanceof ApiError?error:new ApiError(500,"erro","Erro ao gravar o resultado.");
    if(!(error instanceof ApiError))console.error("[API resultados]",error&&error.message);
    const response={ok:false,erro:e.code,mensagem:e.message};
    if(error instanceof ApiError)try{record("rejected",e.status,response,tid,round);}catch(err){console.error("[API resultados] registro",err&&err.message);}
    return {status:e.status,body:response};
  }
}

module.exports={ApiError,createKey,revokeKey,listKeys,recentSubmissions,apiOriginFor,keyFrom,teamsFor,submit};

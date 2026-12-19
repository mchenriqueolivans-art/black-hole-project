"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { config,requirePaymentsReady } = require("./config");
const { cleanName, parseRoster } = require("./security");
const games=require("./games");
const { DEFAULT_PLACEMENT,integer,parsePlacement,scoringRules,computeScore } = require("./scoring");
fs.mkdirSync(path.dirname(config.dbPath), { recursive:true });
const db = new DatabaseSync(config.dbPath);
db.exec(fs.readFileSync(path.join(__dirname,"schema.sql"),"utf8"));
// Migração incremental: bancos da versão anterior continuam utilizáveis.
function ensureColumn(table,col,definition) {
  if(!db.prepare(`PRAGMA table_info(${table})`).all().some(c=>c.name===col))
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition}`);
}
ensureColumn("tournaments","death_penalty","INTEGER NOT NULL DEFAULT 0");
ensureColumn("tournaments","scoring_rules",`TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_PLACEMENT)}'`);
ensureColumn("matches","deaths","INTEGER NOT NULL DEFAULT 0");
ensureColumn("matches","bonus","INTEGER NOT NULL DEFAULT 0");
ensureColumn("tournaments","prize_third","TEXT NOT NULL DEFAULT 'A definir'"); // prêmio do 3º lugar (dono, 2026-12-02)
ensureColumn("matches","manual_score","INTEGER");
ensureColumn("matches","note","TEXT NOT NULL DEFAULT ''");
ensureColumn("matches","stats_source","TEXT NOT NULL DEFAULT 'team'");
ensureColumn("payment_events","resource_type","TEXT NOT NULL DEFAULT 'payment'");
ensureColumn("payment_events","resource_id","TEXT");
ensureColumn("payment_events","status_detail","TEXT");
ensureColumn("payment_events","fee_cents","INTEGER NOT NULL DEFAULT 0");
ensureColumn("payment_events","net_cents","INTEGER");
ensureColumn("payment_events","reconciliation_status","TEXT NOT NULL DEFAULT 'pending'");
ensureColumn("webhook_events","requeue","INTEGER NOT NULL DEFAULT 0");
ensureColumn("players","discord_id","TEXT");
ensureColumn("registrations","esports_guild_id","INTEGER");
ensureColumn("tournaments","game_id","TEXT NOT NULL DEFAULT 'legacy'");
// Portão da partida (Frente 4 do Hidra, dono, 2026-12-02): senha/código da sala do jogo e "Exigir Hidra AC".
ensureColumn("tournaments","room_password","TEXT NOT NULL DEFAULT ''");
ensureColumn("tournaments","require_hidra","INTEGER NOT NULL DEFAULT 0");
db.exec("CREATE INDEX IF NOT EXISTS tournaments_by_game ON tournaments(guild_id,game_id,status)");
db.exec(`CREATE TABLE IF NOT EXISTS player_match_stats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  kills INTEGER NOT NULL DEFAULT 0 CHECK(kills BETWEEN 0 AND 999),
  deaths INTEGER NOT NULL DEFAULT 0 CHECK(deaths BETWEEN 0 AND 999),
  UNIQUE(match_id,player_id)
);
CREATE INDEX IF NOT EXISTS player_match_stats_match ON player_match_stats(match_id);
CREATE TABLE IF NOT EXISTS round_settings (
 tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
 round_no INTEGER NOT NULL CHECK(round_no BETWEEN 1 AND 50),
 label TEXT NOT NULL,
 map_name TEXT NOT NULL DEFAULT 'Livre',
 status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','live','finished')),
 scheduled_at TEXT,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tournament_id,round_no)
);`);

// Publicação oficial é independente do encerramento de inscrições ou recebimento de pagamentos.
// A base v1.1 recebe essas tabelas sem reconstruir dados existentes.
db.exec(`CREATE TABLE IF NOT EXISTS official_rounds (
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  round_no INTEGER NOT NULL,
  published_by TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tournament_id,round_no)
);
CREATE TABLE IF NOT EXISTS official_tournaments (
  tournament_id INTEGER PRIMARY KEY REFERENCES tournaments(id),
  published_by TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);`);

// Comandos preparados guardados por texto de SQL (otimização do servidor, 2026-12-06). Preparar de novo a cada
// chamada custava CPU (até 600 prepare() numa requisição) e memória fora do heap: o comando nativo só era
// liberado quando o coletor de lixo do JS passava. Com teto (LRU), porque parte do SQL é montada com IN (?,?,...)
// e o texto muda com o tamanho da lista. Seguro aqui porque get/all/run rodam até o fim e o node:sqlite reinicia
// o comando e limpa os parâmetros a cada chamada (não usamos iterate() nem funções SQL feitas em JS).
const STMT_CACHE_MAX=500;
const stmtCache=new Map();
function prepared(sql){
  let st=stmtCache.get(sql);
  if(st){stmtCache.delete(sql);stmtCache.set(sql,st);return st;}
  st=db.prepare(sql);
  stmtCache.set(sql,st);
  if(stmtCache.size>STMT_CACHE_MAX)stmtCache.delete(stmtCache.keys().next().value);
  return st;
}
function row(sql,...args) { return prepared(sql).get(...args); }
function all(sql,...args) { return prepared(sql).all(...args); }
function run(sql,...args) { return prepared(sql).run(...args); }
// Transação. Chamada dentro de outra transação, só roda junto da de fora (sem abrir outra):
// se algo falhar, a de fora desfaz tudo.
let txDepth=0;
function tx(callback) {
  if(txDepth>0) return callback();
  db.exec("BEGIN IMMEDIATE");
  txDepth++;
  try { const result = callback(); db.exec("COMMIT"); return result; }
  catch(error) { db.exec("ROLLBACK"); throw error; }
  finally { txDepth--; }
}
function audit(event,entityId,actor,metadata="") {
  // entity_id é INTEGER: id do Discord (18+ dígitos) passa do limite do JavaScript e quebrava a leitura
  // (auditoria do Hidra, 2026-12-03). Esses ids vão para o texto do registro.
  const big=entityId!=null&&/^\d{16,}$/.test(String(entityId));
  if(big)metadata=`id:${entityId} ${metadata}`;
  run("INSERT INTO audit_logs(event,entity_id,actor,metadata) VALUES(?,?,?,?)",event,big?null:(entityId || null),actor || null,String(metadata).slice(0,1000));
}
function webhookEvent(id) { return row("SELECT * FROM webhook_events WHERE id=?",id); }
function enqueueWebhook({topic,resourceId,requestId,payload}) {
  if(!["payment","order"].includes(topic)||!resourceId||!requestId) throw new Error("Evento de webhook inválido.");
  const json=JSON.stringify(payload);
  if(Buffer.byteLength(json)>12000) throw new Error("Payload de webhook excede o limite.");
  return tx(()=>{
    const existing=row("SELECT * FROM webhook_events WHERE topic=? AND resource_id=?",topic,String(resourceId));
    if(!existing) {
      const inserted=run(`INSERT INTO webhook_events(topic,resource_id,request_id,payload_json)
        VALUES(?,?,?,?)`,topic,String(resourceId),String(requestId),json);
      return {...webhookEvent(Number(inserted.lastInsertRowid)),deduplicated:false};
    }
    if(existing.status==="processing"&&existing.request_id!==String(requestId)) {
      run(`UPDATE webhook_events SET request_id=?,payload_json=?,requeue=1,updated_at=CURRENT_TIMESTAMP
        WHERE id=?`,String(requestId),json,existing.id);
      return {...webhookEvent(existing.id),deduplicated:true,queuedAfterProcessing:true};
    }
    if(["processed","dead"].includes(existing.status)&&existing.request_id!==String(requestId)) {
      run(`UPDATE webhook_events SET request_id=?,payload_json=?,status='pending',attempts=0,requeue=0,outcome=NULL,last_error=NULL,
        next_attempt_at=0,updated_at=CURRENT_TIMESTAMP WHERE id=?`,String(requestId),json,existing.id);
      return {...webhookEvent(existing.id),deduplicated:false,reopened:true};
    }
    return {...existing,deduplicated:true};
  });
}
function claimWebhook(id,now=Date.now()) {
  return tx(()=>{
    const event=webhookEvent(id);
    if(!event||!["pending","retry"].includes(event.status)||event.next_attempt_at>now) return null;
    run("UPDATE webhook_events SET status='processing',attempts=attempts+1,updated_at=CURRENT_TIMESTAMP WHERE id=?",id);
    return webhookEvent(id);
  });
}
function completeWebhook(id,outcome) {
  run(`UPDATE webhook_events SET status=CASE WHEN requeue=1 THEN 'pending' ELSE 'processed' END,
    requeue=0,outcome=?,last_error=NULL,next_attempt_at=0,
    updated_at=CURRENT_TIMESTAMP WHERE id=?`,String(outcome||"unchanged").slice(0,80),id);
  return webhookEvent(id);
}
function failWebhook(id,error,delayMs=30000) {
  const event=webhookEvent(id);
  if(!event) return null;
  const dead=event.attempts>=12;
  run("UPDATE webhook_events SET status=?,last_error=?,next_attempt_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
    dead?"dead":"retry",String(error?.message||error||"Falha desconhecida").slice(0,500),dead?0:Date.now()+Math.max(0,delayMs),id);
  return webhookEvent(id);
}
function recoverStaleWebhooks(now=Date.now(),staleMs=5*60*1000) {
  const cutoff=Number(now)-Math.max(1000,Number(staleMs)||5*60*1000);
  if(!Number.isFinite(cutoff)) throw new Error("Instante de recuperação inválido.");
  const result=run(`UPDATE webhook_events SET status='retry',next_attempt_at=0,
      last_error='Processamento interrompido: tentativa de recuperação',
      updated_at=CURRENT_TIMESTAMP
      WHERE status='processing' AND CAST(strftime('%s',updated_at) AS INTEGER)*1000 <= ?`,cutoff);
  return result.changes;
}
function webhooksDue(now=Date.now(),limit=50) {
  return all(`SELECT * FROM webhook_events WHERE status IN ('pending','retry') AND next_attempt_at<=?
    ORDER BY next_attempt_at,id LIMIT ?`,now,Math.max(1,Math.min(100,Number(limit)||50)));
}
function officialState(tid) {
  const published=row('SELECT published_at,published_by FROM official_tournaments WHERE tournament_id=?',tid);
  const roundRows=all('SELECT round_no,published_at,published_by FROM official_rounds WHERE tournament_id=? ORDER BY round_no',tid);
  return {published,rounds:roundRows};
}
function checkEditable(tid,round=null) {
  if(row('SELECT 1 FROM official_tournaments WHERE tournament_id=?',tid))
    throw new Error("Final homologada. Reabra a final no painel (botão 'Voltar para Em andamento' no Resumo) antes de alterar resultados ou regras.");
  if(round!==null && row('SELECT 1 FROM official_rounds WHERE tournament_id=? AND round_no=?',tid,round))
    throw new Error('Queda já homologada. Reabra a queda no painel antes de editar.');
}
function tournament(id) { return row("SELECT * FROM tournaments WHERE id=?",id); }
function tournamentInGuild(id,guildId) { return row("SELECT * FROM tournaments WHERE id=? AND guild_id=?",id,guildId); }
function tournaments(guildId=config.guildId) {
  return all("SELECT * FROM tournaments WHERE guild_id=? ORDER BY id DESC LIMIT 100",guildId);
}
function tournamentsByGame(gameId,guildId=config.guildId){
  const id=games.requireGame(gameId,{allowLegacy:true});
  return all("SELECT * FROM tournaments WHERE guild_id=? AND game_id=? ORDER BY id DESC LIMIT 100",guildId,id);
}
/** Campeonatos com inscrição aberta por jogo, numa consulta só: {"fate-trigger":2,...} (vitrine /campeonatos). */
function openCountsByGame(guildId=config.guildId){
  return Object.fromEntries(all("SELECT game_id,COUNT(*) n FROM tournaments WHERE guild_id=? AND status='open' GROUP BY game_id",guildId)
    .map(r=>[r.game_id,Number(r.n)]));
}
function createTournament(data) {
  const name = cleanName(data.title,80);
  const gameId=games.requireGame(data.gameId||"legacy",{allowLegacy:true});
  if(data.exclusiveTier!==undefined&&!["","pro"].includes(String(data.exclusiveTier==null?"":data.exclusiveTier)))
    throw new Error("Exclusivo: escolha Não ou Pro.");
  const result = run(`INSERT INTO tournaments (guild_id,owner_id,title,starts_at,mode,players_per_team,capacity,fee_cents,rounds,vehicle,prize_first,prize_second,prize_mvp,banner_url,game_id)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    data.guildId,data.ownerId,name,data.startsAt,data.mode,data.teamSize,data.capacity,data.feeCents,
    data.rounds,cleanName(data.vehicle || "Livre",80),data.first || "A definir",data.second || "A definir",data.mvp || "A definir",data.banner || null,gameId);
  const id=Number(result.lastInsertRowid);
  if(data.third) run("UPDATE tournaments SET prize_third=? WHERE id=?",String(data.third).slice(0,90),id);
  // FPS não tem quedas: sem formato escolhido, vira mata-mata.
  if(data.format==="mata-mata"||(!data.format&&require("./tournament-types").genreOf(gameId)==="fps")) run("UPDATE tournaments SET format='mata-mata' WHERE id=?",id);
  if(data.category) run("UPDATE tournaments SET category=? WHERE id=?",String(data.category),id);
  // Campeonato exclusivo para guildas assinantes (dono, 2026-12-05): '' (aberto), 'pro' ou 'elite'.
  if(data.exclusiveTier!==undefined){const tier=String(data.exclusiveTier==null?"":data.exclusiveTier);
  if(!["","pro"].includes(tier))throw new Error("Exclusivo: escolha Não ou Pro.");
    run("UPDATE tournaments SET exclusive_tier=? WHERE id=?",tier,id);}
  audit("tournament.created",id,data.ownerId,name);
  return tournament(id);
}
function requirePaidTournamentOpen(t) {
  if(Number(t.fee_cents)<=0)return;
  // Teste local: o pagamento da sala do time é simulado, então o campeonato pago pode abrir.
  if(config.simulatedPayments)return;
  if(!config.paymentsEnabled)
    throw new Error("Campeonato pago salvo como rascunho. Para abrir inscrições, precisamos homologar e ativar o Mercado Pago. Nenhuma cobrança foi iniciada.");
  requirePaymentsReady();
}
function editTournament(id,data,actor) {
  return tx(()=>{
    const t=tournament(id);
    if(!t) throw new Error("Campeonato não encontrado.");
    if(t.status==="cancelled") throw new Error("Campeonato cancelado não pode ser editado.");
    checkEditable(id);
    if(officialState(id).rounds.length) throw new Error('Reabra todas as quedas homologadas antes de editar o campeonato.');
    const any=row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=?",id).n;
    const title=cleanName(data.title,80), vehicle=cleanName(data.vehicle||"Livre",80);
    const gameId=games.requireGame(data.gameId||t.game_id||"legacy",{allowLegacy:true});
    const mode=data.mode||t.mode;
    if(!["solo","duo","squad"].includes(mode)) throw new Error("Modo inválido.");
    const teamSize=Number(data.teamSize),capacity=Number(data.capacity),feeCents=Number(data.feeCents),rounds=Number(data.rounds);
    if(!Number.isInteger(teamSize)||teamSize<1||teamSize>10||mode==="solo"&&teamSize!==1||mode==="duo"&&teamSize!==2) throw new Error("Tamanho de equipe inválido.");
    if(!Number.isInteger(capacity)||capacity<2||capacity>512) throw new Error("Número de vagas inválido.");
    if(!Number.isInteger(feeCents)||feeCents<0||feeCents>10000000) throw new Error("Valor inválido.");
    if(!Number.isInteger(rounds)||rounds<1||rounds>50) throw new Error("Rodadas inválidas.");
    const maxRound=row("SELECT COALESCE(MAX(round_no),0) maxRound FROM matches WHERE tournament_id=?",id).maxRound;
    if(rounds<maxRound) throw new Error(`Não é possível reduzir as quedas para ${rounds}: já existem resultados até a queda ${maxRound}. Exclua os resultados excedentes primeiro.`);
    if(any&&(t.fee_cents!==feeCents||t.mode!==mode||t.players_per_team!==teamSize||t.capacity!==capacity||t.game_id!==gameId))
      throw new Error("Não é possível alterar valor, formato ou vagas após a primeira inscrição. Crie outro campeonato.");
    if(t.status==="open"&&feeCents>0) requirePaidTournamentOpen({fee_cents:feeCents});
    run(`UPDATE tournaments SET title=?,starts_at=?,mode=?,players_per_team=?,capacity=?,fee_cents=?,rounds=?,vehicle=?,prize_first=?,prize_second=?,prize_mvp=?,banner_url=?,game_id=? WHERE id=?`,
      title,data.startsAt,mode,teamSize,capacity,feeCents,rounds,vehicle,data.first||"A definir",data.second||"A definir",data.mvp||"A definir",data.banner||null,gameId,id);
    run("UPDATE tournaments SET prize_third=? WHERE id=?",String(data.third||"A definir").slice(0,90),id);
    if(data.format==="mata-mata"||data.format==="quedas") run("UPDATE tournaments SET format=? WHERE id=?",data.format,id);
    if(data.category) run("UPDATE tournaments SET category=? WHERE id=?",String(data.category),id);
    if(data.exclusiveTier!==undefined){const tier=String(data.exclusiveTier==null?"":data.exclusiveTier);
  if(!["","pro"].includes(tier))throw new Error("Exclusivo: escolha Não ou Pro.");
      run("UPDATE tournaments SET exclusive_tier=? WHERE id=?",tier,id);}
    audit("tournament.edited",id,actor,title);
    return tournament(id);
  });
}
function editRoster(registrationId,playerInput,actor) {
  return tx(()=>{
    const reg=registration(registrationId),t=reg&&tournament(reg.tournament_id);
    if(!reg||!t||t.status==="cancelled") throw new Error("Inscrição indisponível.");
    // Campeonato iniciado: jogadores não podem ser substituídos (dono, 2026-12-01).
    if(t.status!=="open") throw new Error("O campeonato já começou: as escalações estão travadas.");
    checkEditable(t.id);
    if(officialState(t.id).rounds.length) throw new Error('Reabra as quedas homologadas antes de modificar as escalações.');
    const players=parseRoster(playerInput,t.players_per_team,reg.captain_name);
    if(t.mode==="solo"&&players.length!==1) throw new Error("Só um jogador permitido.");
    const existing=playersForRegistration(registrationId);
    for(let i=0;i<players.length;i++) {
      if(existing[i]) run("UPDATE players SET game_name=?,role=? WHERE id=?",players[i],i===0?"capitão":"jogador",existing[i].id);
      else run("INSERT INTO players(registration_id,game_name,role) VALUES(?,?,?)",registrationId,players[i],i===0?"capitão":"jogador");
    }
    for(let i=players.length;i<existing.length;i++) {
      const used=row("SELECT 1 FROM player_match_stats WHERE player_id=? LIMIT 1",existing[i].id);
      if(used) throw new Error("Não é possível remover jogador com estatísticas registradas. Edite o nome ou remova os resultados individuais antes.");
      run("DELETE FROM players WHERE id=?",existing[i].id);
    }
    audit("roster.edited",registrationId,actor,players.join(" / "));
    return registration(registrationId);
  });
}
function setTestMode(id,on,actor){
  const t=tournament(id);
  if(!t) throw new Error("Campeonato não encontrado.");
  if(row("SELECT 1 x FROM official_tournaments WHERE tournament_id=?",id)) throw new Error("Campeonato finalizado não muda de modo.");
  run("UPDATE tournaments SET test_mode=? WHERE id=?",on?1:0,id);
  audit("tournament.test_mode",id,actor,on?"on":"off");
  return tournament(id);
}
/** Senha da sala do jogo + "Exigir Hidra AC" (Frente 4). A senha só aparece na sala do time, depois do início. */
function setRoomAccess(id,{password="",requireHidra=false}={},actor){
  const t=tournament(id);
  if(!t) throw new Error("Campeonato não encontrado.");
  if(row("SELECT 1 x FROM official_tournaments WHERE tournament_id=?",id)) throw new Error("Campeonato finalizado não muda a sala.");
  const pass=String(password||"").replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,120);
  run("UPDATE tournaments SET room_password=?,require_hidra=? WHERE id=?",pass,requireHidra?1:0,id);
  audit("tournament.room_access",id,actor,(pass?"senha definida":"sem senha")+" · hidra "+(requireHidra?"exigido":"livre"));
  return tournament(id);
}
function updateStatus(id,status,actor) {
  const t=tournament(id);
  if(!t) throw new Error("Campeonato não encontrado.");
  checkEditable(id);
  if(!["draft","open","closed","cancelled"].includes(status)) throw new Error("Status inválido.");
  if(t.status === "cancelled" && status !== "cancelled") throw new Error("Evento cancelado não pode ser reaberto.");
  if(status==="open")requirePaidTournamentOpen(t);
  if(status === "cancelled" && Number(sales(id).revenue)>0) throw new Error("Evento com pagamentos exige tratamento de reembolsos antes do cancelamento; use fechar.");
  return tx(()=>{
    // Queda ao vivo com resultado lançado (ainda sem confirmar): voltar para inscrições deixaria
    // a queda "Ainda não começou" com números salvos. Pede para apagar esses resultados antes.
    if(status==="open"){
      const loose=row("SELECT s.round_no,s.label FROM round_settings s WHERE s.tournament_id=? AND s.status='live' AND EXISTS(SELECT 1 FROM matches m WHERE m.tournament_id=s.tournament_id AND m.round_no=s.round_no) ORDER BY s.round_no LIMIT 1",id);
      if(loose) throw new Error((loose.label||"Queda "+loose.round_no)+" está ao vivo e já tem resultados lançados. Apague esses resultados em Lançar quedas antes de reabrir as inscrições.");
    }
    // Campeonato do CRIAR com prêmio ou sobra já paga não cancela: devolver as inscrições criaria dinheiro do nada
    // (rodada 19 Dez 2026). E cancelado, o Pix que o organizador pôs no prêmio volta para o saldo dele.
    const temCaixa=status==="cancelled"&&row("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='camp_dinheiro'");
    if(temCaixa&&row("SELECT 1 x FROM camp_dinheiro WHERE tournament_id=? AND kind IN ('premio','sobra') AND reverted_at IS NULL LIMIT 1",id))
      throw new Error("Este campeonato já pagou prêmio: ele não pode ser cancelado. Fale com o suporte.");
    run("UPDATE tournaments SET status=? WHERE id=?",status,id);
    if(temCaixa)run("UPDATE camp_dinheiro SET reverted_at=CURRENT_TIMESTAMP WHERE tournament_id=? AND kind='fundo' AND reverted_at IS NULL",id);
    // Cancelado: as partes pagas pela carteira/Pix voltam para a carteira de cada jogador (12 Dez 2026).
    if(status==="cancelled")for(const p of all("SELECT * FROM squad_payments WHERE tournament_id=? AND status='approved'",id)){
      run("UPDATE squad_payments SET status='refunded',refunded_at=CURRENT_TIMESTAMP,refund_reason=? WHERE id=?","campeonato cancelado",p.id);
      audit("squad.payment_refunded",p.room_id,p.discord_id,JSON.stringify({amount_cents:p.amount_cents,reason:"campeonato cancelado"}));
    }
    // Cancelado (dono, 19 Dez 2026): os times e as inscrições também fecham. Antes ficavam "confirmados" dentro de um
    // campeonato cancelado (visto no campeonato 50, apagado depois de começar).
    if(status==="cancelled"){
      run("UPDATE squad_rooms SET status='cancelled' WHERE tournament_id=? AND status IN ('open','confirmed')",id);
      run("UPDATE registrations SET status='cancelled' WHERE tournament_id=? AND status IN ('pending','confirmed')",id);
    }
    // Inscrições fecharam (iniciar, relógio, queda lançada): sala que não virou time devolve o que cada um pagou para a
    // carteira (rodada de testes, 19 Dez 2026). Antes o dinheiro ficava preso e entrava na sobra do organizador.
    if(t.status==="open"&&status==="closed"){
      const rooms=all("SELECT id FROM squad_rooms WHERE tournament_id=? AND status='open'",id);
      for(const r of rooms){
        for(const p of all("SELECT * FROM squad_payments WHERE room_id=? AND status='approved'",r.id)){
          run("UPDATE squad_payments SET status='refunded',refunded_at=CURRENT_TIMESTAMP,refund_reason=? WHERE id=?","inscrições fecharam sem o time completo",p.id);
          audit("squad.payment_refunded",p.room_id,p.discord_id,JSON.stringify({amount_cents:p.amount_cents,reason:"inscrições fecharam sem o time completo"}));
        }
        // A sala continua "montando" (o ADM ainda pode confirmá-la com as inscrições fechadas: decisão do dono);
        // só o dinheiro volta e ninguém fica marcado como pago.
        run("UPDATE squad_members SET paid_at=NULL,pay_cents=0 WHERE room_id=?",r.id);
        audit("squad.room_refunded",r.id,actor,"inscrições fecharam sem o time completo");
      }
    }
    // Reabrir as inscrições depois de "Começar" uma queda: a queda não fica presa "Ao vivo"
    // (o mesmo que o reinício do zero faz em reopenTournament).
    if(status==="open")run("UPDATE round_settings SET status='scheduled',updated_at=CURRENT_TIMESTAMP WHERE tournament_id=? AND status='live'",id);
    audit("tournament.status",id,actor,`${t.status} => ${status}`);
    return tournament(id);
  });
}
function setAnnouncement(id,channelId,messageId) {
  const t=tournament(id);
  if(!t)throw new Error("Campeonato inexistente.");
  requirePaidTournamentOpen(t);
  checkEditable(id);
  if(officialState(id).rounds.length) throw new Error('Não reabra as inscrições com quedas homologadas.');
  run("UPDATE tournaments SET announcement_channel=?,announcement_message=?,status='open' WHERE id=?",channelId,messageId,id);
}
function registration(id) { return row("SELECT * FROM registrations WHERE id=?",id); }
function activeRegistration(tid,userId) {
  return row("SELECT * FROM registrations WHERE tournament_id=? AND captain_discord_id=? AND status IN ('pending','confirmed') ORDER BY id DESC LIMIT 1",tid,userId);
}
function registrations(tid,onlyConfirmed=false) {
  const records=all(`SELECT * FROM registrations WHERE tournament_id=? ${onlyConfirmed?"AND status='confirmed'":""} ORDER BY CASE status WHEN 'confirmed' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,id`,tid);
  return records.map(record=>({...record,players:all("SELECT game_name,role FROM players WHERE registration_id=? ORDER BY id",record.id)}));
}
function counts(tid) {
  const numbers={pending:0,confirmed:0,expired:0,review:0,refunded:0,cancelled:0};
  for(const r of all("SELECT status,COUNT(*) n FROM registrations WHERE tournament_id=? GROUP BY status",tid)) numbers[r.status]=r.n;
  return numbers;
}
function expirePending(now=Date.now()) {
  run("UPDATE registrations SET status='expired' WHERE status='pending' AND expires_at < ?",now);
}
function register(data) {
  return tx(()=>{
    expirePending();
    const t=tournament(data.tournamentId);
    if(!t || t.status!=="open") throw new Error("Inscrições fechadas ou campeonato indisponível.");
    const old=activeRegistration(t.id,data.discordId);
    if(old) return {registration:old,tournament:t,already:true};
    // Campeonato do CRIAR (rodada de testes, 19 Dez 2026): reserva nova depois do horário de início, ou de quem o
    // organizador já recusou, segurava a largada para sempre (o relógio espera as reservas pendentes).
    let doCriar=false;
    try{doCriar=Boolean(row("SELECT 1 x FROM campeonato_jogador WHERE tournament_id=?",t.id));}catch{doCriar=false;} // banco sem a tabela (testes antigos)
    if(doCriar){
      if(Date.parse(t.starts_at)<=Date.now()) throw new Error("O horário de início já passou: as inscrições deste campeonato fecharam.");
      if(row(`SELECT 1 x FROM audit_logs a JOIN registrations r ON r.id=a.entity_id
        WHERE a.event='registration.refused_by_admin' AND r.tournament_id=? AND r.captain_discord_id=? LIMIT 1`,t.id,String(data.discordId)))
        throw new Error("A organização recusou a sua inscrição neste campeonato.");
    }
    const n=row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=? AND status IN ('pending','confirmed')",t.id).n;
    if(n>=t.capacity) throw new Error("Vagas esgotadas, incluindo reservas de pagamento.");
    const teamName=cleanName(data.teamName,48);
    const exists=row("SELECT id FROM registrations WHERE tournament_id=? AND team_name=? COLLATE NOCASE AND status IN ('pending','confirmed')",t.id,teamName);
    if(exists) throw new Error("Já existe uma equipe inscrita com esse nome.");
    const captain=cleanName(data.captain,40);
    const guildId=data.esportsGuildId==null?null:Number(data.esportsGuildId);
    if(guildId!==null) {
      if(!Number.isSafeInteger(guildId)||guildId<1||
        !row("SELECT 1 FROM esports_guild_members WHERE guild_id=? AND discord_id=?",guildId,String(data.discordId)))
        throw new Error("Você não pertence à guilda selecionada.");
      const selectedGuild=row("SELECT game_id FROM esports_guilds WHERE id=?",guildId);
      if(!selectedGuild || selectedGuild.game_id!==t.game_id)
        throw new Error("A guilda escolhida pertence a outro jogo.");
      // Regra do dono: só o líder inscreve a guilda, e cada guilda entra com UMA equipe por campeonato.
      if(!row("SELECT 1 FROM esports_guilds WHERE id=? AND owner_discord_id=?",guildId,String(data.discordId)))
        throw new Error("Só o líder da guilda pode inscrever a equipe no campeonato.");
      if(row("SELECT 1 FROM registrations WHERE tournament_id=? AND esports_guild_id=? AND status IN ('pending','confirmed') LIMIT 1",t.id,guildId))
        throw new Error("Esta guilda já tem uma equipe inscrita neste campeonato.");
    }
    // Cada conta joga por UMA equipe no campeonato: nem o capitão nem os membros escolhidos
    // podem já estar (como capitão ou jogador ligado) em outra inscrição ativa.
    const memberIds=[...new Set((data.memberIds||[]).map(String))];
    if(memberIds.includes(String(data.discordId))) throw new Error("Você já entra como capitão.");
    const busy=account=>row(`SELECT 1 FROM registrations r LEFT JOIN players p ON p.registration_id=r.id
      WHERE r.tournament_id=? AND r.status IN ('pending','confirmed') AND (r.captain_discord_id=? OR p.discord_id=?) LIMIT 1`,t.id,account,account);
    if(busy(String(data.discordId))) throw new Error("Você já está escalado em outra equipe deste campeonato.");
    if(memberIds.some(busy)) throw new Error("Um dos jogadores escolhidos já está em outra equipe deste campeonato.");
    const players=parseRoster(data.players,t.players_per_team,captain);
    if(t.mode==="solo" && players.length!==1) throw new Error("Evento solo aceita apenas um jogador.");
    // Aceitamos escalações incompletas apenas se o dono informou explicitamente os jogadores disponíveis.
    const expires=t.fee_cents ? Date.now()+25*60*1000 : null;
    const status=t.fee_cents?"pending":"confirmed";
    const inserted=run(`INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status,expires_at,esports_guild_id)
      VALUES(?,?,?,?,?,?,?)`,t.id,data.discordId,captain,teamName,status,expires,guildId);
    const id=Number(inserted.lastInsertRowid);
    for(let i=0;i<players.length;i++) run("INSERT INTO players(registration_id,game_name,role,discord_id) VALUES(?,?,?,?)",id,players[i],i===0?"capitão":"jogador",i===0?String(data.discordId):(memberIds[i-1]||null));
    audit("registration.created",id,data.discordId,status);
    return {registration:registration(id),tournament:t,already:false};
  });
}
/**
 * Inscrição ainda em andamento da guilda (pendente ou confirmada, campeonato aberto ou
 * fechado e sem final homologada). captainId opcional filtra pelo capitão. Devolve a linha ou null.
 */
function openGuildEntry(guildId,captainId=null) {
  const captain=captainId==null?null:String(captainId);
  return row(`SELECT r.* FROM registrations r JOIN tournaments t ON t.id=r.tournament_id
    WHERE r.esports_guild_id=? AND r.status IN ('pending','confirmed') AND t.status IN ('open','closed')
      AND NOT EXISTS(SELECT 1 FROM official_tournaments o WHERE o.tournament_id=t.id)
      AND (? IS NULL OR r.captain_discord_id=?)
    ORDER BY r.id DESC LIMIT 1`,Number(guildId),captain,captain)||null;
}
function checkoutSaved(id,preferenceId,url) {
  run("UPDATE registrations SET checkout_id=?,checkout_url=? WHERE id=? AND status='pending'",preferenceId,url,id);
}
function cancelFreeRegistration(id,discordId) {
  return tx(()=>{
    id=Number(id);
    if(!Number.isSafeInteger(id)||id<1) throw new Error("Inscrição inválida.");
    const r=registration(id);
    if(!r||r.captain_discord_id!==String(discordId)) throw new Error("Inscrição não encontrada para sua conta.");
    const t=tournament(r.tournament_id);
    if(!t||t.fee_cents!==0||r.payment_id||r.status!=="confirmed")
      throw new Error("Somente inscrições gratuitas e ativas podem ser canceladas pelo site.");
    if(t.status!=="open"||Date.parse(t.starts_at)<=Date.now())
      throw new Error("Cancelamento não disponível após início ou encerramento das inscrições.");
    if(row("SELECT 1 FROM matches WHERE registration_id=? LIMIT 1",id))
      throw new Error("Inscrição com resultados registrados não pode ser cancelada.");
    if(row("SELECT 1 FROM official_rounds WHERE tournament_id=? LIMIT 1",t.id))
      throw new Error("Resultados homologados: solicite à organização.");
    run("UPDATE registrations SET status='cancelled' WHERE id=? AND status='confirmed' AND payment_id IS NULL",id);
    audit("registration.cancelled.free",id,discordId,"Cancelamento pelo capitão autenticado no site.");
    return registration(id);
  });
}
function cancelUnpaid(id,actor="system") {
  const reg=registration(id);
  if(!reg || reg.status!=="pending") return false;
  run("UPDATE registrations SET status='cancelled' WHERE id=? AND status='pending'",id);
  audit("registration.cancelled",id,actor,"Sem pagamento confirmado; validar eventuais pagamentos tardios");
  return true;
}
function roundsForTournament(tid) {
  const t=tournament(tid);
  if(!t) throw new Error('Campeonato não encontrado.');
  const stored=new Map(all('SELECT * FROM round_settings WHERE tournament_id=?',tid).map(r=>[r.round_no,r]));
  return Array.from({length:t.rounds},(_,i)=>stored.get(i+1)||{tournament_id:tid,round_no:i+1,label:`Queda ${i+1}`,map_name:'Livre',status:'scheduled',scheduled_at:null});
}
function editRound(tid,round,data,actor) {
  return tx(()=>{
    const t=tournament(tid);
    if(!t||t.status==='cancelled') throw new Error('Campeonato indisponível.');
    round=integer(round,'Número da queda',1,t.rounds);
    checkEditable(tid,round);
    const label=cleanName(data.label,50),mapName=cleanName(data.mapName||'Livre',50);
    const status=String(data.status||'scheduled');
    if(!['scheduled','live','finished'].includes(status)) throw new Error('Estado da partida inválido.');
    const scheduledAt=String(data.scheduledAt||'').trim();
    if(scheduledAt) {
      const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(scheduledAt);
      if(!m) throw new Error('Data da queda inválida: informe data e horário.');
      const d=new Date(scheduledAt+':00-03:00');
      if(!Number.isFinite(d.getTime()) || new Date(d.getTime()-3*3600000).toISOString().slice(0,16)!==scheduledAt)
        throw new Error('Data e horário da partida inválidos.');
    }
    run(`INSERT INTO round_settings(tournament_id,round_no,label,map_name,status,scheduled_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(tournament_id,round_no) DO UPDATE SET label=excluded.label,map_name=excluded.map_name,
      status=excluded.status,scheduled_at=excluded.scheduled_at,updated_at=CURRENT_TIMESTAMP`,tid,round,label,mapName,status,scheduledAt||null);
    audit('round.edited',tid,actor,JSON.stringify({round,label,mapName,status,scheduledAt}));
    return row('SELECT * FROM round_settings WHERE tournament_id=? AND round_no=?',tid,round);
  });
}
/**
 * Lançamento rápido (dono, 2026-12-01): kills e colocação de TODOS os times de uma queda de uma vez.
 * Salva cada resultado, marca a partida como encerrada e homologa a queda — tudo numa transação:
 * ou a queda inteira fica confirmada, ou nada muda. Só vale para a próxima queda ainda aberta.
 * rows: [{registrationId,placement,kills}]
 */
function saveRound(tid,round,rows,actor) {
  return tx(()=>{
    const t=tournament(tid);
    if(!t||t.status==='cancelled') throw new Error('Campeonato indisponível.');
    round=integer(round,'Queda',1,t.rounds);
    const done=new Set(all('SELECT round_no FROM official_rounds WHERE tournament_id=?',tid).map(r=>r.round_no));
    let next=1;while(done.has(next)&&next<=t.rounds)next++;
    if(round!==next) throw new Error(next>t.rounds?'Todas as quedas já foram confirmadas.':`Lance primeiro a Queda ${next}.`);
    // Eliminat\u00f3ria BR (12 Dez): s\u00f3 os times vivos jogam a queda; os eliminados n\u00e3o podem ter resultado.
    const F=require('./formatos');
    const teams=F.aliveTeams(t,round);
    const aliveSet=new Set(teams.map(x=>x.id));
    for(const r of (Array.isArray(rows)?rows:[])){
      const filled=r&&r.placement!==null&&r.placement!==undefined&&r.placement!=='';
      if(filled&&!aliveSet.has(Number(r.registrationId))){const reg=registration(Number(r.registrationId));throw new Error(reg&&reg.tournament_id===tid?`${reg.team_name} j\u00e1 foi eliminado e n\u00e3o joga a Queda ${round}.`:'Time n\u00e3o inscrito neste campeonato.');}
    }
    // Modo teste (dono, 2026-12-02): dá para lançar as quedas com 1 equipe só.
    const minTeams=1; // dono (2026-12-02): o painel é do ADM; dá para lançar queda com 1 time só
    if(teams.length<minTeams) throw new Error(minTeams===1?'É preciso ter ao menos uma equipe confirmada.':'É preciso ter ao menos duas equipes confirmadas.');
    const byId=new Map((Array.isArray(rows)?rows:[]).map(r=>[Number(r.registrationId),r]));
    const seen=new Set();
    for(const team of teams){
      const r=byId.get(team.id);
      if(!r) throw new Error(`Preencha a colocação e os abates de ${team.team_name}.`);
      const placement=integer(r.placement,`Colocação de ${team.team_name}`,1,teams.length);
      // Kills por jogador (dono, 2026-12-02): se vierem, o total do time é a soma deles.
      const given=(Array.isArray(r.players)?r.players:[]).filter(p=>p&&p.kills!==""&&p.kills!=null);
      if(given.length){
        const owned=new Set(playersForRegistration(team.id).map(p=>Number(p.id)));
        r.kills=0;
        for(const p of given){
          if(!owned.has(Number(p.playerId))) throw new Error(`Jogador não pertence a ${team.team_name}.`);
          r.kills+=integer(p.kills,`Kills de um jogador de ${team.team_name}`,0,999);
        }
      }
      integer(r.kills,`Abates de ${team.team_name}`,0,999);
      if(seen.has(placement)) throw new Error(`Duas equipes ficaram em ${placement}º lugar. Cada colocação só pode aparecer uma vez.`);
      seen.add(placement);
    }
    // Correção (P3): numa queda reaberta, trocar colocações entre times (A 1º ↔ B 2º) esbarraria em
    // "já foi atribuída". Afasta as colocações atuais (placement é NOT NULL e >=1, por isso o
    // deslocamento e não NULL); todos os confirmados são regravados abaixo, no mesmo tx.
    run("UPDATE matches SET placement=placement+100000 WHERE tournament_id=? AND round_no=? AND registration_id IN (SELECT id FROM registrations WHERE tournament_id=? AND status='confirmed')",tid,round,tid);
    // Eliminat\u00f3ria: resultado antigo de quem n\u00e3o joga mais esta queda (queda anterior corrigida) sai.
    if(F.kindOf(t)==='eliminatoria')for(const x of all("SELECT registration_id FROM matches WHERE tournament_id=? AND round_no=?",tid,round))
      if(!aliveSet.has(Number(x.registration_id))){run("DELETE FROM player_match_stats WHERE match_id IN (SELECT id FROM matches WHERE tournament_id=? AND round_no=? AND registration_id=?)",tid,round,x.registration_id);run("DELETE FROM matches WHERE tournament_id=? AND round_no=? AND registration_id=?",tid,round,x.registration_id);}
    for(const team of teams){
      const r=byId.get(team.id);
      // Painel do campeonato (18 Dez 2026): ajuste (+/-) e pontos manuais por time; sem eles, igual a antes.
      const manual=r.manualScore===undefined||r.manualScore===null||r.manualScore===''?null:r.manualScore;
      result(tid,team.id,round,Number(r.placement),Number(r.kills),actor,0,r.bonus===undefined||r.bonus===''?0:r.bonus,manual,manual===null?'':String(r.note||'Pontos manuais do organizador'));
      for(const p of (Array.isArray(r.players)?r.players:[]).filter(p=>p&&p.kills!==""&&p.kills!=null))
        setPlayerResult(tid,team.id,round,Number(p.playerId),Number(p.kills),0,actor,true);
    }
    const meta=roundsForTournament(tid)[round-1];
    editRound(tid,round,{label:meta.label,mapName:meta.map_name,status:'finished',scheduledAt:meta.scheduled_at||''},actor);
    return publishRound(tid,round,actor);
  });
}
/**
 * Finalizar manual (dono, 2026-12-01): encerra o campeonato com as quedas JÁ confirmadas.
 * Quedas que não foram jogadas saem da conta (o total de quedas passa a ser o das confirmadas)
 * e o resultado final é homologado e publicado. Queda com resultado lançado mas não confirmado
 * impede: confirme ou apague antes, para nada sumir sem querer.
 */
function finishTournament(tid,actor) {
  return tx(()=>{
    const t=tournament(tid);
    if(!t||t.status==='cancelled') throw new Error('Campeonato indisponível.');
    if(t.status!=='closed') throw new Error('Inicie o campeonato antes de finalizar.');
    if(row('SELECT 1 FROM official_tournaments WHERE tournament_id=?',tid)) throw new Error('Este campeonato já foi finalizado.');
    const done=all('SELECT round_no FROM official_rounds WHERE tournament_id=? ORDER BY round_no',tid).map(r=>r.round_no);
    if(!done.length) throw new Error('Confirme pelo menos uma queda antes de finalizar.');
    // Profissional (12 Dez): s\u00f3 finaliza com todas as quedas e a chave final decidida.
    if(require('./formatos').kindOf(t)==='profissional'){
      if(done.length<t.rounds) throw new Error('Publique todas as quedas: os 4 melhores ainda v\u00e3o para a chave final.');
      if(!require('./brackets').build(tid).champion) throw new Error('Termine a chave final (semifinais e final) antes de finalizar.');
    }
    const played=done.length;
    if(done.some((n,i)=>n!==i+1)) throw new Error('As quedas confirmadas precisam estar em sequência.');
    const loose=row('SELECT round_no FROM matches WHERE tournament_id=? AND round_no>? LIMIT 1',tid,played);
    if(loose) throw new Error(`A Queda ${loose.round_no} tem resultado lançado e não confirmado. Confirme essa queda antes de finalizar.`);
    if(played<t.rounds){
      run('UPDATE tournaments SET rounds=? WHERE id=?',played,tid);
      run('DELETE FROM round_settings WHERE tournament_id=? AND round_no>?',tid,played);
      audit('tournament.rounds.trimmed',tid,actor,JSON.stringify({from:t.rounds,to:played}));
    }
    return publishFinal(tid,actor);
  });
}
function placementPoints(place) {return DEFAULT_PLACEMENT[place]||0;}
function rules(tid) { const t=tournament(tid); if(!t) throw new Error("Campeonato não encontrado."); return scoringRules(t); }
function recompute(tid) {
  const t=tournament(tid);
  for(const m of all("SELECT * FROM matches WHERE tournament_id=?",tid)) {
    const score=computeScore(t,{...m,manualScore:m.manual_score}).score;
    run("UPDATE matches SET score=? WHERE id=?",score,m.id);
  }
}
function editScoring(tid,data,actor) {
  return tx(()=>{
    const t=tournament(tid);
    if(!t||t.status==="cancelled") throw new Error("Campeonato indisponível.");
    checkEditable(tid);
    if(officialState(tid).rounds.length) throw new Error("Reabra todas as quedas homologadas antes de alterar as regras de pontuação.");
    const killPoints=integer(data.killPoints,"Pontos por kill",0,100);
    const deathPenalty=integer(data.deathPenalty,"Penalidade por morte",0,100);
    const placements=parsePlacement(data.placements);
    run("UPDATE tournaments SET kills_multiplier=?,death_penalty=?,scoring_rules=? WHERE id=?",killPoints,deathPenalty,JSON.stringify(placements),tid);
    recompute(tid);
    audit("scoring.rules",tid,actor,JSON.stringify({killPoints,deathPenalty,placements}));
    return tournament(tid);
  });
}
function result(tid,rid,round,placement,kills,actor,deaths=0,bonus=0,manualScore=null,note="") {
  return tx(()=>{
    const t=tournament(tid),r=registration(rid);
    if(!t||!r||r.tournament_id!==tid||r.status!=="confirmed"||t.status==="cancelled") throw new Error("Equipe não confirmada ou campeonato indisponível.");
    round=integer(round,"Queda",1,t.rounds);
    checkEditable(tid,round);
    if(require('./formatos').kindOf(t)==='eliminatoria'&&!require('./formatos').aliveIds(t,round).includes(r.id)) throw new Error(`${r.team_name} j\u00e1 foi eliminado e n\u00e3o joga esta queda.`);
    placement=integer(placement,"Colocação",1,t.capacity);
    kills=integer(kills,"Kills",0,999);
    deaths=integer(deaths,"Mortes",0,999);
    bonus=integer(bonus,"Bônus/ajuste",-1000,1000);
    if(manualScore==="") manualScore=null;
    if(manualScore!==null) manualScore=integer(manualScore,"Pontuação manual",-10000,100000);
    note=String(note||"").trim();
    if(note.length>300) throw new Error("Justificativa longa demais.");
    if(manualScore!==null&&note.length<6) throw new Error("Informe justificativa com pelo menos 6 caracteres ao alterar a pontuação manual.");
    const taken=row("SELECT registration_id FROM matches WHERE tournament_id=? AND round_no=? AND placement=? AND registration_id<>?",tid,round,placement,rid);
    if(taken) throw new Error(`A colocação #${placement} da queda ${round} já foi atribuída a outra equipe.`);
    const {score}=computeScore(t,{placement,kills,deaths,bonus,manualScore});
    run(`INSERT INTO matches(tournament_id,registration_id,round_no,placement,kills,deaths,bonus,manual_score,note,stats_source,score)
      VALUES(?,?,?,?,?,?,?,?,?,'team',?) ON CONFLICT(tournament_id,registration_id,round_no)
      DO UPDATE SET placement=excluded.placement,kills=excluded.kills,deaths=excluded.deaths,bonus=excluded.bonus,
        manual_score=excluded.manual_score,note=excluded.note,stats_source='team',score=excluded.score`,
      tid,rid,round,placement,kills,deaths,bonus,manualScore,note,score);
    const m=match(tid,rid,round);
    run("DELETE FROM player_match_stats WHERE match_id=?",m.id);
    audit("result.upsert",rid,actor,JSON.stringify({round,placement,kills,deaths,bonus,manualScore,score,note}));
    return {score};
  });
}
function match(tid,rid,round) {return row("SELECT * FROM matches WHERE tournament_id=? AND registration_id=? AND round_no=?",tid,rid,round);}
function matchResults(tid) {
  return all(`SELECT m.*,r.team_name,r.captain_name FROM matches m JOIN registrations r ON r.id=m.registration_id
    WHERE m.tournament_id=? ORDER BY m.round_no,m.placement,m.registration_id`,tid);
}
function deleteResult(tid,rid,round,actor) {
  return tx(()=>{
    const t=tournament(tid),m=match(tid,rid,round);
    if(!t||t.status==="cancelled"||!m) throw new Error("Resultado indisponível.");
    checkEditable(tid,round);
    run("DELETE FROM player_match_stats WHERE match_id=?",m.id);
    run("DELETE FROM matches WHERE id=?",m.id);
    audit("result.deleted",rid,actor,JSON.stringify({round,previous:m}));
    return true;
  });
}
function playersForRegistration(rid) {return all("SELECT id,game_name,role FROM players WHERE registration_id=? ORDER BY id",rid);}
function playerResults(tid) {
  return all(`SELECT p.id player_id,p.game_name,r.team_name,r.id registration_id,
    COUNT(ps.id) games, COALESCE(SUM(ps.kills),0) kills, COALESCE(SUM(ps.deaths),0) deaths
    FROM players p JOIN registrations r ON r.id=p.registration_id
    LEFT JOIN player_match_stats ps ON ps.player_id=p.id
    WHERE r.tournament_id=? AND r.status='confirmed'
    GROUP BY p.id ORDER BY kills DESC, deaths ASC, p.game_name COLLATE NOCASE ASC`,tid);
}
function playerRoundStats(tid,rid,round) {
  const m=match(tid,rid,round);if(!m) return [];
  return all(`SELECT p.id player_id,p.game_name,COALESCE(ps.kills,0) kills,COALESCE(ps.deaths,0) deaths
    FROM players p LEFT JOIN player_match_stats ps ON ps.player_id=p.id AND ps.match_id=?
    WHERE p.registration_id=? ORDER BY p.id`,m.id,rid);
}
function setPlayerResult(tid,rid,round,playerId,kills,deaths,actor,replaceTeam=false) {
  return tx(()=>{
    const t=tournament(tid),m=match(tid,rid,round);
    if(!t||!m||t.status==='cancelled') throw new Error('Registre a queda da equipe antes dos resultados individuais.');
    checkEditable(tid,round);
    const player=row('SELECT * FROM players WHERE id=? AND registration_id=?',playerId,rid);
    if(!player) throw new Error('Jogador não pertence a esta equipe.');
    kills=integer(kills,'Kills do jogador',0,999);
    deaths=integer(deaths,'Mortes do jogador',0,999);
    if(m.stats_source!=='players'&&(m.kills||m.deaths)&&!replaceTeam)
      throw new Error('Marque a confirmação para substituir os kills e mortes lançados manualmente pelo somatório dos jogadores.');
    run(`INSERT INTO player_match_stats(match_id,player_id,kills,deaths) VALUES(?,?,?,?)
      ON CONFLICT(match_id,player_id) DO UPDATE SET kills=excluded.kills,deaths=excluded.deaths`,m.id,playerId,kills,deaths);
    const sums=row('SELECT COALESCE(SUM(kills),0) kills,COALESCE(SUM(deaths),0) deaths FROM player_match_stats WHERE match_id=?',m.id);
    const score=computeScore(t,{...m,kills:sums.kills,deaths:sums.deaths,manualScore:m.manual_score}).score;
    run("UPDATE matches SET kills=?,deaths=?,score=?,stats_source='players' WHERE id=?",sums.kills,sums.deaths,score,m.id);
    audit('player.result',rid,actor,JSON.stringify({round,playerId,kills,deaths,totalKills:sums.kills,totalDeaths:sums.deaths}));
    return {score,kills:sums.kills,deaths:sums.deaths};
  });
}
// Classifica\u00e7\u00e3o oficial: pontos somados, reordenada pelo formato (Eliminat\u00f3ria BR e Profissional, src/formatos.js).
function standings(tid) {
  const t=tournament(tid);
  const rows=standingsByPoints(tid);
  return t?require('./formatos').reorder(t,rows):rows;
}
function standingsByPoints(tid) {
  return all(`SELECT r.id registration_id,r.team_name,r.captain_name,
    COUNT(m.id) rounds_played,COALESCE(SUM(m.kills),0) kills,COALESCE(SUM(m.deaths),0) deaths,
    COALESCE(SUM(m.score),0) points,COALESCE(SUM(CASE WHEN m.placement=1 THEN 1 ELSE 0 END),0) wins,
    MIN(m.placement) best_placement,
    ROUND(AVG(m.placement),2) average_placement,
    COALESCE(SUM(m.bonus),0) bonuses,
    (SELECT m2.placement FROM matches m2 WHERE m2.registration_id=r.id AND m2.round_no=(SELECT MAX(m3.round_no) FROM matches m3 WHERE m3.tournament_id=r.tournament_id)) last_placement
    FROM registrations r LEFT JOIN matches m ON m.registration_id=r.id
    WHERE r.tournament_id=? AND r.status='confirmed'
    GROUP BY r.id ORDER BY points DESC,wins DESC,kills DESC,COALESCE(last_placement,9999) ASC,deaths ASC,r.id ASC`,tid);
}
function roundReport(tid,round) {
  const t=tournament(tid);
  if(!t) throw new Error('Campeonato não encontrado.');
  round=integer(round,'Queda',1,t.rounds);
  const meta=roundsForTournament(tid)[round-1];
  const publication=row('SELECT published_at,published_by FROM official_rounds WHERE tournament_id=? AND round_no=?',tid,round);
  const rows=all(`SELECT m.registration_id,r.team_name,r.captain_name,m.placement,m.kills,m.deaths,
      m.bonus,m.score AS points,m.stats_source
    FROM matches m JOIN registrations r ON r.id=m.registration_id
    WHERE m.tournament_id=? AND m.round_no=? AND r.status='confirmed'
    ORDER BY m.score DESC,m.placement ASC,m.kills DESC,m.deaths ASC,r.id ASC`,tid,round);
  const topPlayer=row(`SELECT p.game_name,r.team_name,ps.kills,ps.deaths FROM player_match_stats ps
    JOIN matches m ON m.id=ps.match_id JOIN players p ON p.id=ps.player_id
    JOIN registrations r ON r.id=m.registration_id
    WHERE m.tournament_id=? AND m.round_no=? AND r.status='confirmed'
    ORDER BY ps.kills DESC,ps.deaths ASC,p.game_name COLLATE NOCASE ASC LIMIT 1`,tid,round);
  return {tournament:t,meta,publication,rows,topPlayer,round,
    playerStatsComplete:rows.length>0&&rows.every(r=>r.stats_source==='players')};
}
function finalReport(tid) {
  const t=tournament(tid);
  if(!t) throw new Error('Campeonato não encontrado.');
  const publication=row('SELECT published_at,published_by FROM official_tournaments WHERE tournament_id=?',tid);
  const tracked=playerResults(tid).filter(p=>p.games>0);
  return {tournament:t,publication,rows:standings(tid),topPlayer:tracked[0]||null,
    playerStatsComplete:matchResults(tid).length>0&&matchResults(tid).every(m=>m.stats_source==='players')};
}
function publishRound(tid,round,actor) {
  return tx(()=>{
    const report=roundReport(tid,round);
    if(report.tournament.status!=='closed') throw new Error('Feche as inscrições antes de homologar resultados.');
    if(counts(tid).pending) throw new Error('Resolva as reservas de pagamento pendentes antes de homologar.');
    checkEditable(tid);
    if(report.publication) throw new Error('Queda já homologada.');
    if(report.meta.status!=='finished') throw new Error('Marque a partida como Encerrada antes de homologar.');
    // Modo teste: 1 equipe basta (dono, 2026-12-02).
    if(report.rows.length<1) throw new Error('Registre o resultado de ao menos uma equipe antes de homologar a queda.');
    run('INSERT INTO official_rounds(tournament_id,round_no,published_by) VALUES(?,?,?)',tid,report.round,String(actor));
    audit('official.round.published',tid,actor,JSON.stringify({round:report.round,teams:report.rows.length,winner:report.rows[0].team_name}));
    return roundReport(tid,round);
  });
}
function reopenRound(tid,round,actor) {
  return tx(()=>{
    const t=tournament(tid);
    if(!t) throw new Error('Campeonato não encontrado.');
    round=integer(round,'Queda',1,t.rounds);
    checkEditable(tid);
    if(!row('SELECT 1 FROM official_rounds WHERE tournament_id=? AND round_no=?',tid,round))
      throw new Error('Queda ainda não homologada.');
    run('DELETE FROM official_rounds WHERE tournament_id=? AND round_no=?',tid,round);
    audit('official.round.reopened',tid,actor,String(round));
    return roundReport(tid,round);
  });
}
function publishFinal(tid,actor) {
  return tx(()=>{
    const report=finalReport(tid),t=report.tournament;
    if(t.status!=='closed') throw new Error('Feche as inscrições antes de homologar a final.');
    if(report.publication) throw new Error('Final já homologada.');
    if(report.rows.filter(r=>r.rounds_played>0).length<1) throw new Error('Registre os resultados de pelo menos uma equipe.');
    const rounds=roundsForTournament(tid);
    for(const r of rounds) {
      if(r.status!=='finished' || !row('SELECT 1 FROM official_rounds WHERE tournament_id=? AND round_no=?',tid,r.round_no))
        throw new Error('Todas as quedas devem estar encerradas e homologadas antes da final. Verifique a queda '+r.round_no+'.');
    }
    run('INSERT INTO official_tournaments(tournament_id,published_by) VALUES(?,?)',tid,String(actor));
    audit('official.final.published',tid,actor,JSON.stringify({winner:report.rows[0].team_name}));
    archiveTournamentNow(tid);
    return finalReport(tid);
  });
}
/**
 * Final do mata-mata decidida (rodada de testes, 19 Dez 2026): vira resultado oficial, como o pódio das quedas.
 * Antes o campeão ficava "pendente" no perfil. Não arquiva pela tabela de pontos (no mata-mata ela não diz nada).
 */
function publishBracket(tid,actor){
  return tx(()=>{
    const t=tournament(tid);
    if(!t||t.status!=='closed') throw new Error('Campeonato indisponível.');
    if(row('SELECT 1 FROM official_tournaments WHERE tournament_id=?',tid)) throw new Error('Final já homologada.');
    const b=require('./brackets').build(tid);
    if(!b.champion) throw new Error('A final ainda não foi decidida.');
    run('INSERT INTO official_tournaments(tournament_id,published_by) VALUES(?,?)',tid,String(actor));
    audit('official.final.published',tid,actor,JSON.stringify({winner:b.champion.name,formato:'mata-mata'}));
    return true;
  });
}
function reopenFinal(tid,actor) {
  return tx(()=>{
    if(!row('SELECT 1 FROM official_tournaments WHERE tournament_id=?',tid)) throw new Error('Final ainda não homologada.');
    run('DELETE FROM official_tournaments WHERE tournament_id=?',tid);
    removeArchive(tid);
    audit('official.final.reopened',tid,actor,'Ranking retorna a provisório; quedas permanecem homologadas.');
    return finalReport(tid);
  });
}
/*
 * Reabrir campeonato (dono, 2026-12-02: "refazer uma partida ou voltar pra inscrições caso o campeonato seja
 * reiniciado por uso de xiter"). Dois modos:
 *  - "andamento": desfaz a finalização; o campeonato volta a Em andamento com as quedas confirmadas
 *    (cada queda pode ser reaberta e relançada na Pontuação).
 *  - "inscricoes": reinício do zero; apaga TODOS os resultados lançados (quedas, kills, confirmações) e
 *    reabre as inscrições. Times inscritos continuam inscritos.
 */
function reopenTournament(tid,mode,actor){
  return tx(()=>{
    const t=tournament(tid);
    if(!t||t.status==='cancelled') throw new Error('Campeonato indisponível.');
    if(!['andamento','inscricoes'].includes(mode)) throw new Error('Escolha como reabrir.');
    const official=row('SELECT 1 x FROM official_tournaments WHERE tournament_id=?',tid);
    if(mode==='andamento'){
      if(!official) throw new Error('O campeonato não está finalizado.');
      run('DELETE FROM official_tournaments WHERE tournament_id=?',tid);
      removeArchive(tid);
      if(t.status!=='closed') run("UPDATE tournaments SET status='closed' WHERE id=?",tid);
      audit('tournament.reopened',tid,actor,'andamento: resultado final desfeito; quedas confirmadas mantidas');
      return tournament(tid);
    }
    if(t.status==='draft') throw new Error('Rascunho ainda não tem inscrições para reabrir.');
    requirePaidTournamentOpen(t);
    const ids=all('SELECT id FROM matches WHERE tournament_id=?',tid).map(m=>m.id);
    for(const id of ids) run('DELETE FROM player_match_stats WHERE match_id=?',id);
    run('DELETE FROM matches WHERE tournament_id=?',tid);
    const rounds=Number(row('SELECT COUNT(*) n FROM official_rounds WHERE tournament_id=?',tid).n);
    run('DELETE FROM official_rounds WHERE tournament_id=?',tid);
    run("UPDATE round_settings SET status='scheduled',updated_at=CURRENT_TIMESTAMP WHERE tournament_id=?",tid);
    if(official){run('DELETE FROM official_tournaments WHERE tournament_id=?',tid);removeArchive(tid);}
    // Finalizar cortou quedas não jogadas (ex.: 4 -> 2): o reinício devolve o número original.
    const trim=row("SELECT metadata FROM audit_logs WHERE event='tournament.rounds.trimmed' AND entity_id=? ORDER BY id DESC LIMIT 1",Number(tid));
    let restored=null;
    try{const from=Number(JSON.parse(trim?.metadata||"null")?.from);if(Number.isSafeInteger(from)&&from>Number(t.rounds)&&from<=50){run('UPDATE tournaments SET rounds=? WHERE id=?',from,tid);restored=from;}}catch{}
    run("UPDATE tournaments SET status='open' WHERE id=?",tid);
    audit('tournament.reopened',tid,actor,JSON.stringify({mode:'inscricoes',resultados_apagados:ids.length,quedas_desfeitas:rounds,final_desfeita:Boolean(official)}));
    return tournament(tid);
  });
}
function scoreCsv(tid) {
  const esc=x=>'"'+String(x??'').replace(/^[=+\-@	]/,"'").replace(/"/g,'""')+'"';
  const values=[['Queda','Equipe','Colocação','Kills','Mortes','Bônus','Pontos','Pontuação manual','Justificativa']];
  for(const m of matchResults(tid)) values.push([m.round_no,m.team_name,m.placement,m.kills,m.deaths,m.bonus,m.score,m.manual_score??'',m.note]);
  return '\ufeff'+values.map(r=>r.map(esc).join(';')).join('\r\n');
}
function standingsCsv(tid) {
  const esc=x=>'"'+String(x??'').replace(/^[=+\-@	]/,"'").replace(/"/g,'""')+'"';
  const values=[['Posição','Equipe','Partidas','Vitórias','Kills','Mortes','Pontos','Melhor colocação']];
  standings(tid).forEach((r,i)=>values.push([i+1,r.team_name,r.rounds_played,r.wins,r.kills,r.deaths,r.points,r.best_placement??'']));
  return '\ufeff'+values.map(r=>r.map(esc).join(';')).join('\r\n');
}
function sales(tid) {
  const r=row(`SELECT COUNT(*) paid_count,COALESCE(SUM(t.fee_cents),0) revenue FROM registrations r
    JOIN tournaments t ON t.id=r.tournament_id
    WHERE r.tournament_id=? AND r.status='confirmed' AND r.payment_id IS NOT NULL`,tid);
  return {paid:r.paid_count,revenue:r.revenue};
}
function moneyCents(value) {
  const cents=Math.round(Number(value)*100);
  return Number.isSafeInteger(cents)?cents:null;
}
function logPayment(event) {
  run(`INSERT INTO payment_events(payment_id,registration_id,resource_type,resource_id,status,status_detail,gross_cents,fee_cents,net_cents,reconciliation_status)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(payment_id) DO UPDATE SET
    registration_id=excluded.registration_id,resource_type=excluded.resource_type,resource_id=excluded.resource_id,
    status=excluded.status,status_detail=excluded.status_detail,gross_cents=excluded.gross_cents,
    fee_cents=CASE WHEN excluded.fee_cents=0 THEN payment_events.fee_cents ELSE excluded.fee_cents END,
    net_cents=COALESCE(excluded.net_cents,payment_events.net_cents),
    reconciliation_status=excluded.reconciliation_status,last_seen_at=CURRENT_TIMESTAMP`,
    event.paymentId,event.registrationId,event.resourceType,event.resourceId,event.status,event.statusDetail,event.grossCents,
    event.feeCents,event.netCents,event.reconciliationStatus);
}
function markPaymentReview(r,t,paymentId,reason,metadata={}) {
  if(["pending","expired","review"].includes(r.status)) run("UPDATE registrations SET status='review' WHERE id=?",r.id);
  audit("payment.review",r.id,paymentId,JSON.stringify({reason,...metadata}));
  return {kind:"review",reason,registration:registration(r.id),tournament:t};
}
function applyVerifiedPayment(payment,{resourceType="payment",resourceId=null}={}) {
  const match=/^wc-reg-(\d+)$/.exec(String(payment.external_reference||""));
  if(!match) return {kind:"ignored",reason:"unknown-reference"};
  return tx(()=>{
    const r=registration(Number(match[1]));
    if(!r) return {kind:"review",reason:"unknown-registration"};
    const t=tournament(r.tournament_id);
    const paymentId=String(payment.id||"").trim();
    const cents=moneyCents(payment.transaction_amount);
    if(!/^[A-Za-z0-9_-]{1,96}$/.test(paymentId)) return markPaymentReview(r,t,paymentId,"bad-payment-id");
    const previousPayment=row("SELECT status FROM payment_events WHERE payment_id=?",paymentId);
    if(previousPayment&&["refunded","charged_back"].includes(previousPayment.status)&&
        !["refunded","charged_back"].includes(payment.status)) {
      return markPaymentReview(r,t,paymentId,"stale-after-reversal");
    }
    const feeCents=(Array.isArray(payment.fee_details)?payment.fee_details:[]).reduce((sum,fee)=>sum+(moneyCents(fee.amount)||0),0);
    const netCents=moneyCents(payment.transaction_details?.net_received_amount);
    const receiverId=String(payment.collector_id??payment.collector?.id??payment.user_id??"");
    const expectedLive=config.mpCredentialMode==="production";
    const receiverMismatch=Boolean(config.mpCollectorId)&&receiverId!==config.mpCollectorId;
    const financialMismatch=!Number.isSafeInteger(cents)||cents!==t.fee_cents||payment.currency_id!=="BRL"||payment.live_mode!==expectedLive;
    const baseEvent={paymentId,registrationId:r.id,resourceType,resourceId:String(resourceId||paymentId),
      status:String(payment.status||"unknown"),statusDetail:String(payment.status_detail||""),grossCents:cents,
      feeCents,netCents,reconciliationStatus:receiverMismatch||financialMismatch?"review":"verified"};
    logPayment(baseEvent);
    if(receiverMismatch) return markPaymentReview(r,t,paymentId,"receiver-mismatch",{receiverId});
    if(financialMismatch) return markPaymentReview(r,t,paymentId,"amount-currency-or-mode",{cents,currency:payment.currency_id,live:payment.live_mode});
    if(payment.status==="approved") {
      if(r.status==="confirmed"&&r.payment_id===paymentId) return {kind:"unchanged",registration:r,tournament:t};
      if(r.status!=="pending"||t.status==="cancelled"||(r.expires_at&&Date.now()>r.expires_at)||
          (r.payment_id&&r.payment_id!==paymentId)) {
        return markPaymentReview(r,t,paymentId,"late-or-duplicate");
      }
      run("UPDATE registrations SET status='confirmed',payment_id=? WHERE id=?",paymentId,r.id);
      audit("payment.approved",r.id,paymentId,"Confirmado pela API");
      return {kind:"confirmed",registration:registration(r.id),tournament:t};
    }
    if(["refunded","charged_back"].includes(payment.status)&&r.payment_id===paymentId&&r.status==="confirmed") {
      run("UPDATE registrations SET status='refunded' WHERE id=?",r.id);
      if(officialState(t.id).published || officialState(t.id).rounds.length) {
        run('DELETE FROM official_tournaments WHERE tournament_id=?',t.id);
        run('DELETE FROM official_rounds WHERE tournament_id=?',t.id);
        audit('official.invalidate',t.id,'system','Estorno removeu a elegibilidade de equipe já publicada');
      }
      audit("payment.reversed",r.id,paymentId,payment.status);
      return {kind:"reversed",registration:registration(r.id),tournament:t};
    }
    if(payment.status==="cancelled" && r.status==="pending") {
      run("UPDATE registrations SET status='expired' WHERE id=?",r.id);
      return {kind:"expired",registration:registration(r.id),tournament:t};
    }
    return {kind:"unchanged",registration:r,tournament:t};
  });
}
function applyVerifiedOrder(order) {
  const payment=Array.isArray(order?.transactions?.payments)?order.transactions.payments[0]:null;
  if(!payment) return {kind:"review",reason:"order-without-payment"};
  const orderStatus=String(order.status||"");
  const status=orderStatus==="processed"&&["accredited","approved","processed",""]
    .includes(String(order.status_detail||payment.status_detail||""))?"approved":
    ["refunded","charged_back","cancelled"].includes(orderStatus)?orderStatus:String(payment.status||orderStatus||"unknown");
  return applyVerifiedPayment({
    id:payment.id||order.id,external_reference:order.external_reference,status,
    status_detail:order.status_detail||payment.status_detail,currency_id:order.currency_id,
    transaction_amount:payment.paid_amount??payment.amount??order.total_paid_amount??order.total_amount,
    live_mode:order.live_mode,collector_id:order.user_id,fee_details:payment.fee_details,
    transaction_details:payment.transaction_details
  },{resourceType:"order",resourceId:order.id});
}
function financialEvents(tid) {
  return all(`SELECT p.*,r.team_name,r.status registration_status FROM payment_events p
    JOIN registrations r ON r.id=p.registration_id WHERE r.tournament_id=? ORDER BY p.last_seen_at DESC,p.payment_id DESC`,tid);
}
function financialSummary(tid) {
  const c=counts(tid),events=financialEvents(tid);
  const realized=events.filter(event=>event.reconciliation_status==="verified"&&
    ["approved","refunded","charged_back"].includes(event.status));
  return {
    registrations:Object.values(c).reduce((sum,value)=>sum+Number(value||0),0),
    confirmed:c.confirmed,pending:c.pending,review:c.review,
    grossCents:realized.reduce((sum,event)=>sum+Number(event.gross_cents||0),0),
    refundCents:realized.filter(event=>["refunded","charged_back"].includes(event.status)).reduce((sum,event)=>sum+Number(event.gross_cents||0),0),
    feeCents:realized.reduce((sum,event)=>sum+Number(event.fee_cents||0),0),
    netCents:realized.filter(event=>event.status==="approved").reduce((sum,event)=>sum+Number((event.net_cents??(event.gross_cents-event.fee_cents))||0),0)
  };
}
function financialCsv(tid) {
  const cell=value=>{
    let text=String(value??"").replace(/[\r\n]+/g," ");
    if(/^[=+\-@\t]/.test(text)) text="'"+text;
    return text.includes(";")||text.includes('"')?'"'+text.replace(/"/g,'""')+'"':text;
  };
  const amount=cents=>(Number(cents||0)/100).toFixed(2).replace(".",",");
  const rows=[["Pagamento ID","Recurso","Status","Bruto","Taxas","Líquido","Conciliação","Inscrição","Equipe","Atualizado em"]];
  for(const event of financialEvents(tid)) rows.push([event.payment_id,event.resource_type,event.status,amount(event.gross_cents),amount(event.fee_cents),
    amount(event.status==="approved"?(event.net_cents??event.gross_cents-event.fee_cents):0),event.reconciliation_status,event.registration_id,event.team_name,event.last_seen_at]);
  return "\ufeff"+rows.map(columns=>columns.map(cell).join(";")).join("\r\n");
}
function csvRows(tid) {
  const header=["ID inscrição","Time","Capitão","Discord ID","Jogadores","Status","Pagamento ID","Criado em"];
  const escape=value=>{
    let s=String(value==null?"":value).replace(/[\r\n]+/g," ");
    if(/^[=+\-@\t]/.test(s)) s="'"+s; // Previne fórmulas em planilhas.
    return '"'+s.replace(/"/g,'""')+'"';
  };
  const records=registrations(tid).map(r=>[r.id,r.team_name,r.captain_name,r.captain_discord_id,
    r.players.map(p=>p.game_name).join(" / "),r.status,r.payment_id||"",r.created_at]);
  return "\ufeff"+[header,...records].map(row=>row.map(escape).join(";")).join("\r\n");
}
// ---- Arquivo de campeonatos encerrados (decisão do dono, 2026-11-20) ----
// O campeonato homologado fica 7 dias no ar; depois é apagado para o banco não
// crescer. O que sobra é este registro leve, que alimenta o histórico das guildas
// (ranking das equipes) e dos jogadores (abates e posição individual).
db.exec(`CREATE TABLE IF NOT EXISTS tournament_archive (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL UNIQUE,
  game_id TEXT NOT NULL DEFAULT 'legacy',
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  rounds INTEGER NOT NULL DEFAULT 1,
  total_teams INTEGER NOT NULL DEFAULT 0,
  champion_team TEXT NOT NULL DEFAULT '',
  mvp_name TEXT NOT NULL DEFAULT '',
  purged_at TEXT
);
CREATE TABLE IF NOT EXISTS tournament_archive_teams (
  archive_id INTEGER NOT NULL REFERENCES tournament_archive(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  team_name TEXT NOT NULL,
  guild_id INTEGER,
  kills INTEGER NOT NULL DEFAULT 0,
  deaths INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  rounds_played INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(archive_id,position)
);
CREATE INDEX IF NOT EXISTS tournament_archive_teams_guild ON tournament_archive_teams(guild_id);
CREATE TABLE IF NOT EXISTS tournament_archive_players (
  archive_id INTEGER NOT NULL REFERENCES tournament_archive(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  discord_id TEXT,
  game_name TEXT NOT NULL,
  team_name TEXT NOT NULL,
  team_position INTEGER NOT NULL DEFAULT 0,
  guild_id INTEGER,
  kills INTEGER NOT NULL DEFAULT 0,
  deaths INTEGER NOT NULL DEFAULT 0,
  games INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(archive_id,position)
);
CREATE INDEX IF NOT EXISTS tournament_archive_players_account ON tournament_archive_players(discord_id);`);
const ARCHIVE_RETENTION_DAYS=7;
/** Grava (ou regrava) o registro leve de um campeonato com a final homologada. */
function archiveTournamentNow(tid) {
  {
    const t=tournament(tid);
    const publication=t&&row('SELECT published_at FROM official_tournaments WHERE tournament_id=?',tid);
    if(!t||!publication) return null;
    run('DELETE FROM tournament_archive WHERE tournament_id=?',tid);
    const table=standings(tid);
    const ranked=playerResults(tid);
    const best=ranked.filter(p=>p.games>0)[0];
    const inserted=run(`INSERT INTO tournament_archive(tournament_id,game_id,title,starts_at,finished_at,rounds,total_teams,champion_team,mvp_name)
      VALUES(?,?,?,?,?,?,?,?,?)`,tid,t.game_id||'legacy',t.title,t.starts_at,publication.published_at,t.rounds,table.length,table[0]?table[0].team_name:'',best?best.game_name:'');
    const archiveId=Number(inserted.lastInsertRowid);
    const positionOf=new Map(),guildOf=new Map();
    table.forEach((r,i)=>{
      const guildId=row('SELECT esports_guild_id g FROM registrations WHERE id=?',r.registration_id)?.g??null;
      positionOf.set(r.registration_id,i+1);guildOf.set(r.registration_id,guildId);
      run(`INSERT INTO tournament_archive_teams(archive_id,position,team_name,guild_id,kills,deaths,wins,rounds_played,points) VALUES(?,?,?,?,?,?,?,?,?)`,
        archiveId,i+1,r.team_name,guildId,r.kills,r.deaths,r.wins,r.rounds_played,r.points);
    });
    ranked.forEach((p,i)=>{
      const account=row('SELECT discord_id d FROM players WHERE id=?',p.player_id)?.d??null;
      run(`INSERT INTO tournament_archive_players(archive_id,position,discord_id,game_name,team_name,team_position,guild_id,kills,deaths,games) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        archiveId,i+1,account,p.game_name,p.team_name,positionOf.get(p.registration_id)||0,guildOf.get(p.registration_id)??null,p.kills,p.deaths,p.games);
    });
    return archiveId;
  }
}
/** Mesma gravação, em transação própria (uso fora de publishFinal/purge). */
function archiveTournament(tid) { return tx(()=>archiveTournamentNow(tid)); }
function removeArchive(tid) { run('DELETE FROM tournament_archive WHERE tournament_id=? AND purged_at IS NULL',tid); }
/** Registro arquivado (com equipes e jogadores) pelo id do campeonato. */
function archiveFor(tid) {
  const item=row('SELECT * FROM tournament_archive WHERE tournament_id=?',Number(tid));
  if(!item) return null;
  return {...item,teams:all('SELECT * FROM tournament_archive_teams WHERE archive_id=? ORDER BY position',item.id),
    players:all('SELECT * FROM tournament_archive_players WHERE archive_id=? ORDER BY position',item.id)};
}
/** Campeonatos arquivados em que a conta jogou (como capitão ligado ou jogador ligado). */
function archivesForAccount(discordId) {
  return all(`SELECT a.*,p.position player_position,p.game_name,p.team_name,p.team_position,p.guild_id,p.kills,p.deaths,p.games,
      (SELECT COUNT(*) FROM tournament_archive_players x WHERE x.archive_id=a.id AND x.games>0) ranked_players
    FROM tournament_archive_players p JOIN tournament_archive a ON a.id=p.archive_id
    WHERE p.discord_id=? ORDER BY a.starts_at DESC,a.id DESC`,String(discordId));
}
/** Campeonatos arquivados de que a guilda participou (melhor colocação dela em cada um). */
function archivesForGuild(guildId) {
  return all(`SELECT a.*,MIN(t.position) team_position,t.team_name FROM tournament_archive_teams t JOIN tournament_archive a ON a.id=t.archive_id
    WHERE t.guild_id=? GROUP BY a.id ORDER BY a.starts_at DESC,a.id DESC`,Number(guildId));
}
/** Quando o campeonato encerrado sai do ar (7 dias depois da homologação da final). */
function retentionDeadline(tid) {
  const publication=row('SELECT published_at FROM official_tournaments WHERE tournament_id=?',Number(tid));
  if(!publication) return null;
  const published=Date.parse(String(publication.published_at).replace(' ','T')+'Z');
  return Number.isFinite(published)?new Date(published+ARCHIVE_RETENTION_DAYS*86400000).toISOString():null;
}
/**
 * Apaga os campeonatos com a final homologada há mais de 7 dias, depois de garantir
 * o registro leve. Campeonato com qualquer registro de pagamento NUNCA é apagado
 * aqui: a parte financeira precisa continuar auditável.
 */
function purgeFinishedTournaments(now=Date.now()) {
  const limit=new Date(now-ARCHIVE_RETENTION_DAYS*86400000).toISOString().slice(0,19).replace('T',' ');
  const due=all('SELECT tournament_id FROM official_tournaments WHERE published_at<=?',limit).map(r=>r.tournament_id);
  const purged=[];
  for(const tid of due) {
    const paid=row(`SELECT 1 x FROM registrations r WHERE r.tournament_id=? AND (r.payment_id IS NOT NULL
      OR EXISTS(SELECT 1 FROM payment_events e WHERE e.registration_id=r.id)) LIMIT 1`,tid);
    if(paid) continue;
    // Campeonato de jogador com dinheiro ainda no caixa (inscrições ou fundo sem pagar): não apaga (rodada 19 Dez 2026).
    let doCriar=false;
    try{doCriar=Boolean(row("SELECT 1 x FROM campeonato_jogador WHERE tournament_id=?",tid));}catch{doCriar=false;}
    if(doCriar){
      try{const t=tournament(tid);if(t&&require("./camp-pagamentos").caixa(t).saldo>0)continue;}catch{continue;}
    }
    // Campeonato com salas, pagamentos da carteira ou caixa do prêmio: só arquiva (o rastro do dinheiro fica e as
    // ligações do banco não deixariam apagar; rodada 19 Dez 2026: o erro parava a limpeza de todos os outros).
    const preso=["squad_rooms","squad_payments","camp_dinheiro","campeonato_jogador","bracket_matches"].some(tb=>{
      try{return Boolean(row(`SELECT 1 x FROM ${tb} WHERE tournament_id=? LIMIT 1`,tid));}catch{return false;}
    });
    if(preso){
      try{
        // Mata-mata não tem tabela de pontos: o registro leve sairia com o campeão errado.
        if(tournament(tid)?.format!=='mata-mata'&&!row('SELECT 1 FROM tournament_archive WHERE tournament_id=?',tid)) archiveTournamentNow(tid);
      }catch(error){console.error("[limpeza] arquivar",tid,String(error&&error.message||error).slice(0,160));}
      continue;
    }
    try{tx(()=>{
      if(!row('SELECT 1 FROM tournament_archive WHERE tournament_id=?',tid)) archiveTournamentNow(tid);
      run('UPDATE tournament_archive SET purged_at=CURRENT_TIMESTAMP WHERE tournament_id=?',tid);
      run('DELETE FROM player_match_stats WHERE match_id IN (SELECT id FROM matches WHERE tournament_id=?)',tid);
      run('DELETE FROM matches WHERE tournament_id=?',tid);
      if(row("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='player_claims'")) run('DELETE FROM player_claims WHERE player_id IN (SELECT p.id FROM players p JOIN registrations r ON r.id=p.registration_id WHERE r.tournament_id=?)',tid);
      run('DELETE FROM players WHERE registration_id IN (SELECT id FROM registrations WHERE tournament_id=?)',tid);
      run('DELETE FROM registrations WHERE tournament_id=?',tid);
      run('DELETE FROM round_settings WHERE tournament_id=?',tid);
      run('DELETE FROM official_rounds WHERE tournament_id=?',tid);
      run('DELETE FROM official_tournaments WHERE tournament_id=?',tid);
      run('DELETE FROM tournaments WHERE id=?',tid);
      audit('tournament.purged',tid,'system','Encerrado há mais de '+ARCHIVE_RETENTION_DAYS+' dias; registro leve mantido.');
    });}catch(error){console.error("[limpeza] campeonato",tid,String(error&&error.message||error).slice(0,160));continue;}
    purged.push(tid);
  }
  return purged;
}

/**
 * Excluir campeonato pelo painel (dono, 2026-12-02). Apaga o campeonato e tudo que é dele
 * (inscrições, jogadores, quedas, salas). Recusa se houver pagamento registrado: dinheiro tem
 * que ficar no histórico — nesse caso, cancele em vez de excluir.
 */
function deleteTournament(tid,actor) {
  const t=tournament(Number(tid));
  if(!t) throw new Error("Campeonato inexistente.");
  const paid=row(`SELECT 1 x FROM registrations r WHERE r.tournament_id=? AND (r.payment_id IS NOT NULL
    OR EXISTS(SELECT 1 FROM payment_events e WHERE e.registration_id=r.id)) LIMIT 1`,t.id);
  if(paid) throw new Error("Este campeonato tem pagamento registrado e não pode ser excluído. Cancele o campeonato.");
  // Inscri\u00e7\u00e3o paga pela carteira/Pix (12 Dez 2026): exclus\u00e3o apagaria o rastro do dinheiro. Cancelar devolve.
  if(row("SELECT 1 x FROM squad_payments WHERE tournament_id=? AND status='approved' LIMIT 1",t.id))
    throw new Error("Este campeonato tem inscri\u00e7\u00e3o paga pela carteira. Cancele o campeonato: o valor volta para a carteira de cada jogador.");
  if(row("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='camp_dinheiro'")&&row("SELECT 1 x FROM camp_dinheiro WHERE tournament_id=? LIMIT 1",t.id))
    throw new Error("Este campeonato tem dinheiro no caixa do prêmio (taxa, Pix ou prêmio pago) e não pode ser excluído. Cancele o campeonato.");
  const tables=all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(x=>x.name);
  const cols=new Map(tables.map(name=>[name,all(`PRAGMA table_info("${name}")`).map(c=>c.name)]));
  const ids=(sql)=>all(sql,t.id).map(x=>x.id);
  const regs=ids("SELECT id FROM registrations WHERE tournament_id=?");
  const players=regs.length?all(`SELECT id FROM players WHERE registration_id IN (${regs.map(()=>"?").join(",")})`,...regs).map(x=>x.id):[];
  const matches=ids("SELECT id FROM matches WHERE tournament_id=?");
  const rooms=cols.has("squad_rooms")?ids("SELECT id FROM squad_rooms WHERE tournament_id=?"):[];
  const wipe=(col,list,skip=[])=>{if(!list.length)return;for(const [name,c] of cols)if(c.includes(col)&&!skip.includes(name))
    run(`DELETE FROM "${name}" WHERE "${col}" IN (${list.map(()=>"?").join(",")})`,...list);};
  tx(()=>{
    wipe("match_id",matches);
    wipe("player_id",players,["players"]);
    // Dinheiro nunca some com o campeonato: dep\u00f3sitos e pagamentos da sala ficam (s\u00f3 perdem o v\u00ednculo).
    if(cols.has("wallet_deposits")&&rooms.length)run(`UPDATE wallet_deposits SET room_id=NULL WHERE room_id IN (${rooms.map(()=>"?").join(",")})`,...rooms);
    wipe("room_id",rooms,["squad_rooms","wallet_deposits","squad_payments"]);
    wipe("registration_id",regs,["registrations"]);
    for(const [name,c] of cols)if(c.includes("tournament_id")&&name!=="tournaments"&&name!=="tournament_archive"&&name!=="audit_log"&&name!=="squad_payments")
      run(`DELETE FROM "${name}" WHERE tournament_id=?`,t.id);
    run("DELETE FROM tournaments WHERE id=?",t.id);
    audit("tournament.deleted",t.id,String(actor),t.title);
  });
  return {deleted:true,title:t.title};
}

module.exports={publishBracket,deleteTournament,setTestMode,setRoomAccess,reopenTournament,archiveTournament,removeArchive,archiveFor,archivesForAccount,archivesForGuild,retentionDeadline,purgeFinishedTournaments,ARCHIVE_RETENTION_DAYS,db,row,all,run,tx,audit,statementCacheSize:()=>stmtCache.size,STMT_CACHE_MAX,officialState,roundReport,finalReport,publishRound,reopenRound,saveRound,finishTournament,publishFinal,reopenFinal,tournament,tournamentInGuild,tournaments,tournamentsByGame,openCountsByGame,createTournament,editTournament,editRoster,updateStatus,setAnnouncement,
  registration,activeRegistration,registrations,counts,expirePending,register,openGuildEntry,checkoutSaved,cancelUnpaid,cancelFreeRegistration,requirePaidTournamentOpen,
  webhookEvent,enqueueWebhook,claimWebhook,completeWebhook,failWebhook,recoverStaleWebhooks,webhooksDue,
  placementPoints,result,standings,standingsByPoints,sales,applyVerifiedPayment,applyVerifiedOrder,financialEvents,financialSummary,financialCsv,csvRows,editScoring,rules,match,matchResults,deleteResult,
  playerResults,playersForRegistration,playerRoundStats,setPlayerResult,scoreCsv,standingsCsv,roundsForTournament,editRound};

"use strict";
/*
 * Sala do time (dono, 2026-12-01): o jeito novo de se inscrever num campeonato.
 *
 * 1. Qualquer jogador abre uma sala e vira o capitão (substitui "só o líder da guilda inscreve").
 * 2. O capitão chama amigos (do jogo) e membros da guilda do jogo, vários de uma vez.
 *    O convite dura 15 segundos; quem aceitar primeiro ocupa a próxima vaga livre.
 *    A mesma pessoa só pode ser chamada de novo pelo mesmo capitão depois de 30 segundos
 *    (a regra não aparece na tela). Com titulares e reserva cheios, os convites que
 *    sobraram são cancelados.
 * 3. O capitão escolhe como dividir o prêmio (igual, tudo pro capitão ou avançada).
 * 4. Cada titular paga a sua parte. Por enquanto o pagamento é SIMULADO e só existe com
 *    config.simulatedPayments (teste local). Sem isso, campeonato pago recusa o pagamento
 *    pela sala: nenhuma cobrança é criada.
 * 5. Com todos pagos (ou campeonato gratuito), a sala vira uma inscrição confirmada e o
 *    time entra na chave.
 */
const crypto=require("node:crypto");
const store=require("./store");
const {config}=require("./config");
const social=require("./social");
const community=require("./community");
const {cleanName,semDirecao}=require("./security");

const INVITE_MS=15*1000;
const COOLDOWN_MS=30*1000;
const CODE_ALPHABET="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ID=/^\d{16,22}$/;
// Sala de espera (dono, 18 Dez 2026): foto competitiva do perfil (por jogo) e nível no cartão.
// O nível custa caro (painel de missões inteiro), então fica guardado 60 s, com teto de 500 pessoas.
const NIVEL_MS=60*1000,NIVEL_MAX=500,nivelCache=new Map();
function nivelDe(id){
  const hit=nivelCache.get(id),now=Date.now();
  if(hit&&now-hit.at<NIVEL_MS)return hit.n;
  let n=1;try{n=require("./missions").nivelAtual(id)||1;}catch{n=1;}
  nivelCache.delete(id);nivelCache.set(id,{n,at:now});
  if(nivelCache.size>NIVEL_MAX)nivelCache.delete(nivelCache.keys().next().value);
  return n;
}
function fotoDe(id,gameId){
  const r=store.row("SELECT photo_url FROM player_profiles WHERE discord_id=? AND game_id=?",String(id),String(gameId));
  return require("./player-profile-uploads").localPlayerPhoto(r&&r.photo_url)||null;
}
const fail=(message,status=400)=>{const error=new Error(message);error.expose=true;error.status=status;throw error;};
const sqlTime=s=>s?Date.parse(String(s).replace(" ","T")+"Z"):0;

// Código da sala com 8 caracteres (32^8, cerca de 1 trilhão de combinações): com 4 dava para
// adivinhar em força bruta (auditoria, 2026-12-06). As salas antigas de 4 continuam valendo.
const CODE_LENGTH=8;
function newCode(){
  for(let i=0;i<20;i++){
    const bytes=crypto.randomBytes(CODE_LENGTH);
    const code="BH-"+[...bytes].map(b=>CODE_ALPHABET[b%CODE_ALPHABET.length]).join("");
    if(!store.row("SELECT 1 FROM squad_rooms WHERE code=?",code))return code;
  }
  fail("Não foi possível gerar o código da sala. Tente de novo.");
}
// Modo teste (painel, dono 2026-12-01): 1 titular basta para fechar o time.
const titularCount=t=>Number(t.test_mode)===1?1:Math.max(1,Number(t.players_per_team)||1);
const hasReserve=t=>titularCount(t)>1;
const room=id=>store.row("SELECT * FROM squad_rooms WHERE id=?",Number(id))||null;
function normalizeCode(code){
  const raw=String(code||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
  // Aceita "BH-XXXX" (antigo) e "BH-XXXXXXXX" (novo), com ou sem o "BH-".
  return "BH-"+(raw.startsWith("BH")&&(raw.length===6||raw.length===2+CODE_LENGTH)?raw.slice(2):raw);
}
/*
 * Time confirmado incompleto no MODO TESTE (1 jogador basta) e depois o modo teste foi desligado com as
 * inscrições abertas (dono, 2026-12-03: "código de convite não funciona"): a sala volta a aceitar jogadores.
 * Só em campeonato grátis, sem ninguém pago e quando não foi o ADM que confirmou o time incompleto no painel.
 * A inscrição antiga é cancelada; quando o time completar, o capitão confirma de novo.
 */
function healRoom(r){
  if(!r||r.status!=="confirmed")return r;
  const t=store.tournament(r.tournament_id);
  if(!t||t.status!=="open"||Number(t.test_mode)===1||Number(t.fee_cents)>0)return r;
  if(anyPaid(r.id))return r;
  if(members(r.id).filter(m=>!m.reserve).length>=titularCount(t))return r;
  // Confirmação do ADM segura o time incompleto, MAS só até as inscrições serem reabertas depois dela
  // (dono, 2026-12-03: reabriu o campeonato e o convite continuou sem funcionar).
  if(r.registration_id){
    const adm=store.row("SELECT MAX(id) id FROM audit_logs WHERE event='registration.confirmed_by_admin' AND entity_id=?",Number(r.registration_id));
    if(adm&&adm.id){
      const reopened=store.row(`SELECT 1 x FROM audit_logs WHERE entity_id=? AND id>? AND
        ((event='tournament.status' AND metadata LIKE '%=> open') OR (event='tournament.reopened' AND metadata LIKE '%inscricoes%')) LIMIT 1`,Number(t.id),Number(adm.id));
      if(!reopened)return r;
    }
  }
  store.tx(()=>{
    if(r.registration_id){
      store.run("UPDATE registrations SET status='cancelled' WHERE id=? AND status IN ('pending','confirmed')",Number(r.registration_id));
      store.audit("registration.cancelled",Number(r.registration_id),"system","Sala reaberta: time incompleto confirmado no modo teste");
    }
    store.run("UPDATE squad_rooms SET status='open',registration_id=NULL WHERE id=?",r.id);
  });
  return room(r.id);
}
const roomByCode=code=>{
  const r=store.row("SELECT * FROM squad_rooms WHERE code=? AND status IN ('open','confirmed')",normalizeCode(code));
  const healed=healRoom(r||null);
  return healed&&healed.status==="open"?healed:null;
};
const members=roomId=>store.all("SELECT * FROM squad_members WHERE room_id=? ORDER BY slot",Number(roomId));
const memberOf=(roomId,me)=>store.row("SELECT * FROM squad_members WHERE room_id=? AND discord_id=?",Number(roomId),String(me))||null;

/** Sala ativa (aberta ou confirmada) da pessoa num campeonato. */
function activeRoomFor(me,tournamentId){
  return store.row(`SELECT r.* FROM squad_rooms r JOIN squad_members m ON m.room_id=r.id
    WHERE r.tournament_id=? AND m.discord_id=? AND r.status IN ('open','confirmed') ORDER BY r.id DESC LIMIT 1`,Number(tournamentId),String(me))||null;
}
function busyElsewhere(me,tournamentId){
  if(activeRoomFor(me,tournamentId))return true;
  return Boolean(store.row(`SELECT 1 FROM registrations r LEFT JOIN players p ON p.registration_id=r.id
    WHERE r.tournament_id=? AND r.status IN ('pending','confirmed') AND (r.captain_discord_id=? OR p.discord_id=?) LIMIT 1`,Number(tournamentId),String(me),String(me)));
}
/** Quem criou o campeonato no CRIAR não joga nele (rodada de testes, 19 Dez 2026: lançava o próprio resultado). */
function organiza(me,tournamentId){
  try{return Boolean(store.row("SELECT 1 x FROM campeonato_jogador WHERE tournament_id=? AND owner_id=?",Number(tournamentId),String(me)));}
  catch{return false;} // banco sem a tabela (testes antigos)
}
const ORGANIZA="Você organiza este campeonato e não pode jogar nele.";
function openTournament(tournamentId){
  const t=store.tournamentInGuild(Number(tournamentId),config.guildId);
  if(!t||t.status==="draft"||t.status==="cancelled")fail("Campeonato não disponível.",404);
  if(t.status!=="open")fail("As inscrições deste campeonato não estão abertas.");
  return t;
}
function freeSlot(r,t){
  const used=new Set(members(r.id).map(m=>m.slot));
  for(let s=1;s<=titularCount(t);s++)if(!used.has(s))return {slot:s,reserve:0};
  if(hasReserve(t)&&!used.has(titularCount(t)+1))return {slot:titularCount(t)+1,reserve:1};
  return null;
}
function teamNameTaken(t,name,exceptRoom=0){
  return Boolean(store.row("SELECT 1 FROM registrations WHERE tournament_id=? AND team_name=? COLLATE NOCASE AND status IN ('pending','confirmed')",t.id,name)
    ||store.row("SELECT 1 FROM squad_rooms WHERE tournament_id=? AND name=? COLLATE NOCASE AND status='open' AND id<>?",t.id,name,exceptRoom));
}

// ---- passo 1: abrir / entrar ------------------------------------------------
function createRoom(me,tournamentId,name){
  return store.tx(()=>{
    const t=openTournament(tournamentId);
    // Campeonato exclusivo (dono, 2026-12-05): o capitão precisa estar numa guilda do jogo com o plano.
    require("./guild-teams").exclusiveGate(me,t);
    require("./situacoes").exigePodeJogar(me);               // suspenso ou banido não joga (29 Dez 2026)
    // Guilda NÃO é obrigatória para inscrever time (dono, 2026-12-01, 22:34): quem clica em
    // Inscrever vai direto para Criar sala / Time salvo / Tenho código.
    if(organiza(me,t.id))fail(ORGANIZA);
    if(busyElsewhere(me,t.id))fail("Você já está em uma sala ou equipe deste campeonato.");
    const taken=store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=? AND status IN ('pending','confirmed')",t.id).n;
    if(taken>=t.capacity)fail("Todas as vagas deste campeonato já foram preenchidas.");
    let team=String(name||"").trim();
    if(!team)team="Time de "+social.displayName(me,t.game_id);
    // Controles de direção saem do nome (aparece no chat no convite; revisão, 2026-12-06).
    team=cleanName(semDirecao(team).slice(0,32),32);
    if(teamNameTaken(t,team))fail("Já existe um time com esse nome neste campeonato.");
    const id=Number(store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code) VALUES(?,?,?,?)",t.id,String(me),team,newCode()).lastInsertRowid);
    store.run("INSERT INTO squad_members(room_id,discord_id,slot,reserve) VALUES(?,?,1,0)",id,String(me));
    store.audit("squad.created",id,String(me),team);
    return room(id);
  });
}
/** Último time em que a pessoa foi capitã neste jogo (para "Usar time salvo"). */
function savedTeam(me,gameId){
  const last=store.row(`SELECT r.id,r.name FROM squad_rooms r JOIN tournaments t ON t.id=r.tournament_id
    WHERE r.captain_id=? AND t.game_id=? AND (SELECT COUNT(*) FROM squad_members m WHERE m.room_id=r.id)>1 ORDER BY r.id DESC LIMIT 1`,String(me),gameId);
  if(!last)return null;
  const ids=members(last.id).map(m=>m.discord_id).filter(id=>id!==String(me));
  return {name:last.name,members:ids.map(id=>social.person(id,gameId))};
}
/**
 * Times da guilda (dono, 17 Dez 2026): na inscrição, "Usar um time da minha guilda" lista os times das guildas da
 * pessoa neste jogo. Pode usar quem está no time ou quem monta os times (líder e sublíderes).
 */
// Times das guildas da pessoa (dono, 18 Dez 2026): qualquer time dela, de qualquer jogo e mesmo incompleto (até com
// 1 jogador). Os do jogo do campeonato vêm primeiro; quem falta entra por convite na sala durante o campeonato.
function guildTeamsFor(me,gameId){
  const gt=require("./guild-teams"),community=require("./community");
  const out=[];
  for(const g of community.guildsFor(String(me))){
    const manager=gt.canManage(g,String(me));
    for(const t of gt.teams(g.id)){
      const ids=[...t.starters,...t.reserves].map(p=>String(p.discord_id));
      if(!manager&&!ids.includes(String(me))&&String(t.captain_id)!==String(me))continue;
      out.push({id:Number(t.id),name:t.name,guild:g.name,ids,count:ids.length,game:t.game_id,gameName:t.game_name,sameGame:t.game_id===gameId});
    }
  }
  return out.sort((a,b)=>Number(b.sameGame)-Number(a.sameGame));
}
function createFromGuildTeam(me,tournamentId,teamId){
  const t=openTournament(tournamentId);
  const team=guildTeamsFor(me,t.game_id).find(x=>x.id===Number(teamId));
  if(!team)fail("Esse time não é de uma guilda sua neste jogo.");
  const r=createRoom(me,t.id,teamNameTaken(t,team.name)?"":team.name);
  const others=team.ids.filter(id=>id!==String(me));
  const sent=others.length?invite(me,r.id,others):[];
  return {room:r,invites:sent};
}
function createFromSaved(me,tournamentId){
  const t=openTournament(tournamentId);
  const saved=savedTeam(me,t.game_id);
  if(!saved)fail("Você ainda não tem um time salvo neste jogo.");
  const r=createRoom(me,t.id,teamNameTaken(t,saved.name)?"":saved.name);
  const sent=invite(me,r.id,saved.members.map(m=>m.id));
  return {room:r,invites:sent};
}
function joinByCode(me,code){
  return store.tx(()=>{
    const r=roomByCode(code);
    // badCode: só este erro (código que não existe) conta no limite de tentativas da rota.
    if(!r){const error=new Error("Código de sala não encontrado ou sala fechada.");error.expose=true;error.status=400;error.badCode=true;throw error;}
    if(memberOf(r.id,me))return r;
    require("./situacoes").exigePodeJogar(me);
    const t=openTournament(r.tournament_id);
    if(social.isBlocked(me,r.captain_id))fail("Não foi possível entrar nesta sala.");
    if(organiza(me,t.id))fail(ORGANIZA);
    if(store.row("SELECT 1 x FROM audit_logs WHERE event='squad.kicked' AND entity_id=? AND actor=? LIMIT 1",Number(r.id),String(me))
      &&!store.row("SELECT 1 x FROM squad_invites WHERE room_id=? AND to_id=? AND status='pending'",r.id,String(me)))
      fail("O capitão tirou você desta sala. Para voltar, peça a ele um convite.");
    if(busyElsewhere(me,t.id))fail("Você já está em uma sala ou equipe deste campeonato.");
    const free=freeSlot(r,t);
    if(!free)fail("Esta sala já está cheia.");
    // Pagamento começado (rodada 19 Dez 2026): ainda entra quem ocupa a vaga de um titular que saiu; reserva, não.
    if(anyPaid(r.id)&&free.reserve)fail("Esta sala já começou o pagamento e não tem vaga de titular.");
    store.run("INSERT INTO squad_members(room_id,discord_id,slot,reserve) VALUES(?,?,?,?)",r.id,String(me),free.slot,free.reserve);
    store.run("UPDATE squad_invites SET status='accepted' WHERE room_id=? AND to_id=? AND (status='pending' OR (status='expired' AND in_chat=1))",r.id,String(me));
    afterJoin(r,t);
    return r;
  });
}
const anyPaid=roomId=>Boolean(store.row("SELECT 1 FROM squad_members WHERE room_id=? AND paid_at IS NOT NULL",Number(roomId)));
function afterJoin(r,t){
  // Valores livres com pagamento começado: quem entra fica com a parte que falta para fechar a inscrição.
  const sala=room(r.id);
  if(sala&&sala.pay_mode==="custom"){
    const fee=Number(t.fee_cents)||0;
    const outros=store.row("SELECT COALESCE(SUM(pay_cents),0) v FROM squad_members WHERE room_id=? AND reserve=0 AND pay_cents>0",r.id).v;
    store.run("UPDATE squad_members SET pay_cents=? WHERE room_id=? AND reserve=0 AND paid_at IS NULL AND pay_cents=0",Math.max(0,fee-Number(outros)),r.id);
  }
  // Titulares e reserva cheios: os convites que sobraram são cancelados.
  if(!freeSlot(r,t))store.run("UPDATE squad_invites SET status='cancelled' WHERE room_id=? AND (status='pending' OR (status='expired' AND in_chat=1))",r.id);
}

// ---- passo 2/3: convites ----------------------------------------------------
// Convite que venceu sem resposta (dono, 2026-12-03): vai para o chat privado do capitão com a pessoa, como
// um cartão com Aceitar/Recusar (squad_invites.in_chat=1). Sem amizade (só guilda) ou com a sala fechada, apenas vence.
function expireInvites(now=Date.now()){
  const due=store.all(`SELECT i.id,i.from_id,i.to_id,r.name,r.status room_status FROM squad_invites i JOIN squad_rooms r ON r.id=i.room_id
    WHERE i.status='pending' AND i.expires_at<=? ORDER BY i.id`,now); // ORDER BY: mesma ordem de antes do índice (migração 48)
  for(const i of due){
    let sent=false;
    if(i.room_status==="open"){try{sent=social.chatSquadInvite(i.from_id,i.to_id,i.id,"Convite para o time "+i.name,now);}catch{sent=false;}}
    store.run("UPDATE squad_invites SET status='expired',in_chat=? WHERE id=? AND status='pending'",sent?1:0,i.id);
  }
}
/** Cartão do convite no chat: resumo + se esta pessoa ainda pode responder. */
function chatInviteView(me,inviteId){
  const i=store.row("SELECT * FROM squad_invites WHERE id=?",Number(inviteId));
  const r=i&&room(i.room_id);
  const t=r&&store.tournament(r.tournament_id);
  if(!i||!r||!t)return {status:"cancelled"};
  const open=r.status==="open"&&t.status==="open";
  const inChat=i.status==="expired"&&Number(i.in_chat)===1;
  const status=inChat?(open?"pending":"cancelled"):i.status==="blocked"?"declined":i.status;
  const n=titularCount(t);
  return {id:i.id,room_id:r.id,status,team:r.name,tournament:t.title,
    you_pay:t.fee_cents>0?Math.floor(t.fee_cents/n):0,filled:members(r.id).filter(m=>!m.reserve).length,titulares:n,
    canAnswer:status==="pending"&&i.to_id===String(me)};
}
/** Quem o capitão pode chamar: amigo no jogo ou membro da guilda dele no jogo. */
function canInvite(me,other,gameId){
  if(social.areFriends(gameId,me,other))return true;
  const g=social.guildOf(me,gameId);
  if(g&&community.member(g.id,other))return true;
  // Colega de guilda em outro jogo (dono, 18 Dez 2026): o time da guilda pode jogar campeonato de outro jogo.
  return community.guildsFor(String(me)).some(x=>community.member(x.id,other));
}
function invite(me,roomId,targets,now=Date.now()){
  return store.tx(()=>{
    expireInvites(now);
    const r=room(roomId);
    if(!r||r.status!=="open")fail("Sala não encontrada ou já fechada.",404);
    if(r.captain_id!==String(me))fail("Só o capitão chama jogadores.",403);
    const t=openTournament(r.tournament_id);
    if(anyPaid(r.id)&&!(freeSlot(r,t)&&!freeSlot(r,t).reserve))fail("O pagamento já começou: só dá para chamar alguém para a vaga de um titular que saiu.");
    const ids=[...new Set((Array.isArray(targets)?targets:[]).map(String))].slice(0,20);
    if(!ids.length)fail("Escolha pelo menos um jogador.");
    const sent=[],skipped=[];
    for(const other of ids){
      const skip=reason=>skipped.push({id:other,reason});
      if(!ID.test(other)||other===String(me)){skip("inválido");continue;}
      if(!freeSlot(r,t)){skip("sala cheia");continue;}
      if(memberOf(r.id,other)){skip("já está na sala");continue;}
      if(social.isBlocked(me,other)){skip("indisponível");continue;}
      if(!canInvite(me,other,t.game_id)){skip("não é seu amigo nem da sua guilda neste jogo");continue;}
      if(organiza(other,t.id)){skip("organiza este campeonato");continue;}
      if(busyElsewhere(other,t.id)){skip("já está em outro time deste campeonato");continue;}
      if(store.row("SELECT 1 FROM squad_invites WHERE room_id=? AND to_id=? AND status='pending'",r.id,other)){skip("convite já enviado");continue;}
      // Regra do dono: a mesma pessoa só pode ser chamada de novo depois de 30 s (não aparece na tela).
      if(store.row("SELECT 1 FROM squad_invites WHERE from_id=? AND to_id=? AND created_at>?",String(me),other,now-COOLDOWN_MS)){skip("aguarde um pouco para chamar de novo");continue;}
      store.run("UPDATE squad_invites SET status='cancelled' WHERE room_id=? AND to_id=? AND status='expired' AND in_chat=1",r.id,other);
      const id=Number(store.run("INSERT INTO squad_invites(room_id,from_id,to_id,created_at,expires_at) VALUES(?,?,?,?,?)",r.id,String(me),other,now,now+INVITE_MS).lastInsertRowid);
      sent.push({id,to:other});
    }
    return {sent,skipped};
  });
}
function prizeCents(t){
  const m=/(\d{1,3}(?:\.\d{3})+(?!\d)|\d+)(?:[,.](\d{1,2})(?!\d))?/.exec(String(t.prize_first||""));
  if(!m||!/R\$|\d/.test(String(t.prize_first||"")))return null;
  const cents=Number(m[1].replace(/\./g,""))*100+Number((m[2]||"0").padEnd(2,"0"));
  return cents>0?cents:null;
}
/** Convites esperando resposta da pessoa (popup de 15 s). */
function pendingInvites(me,now=Date.now()){
  expireInvites(now);
  return store.all(`SELECT i.id,i.room_id,i.from_id,i.expires_at,r.name,r.tournament_id,r.prize_mode
    FROM squad_invites i JOIN squad_rooms r ON r.id=i.room_id WHERE i.to_id=? AND i.status='pending' ORDER BY i.id`,String(me))
    .filter(i=>!social.isBlocked(me,i.from_id)).map(i=>{
      const t=store.tournament(i.tournament_id);
      const split=shares(room(i.room_id),t);
      const n=titularCount(t);
      return {id:i.id,room_id:i.room_id,team:i.name,expires_in:Math.max(0,i.expires_at-now),
        from:social.person(i.from_id,t.game_id),
        tournament:{id:t.id,title:t.title,starts_at:t.starts_at,game_id:t.game_id,fee_cents:t.fee_cents},
        you_pay:t.fee_cents>0?Math.floor(t.fee_cents/n):0,prize:prizeCents(t),prize_mode:i.prize_mode||"equal",
        your_prize:split.perPlayer(String(me)),
        filled:members(i.room_id).filter(m=>!m.reserve).length,titulares:n};
    });
}
function respond(me,inviteId,action,now=Date.now()){
  return store.tx(()=>{
    expireInvites(now);
    const inv=store.row("SELECT * FROM squad_invites WHERE id=? AND to_id=?",Number(inviteId),String(me));
    if(!inv)fail("Convite não encontrado.",404);
    if(action==="block"){
      store.run("UPDATE squad_invites SET status='blocked' WHERE id=?",inv.id);
      social.block(me,inv.from_id);
      return {status:"blocked"};
    }
    if(inv.status!=="pending"&&!(inv.status==="expired"&&Number(inv.in_chat)===1))fail(inv.status==="expired"?"O tempo do convite acabou.":"Este convite não está mais disponível.");
    if(action!=="accept"){store.run("UPDATE squad_invites SET status='declined' WHERE id=?",inv.id);return {status:"declined"};}
    require("./situacoes").exigePodeJogar(me);
    const r=room(inv.room_id);
    if(!r||r.status!=="open"){store.run("UPDATE squad_invites SET status='cancelled' WHERE id=?",inv.id);fail("Esta sala já fechou.");}
    const t=openTournament(r.tournament_id);
    if(organiza(me,t.id)){store.run("UPDATE squad_invites SET status='cancelled' WHERE id=?",inv.id);fail(ORGANIZA);}
    if(busyElsewhere(me,t.id)){store.run("UPDATE squad_invites SET status='cancelled' WHERE id=?",inv.id);fail("Você já está em outro time deste campeonato.");}
    const free=freeSlot(r,t);
    if(!free||(anyPaid(r.id)&&free.reserve)){store.run("UPDATE squad_invites SET status='cancelled' WHERE id=?",inv.id);fail("A sala completou antes de você aceitar.");}
    store.run("INSERT INTO squad_members(room_id,discord_id,slot,reserve) VALUES(?,?,?,?)",r.id,String(me),free.slot,free.reserve);
    store.run("UPDATE squad_invites SET status='accepted' WHERE id=?",inv.id);
    afterJoin(r,t);
    return {status:"accepted",room_id:r.id};
  });
}
function leave(me,roomId){
  return store.tx(()=>{
    const r=room(roomId);
    if(!r||r.status!=="open")fail("Sala não encontrada ou já fechada.");
    // Campeonato iniciado: o time fica travado, ninguém sai nem é trocado (dono, 2026-12-01).
    if(store.tournament(r.tournament_id)?.status!=="open")fail("O campeonato já começou: o time está travado e não pode ser alterado.");
    const m=memberOf(r.id,me);
    if(!m)fail("Você não está nesta sala.");
    if(m.paid_at&&r.captain_id!==String(me))fail("Você já pagou a sua parte: fale com o capitão ou com a organização.");
    if(r.captain_id===String(me)){
      // Com pagamento: desfaz e devolve cada parte para a carteira de quem pagou (rodada 19 Dez 2026: a sala travava).
      if(anyPaid(r.id)){refundRoom(r.id,"o capitão desfez a sala");store.run("UPDATE squad_members SET paid_at=NULL WHERE room_id=?",r.id);}
      store.run("UPDATE squad_rooms SET status='cancelled' WHERE id=?",r.id);
      store.run("UPDATE squad_invites SET status='cancelled' WHERE room_id=? AND (status='pending' OR (status='expired' AND in_chat=1))",r.id);
      return {status:"cancelled"};
    }
    store.run("DELETE FROM squad_members WHERE room_id=? AND discord_id=?",r.id,String(me));
    resetCustom(r);
    return {status:"left"};
  });
}
function kick(me,roomId,other){
  return store.tx(()=>{
    const r=room(roomId);
    if(!r||r.status!=="open")fail("Sala não encontrada.");
    // Campeonato iniciado: o time fica travado, ninguém sai nem é trocado (dono, 2026-12-01).
    if(store.tournament(r.tournament_id)?.status!=="open")fail("O campeonato já começou: o time está travado e não pode ser alterado.");
    if(r.captain_id!==String(me))fail("Só o capitão remove jogadores.",403);
    if(String(other)===String(me))fail("O capitão não pode se remover. Use Desfazer sala.");
    const m=memberOf(r.id,other);
    if(!m)fail("Jogador não está na sala.");
    if(m.paid_at)fail("Este jogador já pagou e não pode ser removido pelo site.");
    store.run("DELETE FROM squad_members WHERE room_id=? AND discord_id=?",r.id,String(other));
    // Quem o capitão tirou não volta sozinho pelo código da sala (rodada 19 Dez 2026); só se ele convidar de novo.
    store.audit("squad.kicked",r.id,String(other),JSON.stringify({by:String(me)}));
    resetCustom(r);
    return {status:"removed"};
  });
}
/** Valores livres valem só para quem os combinou: saiu alguém, volta a dividir igual (rodada 19 Dez 2026: o capitão
 * combinava R$ 0,01 para ele e R$ 9,99 para um "laranja", tirava o laranja e confirmava o time pagando 1 centavo). */
function resetCustom(r){
  if(r.pay_mode!=="custom")return;
  if(anyPaid(r.id))return;
  store.run("UPDATE squad_rooms SET pay_mode='equal' WHERE id=?",r.id);
  store.run("UPDATE squad_members SET pay_cents=0 WHERE room_id=? AND paid_at IS NULL",r.id);
}
function rename(me,roomId,name){
  const r=room(roomId);
  if(!r||r.status!=="open")fail("Sala não encontrada.");
  if(r.captain_id!==String(me))fail("Só o capitão muda o nome.",403);
  const t=store.tournament(r.tournament_id);
  const team=cleanName(semDirecao(name||"").slice(0,32),32);
  if(teamNameTaken(t,team,r.id))fail("Já existe um time com esse nome neste campeonato.");
  store.run("UPDATE squad_rooms SET name=? WHERE id=?",team,r.id);
  return {name:team};
}

// ---- passo 4: prêmio ----------------------------------------------------------
function setPrize(me,roomId,mode,ownerPct){
  const r=room(roomId);
  if(!r||r.status!=="open")fail("Sala não encontrada.");
  if(r.captain_id!==String(me))fail("Só o capitão escolhe a divisão do prêmio.",403);
  if(!["equal","captain","advanced"].includes(mode))fail("Divisão inválida.");
  if(anyPaid(r.id))fail("O pagamento já começou: a divisão do prêmio está fechada.");
  const pct=mode==="advanced"?Math.round(Number(ownerPct)):0;
  if(!Number.isInteger(pct)||pct<0||pct>90)fail("A parte do dono vai de 0% a 90%.");
  store.run("UPDATE squad_rooms SET prize_mode=?,owner_pct=? WHERE id=?",mode,pct,r.id);
  return {prize_mode:mode,owner_pct:pct};
}
/** Quanto cada um recebe (em %) se o time ganhar. */
function shares(r,t){
  const tits=members(r.id).filter(m=>!m.reserve);
  const n=Math.max(1,titularCount(t));
  const mode=r.prize_mode||"equal";
  const pct=id=>{
    if(mode==="captain")return id===r.captain_id?100:0;
    if(mode==="advanced"){const rest=100-r.owner_pct;return Math.round((rest/n)*100)/100+(id===r.captain_id?r.owner_pct:0);}
    return Math.round((100/n)*100)/100;
  };
  const prize=prizeCents(t);
  return {pct,perPlayer:id=>prize==null?null:Math.round(prize*pct(id)/100),titulares:tits};
}

// ---- passo 5: pagamento ---------------------------------------------------------
function dues(r,t){
  const tits=members(r.id).filter(m=>!m.reserve);
  const fee=Number(t.fee_cents)||0;
  const out=new Map();
  if(r.pay_mode==="captain"){for(const m of tits)out.set(m.discord_id,m.discord_id===r.captain_id?fee:0);return out;}
  if(r.pay_mode==="custom"){for(const m of tits)out.set(m.discord_id,m.pay_cents);return out;}
  const n=titularCount(t);
  const base=Math.floor(fee/n),extra=fee-base*n;
  for(const m of tits)out.set(m.discord_id,base+(m.discord_id===r.captain_id?extra:0));
  return out;
}
function setPayMode(me,roomId,mode,values){
  return store.tx(()=>{
    const r=room(roomId);
    if(!r||r.status!=="open")fail("Sala não encontrada.");
    if(r.captain_id!==String(me))fail("Só o capitão muda os valores.",403);
    if(!["equal","captain","custom"].includes(mode))fail("Forma de pagamento inválida.");
    if(anyPaid(r.id))fail("Alguém já pagou: os valores estão fechados.");
    const t=store.tournament(r.tournament_id);
    if(mode==="custom"){
      const tits=members(r.id).filter(m=>!m.reserve);
      let sum=0;
      for(const m of tits){
        const cents=Math.round(Number(values&&values[m.discord_id]));
        if(!Number.isInteger(cents)||cents<0)fail("Valor inválido.");
        sum+=cents;
        store.run("UPDATE squad_members SET pay_cents=? WHERE room_id=? AND discord_id=?",cents,r.id,m.discord_id);
      }
      if(tits.length<titularCount(t))fail("Complete o time antes de escolher valores livres.");
      if(sum!==Number(t.fee_cents))fail("A soma precisa dar exatamente o valor da inscrição.");
    }
    store.run("UPDATE squad_rooms SET pay_mode=? WHERE id=?",mode,r.id);
    return {pay_mode:mode};
  });
}
function readyToPay(r,t){
  const tits=members(r.id).filter(m=>!m.reserve);
  if(tits.length<titularCount(t))return "Complete o time para liberar o pagamento.";
  if(!r.prize_mode)return "O capitão precisa escolher a divisão do prêmio.";
  return "";
}
function pay(me,roomId,{vale=false}={}){
  return store.tx(()=>{
    const r=room(roomId);
    if(!r||r.status!=="open")fail("Sala não encontrada ou já confirmada.");
    const t=store.tournament(r.tournament_id);
    if(t.status!=="open")fail("As inscrições deste campeonato fecharam.");
    const m=memberOf(r.id,me);
    if(!m||m.reserve)fail("Só os titulares pagam a inscrição.");
    const why=readyToPay(r,t);
    if(why)fail(why);
    // Campeonato pago de verdade: a parte sai da carteira (payWithWallet) ou do Pix (payWithPix).
    if(Number(t.fee_cents)>0&&!config.simulatedPayments)return payWithWallet(me,roomId,{vale});
    if(m.paid_at)return {status:"already"};
    store.run("UPDATE squad_members SET paid_at=CURRENT_TIMESTAMP,pay_cents=? WHERE room_id=? AND discord_id=?",dues(r,t).get(String(me))||0,r.id,String(me));
    store.audit("squad.paid_simulated",r.id,String(me),String(dues(r,t).get(String(me))||0));
    const confirmed=tryConfirm(r.id);
    // Elo pelo gasto em inscrições (dono, 2026-12-04): confere as recompensas de afiliado dos titulares.
    try{const ref=require("./referrals");store.all("SELECT discord_id d FROM squad_members WHERE room_id=? AND paid_at IS NOT NULL",r.id).forEach(x=>ref.syncPlayer(x.d));}
    catch(error){console.error("[afiliados] inscrição",error?.message);}
    return {status:"paid",...confirmed};
  });
}
/**
 * Pagar a parte com o saldo da carteira (dono, 12 Dez 2026). Tudo numa transa\u00e7\u00e3o: confere a sala e o
 * saldo, grava o pagamento (desconta do saldo) e marca pago. O valor sempre vem do servidor (dues).
 */
/** Vale-inscrição que paga a parte desta pessoa aqui, em centavos, ou 0 (campeonato de jogador não aceita). */
/** O vale paga só a parte normal de quem usa: capitão que assume o time inteiro não transforma a parte dos outros em vale. */
function passaDaParte(me,r,t,due){
  const fee=Number(t.fee_cents)||0,n=titularCount(t),base=Math.floor(fee/n);
  return due>base+(r.captain_id===String(me)?fee-base*n:0);
}
function valeDaSala(me,t,r){
  if(store.row("SELECT 1 x FROM campeonato_jogador WHERE tournament_id=?",t.id))return 0;
  const due=Number(dues(r,t).get(String(me))||0);
  if(passaDaParte(me,r,t,due))return 0;
  const v=require("./vales").paraPagar(me,due);
  return v?Number(v.valor_cents):0;
}
function payWithWallet(me,roomId,{depositId=null,vale=false}={}){
  return store.tx(()=>{
    const r=room(roomId);
    if(!r||r.status!=="open")fail("Sala não encontrada ou já confirmada.");
    const t=store.tournament(r.tournament_id);
    if(!t||t.status!=="open")fail("As inscrições deste campeonato fecharam.");
    const m=memberOf(r.id,me);
    if(!m||m.reserve)fail("Só os titulares pagam a inscrição.");
    const why=readyToPay(r,t);
    if(why)fail(why);
    if(m.paid_at)return {status:"already"};
    const due=Number(dues(r,t).get(String(me))||0);
    if(due<=0)fail("Você não tem parte a pagar nesta inscrição.");
    const referrals=require("./referrals");
    // Vale-inscrição (dono, 2 Jan 2027): paga a parte inteira no lugar da carteira. Em campeonato criado por jogador não
    // entra: a sobra das inscrições vai para o organizador e o vale viraria dinheiro.
    let usa=null;
    if(vale){
      if(store.row("SELECT 1 x FROM campeonato_jogador WHERE tournament_id=?",t.id))fail("O vale só entra nos campeonatos da BLACK HOLE. Neste, pague com a carteira ou Pix.");
      if(passaDaParte(me,r,t,due))fail("O vale paga só a sua parte normal. Para pagar a parte de outra pessoa, use a carteira ou Pix.");
      usa=require("./vales").paraPagar(me,due);
      if(!usa)fail(`Você não tem um vale que cubra ${referrals.money(due)}.`);
    }
    const have=referrals.balance(String(me)).available;
    if(!usa&&have<due)fail(`Saldo insuficiente: sua parte é ${referrals.money(due)} e você tem ${referrals.money(Math.max(0,have))}. Pague por Pix ou deposite na carteira.`);
    const pid=Number(store.run("INSERT INTO squad_payments(room_id,tournament_id,discord_id,amount_cents,deposit_id) VALUES(?,?,?,?,?)",r.id,t.id,String(me),due,depositId).lastInsertRowid);
    if(usa)require("./vales").prender(usa,me,"campeonato",pid);
    store.run("UPDATE squad_members SET paid_at=CURRENT_TIMESTAMP,pay_cents=? WHERE room_id=? AND discord_id=?",due,r.id,String(me));
    store.audit("squad.paid_wallet",r.id,String(me),JSON.stringify({amount_cents:due,deposit:depositId,vale:usa?usa.id:undefined}));
    const confirmed=tryConfirm(r.id);
    try{store.all("SELECT discord_id d FROM squad_members WHERE room_id=? AND paid_at IS NOT NULL",r.id).forEach(x=>referrals.syncPlayer(x.d));}
    catch(error){console.error("[afiliados] inscrição",error?.message);}
    return {status:"paid",...confirmed};
  });
}
/** Pix da parte: abre o checkout do valor exato; quando o Pix cai, a carteira paga a parte sozinha. */
async function payWithPix(me,roomId){
  const r=room(roomId);
  if(!r||r.status!=="open")fail("Sala não encontrada ou já confirmada.");
  const t=store.tournament(r.tournament_id);
  if(!t||t.status!=="open")fail("As inscrições deste campeonato fecharam.");
  const m=memberOf(r.id,me);
  if(!m||m.reserve)fail("Só os titulares pagam a inscrição.");
  const why=readyToPay(r,t);
  if(why)fail(why);
  if(m.paid_at)fail("Você já pagou a sua parte.");
  const due=Number(dues(r,t).get(String(me))||0);
  if(due<100)fail("Parte abaixo de R$ 1,00: pague com o saldo da carteira.");
  return require("./wallet").startDeposit(String(me),due,{roomId:r.id,minCents:100});
}
/** Devolve para a carteira o que a sala pagou de verdade (time cancelado, recusado ou sem presença). */
function refundRoom(roomId,reason){
  const paid=store.all("SELECT * FROM squad_payments WHERE room_id=? AND status='approved'",Number(roomId));
  for(const p of paid){
    store.run("UPDATE squad_payments SET status='refunded',refunded_at=CURRENT_TIMESTAMP,refund_reason=? WHERE id=?",String(reason||"").slice(0,120),p.id);
    store.audit("squad.payment_refunded",Number(roomId),p.discord_id,JSON.stringify({amount_cents:p.amount_cents,reason}));
  }
  return paid.length;
}
/** Gratuito: o capitão confirma. Pago: confirma sozinho quando o último titular paga. */
function confirmFree(me,roomId){
  return store.tx(()=>{
    const r=room(roomId);
    if(!r||r.status!=="open")fail("Sala não encontrada ou já confirmada.");
    if(r.captain_id!==String(me))fail("Só o capitão confirma a inscrição.",403);
    const t=store.tournament(r.tournament_id);
    if(Number(t.fee_cents)>0)fail("Este campeonato é pago: a inscrição confirma quando todos pagarem.");
    const why=readyToPay(r,t);
    if(why)fail(why);
    return tryConfirm(r.id);
  });
}
/**
 * Painel do ADM (dono, 2026-12-02): confirma no campeonato o time de uma sala que ainda está montando,
 * com quem já entrou (mesmo incompleto e sem pagar). Funciona com as inscrições fechadas.
 */
function adminConfirm(roomId,actor){
  return store.tx(()=>{
    const r=room(roomId);
    if(!r||r.status!=="open")fail("Sala não encontrada ou já confirmada.");
    const t=store.tournament(r.tournament_id);
    if(!t||!["open","closed"].includes(t.status))fail("Esse campeonato não aceita mais times.");
    const was=t.status;
    if(was!=="open")store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
    try{
      const out=tryConfirm(r.id,true);
      store.audit("registration.confirmed_by_admin",out.registration_id,String(actor),"room "+r.id);
      return out;
    }finally{
      if(was!=="open")store.run("UPDATE tournaments SET status=? WHERE id=?",was,t.id);
    }
  });
}
/**
 * Nomes da escalação sempre válidos e diferentes (rodada de testes, 19 Dez 2026): dois "Gabriel" ou um nome de 1 letra
 * travavam a inscrição em "Jogadores repetidos" / "Nome deve ter entre 2 e 40", com o dinheiro de quem pagou preso.
 */
function nomesUnicos(lista){
  const usados=new Set();
  return lista.map(({id,nome})=>{
    let n=String(nome||"").normalize("NFKC").replace(/[,\r\n\u0000-\u001f\u007f]+/g," ").replace(/\s+/g," ").trim().slice(0,34);
    if(n.length<2)n=(n||"Jogador")+" #"+String(id).slice(-4);
    let final=n,i=2;
    while(usados.has(final.toLocaleLowerCase("pt-BR")))final=n.slice(0,34)+" ("+(i++)+")";
    usados.add(final.toLocaleLowerCase("pt-BR"));
    return final;
  });
}
function tryConfirm(roomId,force=false){
  const r=room(roomId);
  const t=store.tournament(r.tournament_id);
  if(!force&&readyToPay(r,t))return {confirmed:false};
  const owed=dues(r,t);
  const tits=members(r.id).filter(m=>!m.reserve);
  if(!tits.length)fail("A sala não tem jogadores.");
  if(!force&&Number(t.fee_cents)>0&&tits.some(m=>(owed.get(m.discord_id)||0)>0&&!m.paid_at))return {confirmed:false};
  // As partes somadas precisam fechar a inscrição inteira (valores livres não confirmam time com menos).
  if(!force&&Number(t.fee_cents)>0&&tits.reduce((a,m)=>a+(Number(owed.get(m.discord_id))||0),0)<Number(t.fee_cents))return {confirmed:false};
  if(!force&&Number(t.fee_cents)>0&&!config.simulatedPayments&&Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM squad_payments WHERE room_id=? AND status='approved'",r.id).v)<Number(t.fee_cents))return {confirmed:false};
  const names=nomesUnicos(tits.map(m=>({id:m.discord_id,nome:social.displayName(m.discord_id,t.game_id)})));
  const captainIndex=tits.findIndex(m=>m.discord_id===r.captain_id);
  const ordered=[tits[captainIndex],...tits.filter((_,i)=>i!==captainIndex)];
  const roster=[names[captainIndex],...names.filter((_,i)=>i!==captainIndex)];
  const result=store.register({tournamentId:t.id,discordId:r.captain_id,captain:roster[0],teamName:r.name,
    players:roster.join("\n"),esportsGuildId:null,memberIds:ordered.slice(1).map(m=>m.discord_id)});
  const reg=result.registration;
  if(reg.status==="pending"){
    // Pagamento simulado (teste local): a vaga já está paga pela sala.
    store.run("UPDATE registrations SET status='confirmed',expires_at=NULL WHERE id=?",reg.id);
    store.audit("registration.confirmed_by_squad",reg.id,r.captain_id,"simulated");
  }
  store.run("UPDATE squad_rooms SET status='confirmed',registration_id=? WHERE id=?",reg.id,r.id);
  store.run("UPDATE squad_invites SET status='cancelled' WHERE room_id=? AND (status='pending' OR (status='expired' AND in_chat=1))",r.id);
  return {confirmed:true,registration_id:reg.id};
}

// ---- líder cancela a inscrição / exclui o time (dono, 2026-12-03) ----------------------------------
// "Ele tem até 30 min para cancelar, depois disso não tem como mais." Só antes do campeonato começar.
const CANCEL_MS=30*60*1000;
/** Quanto tempo (ms) ainda resta para o líder cancelar a inscrição deste time; 0 = não dá mais. */
function cancelWindow(r,t,now=Date.now()){
  if(!r||r.status!=="confirmed"||!r.registration_id||!t||t.status!=="open")return 0;
  const reg=store.row("SELECT created_at,status FROM registrations WHERE id=?",Number(r.registration_id));
  if(!reg||reg.status!=="confirmed")return 0;
  const at=Date.parse(String(reg.created_at).replace(" ","T")+"Z");
  return Number.isFinite(at)?Math.max(0,at+CANCEL_MS-now):0;
}
/** remove=false: o time sai do campeonato e volta a montar (mesmos jogadores). remove=true: o time é excluído. */
function cancelRegistration(me,roomId,{remove=false}={},now=Date.now()){
  return store.tx(()=>{
    const r=room(roomId);
    if(!r||r.status!=="confirmed")fail("Este time não está inscrito.");
    if(r.captain_id!==String(me))fail("Só o líder do time pode cancelar a inscrição.",403);
    const t=store.tournament(r.tournament_id);
    if(!t||t.status!=="open")fail("O campeonato já começou: a inscrição não pode mais ser cancelada.");
    if(!cancelWindow(r,t,now))fail("Já passou de 30 minutos da inscrição: não dá mais para cancelar.");
    store.run("UPDATE registrations SET status='cancelled' WHERE id=? AND status IN ('pending','confirmed')",Number(r.registration_id));
    store.audit("registration.cancelled",Number(r.registration_id),String(me),remove?"Líder excluiu o time":"Líder cancelou a inscrição");
    refundRoom(r.id,"inscri\u00e7\u00e3o cancelada pelo l\u00edder"); // o que foi pago volta para a carteira de cada um
    store.run("UPDATE squad_members SET paid_at=NULL,pay_cents=0 WHERE room_id=?",r.id);
    store.run("UPDATE squad_rooms SET status=?,registration_id=NULL WHERE id=?",remove?"cancelled":"open",r.id);
    return {status:remove?"deleted":"open",game_id:t.game_id};
  });
}

// ---- confirmar presença (dono, 2026-12-10) ------------------------------------------------------------
// "Seu time precisa confirmar a inscrição antes do horário, caso contrário não poderá participar."
// A janela abre 30 min antes e fecha 5 min antes; TODOS os titulares confirmam. Quem não fechar a lista sai da
// chave e a inscrição volta (hoje o pagamento da sala é simulado: volta o "pago" de cada um, com auditoria).
// Time que entrou na chave depois que a janela fechou (ADM confirmou, inscrição tardia) já conta como presente.
const CHECKIN_OPEN_MS=30*60*1000;
const CHECKIN_CLOSE_MS=5*60*1000;
const iso=ms=>new Date(ms).toISOString().slice(0,19).replace("T"," ");
const sqlMs=v=>{const at=Date.parse(String(v||"").replace(" ","T")+(String(v||"").includes("Z")||/[+-]\d\d:?\d\d$/.test(String(v||""))?"":"Z"));return Number.isFinite(at)?at:NaN;};
// starts_at vem do painel no horário de Brasília sem fuso ("2026-12-15T17:45"); o servidor roda em UTC.
function startMs(v){
  const raw=String(v||"");
  if(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(raw))return Date.parse(raw+":00-03:00");
  if(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(raw))return Date.parse(raw+"-03:00");
  return Date.parse(raw);
}
function checkinTimes(t){
  const start=t?startMs(t.starts_at):NaN;
  if(!t||Number(t.checkin)===0||!Number.isFinite(start))return null;
  return {opens:start-CHECKIN_OPEN_MS,closes:start-CHECKIN_CLOSE_MS,start};
}
/** Registro entrou na chave depois de a janela fechar: não precisa confirmar. */
function lateEntry(r,times){
  if(!r.registration_id)return false;
  const reg=store.row("SELECT created_at FROM registrations WHERE id=?",Number(r.registration_id));
  const at=reg?sqlMs(reg.created_at):NaN;
  return Number.isFinite(at)&&at>=times.closes;
}
/** Estado da confirmação para a tela; null quando não se aplica (time não inscrito, campeonato começou etc.). */
function checkinState(r,t,now=Date.now()){
  if(!r||r.status!=="confirmed"||!t||t.status!=="open")return null;
  const times=checkinTimes(t);
  if(!times)return null;
  const tits=members(r.id).filter(m=>!m.reserve);
  const late=lateEntry(r,times);
  const phase=late?"done":now<times.opens?"soon":now<times.closes?"open":"closed";
  const players=tits.map(m=>({id:m.discord_id,name:social.displayName(m.discord_id,t.game_id),ok:late||Boolean(m.checkin_at)}));
  const all=players.length>0&&players.every(p=>p.ok);
  return {phase:all&&phase!=="soon"?"done":phase,opens_at:new Date(times.opens).toISOString(),closes_at:new Date(times.closes).toISOString(),
    open_ms:Math.max(0,times.opens-now),close_ms:Math.max(0,times.closes-now),players,all};
}
function checkIn(me,roomId,now=Date.now()){
  return store.tx(()=>{
    const r=room(roomId);
    if(!r||r.status!=="confirmed")fail("Este time não está inscrito.");
    const t=store.tournament(r.tournament_id);
    const m=memberOf(r.id,me);
    if(!m)fail("Você não faz parte deste time.",403);
    if(m.reserve)fail("Só os titulares confirmam a presença.");
    const st=checkinState(r,t,now);
    if(!st)fail("Este campeonato não pede confirmação de presença.");
    if(st.phase==="soon")fail("A confirmação abre 30 minutos antes do horário.");
    if(st.phase==="closed")fail("A confirmação fechou 5 minutos antes do horário.");
    if(!m.checkin_at){
      store.run("UPDATE squad_members SET checkin_at=? WHERE room_id=? AND discord_id=?",iso(now),r.id,String(me));
      store.audit("squad.checkin",r.id,String(me),"");
    }
    return checkinState(room(r.id),t,now);
  });
}
/**
 * Aviso de presença (rodada de testes, 19 Dez 2026): times saíam por falta de check-in sem aviso nenhum. Quando a
 * janela abre, o chat do time recebe um aviso do BLACK HOLE; 10 min antes de fechar, outro com quem ainda falta.
 * Uma vez cada (squad_avisos).
 */
let tabelaAvisos=false;
function avisoUmaVez(roomId,kind,body,now){
  if(!tabelaAvisos){store.db.exec("CREATE TABLE IF NOT EXISTS squad_avisos(room_id INTEGER NOT NULL,kind TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(room_id,kind))");tabelaAvisos=true;}
  const novo=store.run("INSERT OR IGNORE INTO squad_avisos(room_id,kind,created_at) VALUES(?,?,?)",Number(roomId),kind,now).changes;
  if(novo)store.run("INSERT INTO squad_messages(room_id,discord_id,body,created_at) VALUES(?,?,?,?)",Number(roomId),SISTEMA,body,now);
  return Boolean(novo);
}
const horaBR=ms=>new Date(ms).toLocaleTimeString("pt-BR",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit"});
function avisarPresenca(r,st,now){
  if(!st||st.all)return;
  const fecha=Date.parse(st.closes_at);
  if(st.phase==="open"){
    avisoUmaVez(r.id,"checkin-abriu","A confirmação de presença abriu. Cada titular precisa clicar em Confirmar presença aqui na sala até "+horaBR(fecha)+". Se faltar alguém, o time sai do campeonato e a inscrição volta.",now);
    const falta=st.players.filter(p=>!p.ok).map(p=>p.name);
    if(fecha-now<=10*60000&&falta.length)
      avisoUmaVez(r.id,"checkin-10min","Faltam 10 minutos para fechar a presença. Ainda falta confirmar: "+falta.join(", ")+".",now);
  }
}
/** Janela fechou e falta alguém: o time sai da chave e a inscrição volta. Roda a cada minuto e ao abrir a sala. */
function sweepNoShows(now=Date.now()){
  const out=[];
  const rows=store.all(`SELECT r.* FROM squad_rooms r JOIN tournaments t ON t.id=r.tournament_id
    WHERE r.status='confirmed' AND t.status='open' AND t.checkin=1`);
  for(const r of rows){
    const t=store.tournament(r.tournament_id);
    const st=checkinState(r,t,now);
    try{avisarPresenca(r,st,now);}catch(error){console.error("[SALA] aviso de presença:",String(error&&error.message||error).slice(0,200));}
    if(!st||st.phase!=="closed")continue;
    store.tx(()=>{
      const cur=room(r.id);
      if(!cur||cur.status!=="confirmed")return;
      const missing=st.players.filter(p=>!p.ok).map(p=>p.name).join(", ");
      if(cur.registration_id){
        store.run("UPDATE registrations SET status='cancelled' WHERE id=? AND status IN ('pending','confirmed')",Number(cur.registration_id));
        store.audit("registration.cancelled",Number(cur.registration_id),"system","Não confirmou presença a tempo: "+missing);
      }
      for(const m of members(cur.id).filter(x=>x.paid_at&&Number(x.pay_cents)>0))
        store.audit("squad.noshow_refund",cur.id,m.discord_id,String(m.pay_cents));
      refundRoom(cur.id,"n\u00e3o confirmou presen\u00e7a");
      store.run("UPDATE squad_members SET paid_at=NULL,pay_cents=0 WHERE room_id=?",cur.id);
      store.run("UPDATE squad_rooms SET status='cancelled',registration_id=NULL,no_show_at=? WHERE id=?",iso(now),cur.id);
      out.push(cur.id);
    });
  }
  return out;
}

// ---- chat do time (dono, 2026-12-10): só os jogadores da sala veem e escrevem -------------------------
const CHAT_MAX=300;
const SISTEMA="sistema"; // mensagem do site no chat do time (nunca um id do Discord: esses são só números)
function chatList(r,t,me){
  return store.all("SELECT id,discord_id,body,created_at FROM (SELECT * FROM squad_messages WHERE room_id=? ORDER BY id DESC LIMIT 60) ORDER BY id",r.id)
    .map(x=>x.discord_id===SISTEMA?{id:x.id,who:"BLACK HOLE",mine:false,system:true,text:x.body,at:x.created_at}
      :{id:x.id,who:social.displayName(x.discord_id,t.game_id),mine:x.discord_id===String(me),text:x.body,at:x.created_at});
}
function sendChat(me,roomId,text,now=Date.now()){
  const r=room(roomId);
  if(!r||r.status==="cancelled"&&!r.no_show_at)fail("Sala não encontrada.",404);
  if(!memberOf(r.id,me))fail("Só quem está no time usa o chat.",403);
  const body=String(text==null?"":text).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,"").replace(/\n{3,}/g,"\n\n").trim();
  if(!body)fail("Escreva uma mensagem.");
  if(body.length>CHAT_MAX)fail("Mensagem muito longa (máximo "+CHAT_MAX+" caracteres).");
  const last=store.row("SELECT created_at FROM squad_messages WHERE room_id=? AND discord_id=? ORDER BY id DESC LIMIT 1",r.id,String(me));
  if(last&&now-Number(last.created_at)<700)fail("Calma: espere um instante para mandar outra.",429);
  // As mesmas regras do chat geral (rodada de testes, 19 Dez 2026): silenciado não fala, link só dos sites
  // conhecidos, palavrão vira asterisco e no máximo 30 mensagens por minuto.
  if(social.mutedUntil(me,now))fail("Você está silenciado no chat pela moderação.",403);
  try{social.checkLinks(body);}catch(error){fail(String(error&&error.message||"Link não permitido."));}
  const porMinuto=store.row("SELECT COUNT(*) n FROM squad_messages WHERE discord_id=? AND created_at>?",String(me),now-60000).n;
  if(porMinuto>=30)fail("Muitas mensagens seguidas. Espere um minuto.",429);
  store.run("INSERT INTO squad_messages(room_id,discord_id,body,created_at) VALUES(?,?,?,?)",r.id,String(me),social.maskWords(body),now);
  return {ok:true};
}

/**
 * Conferência antes de iniciar (dono, 2026-12-03: "confirmamos os times e suas inscrições ou recusamos").
 * A organização recusa um time inscrito (registrationId) ou uma sala ainda montando (roomId).
 * Só com o campeonato em inscrições; inscrição paga de verdade precisa do reembolso antes.
 */
function adminRefuse({roomId,registrationId},actor){
  return store.tx(()=>{
    let r=roomId?room(roomId):null;
    let reg=registrationId?store.row("SELECT * FROM registrations WHERE id=?",Number(registrationId)):null;
    if(!r&&reg)r=store.row("SELECT * FROM squad_rooms WHERE registration_id=?",reg.id)||null;
    if(!reg&&r&&r.registration_id)reg=store.row("SELECT * FROM registrations WHERE id=?",Number(r.registration_id));
    if(!r&&!reg)fail("Time não encontrado.");
    const t=store.tournament(reg?reg.tournament_id:r.tournament_id);
    if(!t||t.status!=="open")fail("O campeonato já começou: dá para recusar times só antes de iniciar.");
    if(reg&&!["pending","confirmed","review"].includes(reg.status))fail("Esse time já está fora do campeonato.");
    if(!reg&&r.status!=="open")fail("Essa sala já não está montando.");
    // Pago pela sala (carteira/Pix): volta para a carteira abaixo. Pago pelo checkout antigo: precisa de reembolso no MP.
    const paid=Number(t.fee_cents)>0&&!config.simulatedPayments&&reg&&reg.payment_id;
    if(paid)fail("Inscrição paga: devolva o pagamento no Mercado Pago antes de recusar o time.");
    if(reg){
      store.run("UPDATE registrations SET status='cancelled' WHERE id=?",reg.id);
      store.audit("registration.refused_by_admin",reg.id,String(actor),"Recusado na conferência"+(r?" (sala "+r.id+")":""));
    }
    if(r){
      refundRoom(r.id,"recusado pela organiza\u00e7\u00e3o");
      store.run("UPDATE squad_members SET paid_at=NULL,pay_cents=0 WHERE room_id=?",r.id);
      store.run("UPDATE squad_invites SET status='cancelled' WHERE room_id=? AND (status='pending' OR (status='expired' AND in_chat=1))",r.id);
      store.run("UPDATE squad_rooms SET status='cancelled',registration_id=NULL WHERE id=?",r.id);
      if(!reg)store.audit("squad.refused_by_admin",r.id,String(actor),"Sala recusada na conferência");
    }
    return {tournament_id:t.id};
  });
}

// ---- leitura para a tela --------------------------------------------------------
function canView(me,r,session){
  if(!r)return false;
  if(session&&session.isAdmin)return true;
  if(memberOf(r.id,me))return true;
  return Boolean(store.row("SELECT 1 FROM squad_invites WHERE room_id=? AND to_id=? AND (status='pending' OR (status='expired' AND in_chat=1))",r.id,String(me)));
}
function feed(r,t){
  const ev=[];
  for(const m of members(r.id)){
    ev.push({at:sqlTime(m.joined_at),who:m.discord_id,text:m.discord_id===r.captain_id?"abriu a sala":(m.reserve?"entrou como reserva":"entrou como titular "+m.slot),kind:"join"});
    if(m.paid_at)ev.push({at:sqlTime(m.paid_at),who:m.discord_id,text:"pagou a parte dele",kind:"paid"});
  }
  for(const i of store.all("SELECT to_id,CASE WHEN status='expired' AND in_chat=1 THEN 'chat' ELSE status END status,created_at FROM squad_invites WHERE room_id=? ORDER BY id DESC LIMIT 30",r.id)){
    const text={pending:"recebeu o convite",chat:"não respondeu a tempo · convite foi para o chat",declined:"recusou",expired:"não respondeu a tempo",cancelled:"convite cancelado (sala cheia)",blocked:"recusou"}[i.status];
    if(text)ev.push({at:i.created_at+(i.status==="pending"?0:1),who:i.to_id,text,kind:i.status});
  }
  if(r.status==="confirmed")ev.push({at:Date.now(),who:null,text:"Time confirmado no campeonato",kind:"confirmed"});
  return ev.sort((a,b)=>b.at-a.at).slice(0,8).map(e=>({...e,name:e.who?social.displayName(e.who,t.game_id):"Sistema"}));
}
function view(me,roomId,session=null,now=Date.now()){
  expireInvites(now);
  try{sweepNoShows(now);}catch(error){console.error("[SALA] presença:",error.message);}
  const r=healRoom(room(roomId));
  if(!r||!canView(me,r,session))fail("Sala não encontrada.",404);
  const t=store.tournament(r.tournament_id);
  const n=titularCount(t);
  const all=members(r.id);
  const owed=dues(r,t);
  const split=shares(r,t);
  const slots=[];
  // Selo "Hidra conectado" (dono, 2026-12-02): com o campeonato começado, o time vê quem está com o app ligado.
  // Só ligado/desligado: nada de alertas nem detalhes do PC.
  const started=Boolean(t&&t.status!=="open");
  const hidraOn=id=>{try{return require("./hidra-ac").devicesFor(id).some(d=>d.online&&!d.revoked_at);}catch{return false;}};
  for(let s=1;s<=n+(hasReserve(t)?1:0);s++){
    const m=all.find(x=>x.slot===s);
    const reserve=s>n;
    slots.push({slot:s,reserve,label:reserve?"Reserva":(s===1?"Capitão":"Titular "+s),
      member:m?{...social.person(m.discord_id,t.game_id),captain:m.discord_id===r.captain_id,paid:Boolean(m.paid_at),
        owes:reserve?0:(owed.get(m.discord_id)||0),prize:reserve?null:split.perPlayer(m.discord_id),prize_pct:reserve?0:split.pct(m.discord_id),
        checkin:Boolean(m.checkin_at),
        photo:fotoDe(m.discord_id,t.game_id),nivel:nivelDe(String(m.discord_id)),
        ...(started?{hidra_on:hidraOn(m.discord_id)}:{})}:null});
  }
  const pending=store.all("SELECT id,to_id,expires_at FROM squad_invites WHERE room_id=? AND status='pending' ORDER BY id",r.id)
    .map(i=>({id:i.id,to:social.person(i.to_id,t.game_id),expires_in:Math.max(0,i.expires_at-now)}));
  const mine=memberOf(r.id,me);
  const tits=all.filter(m=>!m.reserve);
  // Sala do jogo (Frente 4 do Hidra, dono, 2026-12-02): só para quem está no time inscrito. A senha sai do servidor
  // apenas depois do início e, com "Exigir Hidra AC", só se o Hidra desta conta estiver pronto agora.
  let lobby=null;
  if(mine&&r.status==="confirmed"&&t.status!=="cancelled"){
    const required=Number(t.require_hidra)===1;
    lobby={started:cupStarted(t,now),required,has_password:Boolean(t.room_password)};
    if(lobby.started){
      const gate=required?require("./hidra-portao").gate(String(me),{now}):null;
      if(gate)lobby.gate={ok:gate.ok,reason:gate.reason,text:gate.text};
      if(lobby.has_password&&(!gate||gate.ok))lobby.password=String(t.room_password);
      // Fase 1 do Hidra: a senha saiu → vigia da partida confere se o jogo abre neste PC.
      if(lobby.password&&gate?.ok)try{require("./hidra-portao").recordDelivery(t,String(me),gate.device,{now});}catch(error){console.error("[HIDRA] vigia da partida:",error.message);}
    }
  }
  const paidCents=tits.reduce((s,m)=>s+(m.paid_at?(owed.get(m.discord_id)||0):0),0);
  // Código do anti-cheat do time (dono, 19 Dez 2026): só para quem está no time inscrito, num campeonato do CRIAR
  // com o anti-cheat ligado. Todos do time veem o mesmo; a tela mostra borrado, só com o botão de copiar.
  let anticheat=null;
  if(mine&&r.status==="confirmed"&&t.status!=="cancelled")try{
    const cj=store.row("SELECT owner_id,anticheat,sala_id FROM campeonato_jogador WHERE tournament_id=?",t.id);
    const sala=cj&&require("./painel-campeonato").salaDe(cj.owner_id,cj);
    const code=sala?require("./hidra-painel").codigoDoTime(sala,r.id,now):null;
    if(code)anticheat={code};
  }catch(error){console.error("[SALA] código do anti-cheat:",String(error&&error.message||error).slice(0,160));}
  return {anticheat,
    room:{id:r.id,name:r.name,code:r.code,status:r.status==="open"&&t&&t.status!=="open"?"locked":r.status,captain_id:r.captain_id,prize_mode:r.prize_mode,owner_pct:r.owner_pct,pay_mode:r.pay_mode,registration_id:r.registration_id},
    tournament:{id:t.id,title:t.title,starts_at:t.starts_at,game_id:t.game_id,fee_cents:Number(t.fee_cents)||0,format:t.format||"quedas",
      titulares:n,reserve:hasReserve(t),prize_first:t.prize_first,prize_cents:prizeCents(t),status:t.status},
    slots,pending,
    filled:tits.length,paid_cents:paidCents,
    ready:readyToPay(r,t),
    simulated:Boolean(config.simulatedPayments),
    // Saldo da carteira de quem est\u00e1 vendo, para escolher entre carteira e Pix.
    wallet:mine&&!mine.reserve&&Number(t.fee_cents)>0?{available:Math.max(0,require("./referrals").balance(String(me)).available),vale:valeDaSala(me,t,r)}:null,
    cancel_ms:r.captain_id===String(me)?cancelWindow(r,t,now):0,
    me:{id:String(me),captain:r.captain_id===String(me),member:Boolean(mine),reserve:Boolean(mine&&mine.reserve),
      paid:Boolean(mine&&mine.paid_at),owes:mine&&!mine.reserve?(owed.get(String(me))||0):0,
      // Botão do Hidra aparece para o time desde já, travado até o campeonato começar.
      hidra:Boolean(mine)&&t.status!=="cancelled",hidra_ready:Boolean(mine)&&cupStarted(t)},
    lobby,
    checkin:mine?checkinState(r,t,now):null,
    no_show:Boolean(r.no_show_at),
    chat:mine?chatList(r,t,me):null,
    feed:feed(r,t)
  };
}
/*
 * Código do Hidra AC pela sala (dono, 2026-12-02): campeonato começou e o time travou → cada jogador
 * copia o PRÓPRIO código (ligado à conta Discord dele) e cola no app. Só membro do time; o código
 * nunca aparece na tela (streamer em live) e segue as regras do /hidra (10 min, uso único, banido não gera).
 */
/** Campeonato começou: o painel fechou as inscrições ou chegou a hora marcada (dono, 2026-12-02). */
function cupStarted(t,now=Date.now()){
  if(!t||t.status==="cancelled")return false;
  if(t.status!=="open")return true;
  const ms=Date.parse(t.starts_at);
  if(!Number.isFinite(ms)||ms>now)return false;
  // Inscrições reabertas DEPOIS do horário marcado (Reabrir inscrições / Reiniciar do zero, dono, 2026-12-03):
  // o horário antigo não vale mais; o campeonato só começa quando o painel iniciar de novo.
  const since=new Date(ms).toISOString().slice(0,19).replace("T"," ");
  const reopened=store.row(`SELECT 1 x FROM audit_logs WHERE entity_id=? AND created_at>=? AND
      ((event='tournament.status' AND metadata LIKE '%=> open') OR (event='tournament.reopened' AND metadata LIKE '%inscricoes%')) LIMIT 1`,Number(t.id),since);
  return !reopened;
}
function hidraCode(me,roomId,now=Date.now()){
  const r=room(roomId);
  if(!r)fail("Sala não encontrada.",404);
  if(!memberOf(r.id,me))fail("Só quem está neste time pode pegar o código.",403);
  const t=store.tournament(r.tournament_id);
  if(!cupStarted(t,now))fail("O código do anti-cheat libera quando o campeonato começar.");
  const {code,expiresAt}=require("./hidra-ac").createPairCode(String(me),now);
  return {code,expires_in:Math.max(0,expiresAt-now)};
}
/** Lista para o painel lateral: amigos + guilda do jogo, com o estado de cada um nesta sala. */
function invitables(me,roomId,tab){
  const r=room(roomId);
  if(!r)fail("Sala não encontrada.",404);
  const t=store.tournament(r.tournament_id);
  const inRoom=new Set(members(r.id).map(m=>m.discord_id));
  const waiting=new Set(store.all("SELECT to_id FROM squad_invites WHERE room_id=? AND status='pending'",r.id).map(x=>x.to_id));
  const recent=new Map(store.all("SELECT to_id,CASE WHEN status='expired' AND in_chat=1 THEN 'chat' ELSE status END status FROM squad_invites WHERE room_id=? AND status IN ('declined','expired','blocked','cancelled') ORDER BY id",r.id).map(x=>[x.to_id,x.status]));
  const state=id=>inRoom.has(id)?"in":waiting.has(id)?"sent":recent.has(id)?(recent.get(id)==="chat"?"chat":recent.get(id)==="expired"?"expired":recent.get(id)==="cancelled"?"cancelled":"no"):(busyElsewhere(id,t.id)?"busy":"free");
  if(tab==="guild"){
    const g=social.guildRoster(me,t.game_id);
    return {guild:g.guild,people:g.members.map(p=>({...p,state:state(p.id)}))};
  }
  const f=social.friends(me,t.game_id);
  return {people:f.friends.map(p=>({...p,state:state(p.id)})),received:f.received.length};
}
function roomsForTournament(tournamentId){
  return store.all("SELECT * FROM squad_rooms WHERE tournament_id=? AND status='open' ORDER BY id",Number(tournamentId));
}

module.exports={tryConfirm,nomesUnicos,guildTeamsFor,createFromGuildTeam,payWithWallet,payWithPix,refundRoom,checkIn,checkinState,sweepNoShows,sendChat,CHECKIN_OPEN_MS,CHECKIN_CLOSE_MS,adminRefuse,cancelRegistration,cancelWindow,CANCEL_MS,chatInviteView,expireInvites,INVITE_MS,COOLDOWN_MS,adminConfirm,createRoom,createFromSaved,savedTeam,joinByCode,invite,pendingInvites,respond,leave,kick,rename,
  setPrize,setPayMode,pay,confirmFree,view,hidraCode,cupStarted,invitables,activeRoomFor,room,roomsForTournament,expireInvites,prizeCents};

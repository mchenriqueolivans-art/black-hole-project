"use strict";
// Inscrições pelo site.
// - Campeonato GRATUITO: confirma na hora, nunca cria cobrança.
// - Campeonato PAGO: só quando o Mercado Pago está ligado e homologado
//   (store.requirePaidTournamentOpen). Com pagamentos DESLIGADOS a inscrição
//   paga é recusada aqui com a mesma mensagem de sempre e NENHUMA chamada sai
//   para o Mercado Pago. A confirmação nunca vem do navegador: continua só pelo
//   webhook verificado (routes/webhook.js + webhook-processor.js).
const store=require("./store");
const {config}=require("./config");
const community=require("./community");
const {cleanName,parseRoster,fmtDayTime}=require("./security");
function findEvent(tournamentId) {
  const id=Number(tournamentId);
  if(!Number.isSafeInteger(id)||id<1) throw new Error("Campeonato inválido.");
  const event=store.tournament(id);
  if(!event||event.guild_id!==config.guildId||event.status==="draft"||event.status==="cancelled") throw new Error("Campeonato não disponível.");
  return event;
}
// Checagens de vaga comuns a gratuito e pago (status aberto e há vaga).
function openForEntry(event) {
  if(event.status!=="open") return {allowed:false,reason:"As inscrições para este campeonato não estão abertas."};
  // Decisão do dono (2026-11-20): a inscrição fica aberta até a organização fechar no painel,
  // mesmo depois do horário de início. Não há fechamento automático pela data.
  const count=store.counts(event.id);
  if(count.confirmed+count.pending>=event.capacity) return {allowed:false,reason:"Todas as vagas estão ocupadas."};
  return {allowed:true,reason:""};
}
function availableForFreeRegistration(event) {
  if(event.fee_cents!==0) return {allowed:false,reason:"As inscrições pagas pelo site ainda não foram liberadas."};
  return openForEntry(event);
}
function captainName(user) {
  if(!user) throw new Error("Entre pelo Discord para se inscrever.");
  const raw=String(user.game_name||user.display_name||user.username||"").trim().replace(/,/g," ");
  return cleanName(raw.slice(0,40),40);
}
/**
 * Papel de quem está vendo em relação à inscrição: a guilda que ele LIDERA neste
 * jogo (pode inscrever) e a guilda deste jogo em que é só membro (não pode).
 */
function entryRole(userId,event) {
  const mine=community.guildsForGame(userId,event.game_id);
  return {owned:mine.find(g=>g.owner_discord_id===userId)||null,memberOf:mine.find(g=>g.owner_discord_id!==userId)||null};
}
const LEADER_ONLY="Só o líder da guilda pode inscrever a equipe no campeonato.";
/** Nome de um membro na escalação: apelido no jogo do campeonato; sem ele, o nome da conta. */
function memberName(discordId,gameId) {
  const profile=require("./profiles").profilesFor(discordId).find(p=>p.game_id===gameId);
  const account=community.account(discordId);
  const raw=String((profile&&profile.nickname)||(account&&(account.display_name||account.username))||"").replace(/[,\r\n]+/g," ").replace(/\s+/g," ").trim();
  return raw.length>=2?raw.slice(0,40):"Jogador "+String(discordId).slice(-4);
}
/**
 * Membros que o LÍDER marcou na lista da guilda. Só o líder escolhe, só membros
 * da própria guilda e nunca ele mesmo (já entra como capitão). Devolve [{id,name}].
 */
function pickedMembers(session,form,event,esportsGuildId) {
  const ids=[...new Set((typeof form.getAll==="function"?form.getAll("members"):[]).map(value=>String(value).trim()).filter(Boolean))];
  if(!ids.length) return [];
  if(ids.length>10||ids.some(id=>!/^\d{16,22}$/.test(id))) throw new Error("Seleção de jogadores inválida.");
  const guild=esportsGuildId?community.guild(esportsGuildId):null;
  if(!guild||guild.owner_discord_id!==session.userId) throw new Error("Só o líder da guilda escolhe os membros da equipe.");
  return ids.map(id=>{
    if(id===session.userId) throw new Error("Você já entra como capitão.");
    if(!community.member(guild.id,id)||!community.memberGames(guild.id,id).includes(event.game_id)) throw new Error("Um dos jogadores escolhidos não faz parte da sua guilda ou do elenco deste jogo.");
    return {id,name:memberName(id,event.game_id)};
  });
}
async function enroll(session,form) {
  const event=findEvent(form.get("tournament_id"));
  const paid=Number(event.fee_cents)>0;
  const existing=store.activeRegistration(event.id,session.userId);
  if(existing) {
    // Já inscrito: uma reserva paga pendente REABRE o mesmo link de checkout
    // (idempotência wc-pref-v1-<id>), nunca gera outra cobrança.
    const checkoutUrl=paid&&existing.status==="pending"?(existing.checkout_url||null):null;
    return {event,registration:existing,already:true,checkoutUrl};
  }
  if(paid) {
    // Trava principal: pagamentos desligados => recusa aqui, nada vai para o MP.
    if(!config.paymentsEnabled) throw new Error("As inscrições pagas pelo site ainda não foram liberadas.");
    // Mesma porta do bot: exige Mercado Pago pronto (token, segredo, collector, HTTPS).
    store.requirePaidTournamentOpen(event);
    const readiness=openForEntry(event);
    if(!readiness.allowed) throw new Error(readiness.reason);
  } else {
    const readiness=availableForFreeRegistration(event);
    if(!readiness.allowed) throw new Error(readiness.reason);
  }
  // Quem criou o campeonato no CRIAR não joga nele (rodada de testes, 19 Dez 2026).
  let organiza=false;
  try{organiza=Boolean(store.row("SELECT 1 x FROM campeonato_jogador WHERE tournament_id=? AND owner_id=?",Number(event.id),String(session.userId)));}catch{organiza=false;}
  if(organiza)throw new Error("Você organiza este campeonato e não pode jogar nele.");
  require("./situacoes").exigePodeJogar(session.userId);
  const user=community.account(session.userId);
  const captain=captainName(user);
  // Só o líder inscreve, e sempre a guilda que ele lidera neste jogo.
  const role=entryRole(session.userId,event);
  if(!role.owned) throw new Error(role.memberOf?LEADER_ONLY:"Para inscrever uma equipe você precisa liderar uma guilda deste jogo.");
  const guildRaw=String(form.get("guild_id")||"").trim();
  if(guildRaw&&guildRaw!==String(role.owned.id)) throw new Error("Você só pode inscrever a guilda que lidera.");
  const esportsGuildId=Number(role.owned.id);
  // Regra do dono (2026-11-20): só membros da guilda são escalados; nome digitado (jogador de fora) não entra mais.
  const picked=pickedMembers(session,form,event,esportsGuildId);
  const roster=[captain,...picked.map(member=>member.name)].join("\n");
  parseRoster(roster,event.players_per_team,captain);
  const team=cleanName(form.get("team_name"),48);
  const result=store.register({
    tournamentId:event.id,discordId:session.userId,
    captain,teamName:team,players:roster,esportsGuildId,memberIds:picked.map(m=>m.id)
  });
  const registration=result.registration;
  // Membros escolhidos na lista já ficam ligados às suas contas (histórico do jogador).
  if(!result.already) for(const member of picked) {
    try {store.run("UPDATE players SET discord_id=? WHERE registration_id=? AND game_name=? AND discord_id IS NULL",member.id,registration.id,member.name);}
    catch(_) {/* a ligação é um extra: a inscrição vale mesmo sem ela */}
  }
  // Caminho pago: cria (ou reaproveita) o checkout. O mesmo fluxo do bot
  // (mp.checkout -> store.checkoutSaved; falha -> store.cancelUnpaid).
  if(paid&&registration.status==="pending") {
    let url=registration.checkout_url;
    if(!url) {
      const mp=require("./mercadopago");
      try {
        const checkout=await mp.checkout(event,registration);
        store.checkoutSaved(registration.id,checkout.preferenceId,checkout.url);
        url=checkout.url;
      } catch(error) {
        // Checkout não pôde ser criado: libera a vaga para não ficar presa.
        if(!result.already) store.cancelUnpaid(registration.id,"system.checkout_failed");
        throw error;
      }
    }
    return {event,registration,already:result.already,checkoutUrl:url};
  }
  return {event,registration,already:result.already,checkoutUrl:null};
}
function cancel(session,form) {
  const reg=store.cancelFreeRegistration(form.get("registration_id"),session.userId);
  return reg;
}
module.exports={findEvent,availableForFreeRegistration,openForEntry,captainName,memberName,entryRole,enroll,cancel};

"use strict";
// Inscrições pelo site. (Portado da fonte canônica WinnersCup-Avancado em 2026-11-13.)
// - Campeonato GRATUITO: confirma na hora, nunca cria cobrança.
// - Campeonato PAGO: só quando o Mercado Pago está ligado e homologado
//   (store.requirePaidTournamentOpen). Com pagamentos DESLIGADOS a inscrição
//   paga é recusada aqui com a mesma mensagem de sempre e NENHUMA chamada sai
//   para o Mercado Pago. A confirmação nunca vem do navegador: continua só pelo
//   webhook verificado (routes/webhook.js + webhook-processor.js).
const store=require("./store");
const {config}=require("./config");
const community=require("./community");
const {cleanName,parseRoster}=require("./security");
function findEvent(tournamentId) {
  const id=Number(tournamentId);
  if(!Number.isSafeInteger(id)||id<1) throw new Error("Campeonato inválido.");
  const event=store.tournament(id);
  if(!event||event.guild_id!==config.guildId||event.status==="draft"||event.status==="cancelled") throw new Error("Campeonato não disponível.");
  return event;
}
// Checagens de vaga comuns a gratuito e pago (status aberto, ainda não começou, há vaga).
function openForEntry(event) {
  if(event.status!=="open") return {allowed:false,reason:"As inscrições para este campeonato não estão abertas."};
  if(Date.parse(event.starts_at)<=Date.now()) return {allowed:false,reason:"Este campeonato já começou."};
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
  const user=community.account(session.userId);
  const captain=captainName(user);
  const teammates=String(form.get("teammates")||"").trim();
  if(teammates.length>1500) throw new Error("Escalação muito longa.");
  const roster=teammates?captain+"\n"+teammates:captain;
  parseRoster(roster,event.players_per_team,captain);
  const team=cleanName(form.get("team_name"),48);
  const guildRaw=String(form.get("guild_id")||"").trim();
  let esportsGuildId=null;
  if(guildRaw) {
    if(!/^\d+$/.test(guildRaw)) throw new Error("Guilda inválida.");
    esportsGuildId=Number(guildRaw);
    if(!Number.isSafeInteger(esportsGuildId)||!community.member(esportsGuildId,session.userId))
      throw new Error("Você não faz parte da guilda escolhida.");
  }
  const result=store.register({
    tournamentId:event.id,discordId:session.userId,
    captain,teamName:team,players:roster,esportsGuildId
  });
  const registration=result.registration;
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
module.exports={findEvent,availableForFreeRegistration,openForEntry,captainName,enroll,cancel};

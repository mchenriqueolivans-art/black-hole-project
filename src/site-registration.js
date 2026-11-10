"use strict";
// Inscrições pelo site: versão inicial apenas para campeonatos GRATUITOS.
// Nunca cria cobrança ou reserva vaga paga.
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
function availableForFreeRegistration(event) {
  if(event.fee_cents!==0) return {allowed:false,reason:"As inscrições pagas pelo site ainda não foram liberadas."};
  if(event.status!=="open") return {allowed:false,reason:"As inscrições para este campeonato não estão abertas."};
  if(Date.parse(event.starts_at)<=Date.now()) return {allowed:false,reason:"Este campeonato já começou."};
  const count=store.counts(event.id);
  if(count.confirmed+count.pending>=event.capacity) return {allowed:false,reason:"Todas as vagas estão ocupadas."};
  return {allowed:true,reason:""};
}
function captainName(user) {
  if(!user) throw new Error("Entre pelo Discord para se inscrever.");
  const raw=String(user.game_name||user.display_name||user.username||"").trim().replace(/,/g," ");
  return cleanName(raw.slice(0,40),40);
}
function enroll(session,form) {
  const event=findEvent(form.get("tournament_id"));
  const existing=store.activeRegistration(event.id,session.userId);
  if(existing) return {event,registration:existing,already:true};
  const readiness=availableForFreeRegistration(event);
  if(!readiness.allowed) throw new Error(readiness.reason);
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
  return {event,registration:result.registration,already:result.already};
}
function cancel(session,form) {
  const reg=store.cancelFreeRegistration(form.get("registration_id"),session.userId);
  return reg;
}
module.exports={findEvent,availableForFreeRegistration,captainName,enroll,cancel};

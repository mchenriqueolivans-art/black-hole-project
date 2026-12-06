"use strict";
/*
 * BLACK HOLE — textos/estrutura das mensagens do bot (Plano Mestre, Fase 9).
 *
 * Funções PURAS: recebem dados e devolvem {title, lines, url, color} — SEM
 * depender de discord.js. Assim:
 *  - dá para testar (sem conectar no Discord);
 *  - o dono reestiliza os embeds depois mexendo SÓ aqui, sem tocar na lógica.
 *
 * A camada do bot (src/discord.js) chama estas funções e embrulha o resultado
 * num EmbedBuilder. Toda regra de negócio continua em store/community/profiles.
 */
const store=require("../store");
const community=require("../community");
const profiles=require("../profiles");
const games=require("../games");
const {money,fmtDate,discordText}=require("../security");

const COLOR={void:0x000000,gold:0xd6b26a,ok:0x6fd6a0,purple:0x8b5cf6};
// Texto vindo de usuários: tira o @ (sem menções), corta e só então escapa a marcação
// do Discord (sem negrito falso nem link mascarado do tipo [texto](url)).
const safe=s=>discordText(String(s==null?"":s).replace(/@/g,"").slice(0,200));
const url=(base,path)=>base?base.replace(/\/+$/,"")+path:null;

/** Boas-vindas / link do site. */
function voidWelcome(publicBaseUrl){
  return {color:COLOR.gold,title:"Boas-Vindas ao VOID",
    lines:["A BLACK HOLE ESPORTS reúne jogadores, guildas e campeonatos em uma só plataforma.",
      "Crie seu perfil, encontre sua guilda e compita nos nossos campeonatos."],
    url:url(publicBaseUrl,"/")};
}

/** Perfil de um jogador (por conta Discord), opcionalmente focado num jogo. */
function playerCard(discordId,{gameId=null,publicBaseUrl=""}={}){
  const account=community.account(discordId);
  if(!account) return {found:false,color:COLOR.void,title:"Jogador sem perfil",
    lines:["Esta pessoa ainda não entrou no site da BLACK HOLE.",`Crie o seu em ${url(publicBaseUrl,"/minha-conta")||"nosso site"}.`]};
  const all=profiles.profilesFor(discordId);
  const list=gameId?all.filter(p=>p.game_id===gameId):all;
  const history=community.history(discordId,{publicOnly:true});
  let kills=0,wins=0;const tournaments=new Set();
  for(const r of history){kills+=Number(r.player_kills||0);if(Number(r.placement)===1)wins++;tournaments.add(r.tournament_id);}
  const lines=[];
  if(list.length){
    for(const p of list){
      const g=games.findGame(p.game_id,{includeLegacy:true});
      lines.push(`**${safe(g?.name||p.game_id)}** — ${safe(p.nickname)}${p.region?" · "+safe(p.region):""}`);
    }
  }else{
    lines.push(gameId?"Sem perfil neste jogo ainda.":"Nenhum perfil de jogo criado ainda.");
  }
  lines.push("");
  lines.push(`🏆 ${tournaments.size} campeonatos · 🥇 ${wins} quedas em 1º · 🔫 ${kills} abates (oficiais)`);
  // Roxo do site + foto: o cartão também aparece no privado (/perfil instalado na conta, dono 2026-12-06).
  return {found:true,color:COLOR.purple,title:safe(account.display_name),lines,url:url(publicBaseUrl,"/perfil/"+account.discord_id),
    thumb:community.avatarUrl(account)};
}

/** Informações de uma guilda. */
function guildInfo(id,{publicBaseUrl=""}={}){
  const g=community.guild(id);
  if(!g) return {found:false,color:COLOR.void,title:"Guilda não encontrada",lines:["Confira o número da guilda."]};
  const members=community.guildMembers(g.id);
  const game=games.findGame(g.game_id,{includeLegacy:true});
  const lines=[`**[${safe(g.tag)}] ${safe(g.name)}**`,`${safe(game?.name||"Jogo não definido")} · Líder: ${safe(g.owner_name)} · ${members.length} membro(s)`];
  if(g.description) lines.push("",safe(g.description));
  return {found:true,color:COLOR.gold,title:`Guilda ${safe(g.name)}`,lines,url:url(publicBaseUrl,"/guilda/"+g.id)};
}

/** Lista de guildas de um jogo (ou do jogo informado). */
function guildList(gameId,{publicBaseUrl=""}={}){
  const game=games.findGame(gameId);
  if(!game) return {found:false,color:COLOR.void,title:"Jogo inválido",lines:["Escolha Fate Trigger, Valorant ou SuperHero."]};
  const guilds=community.guildsByGame(game.id).slice(0,15);
  const lines=guilds.length?guilds.map(g=>`**[${safe(g.tag)}] ${safe(g.name)}** — ${g.member_count} membro(s)`)
    :["Nenhuma guilda neste jogo ainda. Seja a primeira!"];
  return {found:true,color:COLOR.gold,title:`Guildas · ${safe(game.name)}`,lines,url:url(publicBaseUrl,"/guildas?game="+game.id)};
}

/** Resumo de um campeonato (reaproveitado por /campeonato info, se desejado). */
function tournamentSummary(t,{publicBaseUrl=""}={}){
  const c=store.counts(t.id);
  const official=store.officialState(t.id).published;
  return {color:t.status==="open"?COLOR.ok:COLOR.gold,title:safe(t.title),
    lines:[`${official?"🏆 Concluído (oficial)":t.status==="open"?"Inscrições abertas":"Inscrições encerradas"}`,
      `${String(t.mode).toUpperCase()} · ${t.players_per_team} por time · ${t.rounds} quedas`,
      `${fmtDate(t.starts_at)} · ${money(t.fee_cents)}`,
      `Vagas: ${c.confirmed} confirmadas + ${c.pending} reservadas / ${t.capacity}`],
    url:url(publicBaseUrl,"/torneio/"+t.id)};
}

module.exports={COLOR,safe,voidWelcome,playerCard,guildInfo,guildList,tournamentSummary};

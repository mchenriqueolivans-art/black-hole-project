"use strict";
/*
 * Rank do jogador, o mesmo no site inteiro (dono, 30 Dez 2026). Conta partida, não dinheiro.
 *
 *  Até o Prata só sobe, ganhando ou perdendo: 1 partida = Ferro, 2 = Bronze, 4 = Prata.
 *  Do Prata em diante cada vitória vale +30 e cada derrota -30: Esmeralda com 3 vitórias, Diamante com mais 5,
 *  Vazio com mais 5 e Antimatéria com mais 10. Quem perde pontos pode cair de rank, mas nunca abaixo do Prata.
 *  No Diário, 2º e 3º lugar não ganham nem perdem pontos (até o Prata contam como partida jogada).
 *
 * O rank não é gravado (só o último comemorado, em elo_visto): ele sai das partidas encerradas do Diário, da Partida Valendo e dos campeonatos.
 * O bônus de convite usa este rank desde 2 Jan 2027, com trava de lucro: subir jogando de graça não paga nada (src/convite.js).
 */
const store=require("./store");
const PONTOS=30;
const RANKS=Object.freeze([
  {key:"sem",name:"Sem classificação",partidas:0},
  {key:"ferro",name:"Ferro",partidas:1},
  {key:"bronze",name:"Bronze",partidas:2},
  {key:"prata",name:"Prata",partidas:4,pontos:0},
  {key:"esmeralda",name:"Esmeralda",pontos:3*PONTOS},
  {key:"diamante",name:"Diamante",pontos:8*PONTOS},
  {key:"imortal",name:"Vazio",pontos:13*PONTOS},      // chamava Imortal até 31 Dez 2026; a chave fica (imagens, som e filme)
  {key:"radiante",name:"Antimatéria",pontos:23*PONTOS},
]);
const PRATA=3,ATE_PRATA=RANKS[PRATA].partidas;

/** Partidas encerradas da conta, da mais antiga para a mais nova: {venceu, falta, top3}. */
function partidas(discordId){
  const id=String(discordId),l=[];
  const poe=(em,venceu,falta=false,top3=false)=>l.push({em:String(em||"").replace("T"," ").slice(0,19),venceu:Boolean(venceu),falta,top3});
  for(const p of store.all(`SELECT p.finalizada_em em,p.vencedor_id=i.id v,i.id IN (p.segundo_id,p.terceiro_id) top3,i.na_sala_em sala FROM di_jogadores j
      JOIN di_inscricoes i ON i.id=j.inscricao_id JOIN di_partidas p ON p.id=i.partida_id
      WHERE j.discord_id=? AND i.saiu_em IS NULL AND p.status='finalizada' ORDER BY p.finalizada_em,p.id`,id))poe(p.em,p.v,!p.v&&!p.top3&&!p.sala,Boolean(p.top3));
  for(const p of store.all(`SELECT p.finalizada_em em,p.vencedor=j.lado v FROM pv_jogadores j JOIN pv_partidas p ON p.id=j.partida_id
      WHERE j.discord_id=? AND j.saiu_em IS NULL AND p.status='finalizada' ORDER BY p.finalizada_em,p.id`,id))poe(p.em,p.v);
  // Quedas do campeonato homologado: o arquivo guarda só os totais do time, então as vitórias entram por último.
  for(const a of store.all(`SELECT DISTINCT a.id,a.finished_at em,t.rounds_played n,t.wins v FROM tournament_archive_players p
      JOIN tournament_archive a ON a.id=p.archive_id JOIN tournament_archive_teams t ON t.archive_id=a.id AND t.position=p.team_position
      WHERE p.discord_id=? ORDER BY a.finished_at,a.id`,id))for(let i=0;i<Number(a.n);i++)poe(a.em,i>=a.n-a.v);
  for(const m of store.all(`SELECT DISTINCT m.tournament_id,m.round,m.slot,m.decided_at em,m.winner_reg=p.registration_id v FROM players p
      JOIN registrations r ON r.id=p.registration_id JOIN bracket_matches m ON m.tournament_id=r.tournament_id AND p.registration_id IN (m.a_reg,m.b_reg)
      WHERE p.discord_id=? AND m.winner_reg IS NOT NULL AND m.a_reg IS NOT NULL AND m.b_reg IS NOT NULL ORDER BY m.decided_at,m.round`,id))poe(m.em,m.v);
  return l.sort((a,b)=>a.em<b.em?-1:a.em>b.em?1:0);
}
/** Conta pura: lista de partidas -> rank, pontos e o que falta para o próximo. */
function calcula(lista){
  let n=0,pontos=0;
  for(const p of lista){
    // Faltou no Diário: não ajuda a subir até o Prata; dali em diante é derrota (senão bastaria não confirmar a sala).
    if(n<ATE_PRATA){if(!p.falta)n++;}
    else if(!p.top3)pontos=Math.max(0,pontos+(p.venceu?PONTOS:-PONTOS));
  }
  let level=0;
  RANKS.forEach((r,i)=>{if(i<=PRATA?n>=r.partidas:n>=ATE_PRATA&&pontos>=r.pontos)level=i;});
  const r=RANKS[level],prox=RANKS[level+1]||null,noInicio=level<PRATA;
  const ate=prox&&(noInicio?prox.partidas:prox.pontos),tem=noInicio?n:pontos;
  const falta=prox?ate-tem:0;
  return {level,key:r.key,name:r.name,icone:`images/rank-${r.key}.webp`,partidas:n,pontos,next:prox&&prox.name,
    pct:prox?Math.floor(tem/ate*100):100,
    texto:!prox?`${pontos} pontos`:noInicio?`${falta===1?"Falta 1 partida":`Faltam ${falta} partidas`}`:`${pontos} de ${ate} pontos`};
}
const de=discordId=>calcula(partidas(discordId));
/** Último rank comemorado da conta. null = ainda não anotado. */
const visto=discordId=>store.row("SELECT nivel FROM elo_visto WHERE discord_id=?",String(discordId))?.nivel??null;
/** Anota o rank que a tela vai comemorar. true só na primeira vez: duas abas, ou launcher e navegador, não repetem. */
function comemora(discordId,nivel){
  const id=String(discordId),atual=Math.min(de(id).level,nivel),antes=visto(id);
  if(antes===atual)return false;
  store.run("INSERT INTO elo_visto(discord_id,nivel) VALUES(?,?) ON CONFLICT(discord_id) DO UPDATE SET nivel=excluded.nivel",id,atual);
  return antes===null||atual>antes;
}
module.exports={RANKS,PONTOS,partidas,calcula,de,visto,comemora};

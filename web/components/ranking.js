"use strict";
/**
 * BLACK HOLE — Ranking de jogadores (/ranking). Pedido do dono em 2026-11-20:
 * "um ranking de vidro e lindo de jogadores que têm conta no site".
 *
 * Entra quem tem conta. A ordem vem dos campeonatos homologados (arquivo leve em
 * tournament_archive_players, que sobrevive à limpeza dos 7 dias): abates, depois
 * títulos, depois campeonatos jogados; quem ainda não jogou aparece no fim, por
 * ordem de chegada. Página de vitrine: abre para visitante e não tem formulário.
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const {ranked}=require("../../src/game-popularity");
const community=require("../../src/community");
const {html:h}=require("../../src/security");
const {verifiedBadge}=require("./identity");

const {assetUrl}=require("../../src/static-assets");
const num=value=>Number(value||0).toLocaleString("pt-BR");
// Foto do Discord em 128 px: aparece com 44 px (2,9x, nítida até em tela 3x). O avatarUrl devolve 256.
const avatar128=p=>community.avatarUrl(p).replace(/\?size=256$/,"?size=128");
// O jogo escolhido. Celular (dono, 30 Dez 2026, layout 2 "Jogo em destaque"): uma faixa larga em cima da lista.
// Computador (dono, 1 Jan 2027, modelo 4 "Placa do jogo"): uma placa alta e inclinada ao lado da lista, que fica parada
// quando a lista rola. As setas passam para o jogo do lado; o nome abre a lista de jogos. A troca acontece sem recarregar
// a página (ui/ranking.js); sem script, são links comuns.
const PLACA=new Set(["el-rush","fortnite","gta-vi","superhero"]);
function artes(id){
  // Artes com logotipo ou gente nas bordas: versão própria da placa, com tudo dentro do corte inclinado.
  if(PLACA.has(id))return {src:`images/jogo-${id}-placa.webp`,w:800,h:1332};
  const a=c.GAME_ART[id];return {src:`images/jogo-${id}-600.webp`,w:600,h:Math.round(600*a.h/a.w),src2:a.src,w2:a.w};
}
function faixaDoJogo(kind,game){
  const url=id=>"/ranking?tipo="+kind+"&jogo="+encodeURIComponent(id);
  const lista=ranked(),n=lista.length,i=Math.max(0,lista.findIndex(g=>g.id===game)),g=lista[i],a=artes(g.id);
  const seta=(d,cls,rotulo,desenho)=>{const x=lista[(i+d+n)%n];return `<a class="${cls}" href="${h(url(x.id))}" aria-label="${rotulo}: ${h(x.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${desenho}"/></svg></a>`;};
  return `<div class="bh-rk-faixa" data-game="${h(g.id)}" role="group" aria-label="Jogo do ranking">
        <picture><source media="(max-width:760px)" srcset="${assetUrl(`images/jogo-${g.id}-faixa.webp`)}"><img src="${assetUrl(a.src)}" ${a.src2?`srcset="${assetUrl(a.src)} ${a.w}w, ${assetUrl(a.src2)} ${a.w2}w" sizes="(min-width:1290px) 400px, 31vw"`:""} alt="" width="${a.w}" height="${a.h}" fetchpriority="high" decoding="async"></picture>
        <span aria-hidden="true"><b>${h(g.name)}</b><small>${i+1} de ${n}</small></span>
        <select aria-label="Escolher o jogo" autocomplete="off" data-rk-jogo>${lista.map(x=>`<option value="${h(url(x.id))}"${x===g?" selected":""}>${h(x.name)}</option>`).join("")}</select>
        ${seta(-1,"is-volta","Jogo anterior","M15 5l-7 7 7 7")}${seta(1,"is-vai","Próximo jogo","M9 5l7 7-7 7")}
      </div>`;
}

function playerRow(p){
  const tag=p.guild_tag?`<a class="bh-rk-tag" href="/guilda/${Number(p.guild_id)}">${h(p.guild_tag)}</a>`:`<span class="bh-rk-tag bh-rk-tag--none">Sem guilda</span>`;
  return `<li class="bh-rk-row${p.tournaments>0?p.rank<=3?" bh-rk-row--top":"":" bh-rk-row--zero"}" data-rank="${p.rank}">
    <span class="bh-rk-pos" aria-label="Posição ${p.rank}">${p.rank}</span>
    <a class="bh-rk-who" href="/perfil/${h(p.discord_id)}">
      <img class="bh-rk-avatar" src="${h(avatar128(p))}" alt="" width="44" height="44" loading="lazy" referrerpolicy="no-referrer">
      <span class="bh-rk-name"><b>${h(p.display_name)}${verifiedBadge(p)}</b><small>@${h(p.username)}</small></span></a>
    ${tag}
    <span class="bh-rk-num"><b>${num(p.titles)}</b><small>${p.titles===1?"título":"títulos"}</small></span>
    <span class="bh-rk-num"><b>${num(p.tournaments)}</b><small>${p.tournaments===1?"campeonato":"campeonatos"}</small></span>
    <span class="bh-rk-num bh-rk-num--main"><b>${num(p.kills)}</b><small>abates</small></span>
  </li>`;
}


/*
 * Prêmios da temporada no ranking de guildas (dono, 2026-12-06): top 1 = 3 caixas por membro,
 * top 2 = 2, top 3 = 1, todos com vaga no campeonato exclusivo; do 4º ao 12º só a vaga.
 */
const CORTE_EXCLUSIVO=12;
const caixasDe=rank=>rank<=3?4-rank:0;
const PREMIOS_TOPO=[["Top 1","3","caixas","por membro do time","ouro"],["Top 2","2","caixas","por membro do time","prata"],["Top 3","1","caixa","por membro do time","bronze"],["Top 4 ao 12","","Vaga","no campeonato exclusivo","vaga"]];
function premiosTopo(){
  return `<section class="bh-rk-premios" aria-labelledby="rk-premios-t">
    <div class="bh-rk-premios-h"><h2 id="rk-premios-t">Prêmios da temporada</h2><p>O <b>top 12</b> joga o campeonato exclusivo. O pódio também leva caixas.</p></div>
    <ul class="bh-rk-premios-l">${PREMIOS_TOPO.map(([t,n,txt,sub,tipo])=>`<li data-tipo="${tipo}"><span>${h(t)}</span><b>${n?`<em>${n}</em> `:""}${h(txt)}</b><small>${h(sub)}</small>${n?"<i>+ vaga no exclusivo</i>":""}</li>`).join("")}</ul>
  </section>`;
}
function premioChip(g){
  if(!(g.tournaments>0)||g.rank>CORTE_EXCLUSIVO)return "";
  const cx=caixasDe(g.rank);
  return `<span class="bh-rk-premio">${cx?`<span class="bh-rk-caixa">${cx} ${cx===1?"caixa":"caixas"} por membro</span>`:""}<span class="bh-rk-vaga">Vaga no exclusivo</span></span>`;
}

function guildRow(g){
  const logo=community.guildLogo(g);
  const tag=String(g.tag||"").slice(0,6);
  return `<li class="bh-rk-row bh-rk-row--guild${g.tournaments>0?g.rank<=3?" bh-rk-row--top":"":" bh-rk-row--zero"}" data-rank="${g.rank}">
    <span class="bh-rk-pos" aria-label="Posição ${g.rank}">${g.rank}</span>
    <a class="bh-rk-who" href="/guilda/${Number(g.id)}">
      <span class="bh-rk-logo"><span aria-hidden="true">${h(tag.slice(0,3))}</span>${logo?`<img src="${h(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-bh-img-fallback>`:""}</span>
      <span class="bh-rk-name"><b>${h(g.name)}</b><small>#${Number(g.id)} · ${h(findGame(g.game_id)?.name||"")} · líder ${h(g.owner_name||"a definir")}</small>${premioChip(g)}</span></a>
    <span class="bh-rk-tag">${h(tag)}</span>
    <span class="bh-rk-num"><b>${num(g.titles)}</b><small>${g.titles===1?"título":"títulos"}</small></span>
    <span class="bh-rk-num"><b>${num(g.kills)}</b><small>abates</small></span>
    <span class="bh-rk-num bh-rk-num--main"><b>${num(g.wins)}</b><small>${g.wins===1?"vitória":"vitórias"}</small></span>
  </li>`;
}

const KINDS={jogadores:"jogadores",guildas:"guildas"};
const shell=(inner,title,game)=>c.page({title,description:"Ranking de jogadores e de guildas da BLACK HOLE ESPORTS.",
  body:`<div class="bh-rk" data-game="${h(game)}"><div class="bh-rk-glow" aria-hidden="true"></div><div class="bh-wrap">${inner}</div></div>`,styles:["ranking.css"],scripts:["ui/ranking.js"]});

function rankingPage(selectedGame="",selectedKind=""){
  // Sem tela de escolha (o dono tirou em 2026-11-20): /ranking abre direto nos jogadores e a troca fica no topo.
  const kind=KINDS[String(selectedKind||"").toLowerCase()]||"jogadores";
  // Sempre de um jogo (o dono tirou "Todos os jogos" em 1 Jan 2027): sem escolha, abre no mais jogado.
  const game=findGame(selectedGame)?.id||ranked()[0].id;
  const isGuilds=kind==="guildas";
  const rows=isGuilds?community.guildRanking({game,limit:100}):community.playerRanking({game,limit:100});
  const jogaram=rows.filter(r=>r.tournaments>0);
  const switcher=`<nav class="bh-rk-switch" aria-label="Tipo de ranking"><a href="/ranking?tipo=jogadores&amp;jogo=${h(game)}"${!isGuilds?' aria-current="page"':""}>Jogadores</a><a href="/ranking?tipo=guildas&amp;jogo=${h(game)}"${isGuilds?' aria-current="page"':""}>Guildas</a></nav>`;
  // Sem pódio (dono, 2026-11-24): jogadores e guildas na mesma lista; o top 3 ganha ouro, prata e bronze.
  // Guildas: depois da 12ª com campeonato, uma linha marca o corte do campeonato exclusivo.
  const corte=isGuilds&&rows.filter(r=>r.tournaments>0).length>CORTE_EXCLUSIVO;
  const list=rows.length
    ?`<ol class="bh-rk-list">${rows.map((r,i)=>(isGuilds?guildRow(r):playerRow(r))+(corte&&i===CORTE_EXCLUSIVO-1?'<li class="bh-rk-corte" aria-hidden="true"><span>Corte do campeonato exclusivo</span></li>':"")).join("")}</ol>`
    :`<p class="bh-rk-empty">${isGuilds?"Nenhuma guilda por aqui ainda. Crie a sua e abra o ranking.":"Ninguém por aqui ainda. Crie a sua conta e seja o primeiro nome do ranking."}</p>`;
  const note=jogaram.length
    ?(isGuilds?"A posição vem dos campeonatos homologados: vitórias, depois títulos e abates da guilda."
      :"A posição vem dos campeonatos homologados: abates, depois títulos e campeonatos jogados.")
    :"Ainda não há campeonato homologado neste jogo. Por enquanto "+(isGuilds?"as guildas aparecem por ordem de criação.":"os jogadores aparecem por ordem de chegada.");
  return shell(`<section class="bh-rk-hero" id="ranking-jogos" aria-labelledby="ranking-titulo">
      <div class="bh-rk-intro">
        <h1 id="ranking-titulo">Top 100 <span>${isGuilds?"guildas":"jogadores"}</span></h1>
        ${switcher}
      </div>
      ${faixaDoJogo(kind,game)}
    </section>
    <section class="bh-rk-panel" aria-label="Classificação">${list}</section>
    <p class="bh-rk-nota">${h(note)}</p>
    ${isGuilds?premiosTopo():""}`,isGuilds?"Top 100 guildas":"Top 100 jogadores",game);
}
module.exports={rankingPage};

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
const {GAMES,findGame}=require("../../src/games");
const community=require("../../src/community");
const {html:h}=require("../../src/security");
const {verifiedBadge}=require("./identity");

const {assetUrl}=require("../../src/static-assets");
const num=value=>Number(value||0).toLocaleString("pt-BR");
// Foto do Discord em 128 px: aparece com 44 px (2,9x, nítida até em tela 3x). O avatarUrl devolve 256.
const avatar128=p=>community.avatarUrl(p).replace(/\?size=256$/,"?size=128");
// O coverCard sai sempre com loading="lazy". Na roda, a carta da frente é a imagem principal da página:
// pede prioridade alta; as duas vizinhas inclinadas também aparecem na primeira tela e só perdem o lazy.
const LAZY_IMG=' loading="lazy" decoding="async"';
// No celular a roda não aparece (dono, 30 Dez 2026): a imagem vazia do <source> evita baixar as três cartas da frente.
const SO_PC=html=>html.replace(/<img class="bh-gc-art"[^>]*>/,m=>`<picture><source media="(max-width:760px)" srcset="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">${m}</picture>`);
const ringImg=(html,front,near)=>SO_PC(front?html.replace(LAZY_IMG,' fetchpriority="high" decoding="async"')
  :near?html.replace(LAZY_IMG,' decoding="async"'):html);

/*
 * Seletor de jogo em RODA (dono, 2026-11-24): as cartas da aba Jogos num arco em 3D, 3 à
 * vista (a da frente e uma de cada lado, inclinadas). As setas, o arrastar do dedo e as
 * setas do teclado giram a roda e os outros jogos vão aparecendo; clicar numa carta do
 * lado traz ela para a frente; clicar na da frente abre o ranking daquele jogo. A busca
 * filtra a roda. Sem JS, vira uma faixa que rola para o lado (tudo continua sendo link).
 * Comportamento em ui/ranking-ring.js.
 */
function gameStage(kind,game){
  const link=id=>"/ranking?tipo="+kind+(id?"&jogo="+encodeURIComponent(id):"")+"#ranking-jogos";
  const start=Math.max(0,GAMES.findIndex(g=>g.id===game));
  const card=(g,i)=>{
    const on=game===g.id,d=(i-start+GAMES.length)%GAMES.length;
    return `<li class="bh-rk-slot${i===start?" is-front":""}"${c.gameSearchAttrs(g)} data-name="${h(g.name)}">${ringImg(c.coverCard(g,{href:link(g.id),small:true,selected:on,intro:"",cta:on?"":"Ver ranking",
      badge:on?'<span class="bh-gc-on"><span aria-hidden="true">✓</span> Selecionado</span>':""}),d===0,d===1||d===GAMES.length-1)}</li>`;
  };
  const arrow=(dir,label,d)=>`<button type="button" class="bh-rk-arrow" data-rk-${dir} aria-label="${label}" aria-controls="ranking-carrossel"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg></button>`;
  const first=GAMES[start];
  return `<div class="bh-rk-stage" data-rk-ring>
      <div class="bh-rk-stage-search">${c.gameSearch({scope:"#ranking-jogos",id:"busca-jogo-ranking",label:"Buscar jogo no ranking",placeholder:"Buscar jogo…",total:GAMES.length})}${c.gameSearchEmpty()}</div>
      <span class="bh-rk-stage-glow" aria-hidden="true"></span><span class="bh-rk-stage-floor" aria-hidden="true"></span>
      <ul class="bh-rk-ring" id="ranking-carrossel" data-lenis-prevent role="list" aria-label="Jogos do ranking">${GAMES.map(card).join("")}</ul>
      <div class="bh-rk-ring-foot">${arrow("prev","Jogo anterior","M15 5l-7 7 7 7")}
        <span class="bh-rk-ring-count" data-rk-count aria-hidden="true">${String(start+1).padStart(2,"0")} / ${String(GAMES.length).padStart(2,"0")}</span>
        <span class="bh-rk-ring-title" data-rk-title aria-live="polite">${h(first.name)}</span>
        ${arrow("next","Próximo jogo","M9 5l7 7-7 7")}</div>
    </div>`;
}

// Celular (dono, 30 Dez 2026, layout 2 "Jogo em destaque"): o jogo escolhido numa faixa grande, com a lista logo embaixo.
// As setas passam para o jogo do lado; tocar na faixa abre a lista de jogos do próprio celular. A troca acontece sem
// recarregar a página (ui/ranking-ring.js); sem script, são links comuns.
function faixaDoJogo(kind,game){
  const url=id=>"/ranking?tipo="+kind+"&jogo="+encodeURIComponent(id||"todos");
  const lista=[{id:"",name:"Todos os jogos"},...GAMES],n=lista.length,i=Math.max(0,lista.findIndex(g=>g.id===(game||""))),g=lista[i];
  const seta=(d,cls,rotulo,desenho)=>{const x=lista[(i+d+n)%n];return `<a class="${cls}" href="${h(url(x.id))}" aria-label="${rotulo}: ${h(x.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${desenho}"/></svg></a>`;};
  return `<div class="bh-rk-faixa" data-game="${h(g.id||"todos")}" role="group" aria-label="Jogo do ranking">
        <img src="${assetUrl(g.id?`images/jogo-${g.id}-faixa.webp`:"images/inicio-campeonatos.webp")}" alt="" width="760" height="250" decoding="async">
        <span aria-hidden="true"><b>${h(g.name)}</b><small>${i?`${i} de ${GAMES.length}`:"Ranking geral"}</small></span>
        <select aria-label="Escolher o jogo" autocomplete="off" data-rk-jogo>${lista.map(x=>`<option value="${h(url(x.id))}"${x===g?" selected":""}>${h(x.name)}</option>`).join("")}</select>
        ${seta(-1,"is-volta","Jogo anterior","M15 5l-7 7 7 7")}${seta(1,"is-vai","Próximo jogo","M9 5l7 7-7 7")}
      </div>`;
}

function playerRow(p){
  const tag=p.guild_tag?`<a class="bh-rk-tag" href="/guilda/${Number(p.guild_id)}">${h(p.guild_tag)}</a>`:`<span class="bh-rk-tag bh-rk-tag--none">Sem guilda</span>`;
  return `<li class="bh-rk-row${p.rank<=3&&p.tournaments>0?" bh-rk-row--top":""}" data-rank="${p.rank}">
    <span class="bh-rk-pos" aria-label="Posição ${p.rank}">${p.rank}</span>
    <a class="bh-rk-who" href="/perfil/${h(p.discord_id)}">
      <img class="bh-rk-avatar" src="${h(avatar128(p))}" alt="" width="44" height="44" loading="lazy" referrerpolicy="no-referrer">
      <span class="bh-rk-name"><b>${h(p.display_name)}${verifiedBadge(p)}</b><small>@${h(p.username)}</small></span></a>
    ${tag}
    <span class="bh-rk-num"><b>${num(p.tournaments)}</b><small>campeonatos</small></span>
    <span class="bh-rk-num"><b>${num(p.titles)}</b><small>títulos</small></span>
    <span class="bh-rk-num bh-rk-num--main"><b>${num(p.kills)}</b><small>abates</small></span>
  </li>`;
}


/*
 * Prêmios da temporada no ranking de guildas (dono, 2026-12-06): top 1 = 3 caixas por membro,
 * top 2 = 2, top 3 = 1, todos com vaga no campeonato exclusivo; do 4º ao 12º só a vaga.
 */
const CORTE_EXCLUSIVO=12;
const caixasDe=rank=>rank<=3?4-rank:0;
const PREMIOS_TOPO=[["1","Top 1","3 caixas por membro do time","ouro"],["2","Top 2","2 caixas por membro do time","prata"],["3","Top 3","1 caixa por membro do time","bronze"],["4-12","Top 4 ao 12","Só a vaga no exclusivo","vaga"]];
function premiosTopo(){
  return `<section class="bh-rk-premios" aria-labelledby="rk-premios-t">
    <div class="bh-rk-premios-h"><h2 id="rk-premios-t">Prêmios da temporada</h2><p>As 12 guildas do topo quando a temporada fechar jogam o <b>campeonato exclusivo</b>. O pódio ainda leva caixas para cada membro do time.</p></div>
    <ul class="bh-rk-premios-l">${PREMIOS_TOPO.map(([,t,txt,tipo])=>`<li data-tipo="${tipo}"><span>${h(t)}</span><b>${h(txt)}</b>${tipo==="vaga"?"":"<small>+ vaga no campeonato exclusivo</small>"}</li>`).join("")}</ul>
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
  return `<li class="bh-rk-row bh-rk-row--guild${g.rank<=3&&g.tournaments>0?" bh-rk-row--top":""}" data-rank="${g.rank}">
    <span class="bh-rk-pos" aria-label="Posição ${g.rank}">${g.rank}</span>
    <a class="bh-rk-who" href="/guilda/${Number(g.id)}">
      <span class="bh-rk-logo"><span aria-hidden="true">${h(tag.slice(0,3))}</span>${logo?`<img src="${h(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-bh-img-fallback>`:""}</span>
      <span class="bh-rk-name"><b>${h(g.name)}</b><small>#${Number(g.id)} · ${h(findGame(g.game_id)?.name||"")} · líder ${h(g.owner_name||"a definir")}</small>${premioChip(g)}</span></a>
    <span class="bh-rk-tag">${h(tag)}</span>
    <span class="bh-rk-num"><b>${num(g.titles)}</b><small>títulos</small></span>
    <span class="bh-rk-num"><b>${num(g.kills)}</b><small>abates</small></span>
    <span class="bh-rk-num bh-rk-num--main"><b>${num(g.wins)}</b><small>vitórias</small></span>
  </li>`;
}

const KINDS={jogadores:"jogadores",guildas:"guildas"};
const shell=(inner,title,game="")=>c.page({title,description:"Ranking de jogadores e de guildas da BLACK HOLE ESPORTS.",
  body:`<div class="bh-rk"${game?` data-game="${h(game)}"`:""}><div class="bh-rk-glow" aria-hidden="true"></div><div class="bh-wrap">${inner}</div></div>`,styles:["ranking.css"],scripts:["ui/ranking-ring.js"]});

function rankingPage(selectedGame="",selectedKind=""){
  // Sem tela de escolha (o dono tirou em 2026-11-20): /ranking abre direto nos jogadores e a troca fica no topo.
  const kind=KINDS[String(selectedKind||"").toLowerCase()]||"jogadores";
  const game=findGame(selectedGame)?.id||"";
  const isGuilds=kind==="guildas";
  const rows=isGuilds?community.guildRanking({game,limit:100}):community.playerRanking({game,limit:100});
  const ranked=rows.filter(r=>r.tournaments>0);
  const switcher=`<nav class="bh-rk-switch" aria-label="Tipo de ranking"><a href="/ranking?tipo=jogadores${game?"&amp;jogo="+h(game):""}"${!isGuilds?' aria-current="page"':""}>Jogadores</a><a href="/ranking?tipo=guildas${game?"&amp;jogo="+h(game):""}"${isGuilds?' aria-current="page"':""}>Guildas</a></nav>`;
  // Sem pódio (dono, 2026-11-24): jogadores e guildas na mesma lista; o top 3 ganha ouro, prata e bronze.
  // Guildas: depois da 12ª com campeonato, uma linha marca o corte do campeonato exclusivo.
  const corte=isGuilds&&rows.filter(r=>r.tournaments>0).length>CORTE_EXCLUSIVO;
  const list=rows.length
    ?`<ol class="bh-rk-list">${rows.map((r,i)=>(isGuilds?guildRow(r):playerRow(r))+(corte&&i===CORTE_EXCLUSIVO-1?'<li class="bh-rk-corte" aria-hidden="true"><span>Corte do campeonato exclusivo</span></li>':"")).join("")}</ol>`
    :`<p class="bh-rk-empty">${isGuilds?"Nenhuma guilda por aqui ainda. Crie a sua e abra o ranking.":"Ninguém por aqui ainda. Crie a sua conta e seja o primeiro nome do ranking."}</p>`;
  const note=ranked.length
    ?(isGuilds?"A posição vem dos campeonatos homologados: vitórias, depois títulos e abates da guilda."
      :"A posição vem dos campeonatos homologados: abates, depois títulos e campeonatos jogados.")
    :"Ainda não há campeonato homologado"+(game?" neste jogo":"")+". Por enquanto "+(isGuilds?"as guildas aparecem por ordem de criação.":"os jogadores aparecem por ordem de chegada.");
  const gameName=findGame(game)?.name||"";
  return shell(`<section class="bh-rk-hero" id="ranking-jogos" aria-labelledby="ranking-titulo">
      <div class="bh-rk-intro">
        <span class="bh-rk-eyebrow">Ranking · BLACK HOLE ESPORTS</span>
        <h1 id="ranking-titulo">Top 100 <span>${isGuilds?"guildas":"jogadores"}</span></h1>
        <p>${h(note)}</p>
        ${switcher}
      </div>
      ${gameStage(kind,game)}
      ${faixaDoJogo(kind,game)}
    </section>
    ${isGuilds?premiosTopo():""}
    <p class="bh-rk-showing"><span class="bh-rk-showing-dot" aria-hidden="true"></span>Mostrando <b>${h(gameName||"Geral")}</b> · ${isGuilds?"guildas":"jogadores"}</p>
    <section class="bh-rk-panel" aria-label="Classificação">${list}</section>
    <p class="bh-rk-nota">${h(note)}</p>`,isGuilds?"Top 100 guildas":"Top 100 jogadores",game);
}
module.exports={rankingPage};

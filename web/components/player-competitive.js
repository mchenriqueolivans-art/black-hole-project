"use strict";
// Shared, read-only competition view. Five awards come from organization titles;
// Lenda do Void alone follows the official win/loss balance: more wins than losses in any of the games.
const {findGame}=require("../../src/games");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const {localPlayerPhoto}=require("../../src/player-profile-uploads");

// Arte de cada selo em WebP, em duas larguras: 256 px (o tamanho do PNG original, para tela 3x) e 192 px
// (sobra para tela 1x e 2x). O selo aparece com até 122 px (perfil.css); o navegador escolhe pelo srcset.
const AWARDS=Object.freeze([
  {title:"Campeão VOID CUP",image:"award-trophy"},
  {title:"Destaque da temporada",image:"award-medal"},
  {title:"Championship America 2027",image:"player-award-america-2027"},
  {title:"SUP",image:"player-award-sup"},
  {title:"MVP",image:"player-award-mvp"},
  {title:"Lenda do Void",image:"player-award-legend",automatic:true},
]);
const normalized=value=>String(value||"").normalize("NFKC").trim().toLocaleLowerCase("pt-BR");

function recordFor(records,gameId){
  const record=records&&typeof records==="object"?records[gameId]:null;
  const wins=Math.max(0,Math.trunc(Number(record?.wins)||0));
  const losses=Math.max(0,Math.trunc(Number(record?.losses)||0));
  return {wins,losses,total:wins+losses,legendUnlocked:wins>losses};
}

/** Aproveitamento numa linha: "75% · 3V 1D". Sem partida oficial, só o aviso. */
function resultado({wins,losses,total}){
  if(!total)return '<p class="bh-carta-res is-vazio" title="Nenhuma partida oficial ainda">Sem partidas</p>';
  return `<p class="bh-carta-res" role="img" aria-label="Desempenho oficial: ${wins} ${wins===1?"vitória":"vitórias"} e ${losses} ${losses===1?"derrota":"derrotas"}"><b>${Math.round(wins/total*100)}%</b> ${wins}V ${losses}D</p>`;
}
/** Lenda do Void: mais vitórias do que derrotas em partidas oficiais, em qualquer um dos jogos da pessoa. */
const temLenda=(gameProfiles,records)=>gameProfiles.some(p=>recordFor(records,p.game_id).legendUnlocked);

function awardsBlock(extras,gameProfiles,records){
  const granted=new Set((Array.isArray(extras?.titles)?extras.titles:[]).map(t=>normalized(t.title)));
  const cards=AWARDS.map(award=>{
    const unlocked=award.automatic?temLenda(gameProfiles,records):[award.title,...(award.aliases||[])].some(title=>granted.has(normalized(title)));
    const src=assetUrl("images/"+award.image+".webp");
    const srcset=`${assetUrl("images/"+award.image+"-192.webp")} 192w, ${src} 256w`;
    const lock=unlocked?"":'<span class="award-lock" aria-hidden="true"><span class="pf-ic i-lock"></span></span>';
    return `<div class="award ${unlocked?"is-unlocked":"is-locked"}">
      <span class="award-image-wrap"><img class="award-image" src="${h(src)}" srcset="${h(srcset)}" sizes="122px" width="96" height="96" alt="" loading="lazy" decoding="async">
        ${lock}</span>
      <span class="award-title">${h(award.title)}</span><span class="award-status">${unlocked?"Conquistado":"Não obtido"}</span>
    </div>`;
  }).join("");
  return `<section class="bh-pf-cx achievements" aria-labelledby="conquistas-title">
    <header class="bh-pf-h"><h2 id="conquistas-title">Conquistas</h2><small>Títulos oficiais e desempenho homologado</small></header>
    <div class="awards-grid">${cards}</div>
  </section>`;
}
/** As 6 conquistas pequenas, para o Resumo. */
function selosCurtos({extras,gameProfiles,records}){
  const granted=new Set((Array.isArray(extras?.titles)?extras.titles:[]).map(t=>normalized(t.title)));
  return `<ul class="bh-pf-selos">${AWARDS.map(a=>{
    const ok=a.automatic?temLenda(gameProfiles,records):granted.has(normalized(a.title));
    return `<li class="${ok?"is-unlocked":"is-locked"}"><img src="${h(assetUrl("images/"+a.image+"-192.webp"))}" width="72" height="72" alt="" loading="lazy" decoding="async"><span>${h(a.title)}</span></li>`;}).join("")}</ul>`;
}

/**
 * Meus jogos, modelo "Cartas com nome" (dono, 2 Jan 2027: "não gostei do jogo cortado"): uma carta por jogo com a arte
 * inteira, o apelido, o ID e o aproveitamento. Cabem 3; com mais jogos a fila desliza (dedo ou setas, ui/player.js).
 */
function jogos({gameProfiles=[],records={},editable=false}){
  const {GAME_ART}=require("./index");
  const nome=p=>findGame(p.game_id,{includeLegacy:true})?.name||"Jogo";
  const editar=editable?`<a class="bh-pf-mais" href="/minha-conta/configuracoes#carreira">${gameProfiles.length?"Editar":"Adicionar"}</a>`:"";
  const titulo=editable?"Meus jogos":"Jogos",n=gameProfiles.length;
  if(!n)return `<section class="bh-pf-cx bh-cp is-vazio" id="competitivo"><header class="bh-pf-h"><h2>${titulo}</h2>${editar}</header>
    <div class="competitive-empty"><b>Nenhum jogo ainda</b><span>${editable?"Coloque o seu apelido e ID de cada jogo.":"Este jogador ainda não colocou os jogos dele."}</span></div></section>`;
  const carta=p=>{
    const foto=localPlayerPhoto(p.photo_url),arte=GAME_ART[p.game_id],th=arte&&(arte.thumb||arte);   // só foto enviada ao site
    const img=foto?`<img class="game-player-photo" src="${h(foto)}" alt="Foto de ${h(p.nickname)}" loading="lazy" referrerpolicy="no-referrer">`
      :th?`<img src="${h(assetUrl(th.src))}" alt="${h(nome(p))}" width="${th.w}" height="${th.h}" decoding="async">`:"";
    const onde=[p.platform?p.platform.toUpperCase():"",p.region].filter(Boolean).map(h).join(" · ");
    const quebra=t=>String(t).length>13?h(t).replace(/([._-])/g,"$1<wbr>"):h(t);   // apelido comprido quebra no ponto, não no meio da palavra
    // Com foto enviada (ou jogo sem arte) o nome do jogo vai numa placa, porque a arte não conta qual é.
    return `<li class="bh-carta" id="perfil-${h(p.game_id)}" data-game="${h(p.game_id)}" title="${h(nome(p))}${onde?` · ${onde}`:""}">
        <div class="bh-carta-arte${img?"":" is-sem"}">${img}${foto||!img?`<span class="game-name">${h(nome(p))}</span>`:""}</div>
        <strong class="game-player-name"${String(p.nickname).length>13?" data-longo":""}>${quebra(p.nickname)}</strong>
        <p class="game-player-id">${p.ingame_id?`<span>ID </span>${quebra(p.ingame_id)}`:"&nbsp;"}</p>
        ${resultado(recordFor(records,p.game_id))}<p class="game-player-meta">${onde||"&nbsp;"}</p></li>`;
  };
  const seta=(d,t,x)=>`<button type="button" class="bh-cartas-seta is-${d}" data-cartas-ir="${x}" aria-label="${t}" hidden><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="3.4" aria-hidden="true" focusable="false"><path d="${d==="volta"?"M15 4 7 12l8 8":"m9 4 8 8-8 8"}"/></svg></button>`;
  return `<section class="bh-pf-cx bh-cp" id="competitivo" aria-labelledby="competitivo-title"><header class="bh-pf-h"><h2 id="competitivo-title">${titulo}</h2>${editar}</header>
    <div class="bh-cartas" data-cartas><ul class="bh-cartas-fila" data-n="${Math.min(n,4)}"${n>3?' tabindex="0" aria-label="Jogos, deslize para ver todos"':""}>${gameProfiles.map(carta).join("")}</ul>${n>3?seta("volta","Jogos anteriores",-1)+seta("vai","Próximos jogos",1):""}</div></section>`;
}
const conquistas=({extras={},gameProfiles=[],records={}})=>awardsBlock(extras,gameProfiles,records);

module.exports={jogos,conquistas,selosCurtos};

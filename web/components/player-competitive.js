"use strict";
// Shared, read-only competition view. Five awards come from organization titles;
// Lenda do Void alone follows the official win/loss balance for the selected game.
const {findGame}=require("../../src/games");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const {localPlayerPhoto}=require("../../src/player-profile-uploads");

// Arte de cada selo em WebP, em duas larguras: 256 px (o tamanho do PNG original, para tela 3x) e 192 px
// (sobra para tela 1x e 2x). O selo aparece com 86 px (player.css); o navegador escolhe pelo srcset.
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

function resultChart(record){
  const wins=record.wins,losses=record.losses,total=record.total;
  const winPercent=total?Math.round((wins/total)*100):0;
  const winWidth=winPercent;
  const lossWidth=total?100-winWidth:0;
  return `<div class="game-result-chart" aria-label="Desempenho oficial: ${wins} vitórias e ${losses} derrotas">
    <div class="game-result-head"><span>Desempenho oficial</span><strong>${winPercent}%</strong></div>
    <svg class="game-result-bar" viewBox="0 0 100 8" role="img" aria-label="Vitórias ${wins}; derrotas ${losses}">
      <rect class="result-track" x="0" y="0" width="100" height="8" rx="4"></rect>
      ${winWidth?`<rect class="result-wins" x="0" y="0" width="${winWidth}" height="8" rx="4"></rect>`:""}
      ${lossWidth?`<rect class="result-losses" x="${winWidth}" y="0" width="${lossWidth}" height="8" rx="4"></rect>`:""}
    </svg>
    <div class="game-result-legend"><span data-result="win">Vitórias <b>${wins}</b></span><span data-result="loss">Derrotas <b>${losses}</b></span></div>
  </div>`;
}

function awardsBlock(extras,gameProfiles,records){
  const granted=new Set((Array.isArray(extras?.titles)?extras.titles:[]).map(t=>normalized(t.title)));
  const legendStates=gameProfiles.map(profile=>recordFor(records,profile.game_id).legendUnlocked?"1":"0");
  const cards=AWARDS.map(award=>{
    const unlocked=award.automatic?legendStates[0]==="1":[award.title,...(award.aliases||[])].some(title=>granted.has(normalized(title)));
    const src=assetUrl("images/"+award.image+".webp");
    const srcset=`${assetUrl("images/"+award.image+"-192.webp")} 192w, ${src} 256w`;
    const automatic=award.automatic?` data-auto-award="lenda-do-void" data-game-states="${legendStates.join(",")}"`:"";
    const lock=award.automatic
      ?`<span class="award-lock" data-auto-award-lock aria-hidden="true"${unlocked?" hidden":""}><span class="pf-ic i-lock"></span></span>`
      :unlocked?"":'<span class="award-lock" aria-hidden="true"><span class="pf-ic i-lock"></span></span>';
    return `<div class="award ${unlocked?"is-unlocked":"is-locked"}"${automatic}>
      <span class="award-image-wrap"><img class="award-image" src="${h(src)}" srcset="${h(srcset)}" sizes="86px" width="96" height="96" alt="" loading="lazy" decoding="async">
        ${lock}</span>
      <span class="award-title">${h(award.title)}</span><span class="award-status"${award.automatic?' data-auto-award-status':''}>${unlocked?"Conquistado":"Não obtido"}</span>
    </div>`;
  }).join("");
  return `<section class="achievements" aria-labelledby="conquistas-title">
    <h2 id="conquistas-title">Conquistas</h2>
    <div class="awards-grid">${cards}</div>
    <p class="achievement-note"><span class="pf-ic i-shield" aria-hidden="true"></span>Títulos oficiais e desempenho homologado.</p>
  </section>`;
}

/** Read-only profile display; management belongs exclusively to the Carreira dialog. */
function competitiveBlock({gameProfiles=[],extras={},records={},bare=false}){
  const games=gameProfiles.length?`<fieldset class="game-record">
    <legend class="bh-visually-hidden">Jogo do perfil competitivo</legend>
    ${gameProfiles.map((p,i)=>`<input type="radio" name="bh-cp" id="cp-${i}" class="game-in" aria-controls="perfil-${h(p.game_id)}"${i===0?" checked":""}>`).join("")}
    <div class="game-tabs">${gameProfiles.map((p,i)=>`<label class="game-tab" for="cp-${i}">${h(findGame(p.game_id,{includeLegacy:true})?.name||"Jogo")}</label>`).join("")}</div>
    ${gameProfiles.map((p,i)=>{
      const game=findGame(p.game_id,{includeLegacy:true});
      const gameName=game?.name||"Jogo";
      const record=recordFor(records,p.game_id);
      // Só foto enviada ao site; link externo antigo cai no marcador vazio.
      const localPhoto=localPlayerPhoto(p.photo_url);
      const photo=localPhoto
        ?`<img class="game-player-photo" src="${h(localPhoto)}" alt="Foto de ${h(p.nickname)}" loading="lazy" referrerpolicy="no-referrer">`
        :'<span class="game-player-placeholder" aria-hidden="true">+</span>';
      return `<section class="game-panel" data-i="${i}" id="perfil-${h(p.game_id)}" aria-label="Perfil competitivo em ${h(gameName)}">
        <article class="game-player-card" aria-label="Ficha de ${h(p.nickname)} em ${h(gameName)}">
          <div class="game-player-photo-frame">${photo}</div>
          <div class="game-player-content">
            <strong class="game-player-name">${h(p.nickname)}</strong>
            ${p.ingame_id?`<p class="game-player-id">ID: ${h(p.ingame_id)}</p>`:""}
            <dl class="game-player-meta">
              <div><dt>Plataforma</dt><dd>${h(p.platform?p.platform.toUpperCase():"Não informada")}</dd></div>
              <div><dt>Região</dt><dd>${h(p.region||"Não informada")}</dd></div>
            </dl>
          </div>
        </article>
        ${resultChart(record)}
      </section>`;
    }).join("")}
  </fieldset>`:`<div class="competitive-empty"><strong>Nenhum perfil de jogo ainda</strong>
    <p>Este jogador ainda não criou um perfil competitivo por jogo.</p></div>`;
  return `<section class="bh-cp" id="competitivo" aria-labelledby="competitivo-title">
    <div class="profile-columns"><div class="competitive-profiles">${bare?'<h3 class="bh-visually-hidden" id="competitivo-title">Perfil competitivo</h3>':'<div class="competitive-heading"><h2 id="competitivo-title">Perfil competitivo</h2></div>'}${games}</div>${awardsBlock(extras,gameProfiles,records)}</div>
  </section>`;
}

module.exports={competitiveBlock};

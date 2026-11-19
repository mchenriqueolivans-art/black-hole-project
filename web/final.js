"use strict";
const {html,fmtDate}=require('../src/security');
const {scoringRules}=require('../src/scoring');
const store=require('../src/store');
const {config}=require('../src/config');
const {assetUrl}=require('../src/static-assets');
const h=value=>html(value??'');
const num=value=>Number(value||0).toLocaleString('pt-BR');
function rankCard(item,position) {
  const medals={1:'CAMPEÃO',2:'VICE-CAMPEÃO',3:'3º LUGAR'};
  return `<article class="bh-podium-card ${position===1?'bh-winner':''}"><div class="bh-podium-glow"></div>
    <div class="bh-placement-caption">${medals[position]}</div>
    <div class="bh-podium-body"><span class="bh-big-place">${position}</span>
      <div class="bh-team-lines"><strong>${item?h(item.team_name):'—'}</strong>
        <p><b>${item?num(item.points):'0'} <small>PTS</small></b><span>·</span>${item?num(item.kills):'0'} kills</p></div></div>
    <div class="bh-podium-meta">${item?`${num(item.deaths)} mortes · ${num(item.rounds_played??1)} ${item.rounds_played===1?'partida':'partidas'}`:'AGUARDANDO RESULTADO'}</div>
  </article>`;
}
function resultPage(report,{preview=false}={}) {
  const t=report.tournament;
  const round=report.round||null;
  const official=Boolean(report.publication)&&!preview;
  const title=round?`${report.meta.label} • ${t.title}`:`Classificação geral • ${t.title}`;
  const heading=round?`${report.meta.label.toUpperCase()}`:'BLACK HOLE CUP';
  const subtitle=round?`${h(report.meta.map_name)} · ${h(t.title)}`:`${h(t.title)} · ${t.rounds} ${t.rounds===1?'QUEDA':'QUEDAS'}`;
  const rows=report.rows||[];
  const podium=[1,0,2].map(i=>rankCard(rows[i],i+1)).join('');
  const totalKills=rows.reduce((sum,r)=>sum+Number(r.kills||0),0);
  const totalDeaths=rows.reduce((sum,r)=>sum+Number(r.deaths||0),0);
  const column=rows.map((r,i)=>`<tr class="${i<3?'bh-leading':''}"><td class="bh-rank">${String(i+1).padStart(2,'0')}</td>
      <td class="bh-name">${h(r.team_name)}</td><td>${num(r.rounds_played??1)}</td>
      <td>${num(r.kills)}</td><td>${num(r.deaths)}</td><td class="bh-pts">${num(r.points)}</td></tr>`).join('');
  const rules=scoringRules(t),first=rules.placements[1]||0,second=rules.placements[2]||0;
  const rounds=store.roundsForTournament(t.id).filter(x=>store.officialState(t.id).rounds.some(o=>o.round_no===x.round_no));
  const navigation=rounds.map(item=>`<a ${round===item.round_no?'aria-current="page"':''} href="/torneio/${t.id}/queda/${item.round_no}/resultado">${h(item.label)}</a>`).join('');
  const mvp=report.topPlayer;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="theme-color" content="#080710"><meta name="description" content="Resultado de ${h(t.title)} · BLACK HOLE CUP">
    <title>BLACK HOLE</title><link rel="icon" type="image/png" sizes="64x64" href="${assetUrl("images/icone-blackhole-64.png")}"><link rel="icon" type="image/png" sizes="192x192" href="${assetUrl("images/icone-blackhole-192.png")}"><link rel="apple-touch-icon" href="${assetUrl("images/icone-blackhole-192.png")}"><link rel="stylesheet" href="${assetUrl("final.css")}"></head>
    <body class="bh-final-body"><main class="bh-canvas"><div class="bh-stars" aria-hidden="true"></div>
    <div class="bh-celestial" aria-hidden="true"><div class="bh-accretion"></div><div class="bh-singularity"></div></div>
    <div class="bh-ambient bh-ambient-one" aria-hidden="true"></div><div class="bh-ambient bh-ambient-two" aria-hidden="true"></div>
    <header class="bh-header"><a class="bh-logo" href="/" aria-label="BLACK HOLE CUP, início"><span class="bh-logo-hole"></span><strong>BHL</strong></a>
      <div class="bh-header-separator"></div><div class="bh-heading"><div class="bh-eyebrow">BLACK HOLE ESPORTS · CHAMPIONSHIP</div><h1>${h(heading)}</h1>
      <p><span class="bh-purple-dot"></span>${subtitle}</p></div>
      <div class="bh-header-right"><span>${round?'RESULTADO DA QUEDA':'CLASSIFICAÇÃO GERAL'}</span><strong>${num(rows.length)} ${rows.length===1?'TIME':'TIMES'}</strong></div></header>
    <div class="bh-ruleline"><span></span></div>
    <section class="bh-content" aria-label="Resultado do campeonato"><div class="bh-status-line"><span class="bh-state ${official?'bh-official':'bh-preview'}">${official?'✓ RESULTADO HOMOLOGADO':'◷ PRÉVIA ADMINISTRATIVA · NÃO OFICIAL'}</span><span class="bh-event-date">${h(fmtDate(t.starts_at))}</span></div>
      <div class="bh-podium" aria-label="Pódio, primeiro a terceiro lugar">${podium}</div>
      <section class="bh-results-section" aria-label="Tabela de classificação"><div class="bh-table-heading"><div><span class="bh-eyebrow">PLACAR CONSOLIDADO</span>
        <h2>${round?'Resultado da partida':'Classificação completa'}</h2></div><div class="bh-quick-stats"><span><b>${num(totalKills)}</b> kills</span><span><b>${num(totalDeaths)}</b> mortes</span></div></div>
      <div class="bh-table-overflow"><table class="bh-leaderboard"><thead><tr><th>#</th><th>TIME / GUILDA</th><th>PARTIDAS</th><th>KILLS</th><th>MORTES</th><th>PTS</th></tr></thead>
        <tbody>${column||'<tr><td colspan="6" class="bh-empty">Ainda não há resultados para este campeonato.</td></tr>'}</tbody></table></div></section>
      ${mvp?`<div class="bh-mvp"><span>✦ ${report.playerStatsComplete?'MVP · ABATES':'DESTAQUE INDIVIDUAL · DADOS PARCIAIS'}</span><strong>${h(mvp.game_name)}</strong><span>${h(mvp.team_name)} · ${num(mvp.kills)} kills / ${num(mvp.deaths)} mortes</span></div>`:''}
      <div class="bh-bottom"><div class="bh-rules"><span>REGRAS DE PONTUAÇÃO</span><p>1 KILL = ${num(rules.killPoints)} ${rules.killPoints===1?'PONTO':'PONTOS'} <b>•</b> 1º LUGAR = ${num(first)} <b>•</b> 2º LUGAR = ${num(second)} <b>•</b> MORTE = −${num(rules.deathPenalty)} <b>•</b> DESEMPATE: VITÓRIAS, KILLS E MENOS MORTES</p></div>
        <div class="bh-footnote">${official?`Oficializado em ${h(report.publication.published_at)}`:'Esta é uma simulação de prévia. Nenhum vencedor foi anunciado.'}</div></div>
      <nav class="bh-links" aria-label="Navegação"><a href="/torneio/${t.id}">← Campeonato</a><a href="/torneio/${t.id}/pontuacao">Placar detalhado</a>${!round&&official?'':`<a href="/torneio/${t.id}/resultado-final">Final geral</a>`}</nav>
      ${navigation?`<nav class="bh-round-links" aria-label="Quedas homologadas">${navigation}</nav>`:''}
    </section><footer class="bh-footer">BLACK HOLE ESPORTS <span>◉</span> INTO THE VOID</footer></main></body></html>`;
}
module.exports={resultPage};

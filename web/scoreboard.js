"use strict";
const store=require('../src/store');
const {html}=require('../src/security');
const {scoringRules,formatPlacement}=require('../src/scoring');
const h=html;
function esc(value) {return h(value??'');}
function csrf(s){return `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;}
function number(n){return Number(n||0).toLocaleString('pt-BR');}
function overview(t){
 const ranking=store.standings(t.id),games=store.matchResults(t.id),rules=scoringRules(t);
 const playedRounds=new Set(games.map(g=>g.round_no)).size;
 const kills=games.reduce((n,g)=>n+g.kills,0),deaths=games.reduce((n,g)=>n+g.deaths,0);
 return `<div class="score-overview"><div class="score-tile"><span>QUEDAS COM RESULTADOS</span><b>${playedRounds}<small> / ${t.rounds}</small></b><em>Partidas registradas: ${games.length}</em></div>
 <div class="score-tile"><span>ABATES REGISTRADOS</span><b>${number(kills)}</b><em>${rules.killPoints} pts por kill</em></div>
 <div class="score-tile"><span>MORTES REGISTRADAS</span><b>${number(deaths)}</b><em>${rules.deathPenalty} pts de penalidade</em></div>
 <div class="score-tile highlight"><span>LÍDER ATUAL</span><b class="leader-name">${ranking.length?esc(ranking[0].team_name):'Aguardando'}</b><em>${ranking.length?ranking[0].points:'0'} pontos</em></div></div>`;
}
function table(t){
 const ranking=store.standings(t.id),games=store.matchResults(t.id);
 const matrix=new Map(games.map(m=>[`${m.registration_id}:${m.round_no}`,m]));
 const headings=Array.from({length:t.rounds},(_,i)=>`<th>Q${i+1}</th>`).join('');
 const rows=ranking.map((r,i)=>{
   const cells=Array.from({length:t.rounds},(_,j)=>{
     const m=matrix.get(`${r.registration_id}:${j+1}`);
     return m?`<td class="round-cell" title="Queda ${j+1} | ${m.placement}º | ${m.kills} kills | ${m.deaths} mortes"><b>${m.score} pts</b><span>#${m.placement} · ${m.kills}K/${m.deaths}M</span></td>`:'<td class="round-cell empty-round">—</td>';
   }).join('');
   return `<tr class="${i<3?'top-team':''}"><td><span class="rank-number ${i<3?'top':''}">${i+1}</span></td>
   <td class="team-name-col"><strong>${esc(r.team_name)}</strong><small>${esc(r.captain_name)}</small></td>
   <td>${r.rounds_played}</td><td>${r.wins}</td><td><b class="kill-num">${r.kills}</b></td><td>${r.deaths}</td><td>${r.best_placement||'—'}</td>${cells}
   <td class="total-score"><b>${r.points}</b></td></tr>`;
 }).join('');
 return `<section class="panel scoreboard-panel"><div class="score-heading"><div><span class="eyebrow">PLACAR GERAL</span><h2>Classificação por quedas</h2><p class="muted">Pontuação de cada partida, kills e mortes. Critérios de desempate: vitórias, kills e menos mortes.</p></div><div class="live-tag"><span class="live-dot"></span> Classificação atualizada</div></div>
 <div class="table-scroll scoreboard-scroll"><table class="score-table"><thead><tr><th>#</th><th>Time / capitão</th><th>Partidas</th><th>Vitórias</th><th>Kills</th><th>Mortes</th><th>Melhor</th>${headings}<th>Total</th></tr></thead>
 <tbody>${rows||`<tr><td colspan="${8+t.rounds}" class="empty">Nenhuma equipe confirmada no torneio.</td></tr>`}</tbody></table></div></section>`;
}
function roundFeed(t){
 const results=store.matchResults(t.id),settings=store.roundsForTournament(t.id);
 const sections=settings.map(meta=>{
  const round=meta.round_no,items=results.filter(m=>m.round_no===round);
  const state={scheduled:'Agendada',live:'Em andamento',finished:'Encerrada'}[meta.status];
  const map=esc(meta.map_name);
  const time=meta.scheduled_at?` • ${esc(meta.scheduled_at.replace('T',' '))}`:'';
  if(!items.length)return `<div class="match-card waiting"><span>${esc(meta.label)} · ${state}</span><strong>Sem resultado</strong><small>Mapa: ${map}${time}</small></div>`;
  const leader=items.slice().sort((a,b)=>b.score-a.score)[0];
  return `<div class="match-card"><span>${esc(meta.label)} · ${state}</span><strong>${esc(leader.team_name)}</strong><small>${items.length} equipes · ${leader.score} pts do líder · ${items.reduce((n,m)=>n+m.kills,0)} kills</small><small>Mapa: ${map}${time}</small></div>`;
 }).join('');
 return `<section class="spaced"><div class="section-heading"><h2>Resumo das partidas</h2><span class="muted">${t.rounds} quedas programadas</span></div><div class="match-grid">${sections}</div></section>`;
}
function playerTable(t){
 const stats=store.playerResults(t.id).filter(r=>r.games>0);
 const rows=stats.slice(0,30).map((r,i)=>`<tr><td>${i+1}</td><td><strong>${esc(r.game_name)}</strong><small class="muted player-team">${esc(r.team_name)}</small></td><td>${r.games}</td><td class="kill-num">${r.kills}</td><td>${r.deaths}</td><td>${r.deaths===0?r.kills.toFixed(1):(r.kills/r.deaths).toFixed(2)}</td></tr>`).join('');
 return `<section class="panel spaced"><div class="between"><h2>Ranking individual · MVP</h2><span class="muted">Apenas kills e mortes informados por jogador</span></div><p class="muted">O ranking não calcula dados individuais a partir dos números da equipe. É necessário lançar cada jogador separadamente.</p>
 <div class="table-scroll"><table><thead><tr><th>#</th><th>Jogador / equipe</th><th>Partidas</th><th>Kills</th><th>Mortes</th><th>K/D</th></tr></thead><tbody>${rows||'<tr><td colspan="6">Nenhuma estatística individual foi registrada.</td></tr>'}</tbody></table></div></section>`;
}
function scoringInfo(t){
 const r=scoringRules(t);
 return `<div class="scoring-info"><span><b>${r.killPoints}</b> pontos / kill</span><span><b>-${r.deathPenalty}</b> pontos / morte</span><span><b>Variável</b> por colocação</span><span><b>+/-</b> bônus manual</span></div><details class="rule-details"><summary>Ver tabela de colocação</summary><div class="placement-chips">${Object.entries(r.placements).sort((a,b)=>Number(a[0])-Number(b[0])).map(([p,v])=>`<span><b>${esc(p)}º</b> ${esc(v)} pts</span>`).join('')}</div></details>`;
}
function officialPublicLinks(t) {
 const status=store.officialState(t.id);
 const options=[];
 if(status.published) options.push(`<a class="btn bh-official-link" href="/torneio/${t.id}/resultado-final">✦ Resultado final homologado</a>`);
 for(const round of status.rounds) options.push(`<a class="btn btn-outline" href="/torneio/${t.id}/queda/${round.round_no}/resultado">Resultado oficial · Queda ${round.round_no}</a>`);
 return options.length?`<div class="bh-official-links">${options.join('')}</div>`:'<p class="muted bh-unofficial">A classificação está em atualização. Resultados oficiais serão publicados após a revisão da organização.</p>';
}
function officialAdminControls(t,session,round) {
 const state=store.officialState(t.id);
 const roundOfficial=state.rounds.some(r=>r.round_no===round);
 const readonly=Boolean(state.published);
 const csrfField=csrf(session),form=(operation,label,className,disabled=false)=>`<form method="post" action="/admin/oficial">${csrfField}
  <input type="hidden" name="id" value="${t.id}"><input type="hidden" name="round" value="${round}">
  <input type="hidden" name="operation" value="${operation}"><label class="bh-acknowledge"><input type="checkbox" name="ack" value="yes" required> Confirmo que revisei a publicação</label>
  <button class="btn ${className||''}" type="submit" ${disabled?'disabled':''}>${label}</button></form>`;
 return `<section class="panel bh-official-manager spaced"><div class="between"><div><span class="eyebrow">PUBLICAÇÃO OFICIAL · BLACK HOLE</span>
  <h2>Homologação e pódio</h2><p class="muted">Revisar → encerrar partida → homologar queda → homologar final → divulgar no Discord.</p></div>
  <span class="count-pill">${state.rounds.length} de ${t.rounds} quedas homologadas</span></div>
  <div class="bh-publish-grid"><div class="bh-publish-item"><div><b>Queda ${round}</b><p class="muted">${roundOfficial?'✓ Oficializada. Edição bloqueada até reabrir.':'○ Não oficial · Classificação provisória'}</p></div>
    <a href="/admin/torneio/${t.id}/resultado-final?queda=${round}" class="btn btn-outline small">Prévia visual</a>
    ${roundOfficial?form('reopen-round','Reabrir queda','warn',readonly):form('publish-round','Homologar queda','',readonly)}</div>
  <div class="bh-publish-item"><div><b>Final geral</b><p class="muted">${readonly?'✓ Campeão oficial divulgado':'○ Final ainda não homologada'}</p></div>
    <a href="/admin/torneio/${t.id}/resultado-final" class="btn btn-outline small">Prévia visual</a>
    ${readonly?form('reopen-final','Reabrir final','warn'):form('publish-final','Homologar campeonato','')}</div></div>
  <p class="tiny muted">Segurança: com uma queda homologada, editar seus resultados exige reabertura. Para mudar regras globais, reabra todas as quedas; para corrigir uma final, reabra primeiro a final. Alterações são auditadas.</p>
  ${state.published?`<a class="btn bh-official-link" href="/torneio/${t.id}/resultado-final">Ver classificação oficial pública</a>`:''}</section>`;
}
function publicContent(t){return `<div class="breadcrumb"><a href="/">Campeonatos</a> / <a href="/torneio/${t.id}">${esc(t.title)}</a> / Pontuação</div>
 <div class="titlebar"><div><span class="eyebrow">ARENA · PLACAR AO VIVO</span><h1>Central de pontuação</h1><p class="muted">${esc(t.title)} · ${t.rounds} quedas · ${t.players_per_team} jogadores por time</p></div><a class="btn btn-outline" href="/torneio/${t.id}">Ver equipes</a></div>
 ${officialPublicLinks(t)}${overview(t)}${table(t)}<section class="panel spaced"><div class="between"><h2>Regras de pontuação</h2><span class="muted">Configuradas pela organização</span></div>${scoringInfo(t)}</section>${roundFeed(t)}${playerTable(t)}`;}
function input(name,label,value,min,max,extra=''){return `<div><label>${label}</label><input name="${name}" type="number" min="${min}" max="${max}" value="${value}" required ${extra}></div>`;}
function adminContent(t,session,activeRound=1){
 const round=Math.max(1,Math.min(t.rounds,Number(activeRound)||1));
 const roundSettings=store.roundsForTournament(t.id), meta=roundSettings[round-1];
 const rules=scoringRules(t),ranking=store.standings(t.id),regs=store.registrations(t.id,true);
 const matches=store.matchResults(t.id).filter(m=>m.round_no===round);
 const options=regs.map(r=>`<option value="${r.id}">${esc(r.team_name)} (#${r.id})</option>`).join('');
 const rounds=roundSettings.map(item=>`<a class="round-tab ${round===item.round_no?'selected':''}" href="/admin/torneio/${t.id}/pontuacao?queda=${item.round_no}">${esc(item.label)}</a>`).join('');
 const lines=matches.map(m=>{
   const players=store.playerRoundStats(t.id,m.registration_id,m.round_no);
   const individual=players.map(p=>`<form class="player-inline" action="/admin/pontuacao/jogador" method="post">${csrf(session)}
     <input type="hidden" name="id" value="${t.id}"><input type="hidden" name="registration_id" value="${m.registration_id}">
     <input type="hidden" name="round" value="${m.round_no}"><input type="hidden" name="player_id" value="${p.player_id}">
     <strong>${esc(p.game_name)}</strong><label>Kills <input type="number" name="kills" min="0" max="999" value="${p.kills}" required></label>
     <label>Mortes <input type="number" name="deaths" min="0" max="999" value="${p.deaths}" required></label>
     <label class="checkbox-inline"><input type="checkbox" name="replace_team" value="yes"> Substituir totais do time</label>
     <button class="btn small" type="submit">Salvar jogador</button></form>`).join('');
   return `<tr data-round="${m.round_no}"><td><strong>${esc(m.team_name)}</strong><span class="tiny muted">#${m.registration_id}</span></td><td>${m.placement}º</td><td>${m.kills}</td><td>${m.deaths}</td><td>${m.bonus}</td><td><strong class="accent">${m.score}</strong></td><td><span class="source-tag">${m.stats_source==='players'?'Por jogador':'Por equipe'}</span></td>
   <td><details class="edit-details"><summary>Editar</summary><form method="post" action="/admin/pontuacao/resultado" class="result-edit-form" data-score-form data-rules="${esc(JSON.stringify(rules.placements))}" data-kill-points="${rules.killPoints}" data-death-penalty="${rules.deathPenalty}">${csrf(session)}
   <input type="hidden" name="id" value="${t.id}"><input type="hidden" name="registration_id" value="${m.registration_id}"><input type="hidden" name="round" value="${round}">
   <div class="form-grid">${input('placement','Colocação',m.placement,1,t.capacity)}${input('kills','Kills',m.kills,0,999)}${input('deaths','Mortes',m.deaths,0,999)}
   ${input('bonus','Bônus/ajuste',m.bonus,-1000,1000)}</div><label>Forçar pontuação final (opcional)</label><input type="number" name="manual_score" min="-10000" max="100000" placeholder="Automática" value="${m.manual_score??''}">
   <label>Justificativa da alteração (obrigatória se forçar total)</label><input name="note" maxlength="300" value="${esc(m.note)}" placeholder="Ex.: penalidade aplicada pela organização">
   <p class="live-estimate">Total calculado: <output>—</output></p><p class="tiny muted">Salvar por equipe substitui a distribuição individual dessa queda.</p><button class="btn small" type="submit">Salvar resultado</button></form>
   <div class="individual-panel"><h4>Estatística por jogador</h4><p class="tiny muted">Quando usada, kills e mortes da equipe passam a ser a soma dos jogadores registrados. Confirme a substituição ao iniciar.</p>${individual||'<p>Sem jogadores cadastrados.</p>'}</div>
   <form method="post" action="/admin/pontuacao/apagar" data-delete-result data-bh-confirm="Excluir este resultado da classificação?" data-bh-confirm-ok="Excluir">${csrf(session)}<input type="hidden" name="id" value="${t.id}"><input type="hidden" name="registration_id" value="${m.registration_id}"><input type="hidden" name="round" value="${round}"><button class="btn small warn" type="submit">Excluir resultado</button></form>
   </details></td></tr>`;
 }).join('');
 const recent=store.all('SELECT event,entity_id,actor,metadata,created_at FROM audit_logs WHERE event LIKE ? OR event LIKE ? ORDER BY id DESC LIMIT 12','result.%','scoring.%').map(a=>`<li><strong>${esc(a.event)}</strong><span>${esc(a.created_at)} · ${esc(a.actor||'sistema')} · #${a.entity_id||'—'}</span></li>`).join('');
 return `<div class="breadcrumb"><a href="/admin">Gestão</a> / <a href="/admin/torneio/${t.id}">${esc(t.title)}</a> / Pontuação</div>
 <div class="titlebar"><div><span class="eyebrow">GERENCIAMENTO DE RESULTADOS • EVENTO #${t.id}</span><h1>Controle de quedas</h1><p class="muted">Todas as partidas, kills, mortes, pontos e regras podem ser corrigidos com auditoria.</p></div><a class="btn btn-outline" href="/torneio/${t.id}/pontuacao">Visualizar placar público</a></div>
 ${officialAdminControls(t,session,round)}
 ${overview(t)}
 <section class="panel match-settings spaced"><div class="between"><div><span class="eyebrow">CENTRAL DE PARTIDAS</span><h2>Configurar ${esc(meta.label)}</h2></div><span class="count-pill">Partida ${round} de ${t.rounds}</span></div>
 <form method="post" action="/admin/pontuacao/partida" class="round-form">${csrf(session)}<input type="hidden" name="id" value="${t.id}"><input type="hidden" name="round" value="${round}">
 <div class="create-grid"><div><label>Nome da partida</label><input name="label" value="${esc(meta.label)}" required maxlength="50"></div>
 <div><label>Mapa / arena</label><input name="map_name" value="${esc(meta.map_name)}" required maxlength="50"></div>
 <div><label>Estado</label><select name="status">${[['scheduled','Agendada'],['live','Em andamento'],['finished','Encerrada']].map(([key,txt])=>`<option value="${key}" ${meta.status===key?'selected':''}>${txt}</option>`).join('')}</select></div>
 <div><label>Data e horário local (Bahia)</label><input name="scheduled_at" type="datetime-local" value="${esc(meta.scheduled_at||'')}"></div>
 </div><button type="submit" class="btn">Salvar informações da partida</button></form></section>
 <div class="cols scoring-control"><section class="panel"><div class="between"><h2>Lançar resultado</h2><span class="count-pill">Queda ${round}</span></div><p class="muted">Escolha uma equipe confirmada. Se já existir resultado nesta queda, ele será substituído.</p>
 <form method="post" action="/admin/pontuacao/resultado" data-score-form data-rules="${esc(JSON.stringify(rules.placements))}" data-kill-points="${rules.killPoints}" data-death-penalty="${rules.deathPenalty}">
 ${csrf(session)}<input type="hidden" name="id" value="${t.id}"><input type="hidden" name="round" value="${round}"><label>Equipe participante</label><select name="registration_id" required>${options}</select>
 <div class="form-grid">${input('placement','Posição na queda',1,1,t.capacity)}${input('kills','Kills',0,0,999)}${input('deaths','Mortes',0,0,999)}
 ${input('bonus','Pontos adicionais',0,-1000,1000)}</div>
 <label>Pontuação final manual (opcional)</label><input name="manual_score" type="number" min="-10000" max="100000" placeholder="Deixar em branco para cálculo automático">
 <label>Justificativa / observação</label><input name="note" maxlength="300" placeholder="Obrigatória quando usar pontuação manual">
 <p class="live-estimate">Projeção do placar: <output>—</output> pontos</p>
 <button type="submit" class="btn" ${regs.length?'':'disabled'}>Salvar partida</button></form></section>
 <section class="panel"><div class="between"><h2>Regras de pontuação</h2><span class="muted">Personalizável</span></div>
 <p class="muted">Alterações recalculam as quedas já registradas automaticamente, exceto totais definidos manualmente.</p>
 <form method="post" action="/admin/pontuacao/regras">${csrf(session)}<input type="hidden" name="id" value="${t.id}">
 <div class="form-grid two">${input('kill_points','Pontos por kill',rules.killPoints,0,100)}${input('death_penalty','Penalidade por morte',rules.deathPenalty,0,100)}</div>
 <label>Tabela de pontos por colocação (posição:pontos)</label><textarea name="placements" class="rules-textarea" required spellcheck="false">${esc(formatPlacement(rules.placements))}</textarea>
 <div class="info">Exemplo: <b>1:12</b> = primeiro lugar recebe 12 pontos. Posições não listadas valem zero.</div>
 <button type="submit" class="btn">Atualizar regras e recalcular</button></form></section></div>
 <section class="panel spaced"><div class="between"><h2>Resultados por queda</h2><span class="muted">${matches.length} equipes com resultado na queda ${round}</span></div>
 <div class="round-tabs">${rounds}</div><div class="score-actions"><a href="/admin/score/export/${t.id}">↓ Resultados CSV</a><a href="/admin/ranking/export/${t.id}">↓ Classificação CSV</a></div>
 <div class="table-scroll"><table class="match-ledger"><thead><tr><th>Equipe</th><th>Colocação</th><th>Kills</th><th>Mortes</th><th>Bônus</th><th>Pontos</th><th>Origem</th><th>Ações</th></tr></thead><tbody>${lines||'<tr><td colspan="8">Nenhum resultado registrado para esta queda.</td></tr>'}</tbody></table></div></section>
 ${table(t)}${playerTable(t)}<section class="panel spaced"><h2>Auditoria recente de pontos</h2><ul class="audit-list">${recent||'<li>Nenhuma alteração registrada.</li>'}</ul></section>`;
}
module.exports={publicContent,adminContent};

"use strict";
/*
 * Hidra AC — aba Piloto (Fase 2, 2026-12-05). Liga/encerra o modo piloto e mostra o relatório: "está pronto para
 * valer em campeonato?" com os números de cada PC. Os números vêm de src/hidra-piloto.js.
 */
const P=require("../../src/hidra-piloto");
const {html:h,fmtDayTime}=require("../../src/security");

const kit=()=>require("./admin");
const store=()=>require("../../src/store");
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString())||"—":"—";
const CODE_LABEL=()=>require("./hidra").CODE_LABEL;

const VERDICT={
  pronto:["ok","Pronto para valer","Tudo dentro do combinado. O Hidra pode valer em campeonato."],
  aguarde:["wait","Ainda medindo","Faltam horas de jogo para dizer. Nada reprovado até agora."],
  nao:["fail","Ainda não","Tem item reprovado. Veja abaixo o que ajustar antes de valer."]
};
const MARK={ok:["✓","Passou"],fail:["✕","Não passou"],wait:["…","Esperando dados"]};

function stateCard(session,back,s){
  const {csrf}=kit();
  const form=(acao,label,tone)=>`<form method="post" action="/admin/hidra/piloto" class="bh-hd-ctl-form">${csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="acao" value="${acao}"><button type="submit" class="bh-hd-big" data-tone="${tone}">${h(label)}</button></form>`;
  const line=!s?"Nenhum piloto ainda."
    :s.on?`Ligado desde ${h(when(s.started_at))}`
    :`Encerrado · ${h(when(s.started_at))} até ${h(when(s.ended_at))}`;
  return `<section class="bh-hd-ctl-card bh-hd-ctl-sys bh-hd-pilot-state" data-on="${s?.on?"1":"0"}" aria-labelledby="hd-pil-t">
    <div class="bh-hd-ctl-sys-state"><span class="bh-hd-sys-dot" aria-hidden="true"></span><div>
      <h3 id="hd-pil-t">Modo piloto <b>${s?.on?"LIGADO":"DESLIGADO"}</b></h3><p>${line}</p></div></div>
    ${s?.on?form("encerrar","Encerrar piloto","off"):form("iniciar",s?"Começar piloto novo":"Começar piloto","on")}
    <details class="bh-hd-pilot-how"><summary>Como funciona</summary><ul>
      <li>Ninguém é banido sozinho. Arquivo “Hacker confirmado” vira o alerta grave “Teria banido sozinho” e a staff decide.</li>
      <li>O resto funciona igual: alertas, Discord, análise escondida e senha da sala.</li>
      <li>O site mede cada PC: tempo com o Hidra ligado, tempo de jogo e quedas.</li>
      <li>Revise todo alerta: “Descartar” conta como falso alarme, “É cheat” não.</li>
      <li>Não use “Limpar histórico” durante o piloto: apaga os alertas que entram na conta.</li>
      <li>Começar um piloto novo zera as medidas do anterior.</li></ul></details>
  </section>`;
}

function checklist(r){
  const v=VERDICT[r.verdict];
  const items=r.checks.map(c=>`<li data-result="${c.result}"><span class="bh-hd-pilot-mark" aria-hidden="true">${MARK[c.result][0]}</span>
    <div><b>${h(c.label)}</b><small>${h(c.goal)}</small></div><span class="bh-hd-pilot-val"><span class="bh-visually-hidden">${MARK[c.result][1]}: </span>${h(c.value)}</span></li>`).join("");
  return `<section class="bh-hd-pilot-verdict" data-result="${v[0]}" aria-labelledby="hd-pil-v"><h2 id="hd-pil-v">${h(v[1])}</h2><p>${h(v[2])}</p></section>
    <ul class="bh-hd-pilot-checks" aria-label="Pronto para valer?">${items}</ul>`;
}

function pcsTable(r){
  const {table}=kit();
  const rows=r.pcs.map(p=>`<tr><td><a href="/admin/hidra/jogador/${h(p.discord_id)}"><b>${h(p.name)}</b></a><small class="bh-hd-sub">${h(p.device_name)} · v${h(p.app_version)}${p.version_ok?"":" · <b class=\"bh-hd-pilot-bad\">versão fora</b>"}</small></td>
    <td>${h(P.hours(p.game_ms))}</td><td>${h(P.hours(p.on_ms))}</td><td>${p.drops+p.gap_game?`<b class="bh-hd-pilot-bad">${p.drops}</b>`:"0"}${p.gap_game?` <small class="bh-hd-sub">${p.gap_game} sem sinal</small>`:""}</td>
    <td>${p.alerts}</td><td>${p.noise?`<b class="bh-hd-pilot-bad">${p.noise}</b>`:"0"}</td><td>${p.confirmed}</td><td>${p.open?`<b class="bh-hd-pilot-bad">${p.open}</b>`:"0"}</td></tr>`).join("");
  return table("PCs do piloto",'<th>Jogador</th><th>Jogo</th><th>Hidra ligado</th><th>Quedas no jogo</th><th>Alertas</th><th>Descartados</th><th>É cheat</th><th>Abertos</th>',
    rows,"Nenhum PC mandou sinal desde o começo do piloto.",8);
}

function codesTable(r){
  const {table}=kit();
  const labels=CODE_LABEL();
  const rows=r.codes.slice(0,12).map(c=>`<tr><td>${h(labels[c.code]||c.code)}</td><td>${c.total}</td><td>${c.noise?`<b class="bh-hd-pilot-bad">${c.noise}</b>`:"0"}</td></tr>`).join("");
  return table("Alertas por tipo",'<th>Tipo</th><th>Alertas</th><th>Descartados</th>',rows,"Nenhum alerta médio ou grave no piloto.",3);
}

function gamesTable(r){
  const {table}=kit();
  const rows=r.games.map(g=>`<tr><td>${h(g.name)}</td><td>${h(P.hours(g.ms))}</td></tr>`).join("");
  return table("Jogos vistos",'<th>Jogo</th><th>Tempo aberto</th>',rows,"Nenhum jogo visto ainda. Se o jogo estava aberto, confira os .exe em Assinaturas.",2);
}

/** Roteiro de testes de burla: cada burla fica ✓ sozinha quando o Hidra pega (src/hidra-burla.js). */
function bypassPanel(now){
  const {panel}=kit();
  const B=require("../../src/hidra-burla");
  const b=B.status({now});
  const anyTest=store().row("SELECT 1 x FROM hidra_settings WHERE key='test_pcs'");
  const items=b.tests.map(t=>{const r=t.caught_at?"ok":"wait";
    return `<li data-result="${r}"><span class="bh-hd-pilot-mark" aria-hidden="true">${MARK[r][0]}</span>
      <div><b>${h(t.title)}</b>${t.core?"":' <small class="bh-hd-pilot-opt">opcional</small>'}<small>${h(t.how)}</small></div>
      <span class="bh-hd-pilot-val">${t.caught_at?"pegou "+h(when(t.caught_at)):"ainda não"}</span></li>`;}).join("");
  const warn=anyTest?"":`<p class="bh-hd-pilot-tip">Primeiro marque seu PC como PC de teste: página do seu jogador → Ações → “Marcar como PC de teste”.</p>`;
  return panel(`Testes de burla · ${b.core_caught} de ${b.core_total}`,`${warn}<ul class="bh-hd-pilot-checks bh-hd-pilot-burla" aria-label="Testes de burla">${items}</ul>`,
    {hint:"Faça cada burla no PC de teste. Quando o Hidra pegar, o item fica ✓ sozinho. Vale o que aconteceu nos últimos 7 dias."});
}

function pilotTab(session,back,{now=Date.now()}={}){
  const {panel,stat}=kit();
  const s=P.state();
  const r=s?P.report({now}):null;
  if(!r)return `<h1 class="bh-hd-wallhead"><span>Piloto</span></h1>${stateCard(session,back,s)}${bypassPanel(now)}`;
  const t=r.totals;
  const stats=`<div class="bh-adm-stats">${stat(P.hours(t.game_ms),"de jogo")}${stat(r.pcs.length,r.pcs.length===1?"PC":"PCs")}${stat(t.alerts,"alertas")}${stat(t.noise,"descartados",t.noise?"warn":"")}${t.held?stat(t.held,"teria banido","warn"):""}</div>`;
  return `<h1 class="bh-hd-wallhead"><span>Piloto</span></h1>${stateCard(session,back,s)}${checklist(r)}${stats}
    ${panel("PCs do piloto",pcsTable(r),{hint:"Descartado = falso alarme. Quedas no jogo = o Hidra caiu ou fechou com o jogo aberto.",flush:true})}
    ${panel("Alertas por tipo",codesTable(r),{hint:"Os tipos com mais descartados são os que precisam de ajuste.",flush:true})}
    ${panel("Jogos vistos",gamesTable(r),{flush:true})}
    ${bypassPanel(now)}`;
}

module.exports={pilotTab};

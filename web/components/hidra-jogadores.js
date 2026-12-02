"use strict";
/*
 * Hidra AC — aba Jogadores, informações do PC e controles gerais (dono, 2026-12-02):
 *  - Jogadores: todo mundo que já conectou um PC; clique abre o perfil (PC + histórico individual).
 *  - Informações do PC: Windows, processador, placa de vídeo, memória, monitores (vêm do sinal).
 *  - "Parar análise" / "Retomar análise" e "Limpar histórico" (com LIMPAR digitado).
 */
const c=require("./index");
const hidra=require("../../src/hidra-ac");
const {html:h,fmtDayTime}=require("../../src/security");

const kit=()=>require("./admin");
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString()):"—";

/** Faixa vermelha em todas as telas do Hidra enquanto a análise estiver parada. */
function pausedBanner(){
  const p=hidra.pausedInfo();
  if(!p)return "";
  return `<p class="bh-hd-flash is-error bh-hd-paused" role="status"><b>Análise parada.</b> Os apps não conferem os PCs, não tiram prints nem fazem telagem até alguém clicar em “Retomar análise” (parada por ${h(p.display_name||p.username||"organização")} em ${h(when(p.updated_at))}).</p>`;
}

/** Botões gerais: parar/retomar e limpar histórico. */
function controls(session,back){
  const paused=hidra.isPaused();
  const csrf=kit().csrf(session);
  const pause=`<form method="post" action="/admin/hidra/pausar" class="bh-hd-inline">${csrf}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="acao" value="${paused?"retomar":"parar"}">${c.button({label:paused?"Retomar análise":"Parar análise",variant:paused?"primary":"danger",type:"submit",size:"sm"})}</form>`;
  const wipe=`<details class="bh-hd-wipe"><summary class="bh-btn" data-variant="ghost" data-size="sm">Limpar histórico</summary>
      <form method="post" action="/admin/hidra/limpar" class="bh-hd-wipe-form">${csrf}<input type="hidden" name="voltar" value="${h(back)}">
        <p>Apaga <b>todos</b> os dados coletados: alertas, prints, telagens e arquivos vistos, de todos os jogadores. Não tem volta. PCs conectados, banimentos e assinaturas continuam.</p>
        <label>Digite <b>LIMPAR</b> para confirmar<input class="bh-input" name="confirmar" required autocomplete="off" pattern="[Ll][Ii][Mm][Pp][Aa][Rr]"></label>
        ${c.button({label:"Apagar tudo agora",variant:"danger",type:"submit",size:"sm"})}</form></details>`;
  return pause+wipe;
}

function playersTab(session,q,back){
  const {panel,table}=kit();
  const list=hidra.players({q});
  const rows=list.map(p=>`<tr${p.banned?' data-st="banido"':p.alerts?' data-st="alerta"':""}>
      <td><span class="bh-hd-dot" data-on="${p.online?"1":"0"}" aria-hidden="true"></span> <a href="/admin/hidra/jogador/${h(p.discord_id)}"><b>${h(p.name)}</b></a><small class="bh-hd-sub">ID ${h(p.discord_id)}</small></td>
      <td>${p.banned?'<span class="bh-hd-sev" data-sev="high">Banido</span>':p.online?"Conectado agora":"Último sinal "+h(when(p.last_seen))}</td>
      <td>${Number(p.pcs)}</td>
      <td>${p.alerts?`<span class="bh-hd-warn">${Number(p.alerts)} aberto(s)</span>`:"—"}</td>
      <td>${Number(p.reports)} telagem(ns) · ${Number(p.prints)} print(s)</td>
      <td><a href="/admin/hidra/jogador/${h(p.discord_id)}">Abrir perfil</a></td></tr>`).join("");
  const search=`<form method="get" action="/admin/hidra" class="bh-hd-filter"><input type="hidden" name="aba" value="jogadores">
      <label for="hd-q">Buscar</label><input class="bh-input" id="hd-q" name="q" value="${h(q||"")}" maxlength="60" placeholder="Nome, ID do Discord ou nome do PC">
      ${c.button({label:"Buscar",type:"submit",size:"sm"})}</form>`;
  return search+panel("Jogadores",table("Jogadores do Hidra AC",'<th>Jogador</th><th>Situação</th><th>PCs</th><th>Alertas</th><th>Histórico</th><th></th>',rows,
    q?"Ninguém encontrado com essa busca.":"Ninguém conectou o Hidra AC ainda.",6),{hint:"Todo mundo que já conectou um PC. Clique para ver as informações do PC e o histórico completo do jogador.",flush:true});
}

/** Informações dos PCs do jogador (do sinal do app). */
function pcInfoPanel(devices){
  const {panel}=kit();
  const cards=devices.filter(d=>!d.revoked_at).map(d=>{
    let pc={};try{pc=JSON.parse(d.pc_json||"{}");}catch{pc={};}
    const row=(k,v)=>v!=null&&v!==""?`<div><dt>${h(k)}</dt><dd>${h(String(v))}</dd></div>`:"";
    return `<section class="bh-hd-pc"><h3>${h(d.device_name||"PC")} <small>${d.online?"· conectado agora":"· último sinal "+h(when(d.last_seen))}</small></h3>
      <dl>${row("Windows",[pc.os,pc.build].filter(Boolean).join(" · "))}${row("Processador",pc.cpu)}${row("Placa de vídeo",pc.gpu)}
        ${row("Memória",pc.ram_gb?pc.ram_gb+" GB":"")}${row("Placa-mãe",pc.board)}${row("Monitores",(d.monitors||pc.monitors||"")+(pc.resolution?" · "+pc.resolution:""))}
        ${row("Disco do sistema",pc.disk_gb?pc.disk_gb+" GB":"")}${row("Versão do Hidra",d.app_version)}${row("Administrador",d.admin?"sim":"não")}
        ${row("Pareado em",when(d.created_at))}${row("IP do último sinal",d.last_ip)}</dl>
      ${Object.keys(pc).length?"":'<p class="bh-hd-sub">O app ainda não mandou os detalhes do hardware (chegam no próximo sinal das versões novas).</p>'}</section>`;
  }).join("");
  return panel("Informações do PC",cards||'<p class="bh-adm-empty">Nenhum PC conectado.</p>');
}

module.exports={pausedBanner,controls,playersTab,pcInfoPanel};

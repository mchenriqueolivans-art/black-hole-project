"use strict";
/*
 * Hidra AC — painel de controle da aba Ao vivo (dono, 2026-12-04: "dashboard em cima, botões embaixo").
 * Tudo aqui usa o que já existia no servidor, só junto num lugar:
 *  - Iniciar / Desligar Hidra System = o mesmo "parar/retomar análise" (hidra_settings.paused). O app 1.9+ obedece
 *    paused: para de conferir, de tirar print e de fazer telagem e só manda sinal.
 *  - Teste de menu para todos = o comando "teste-menu" de cada PC, em laço (hidra.menuTestAll).
 *  - Marcar suspeito / Tirar suspeita (hidra_suspects, src/hidra-veredito.js) e Banir / Desbanir (hidra.ban/liftBan),
 *    escolhendo o jogador numa lista com busca (?alvo=ID).
 *  - Limpar histórico de todos = o mesmo /admin/hidra/limpar (com LIMPAR digitado).
 * Visual (dono, 2026-12-04: "poluição visual, letras feias"): pouco texto na tela, explicação atrás de "Como funciona",
 * uma cor por função (verde/vermelho só no ligar/desligar e no banir), sem caixa-alta além do estado do sistema.
 * Sem JS em linha (CSP): a busca da lista e o "não recarregar com o formulário aberto" ficam em ui/hidra-painel.js.
 */
const hidra=require("../../src/hidra-ac");
const store=require("../../src/store");
const V=require("../../src/hidra-veredito");
const {html:h,fmtDayTime}=require("../../src/security");

const kit=()=>require("./admin");
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString())||"—":"—";
const ID=/^\d{16,22}$/;

/** Situação do Hidra System: ligado/desligado, quem mudou por último e quando. */
function systemState(){
  const r=store.row("SELECT s.value,s.updated_at,a.display_name,a.username,s.updated_by FROM hidra_settings s LEFT JOIN user_accounts a ON a.discord_id=s.updated_by WHERE s.key='paused'");
  return {on:!(r&&r.value==="1"),at:r?Number(r.updated_at):0,by:r?(r.display_name||r.username||"organização"):""};
}
const stateLine=s=>s.at?`${s.on?"Ligado":"Desligado"} por ${h(s.by)} · ${h(when(s.at))}`:"Ligado desde a instalação";

/** Estado em uma linha no topo do Ao vivo (os botões ficam embaixo, em Controles). */
function systemChip(){
  const s=systemState();
  return `<a class="bh-hd-sys-chip" href="#controles" data-on="${s.on?"1":"0"}"><span class="bh-hd-sys-dot" aria-hidden="true"></span>
    <span>Hidra System <b>${s.on?"ligado":"desligado"}</b></span><small>${stateLine(s)}</small></a>`;
}

const DONE={
  ligado:["ok","Hidra System ligado. Os apps voltam a conferir no próximo sinal (cerca de 10 s)."],
  desligado:["warn","Hidra System desligado. Os apps só mandam sinal até você iniciar de novo."],
  limpo:["ok","Histórico de todos apagado."],
  suspeito:["warn","Jogador marcado como suspeito e colocado na Fila de revisão."],
  "sem-suspeita":["ok","Suspeita tirada."],
  banido:["warn","Jogador banido. O app dele mostra o bloqueio de tela em até 20 s."],
  desbanido:["ok","Banimento tirado. O app volta ao normal sozinho em até 20 s."]
};
function doneFlash(done){
  const m=/^menu-(\d{1,4})$/.exec(String(done||""));
  if(m){const n=Number(m[1]);return `<p class="bh-hd-flash${n?"":" is-warn"}" role="status">${n?`Teste de menu enviado para <b>${n}</b> PC(s).`:"Nenhum PC recebeu o teste de menu: ninguém conectado ou todos já tinham outro pedido na fila."}</p>`;}
  const d=DONE[done];
  return d?`<p class="bh-hd-flash${d[0]==="ok"?"":" is-warn"}" role="status">${h(d[1])}</p>`:"";
}

const hidden=(k,v)=>`<input type="hidden" name="${h(k)}" value="${h(String(v))}">`;
const post=(session,action,back,fields,inner)=>`<form method="post" action="${h(action)}" class="bh-hd-ctl-form">${kit().csrf(session)}${hidden("voltar",back)}${hidden("controle","1")}${Object.entries(fields).map(([k,v])=>hidden(k,v)).join("")}${inner}</form>`;
const big=(label,tone)=>`<button type="submit" class="bh-hd-big" data-tone="${tone}">${h(label)}</button>`;
/** Explicação longa escondida atrás de "Como funciona" (menos texto na tela). */
const more=text=>`<details class="bh-hd-more"><summary>Como funciona</summary><p>${text}</p></details>`;

/** Ligar/desligar: só o botão que faz sentido agora, com o estado bem visível. */
function systemCard(session,back){
  const s=systemState();
  return `<section class="bh-hd-ctl-card bh-hd-ctl-sys" data-on="${s.on?"1":"0"}" aria-labelledby="hd-sys-t">
    <div class="bh-hd-ctl-sys-state"><span class="bh-hd-sys-dot" aria-hidden="true"></span><div>
      <h3 id="hd-sys-t">Hidra System <b>${s.on?"LIGADO":"DESLIGADO"}</b></h3>
      <p>${stateLine(s)}</p></div></div>
    ${post(session,"/admin/hidra/pausar",back,{acao:s.on?"parar":"retomar"},s.on?big("Desligar Hidra System","off"):big("Iniciar Hidra System","on"))}
    ${more(s.on?"Ligado: os apps conferem os PCs, tiram print e fazem telagem durante as partidas. Desligar para tudo em todos os PCs e deixa o PC do jogador leve; dá para iniciar de novo a qualquer hora."
      :"Desligado: os apps só mandam sinal, sem conferir, sem print e sem telagem. Inicie na hora do campeonato; os apps voltam no próximo sinal.")}
  </section>`;
}

function menuCard(session,back){
  const s=systemState();
  const online=hidra.liveBoard({}).devices.filter(d=>d.online).length;
  const body=!s.on?'<p class="bh-hd-ctl-off">Inicie o Hidra System para mandar o teste de menu.</p>'
    :online?post(session,"/admin/hidra/teste-menu-todos",back,{},big("Teste de menu em todos","violet"))
    :'<p class="bh-hd-ctl-off">Nenhum PC conectado agora.</p>';
  return `<section class="bh-hd-ctl-card" aria-labelledby="hd-menu-t"><h3 id="hd-menu-t">Teste de menu</h3>
    <p class="bh-hd-ctl-lead">${online===1?"1 PC conectado":online+" PCs conectados"}</p>
    ${body}
    ${more("Manda o teste para cada PC conectado. Roda quando o jogo estiver aberto e na frente: o app aperta as teclas de abrir menu de cheat, tira print de cada uma e avisa se apareceu janela nova. PC que já tem outro pedido na fila fica de fora.")}</section>`;
}

/** Lista de jogadores do Hidra para escolher (a busca filtra a lista; sem JS, escolhe e clica "Escolher"). */
function playerPicker(target,tournamentId){
  const list=hidra.players({});
  const verdicts=V.verdicts();
  const opts=list.map(p=>{const v=verdicts.get(String(p.discord_id));
    const tag=p.banned?" · banido":v?.verdict==="suspeito"?" · suspeito":"";
    return `<option value="${h(p.discord_id)}"${String(p.discord_id)===target?" selected":""}>${h(p.name)}${p.online?" · online":""}${tag} · ${h(p.discord_id)}</option>`;}).join("");
  return `<form method="get" action="/admin/hidra#controles" class="bh-hd-pick">${tournamentId?hidden("torneio",tournamentId):""}
    <label for="hd-alvo-q" class="bh-visually-hidden">Buscar jogador</label><input class="bh-input" id="hd-alvo-q" type="search" placeholder="Buscar por nome ou ID" autocomplete="off" data-hd-filter="hd-alvo">
    <label for="hd-alvo" class="bh-visually-hidden">Jogador</label>
    <select class="bh-input" id="hd-alvo" name="alvo" data-hidra-autosubmit><option value="">Escolha um jogador</option>${opts}</select>
    <button class="bh-btn" type="submit" data-variant="ghost" data-size="sm">Escolher</button></form>`;
}

function playerCard(session,target,tournamentId){
  if(!ID.test(target)||!store.row("SELECT 1 x FROM hidra_devices WHERE discord_id=? LIMIT 1",target))
    return target?'<p class="bh-hd-ctl-off">Jogador não encontrado entre quem já conectou o Hidra AC.</p>':"";
  const back="/admin/hidra?alvo="+target+(tournamentId?"&torneio="+Number(tournamentId):"");
  const ban=hidra.activeBan({discordId:target});
  const sus=V.suspectOf(target);
  const v=V.verdictOf(target);
  const name=hidra.accountName(target);
  const reason=(id,ph)=>`<label for="${id}">Motivo</label><input class="bh-input" id="${id}" name="motivo" required minlength="3" maxlength="200" placeholder="${h(ph)}">`;
  const suspect=ban?'<p class="bh-hd-ctl-off">Banido: a suspeita não muda nada enquanto o banimento durar.</p>'
    :sus?`<p class="bh-hd-ctl-note">Suspeito desde ${h(when(sus.created_at))}<span>${h(sus.reason)}</span></p>
      ${post(session,"/admin/hidra/suspeito",back,{discord_id:target,acao:"tirar"},big("Tirar suspeita","ghost"))}`
    :post(session,"/admin/hidra/suspeito",back,{discord_id:target,acao:"marcar"},reason("hd-sus-m","Ex.: mira estranha na final")+big("Marcar suspeito","violet"));
  const banBox=ban?`<p class="bh-hd-ctl-note" data-tone="danger">Banido desde ${h(when(ban.created_at))}<span>${h(ban.reason)}</span></p>
      ${post(session,"/admin/hidra/desbanir",back,{discord_id:target},big("Desbanir","ghost"))}
      <p class="bh-hd-ctl-hint">O app volta ao normal sozinho em até 20 s e tira o bloqueio de tela.</p>`
    :post(session,"/admin/hidra/banir",back,{discord_id:target},reason("hd-ban-m","Ex.: Cheat Engine aberto na final")+big("Banir jogador","off"));
  return `<div class="bh-hd-ctl-who"><a href="/admin/hidra/jogador/${h(target)}">${h(name)}</a> ${require("./hidra-fila").verdictBadge(v)}</div>
    <div class="bh-hd-ctl-pair"><div><h4>Suspeita</h4>${suspect}</div><div><h4>Banimento</h4>${banBox}</div></div>`;
}

function wipeCard(session,back){
  return `<section class="bh-hd-ctl-card" aria-labelledby="hd-wipe-t"><h3 id="hd-wipe-t">Histórico</h3>
    <p class="bh-hd-ctl-lead">Alertas, prints, telagens e arquivos vistos</p>
    <details class="bh-hd-ctl-wipe"><summary class="bh-hd-big" data-tone="danger-ghost">Limpar histórico de todos</summary>
      ${post(session,"/admin/hidra/limpar",back,{},`<p>Apaga os dados coletados de <b>todos</b> os jogadores. Não tem volta. PCs, banimentos, suspeitas e assinaturas continuam.</p>
        <label for="hd-wipe-c">Digite LIMPAR para confirmar</label><input class="bh-input" id="hd-wipe-c" name="confirmar" required autocomplete="off" pattern="[Ll][Ii][Mm][Pp][Aa][Rr]">
        ${big("Apagar tudo agora","off")}`)}</details></section>`;
}

/** Bloco "Controles" inteiro (fica embaixo do dashboard). */
function controls(session,back,{target="",tournamentId=null,done=""}={}){
  const t=ID.test(String(target||""))?String(target):"";
  return `<section class="bh-hd-ctl" id="controles" aria-labelledby="hd-ctl-t">
    <header class="bh-hd-ctl-head"><h2 id="hd-ctl-t">Controles</h2>
      <p class="bh-hd-ctl-rule">Sem certeza = Suspeito, nunca ban automático. Só arquivo marcado “Hacker confirmado” bane sozinho.</p></header>
    ${doneFlash(done)}
    ${systemCard(session,back)}
    <div class="bh-hd-ctl-grid">
      <section class="bh-hd-ctl-card bh-hd-ctl-player" aria-labelledby="hd-who-t"><h3 id="hd-who-t">Jogador</h3>
        ${playerPicker(t,tournamentId)}${playerCard(session,t||String(target||""),tournamentId)}</section>
      ${menuCard(session,back)}
      ${wipeCard(session,back)}
    </div></section>`;
}

module.exports={controls,systemChip,systemState};

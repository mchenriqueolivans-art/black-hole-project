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

/*
 * Informações dos PCs do jogador (sinal do app, protocolo v1.5). Estilo das ferramentas de telagem:
 * sistema, hardware com marca e modelo, discos, monitores, rede/VPN, contas Steam e QUANDO cada serviço
 * do sistema começou a rodar — serviço reiniciado minutos antes da partida é sinal de limpeza de rastros.
 */
const agoShort=(iso,now=Date.now())=>{const t=Date.parse(iso||"");if(!t)return "—";const s=Math.max(0,Math.round((now-t)/1000));
  const d=Math.floor(s/86400),hh=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return (d?d+"d ":"")+(d||hh?hh+"h ":"")+m+"min atrás";};
const fmtIso=iso=>{const t=Date.parse(iso||"");return t?when(t):"—";};
function pcInfoPanel(devices){
  const {panel}=kit();
  const now=Date.now();
  const cards=devices.filter(d=>!d.revoked_at).map(d=>{
    let pc={};try{pc=JSON.parse(d.pc_json||"{}");}catch{pc={};}
    const cell=(k,v,warn)=>v!=null&&v!==""?`<div${warn?' data-warn="1"':""}><dt>${h(k)}</dt><dd>${h(String(v))}</dd></div>`:"";
    const hwBan=hidra.activeBan({hw:{machine:d.hw_machine,board:d.hw_board,disk:d.hw_disk}});
    const gpus=(pc.gpus||[]).map(g=>[g.name||"",g.vram_gb?g.vram_gb+" GB":"",g.driver?"driver "+g.driver:""].filter(Boolean).join(" · "));
    const sys=`<dl class="bh-hd-pc-grid">
        ${cell("Sistema",[pc.os,pc.edition,pc.build&&"build "+pc.build].filter(Boolean).join(" · "))}
        ${cell("Windows instalado em",pc.install_date?fmtIso(pc.install_date):"")}
        ${cell("Último boot",pc.last_boot?fmtIso(pc.last_boot)+" ("+agoShort(pc.last_boot,now)+")":"")}
        ${cell("Modelo do PC",pc.system_model)}
        ${cell("Placa-mãe",pc.board)}${cell("BIOS",pc.bios)}
        ${cell("Processador",[pc.cpu,pc.cpu_cores&&pc.cpu_cores+" núcleos",pc.cpu_threads&&pc.cpu_threads+" threads"].filter(Boolean).join(" · "))}
        ${cell("Placa de vídeo",gpus.length?gpus.join(" | "):pc.gpu)}
        ${cell("Memória",pc.ram_gb?pc.ram_gb+" GB":"")}
        ${cell("UUID",pc.system_uuid)}
        ${cell("HWID banido",hwBan?"SIM — "+hwBan.reason:"Não",Boolean(hwBan))}
        ${cell("VPN",pc.vpn===true?"Sim":pc.vpn===false?"Não":"",pc.vpn===true)}
        ${cell("Velocidade da varredura",pc.scan_ms?(pc.scan_ms/1000).toFixed(1)+" s":"")}
        ${cell("Fuso horário",pc.timezone)}
        ${cell("Hidra AC",`v${d.app_version||"?"} · ${d.admin?"administrador":"sem administrador"} · pareado ${when(d.created_at)}`,!d.admin)}
        ${cell("IP do último sinal",d.last_ip)}
      </dl>`;
    const list=(title,items)=>items.length?`<div class="bh-hd-pc-list"><h4>${h(title)}</h4><ul>${items.map(x=>`<li>${x}</li>`).join("")}</ul></div>`:"";
    const disks=list("Discos",(pc.disks||[]).map(k=>h([k.model,k.size_gb&&k.size_gb+" GB",k.type].filter(Boolean).join(" · "))));
    const screens=list("Monitores",(pc.screens||[]).map(s=>h([s.name,s.resolution,s.hz&&s.hz+" Hz",s.primary&&"principal"].filter(Boolean).join(" · "))));
    const nets=list("Rede",(pc.adapters||[]).map(a=>`${h(a.name)}${a.vpn?' <span class="bh-hd-warn">VPN</span>':""}${a.up===false?" · desligado":""}`));
    const steam=list("Contas Steam",(pc.steam||[]).map(s=>`<code>steam:${h(s.id)}</code>${s.name?" · "+h(s.name):""}${s.last_login?" · último login "+h(fmtIso(s.last_login)):""}`));
    // Serviços: há quanto tempo cada um está rodando. Reiniciado há menos de 2 h = destaque.
    const svcs=(pc.services_start||[]).map(s=>{const t=Date.parse(s.started||"");const fresh=t&&now-t<2*36e5;
      return `<div${fresh?' data-warn="1"':""}><dt>${h(s.name)}</dt><dd>${s.state&&s.state!=="Running"&&s.state!=="rodando"?h(s.state):t?h(agoShort(s.started,now)):"—"}</dd></div>`;}).join("");
    const services=svcs?`<div class="bh-hd-pc-list"><h4>Serviços e processos do sistema (desde quando estão rodando)</h4><dl class="bh-hd-pc-grid bh-hd-pc-svcs">${svcs}</dl>
      <p class="bh-hd-sub">Em destaque: reiniciado há menos de 2 h. Quem limpa rastros costuma reiniciar DPS, PcaSvc, SysMain ou o Explorer pouco antes da telagem.</p></div>`:"";
    return `<section class="bh-hd-pc"><h3>${h(d.device_name||"PC")} <small>${d.online?"· conectado agora":"· último sinal "+h(when(d.last_seen))}</small></h3>
      ${sys}${services}<div class="bh-hd-pc-lists">${disks}${screens}${nets}${steam}</div>
      ${Object.keys(pc).length?"":'<p class="bh-hd-sub">O app ainda não mandou os detalhes do hardware: chegam quando o Hidra AC abrir de novo neste PC (versão 1.1 ou mais nova).</p>'}</section>`;
  }).join("");
  return panel("Informações do PC",cards||'<p class="bh-adm-empty">Nenhum PC conectado.</p>');
}

/** "Limpar histórico" de UM jogador (com LIMPAR digitado). Mantém PC pareado, banimento e assinaturas. */
function wipePlayerButton(session,discordId,back){
  return `<details class="bh-hd-wipe"><summary class="bh-btn" data-variant="ghost" data-size="sm">Limpar histórico</summary>
    <form method="post" action="/admin/hidra/limpar-jogador" class="bh-hd-wipe-form">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="discord_id" value="${h(discordId)}">
      <p>Apaga o histórico <b>só deste jogador</b>: alertas, prints, telagens e arquivos vistos. Não tem volta. O PC continua conectado e o banimento (se houver) continua.</p>
      <label>Digite <b>LIMPAR</b> para confirmar<input class="bh-input" name="confirmar" required autocomplete="off" pattern="[Ll][Ii][Mm][Pp][Aa][Rr]"></label>
      ${c.button({label:"Apagar o histórico deste jogador",variant:"danger",type:"submit",size:"sm"})}</form></details>`;
}

module.exports={pausedBanner,controls,playersTab,pcInfoPanel,wipePlayerButton};

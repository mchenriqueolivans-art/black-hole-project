"use strict";
/*
 * Telas do Hidra Ant Cheater (Hidra AC), dono 2026-12-01.
 *  - memberPage: /hidra — o jogador baixa o app, gera o código de pareamento e vê os PCs conectados.
 *  - adminPage:  /admin/hidra — ao vivo (por campeonato), alertas e banidos.
 *  - adminPlayer:/admin/hidra/jogador/:id — aparelhos, achados, prints e banimento de uma conta.
 * Toda decisão é da staff: o app só relata (ver src/hidra-ac.js).
 */
const c=require("./index");
const {assetUrl}=require("../../src/static-assets");
const store=require("../../src/store");
const hidra=require("../../src/hidra-ac");
const {findGame}=require("../../src/games");
const {html:h,fmtDayTime}=require("../../src/security");

const TZ="America/Sao_Paulo";
// Data curta do site ("10 Dez · 21:40"), nunca por extenso.
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString())||"—":"—";
function ago(ms,now=Date.now()){
  if(!ms)return "nunca";
  const s=Math.max(0,Math.round((now-Number(ms))/1000));
  if(s<60)return `há ${s} s`;
  if(s<3600)return `há ${Math.round(s/60)} min`;
  if(s<86400)return `há ${Math.round(s/3600)} h`;
  return when(ms);
}
const gameName=id=>id?(hidra.POLICY.games.find(g=>g.id===id)?.name||findGame(id)?.name||id):"—";

const CODE_LABEL={
  PROCESS_MATCH:"Programa suspeito aberto",WINDOW_MATCH:"Janela suspeita aberta",DRIVER_MATCH:"Driver suspeito carregado",
  MODULE_MATCH:"DLL suspeita dentro do jogo",MODULE_SUSPICIOUS_DIR:"DLL de pasta estranha dentro do jogo",
  GAME_MODULES_UNREADABLE:"Não deu para ler as DLLs do jogo",SERVICE_STOPPED:"Serviço obrigatório parado",
  SERVICE_DISABLED:"Serviço obrigatório desativado",PREFETCH_MATCH:"Programa suspeito usado nas últimas 24 h (Prefetch)",
  PREFETCH_EMPTY:"Prefetch apagado ou quase vazio",BAM_MATCH:"Programa suspeito usado nas últimas 24 h (BAM)",
  EVENTLOG_CLEARED:"Registros do Windows apagados",DEBUGGER:"Depurador no Hidra AC",SELF_TAMPER:"Hidra AC alterado",
  NOT_ADMIN:"Hidra AC sem administrador",DEVICE_MATCH:"Aparelho suspeito plugado (cabo)",DEVICE_CONNECTED:"Aparelho plugado durante a partida",
  DEVICE_REMOVED:"Aparelho removido durante a partida",DEVICE_MULTIPLE_MICE:"Mais de 2 mouses conectados",
  SERVICE_THREADS_SUSPENDED:"Serviço obrigatório congelado (finge que roda)",PREFETCH_DISABLED:"Prefetch desligado no registro",
  USN_JOURNAL_RESET:"Diário do disco (USN) apagado ou recriado",EVENTLOG_SERVICE_RESTART:"Log de eventos parado/reiniciado",
  TIME_CHANGED:"Relógio do PC alterado",DRIVER_SERVICE_INSTALLED:"Driver instalado recentemente",
  SECURITY_POSTURE:"Proteções do Windows (informativo)",INPUT_INJECTED:"Mouse/teclado simulado por programa",
  SERVICE_RESTORED:"Serviço religado pelo Hidra AC",SERVICE_TURNED_OFF_DURING_RUN:"Serviço desligado durante a partida",
  INJECTOR_IMPORTS:"Injetor",MASQUERADE:"Disfarce de programa conhecido",ELEVATED_PROCESS:"Rodando como administrador",
  WINDOW_HIDDEN_FROM_CAPTURE:"Janela escondida da captura de tela",OVERLAY_WINDOW:"Overlay por cima do jogo",
  GAME_HANDLE_ACCESS:"Programa com acesso à memória do jogo",MENU_PROBE:"Teste de menu (teclas de abrir cheat)",RULE_MATCH:"Regra",
  APP_UNOFFICIAL:"Hidra AC modificado (não é a versão oficial)",DEVICE_MISMATCH:"Sinal vindo de outro PC",
  APP_FLOOD:"App mandando dados demais",APP_UPLOAD_LOSS:"Prints não estão chegando",APP_SUSPENDED:"Hidra AC foi congelado (processo suspenso)",HEARTBEAT_GAP:"Hidra AC ficou sem falar com o site",
  APP_CLOSED_IN_GAME:"Fechou o Hidra AC com o jogo aberto",APP_SILENT_IN_GAME:"Hidra AC parou de responder com o jogo aberto",
  REPORT_FLAG:"Telagem",HASH_MATCH:"Arquivo de cheat já conhecido",STRING_MATCH:"Texto de cheat dentro de um executável",
  // v1.11: queda do Hidra, cabo de pânico e limpeza durante a análise.
  APP_KILLED:"Hidra AC encerrado à força",APP_CRASHED:"Hidra AC travou (erro do app)",PC_POWER_CUT:"PC desligou de repente (tomada/botão)",
  PC_SHUTDOWN:"PC desligado com o Hidra aberto",APP_TRACE_MISSING:"Registro da sessão do Hidra apagado",
  USB_PANIC:"Cabo/pendrive puxado logo antes do Hidra cair",APP_CLOSED_IN_REVIEW:"Fechou o Hidra AC durante a análise",
  APP_SILENT_IN_REVIEW:"Hidra AC caiu durante a análise",DEADMAN_TRIGGER:"Gatilho de pânico configurado no PC",USB_REMOVED_IN_REVIEW:"USB removido durante a análise",
  CLEANUP_BURST:"Rastros sendo apagados agora"
};
// Etiquetas curtas (como nas ferramentas de telagem): IMP injetor, MSQ disfarce, ELV elevado...
const TAG={INJECTOR_IMPORTS:"IMP",MASQUERADE:"MSQ",ELEVATED_PROCESS:"ELV",WINDOW_HIDDEN_FROM_CAPTURE:"HID",OVERLAY_WINDOW:"OVL",
  GAME_HANDLE_ACCESS:"ACC",HASH_MATCH:"HASH",STRING_MATCH:"STR",RULE_MATCH:"REGRA",REPORT_FLAG:"TEL",DEVICE_MATCH:"HW",USN_JOURNAL_RESET:"USN",
  APP_KILLED:"KILL",PC_POWER_CUT:"PWR",USB_PANIC:"USB",DEADMAN_TRIGGER:"PANIC",CLEANUP_BURST:"LIMP",USB_REMOVED_IN_REVIEW:"USB",APP_TRACE_MISSING:"RAST"};
const SEV_LABEL={high:"Grave",medium:"Médio",low:"Leve",info:"Info"};
const STATUS_LABEL={protegido:"Protegido",servicos:"Serviços desligados",alerta:"Alerta","sem-sinal":"Sem sinal",fechou:"Fechou o app"};
const sev=s=>`<span class="bh-hd-sev" data-sev="${h(s)}">${h(SEV_LABEL[s]||s)}</span>`;
const pill=st=>`<span class="bh-hd-pill" data-st="${h(st)}">${h(STATUS_LABEL[st]||st)}</span>`;

// ---- painel de download (dono, 2026-12-02) ------------------------------------------------------
// Só existe pelo link secreto postado no Discord (/hidra/baixar/<token>). Sem token, a mesma tela
// explica onde pegar o link. O código de pareamento sai da sala do campeonato, não daqui.
const LOGO=()=>`<img class="bh-dl-logo" src="${assetUrl("images/hidra-logo-roxa.webp")}" alt="Hidra Ant Cheater" width="390" height="360">`;
const ICON_WIN='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 5.2 10.2 4v7.3H3V5.2Zm0 13.6 7.2 1.2v-7.2H3v6Zm8.1 1.4L21 21.6v-8.8h-9.9v7.4Zm0-16.4v7.5H21V2.4l-9.9 1.4Z"/></svg>';
function downloadShell(inner){
  const body=`<div class="bh-dl"><div class="bh-dl-glow" aria-hidden="true"></div><div class="bh-wrap bh-dl-wrap">${inner}</div></div>`;
  return c.page({title:"Baixar Hidra AC",description:"Anti-cheat dos campeonatos BLACK HOLE.",body,styles:["hidra.css"]});
}
const STEPS=`<ol class="bh-dl-steps">
  <li><span>1</span><div><b>Abra o instalador</b><small>Ele pede permissão de administrador. Se o Windows mostrar “O Windows protegeu o computador”, clique em <b>Mais informações</b> e em <b>Executar assim mesmo</b>.</small></div></li>
  <li><span>2</span><div><b>Entre na sala do campeonato</b><small>Quando o campeonato começar, aparece no seu card o botão <b>Copiar código</b>. Só você vê.</small></div></li>
  <li><span>3</span><div><b>Cole o código no app</b><small>Pronto: o Hidra AC fica perto do relógio do Windows e trabalha sozinho.</small></div></li>
</ol>`;
function downloadPage({token="",inst=null}={}){
  if(!token){
    const invite=/^https:\/\/(discord\.gg|discord\.com\/invite)\/[\w-]{2,40}$/.test(String(process.env.DISCORD_INVITE_URL||""))?process.env.DISCORD_INVITE_URL:"";
    return downloadShell(`<section class="bh-dl-card">${LOGO()}
      <span class="bh-dl-eyebrow">Anti-cheat oficial dos campeonatos</span><h1>Hidra AC</h1>
      <p class="bh-dl-lead">O download fica no <b>Discord da BLACK HOLE</b>, no canal do anti-cheat. Abra o link de lá: ele traz você de volta para cá com o botão de baixar.</p>
      ${invite?`<a class="bh-dl-btn" href="${h(invite)}" rel="noopener" target="_blank"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.3 5.3A16.6 16.6 0 0 0 15.2 4l-.5 1a15.3 15.3 0 0 0-5.4 0l-.5-1a16.5 16.5 0 0 0-4.1 1.3C2 9.2 1.3 13 1.6 16.7a16.7 16.7 0 0 0 5 2.5l1.1-1.7a10.8 10.8 0 0 1-1.7-.8l.4-.3a11.8 11.8 0 0 0 11.2 0l.4.3-1.7.8 1.1 1.7a16.6 16.6 0 0 0 5-2.5c.4-4.3-.7-8-3.1-11.4ZM8.7 14.5c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"/></svg><span>Abrir o Discord da BLACK HOLE</span></a>`:""}
      <p class="bh-dl-note">Não baixe o Hidra AC de nenhum outro lugar.</p></section>`);
  }
  const ready=Boolean(inst);
  const mb=ready?Math.round(inst.size/1048576):0;
  return downloadShell(`<section class="bh-dl-card">${LOGO()}
    <span class="bh-dl-eyebrow">Anti-cheat oficial dos campeonatos</span><h1>Hidra AC</h1>
    <p class="bh-dl-lead">Deixe aberto durante as partidas. Ele confere o PC e mostra para a organização que você está jogando limpo.</p>
    ${ready?`<a class="bh-dl-btn" href="/hidra/baixar/${h(token)}/arquivo" download>${ICON_WIN}<span>Baixar para Windows<small>${inst.version?"Versão "+h(inst.version)+" · ":""}${mb} MB</small></span></a>`
      :'<p class="bh-dl-flash" role="status">O instalador ainda não foi publicado. Volte daqui a pouco.</p>'}
    <ul class="bh-dl-meta"><li>Windows 10 e 11 (64 bits)</li><li>Não mexe no jogo</li><li>Ninguém é banido sem revisão</li></ul>
    ${STEPS}
    ${ready&&inst.sha256?`<details class="bh-dl-sha"><summary>Conferir o arquivo (SHA-256)</summary><code>${h(inst.sha256)}</code></details>`:""}
    </section>`);
}

// ---- página do jogador ------------------------------------------------------------------------
function memberPage(session,{code="",expiresAt=0,error=""}={}){
  const ban=hidra.activeBan({discordId:session.userId});
  const devices=hidra.devicesFor(session.userId);
  const csrf=`<input type="hidden" name="csrf" value="${h(session.csrf)}">`;
  const list=devices.map(d=>`<li class="bh-hd-dev">
      <span class="bh-hd-dot" data-on="${d.online?"1":"0"}" aria-hidden="true"></span>
      <span class="bh-hd-dev-name"><b>${h(d.device_name||"PC")}</b><small>${d.online?"Conectado agora"+(d.game_id?" · "+h(gameName(d.game_id))+" aberto":""):"Último sinal "+h(ago(d.last_seen))} · versão ${h(d.app_version||"—")}</small></span>
      <form method="post" action="/hidra/desconectar">${csrf}<input type="hidden" name="device_id" value="${Number(d.id)}"><button class="bh-hd-ghost" type="submit">Desconectar</button></form>
    </li>`).join("");
  const codeBox=code?`<div class="bh-hd-code" role="status" aria-live="polite">
      <span>Digite no Hidra AC</span><b data-hidra-code>${h(code)}</b>
      <small>Vale até ${h(new Date(expiresAt).toLocaleTimeString("pt-BR",{timeZone:TZ,hour:"2-digit",minute:"2-digit"}))} e só funciona uma vez.</small></div>`:"";
  const body=`<div class="bh-hd">
  <div class="bh-wrap">
    <header class="bh-hd-head"><img class="bh-hd-logo" src="${assetUrl("images/hidra-logo-roxa.webp")}" alt="Hidra Ant Cheater" width="390" height="360"><span class="bh-hd-eyebrow">Anti-cheat dos campeonatos</span><h1>Hidra AC</h1>
      <p>Deixe o Hidra AC aberto durante as partidas do campeonato. Ele confere o seu PC e avisa a organização que você está jogando limpo.</p></header>
    ${error?`<p class="bh-hd-flash is-error" role="alert">${h(error)}</p>`:""}
    ${ban?`<p class="bh-hd-flash is-error" role="alert">Esta conta está banida do Hidra AC. Motivo: ${h(ban.reason)}. Para contestar, fale com a organização.</p>`:""}
    <div class="bh-hd-grid">
      <section class="bh-hd-card" aria-labelledby="hd-passos">
        <h2 id="hd-passos">Como conectar</h2>
        <ol class="bh-dl-steps">
          <li><span>1</span><div><b>Baixe e abra o Hidra AC</b><small>O app é entregue só no <b>Discord da BLACK HOLE</b>, no canal do anti-cheat. Ele pede permissão de administrador para conferir o PC.</small></div></li>
          <li><span>2</span><div><b>Copie o código na sala do campeonato</b><small>Quando o campeonato começar, aparece no seu card o botão <b>Copiar código</b>. Só você vê.</small>${codeBox}</div></li>
          <li><span>3</span><div><b>Abra o app e clique em Conectar</b><small>O Hidra AC já reconhece o código copiado. Depois ele fica perto do relógio do Windows e trabalha sozinho.</small></div></li>
        </ol>
      </section>
      <section class="bh-hd-card" aria-labelledby="hd-pcs">
        <h2 id="hd-pcs">Seus PCs conectados</h2>
        ${list?`<ul class="bh-hd-devs" role="list">${list}</ul>`:'<p class="bh-hd-empty">Nenhum PC conectado ainda.</p>'}
        <p class="bh-hd-small">Até 3 PCs por conta. Desconectar aqui desliga o app naquele PC.</p>
      </section>
    </div>
    <section class="bh-hd-card bh-hd-transp" aria-labelledby="hd-ve">
      <h2 id="hd-ve">O que o Hidra AC confere</h2>
      <ul>
        <li>Os 8 serviços do Windows exigidos nos campeonatos: PcaSvc, DPS, Data Usage, EventLog, SysMain, SSDPSRV, CDPSvc e DiagTrack. Se algum estiver desligado, o Hidra AC liga sozinho (e a organização fica sabendo que estava desligado).</li>
        <li>Programas, janelas e drivers de cheat conhecidos, e DLLs estranhas dentro do jogo.</li>
        <li>Rastros de uso recente de cheats e registros do Windows apagados. Para isso o app lê só os <b>nomes e datas</b> de programas e arquivos compactados executados, criados ou apagados recentemente (diário do disco, Prefetch, lixeira, Downloads), como na telagem das ligas.</li>
        <li>Aparelhos plugados que servem para trapacear (placas DMA, Cronus, KMBox e parecidos).</li>
        <li><b>Prints da tela</b> de tempos em tempos enquanto o app está aberto. Eles ficam guardados por 7 dias e só a organização vê.</li>
      </ul>
      <h2>O que ele não faz</h2>
      <ul>
        <li>Não mexe no jogo, não lê a memória do jogo e não instala driver.</li>
        <li>Não lê seus arquivos pessoais, conversas nem senhas.</li>
        <li>Ninguém é banido automaticamente: todo alerta é revisado por uma pessoa da organização.</li>
      </ul>
    </section>
  </div>
</div>`;
  return c.page({title:"Hidra AC",description:"Anti-cheat dos campeonatos BLACK HOLE.",body,styles:["hidra.css"],scripts:code?["ui/hidra-codigo.js"]:[]});
}

// ---- painel da staff --------------------------------------------------------------------------
function adminKit(){return require("./admin");}
const form=(session,action,fields,label,variant="ghost",back="")=>`<form method="post" action="${h(action)}" class="bh-hd-inline">${adminKit().csrf(session)}${back?`<input type="hidden" name="voltar" value="${h(back)}">`:""}${Object.entries(fields).map(([k,v])=>`<input type="hidden" name="${h(k)}" value="${h(String(v))}">`).join("")}${c.button({label,variant,type:"submit",size:"sm"})}</form>`;

function liveTab(session,tournamentId,back){
  const {panel,stat,table}=adminKit();
  const board=hidra.liveBoard({tournamentId});
  const now=Date.now();
  const count=st=>board.devices.filter(d=>d.status===st).length;
  const events=store.tournaments().filter(t=>t.status==="open"||t.status==="closed").slice(0,40);
  const picker=`<form method="get" action="/admin/hidra" class="bh-hd-filter"><label for="hd-t">Campeonato</label>
    <select class="bh-input" id="hd-t" name="torneio" data-hidra-autosubmit><option value="">Todos os PCs conectados</option>
    ${events.map(t=>`<option value="${Number(t.id)}"${Number(t.id)===tournamentId?" selected":""}>${h(t.title)}${t.status==="closed"?" · em andamento":""}</option>`).join("")}</select>
    <noscript><button class="bh-btn" type="submit">Filtrar</button></noscript></form>`;
  const rows=board.devices.map(d=>`<tr data-st="${h(d.status)}">
      <td><a href="/admin/hidra/jogador/${h(d.discord_id)}"><b>${h(d.name)}</b></a><small class="bh-hd-sub">${h(d.device_name)} · v${h(d.app_version||"?")}${d.monitors>1?` · <span class="bh-hd-warn">${d.monitors} monitores</span>`:""}${d.admin?"":" · sem admin"}</small></td>
      <td>${pill(d.status)}${d.debugger?' <span class="bh-hd-sev" data-sev="high">Depurador</span>':""}</td>
      <td>${h(gameName(d.game_id))}</td>
      <td>${d.servicesOff.length?`<span class="bh-hd-warn">${h(d.servicesOff.join(", "))}</span>`:"Todos ligados"}</td>
      <td>${d.open_alerts?`<a class="bh-hd-warn" href="/admin/hidra/jogador/${h(d.discord_id)}">${d.open_alerts} alerta(s)</a>`:"—"}</td>
      <td>${h(ago(d.last_seen,now))}${d.last_print?` · <a href="/admin/hidra/print/${Number(d.last_print)}" target="_blank" rel="noopener">último print</a>`:""}</td>
    </tr>`).join("");
  const missing=board.missing.length?panel("Inscritos sem o Hidra AC",`<ul class="bh-hd-missing">${board.missing.map(m=>`<li><a href="/admin/hidra/jogador/${h(m.discord_id)}">${h(m.name)}</a></li>`).join("")}</ul>`,
    {hint:"Jogadores deste campeonato que nunca conectaram o app. Cobre antes de começar a partida."}):"";
  const connect=`<p class="bh-hd-connect">Para conectar um PC: o jogador abre o Hidra AC e digita o código gerado na página <a href="/hidra">/hidra</a> (cada um gera o seu, logado com a própria conta). ${c.button({label:"Gerar código para o meu PC",href:"/hidra",variant:"ghost",size:"sm"})}</p>`;
  return `${picker}${connect}<div class="bh-adm-stats">${stat(board.devices.filter(d=>d.online).length,"conectados agora")}${stat(count("alerta"),"com alerta",count("alerta")?"warn":"")}
      ${stat(count("servicos"),"com serviço desligado",count("servicos")?"warn":"")}${stat(count("sem-sinal")+count("fechou"),"sem sinal ou fecharam o app",(count("sem-sinal")+count("fechou"))?"warn":"")}</div>
    ${panel("Ao vivo",table("PCs com o Hidra AC",'<th>Jogador</th><th>Situação</th><th>Jogo aberto</th><th>Serviços</th><th>Alertas</th><th>Último sinal</th>',rows,
      tournamentId?"Nenhum jogador deste campeonato conectou o Hidra AC.":"Nenhum PC conectado ainda. Para conectar: abra o Hidra AC no PC e digite o código gerado em blackholecup.com.br/hidra (menu Conectar PC).",6),
      {hint:"Tudo automático: o app confere o PC sozinho a cada 1 min (30 s com o jogo aberto, e na hora em que o jogo abre) e esta tela se atualiza a cada 10 s. Sem sinal = o app parou de responder há mais de 45 s (PC desligado, internet caiu ou fecharam à força).",flush:true})}
    ${missing}`;
}

const REASON_LABEL={periodico:"automático",achado:"por alerta",pedido:"pedido pela staff"};
/** Aba Telas: o último print de cada PC, como uma parede de câmeras (atualiza a cada 10 s). */
function screensTab(session,tournamentId,back){
  const {panel}=adminKit();
  const now=Date.now();
  const list=hidra.latestScreens({tournamentId,now});
  const cards=list.map(p=>`<li class="bh-hd-screen" data-on="${p.online?"1":"0"}">
      <a href="/admin/hidra/print/${Number(p.id)}" target="_blank" rel="noopener" class="bh-hd-screen-img"><img src="/admin/hidra/print/${Number(p.id)}" alt="Tela de ${h(p.name)}" loading="lazy" width="480" height="270">
        ${p.note==="tela-preta"?'<span class="bh-hd-screen-note">O jogo bloqueou a captura (tela preta)</span>':""}${p.hidden_windows>0?`<span class="bh-hd-screen-note">${Number(p.hidden_windows)} janela(s) escondida(s) do print</span>`:""}</a>
      <div class="bh-hd-screen-info"><span class="bh-hd-dot" data-on="${p.online?"1":"0"}" aria-hidden="true"></span>
        <a href="/admin/hidra/jogador/${h(p.discord_id)}"><b>${h(p.name)}</b></a>
        <small>${h(ago(p.created_at,now))} · ${h(REASON_LABEL[p.reason]||p.reason)}${p.game_id?" · "+h(gameName(p.game_id)):""}${p.monitors>1?` · ${Number(p.monitors)} monitores na imagem`:""}</small></div>
      ${p.online?"":'<small class="bh-hd-sub">Sem sinal</small>'}
    </li>`).join("");
  return panel("Telas dos jogadores",cards?`<ul class="bh-hd-screens">${cards}</ul>`:'<p class="bh-adm-empty">Nenhum print ainda. Os prints chegam sozinhos a cada 1 minuto enquanto o jogo do campeonato está aberto.</p>',
    {hint:"Último print de cada PC. Chegam sozinhos a cada 1 min com o jogo aberto, e na hora de um alerta grave. Clique para ampliar."});
}

/** Alerta que aponta para um arquivo já visto (com impressão digital): "Marcar arquivo como cheat". */
function markFileButton(session,f,back){
  const sha=require("../../src/hidra-assinaturas").shaForPath(f.device_id,f.detail);
  return sha?require("./hidra-assinaturas").markForm(session,sha,f.label||"Arquivo marcado como cheat",back,"Marcar arquivo como cheat (todos os PCs)"):"";
}

/** O que o app anotou sobre o print: tela preta, tecla do teste de menu, janelas que não aparecem na imagem. */
/** No teste de menu, o print que interessa é o da tecla que fez algo aparecer (não o mais próximo do alerta). */
function probePrint(prints,f){
  if(f.code!=="MENU_PROBE")return null;
  let d={};try{d=JSON.parse(f.data_json||"{}");}catch{d={};}
  const hit=(Array.isArray(d.keys)?d.keys:[]).find(k=>!k.sem_foco&&((k.new_windows||[]).length||(k.changed_windows||[]).length||Number(k.diff_pct)>3));
  if(!hit)return null;
  const at=Number(f.first_seen);
  return prints.filter(p=>p.note==="teste-menu: "+hit.key&&Number(p.created_at)<=at+10000&&Number(p.created_at)>=at-120000)
    .sort((a,b)=>Number(b.created_at)-Number(a.created_at))[0]||null;
}
/** Teste de menu: o print de CADA tecla testada (dono: "tirar print a cada teste de botão"), na ordem das teclas. */
function probePrints(prints,f){
  if(f.code!=="MENU_PROBE")return [];
  let d={};try{d=JSON.parse(f.data_json||"{}");}catch{d={};}
  const at=Number(f.first_seen);
  return (Array.isArray(d.keys)?d.keys:[]).filter(k=>!k.sem_foco&&k.key).map(k=>{
    const p=prints.filter(x=>x.note==="teste-menu: "+k.key&&Number(x.created_at)<=at+10000&&Number(x.created_at)>=at-120000)
      .sort((a,b)=>Number(b.created_at)-Number(a.created_at))[0];
    const hit=(k.new_windows||[]).length||(k.changed_windows||[]).length||Number(k.diff_pct)>3;
    return p?{key:String(k.key),print:p,hit:Boolean(hit)}:null;
  }).filter(Boolean);
}
function probeStrip(prints,f){
  const shots=probePrints(prints,f);
  if(!shots.length)return "";
  return `<ul class="bh-hd-probe-shots" aria-label="Print de cada tecla">${shots.map(s=>`<li${s.hit?' data-warn="1"':""}><a href="/admin/hidra/print/${Number(s.print.id)}" target="_blank" rel="noopener">
      <img src="/admin/hidra/print/${Number(s.print.id)}" alt="Print depois de apertar ${h(s.key)}" loading="lazy" width="160" height="90"><b>${h(s.key)}${s.hit?" · algo apareceu":""}</b></a></li>`).join("")}</ul>`;
}
function printNote(p){
  const out=[];
  if(p.note==="tela-preta")out.push("tela preta (o jogo bloqueou)");
  else if(/^teste-menu/.test(String(p.note||"")))out.push("teste de menu"+String(p.note).slice(10).replace(/^:\s*/," · tecla "));
  if(Number(p.hidden_windows)>0)out.push(Number(p.hidden_windows)+" janela(s) escondida(s) do print");
  return out.join(" · ");
}
/** Resultado do teste de menu, tecla por tecla (achado MENU_PROBE). */
function probeSummary(f){
  if(f.code!=="MENU_PROBE")return "";
  let d={};try{d=JSON.parse(f.data_json||"{}");}catch{d={};}
  const keys=Array.isArray(d.keys)?d.keys:[];
  if(!keys.length)return "";
  const win=w=>[w.exe||w.title||"janela",w.exe&&w.title&&"título \""+w.title+"\"",w.class&&"classe "+w.class,w.signature&&"assinatura "+w.signature,
    w.hidden&&"escondida do print",w.path&&"em "+w.path].filter(Boolean).join(", ");
  const rows=keys.map(k=>{
    // Sem foco no jogo o app não aperta a tecla (não arrisca apertar Delete em outra janela): não é resultado limpo.
    if(k.sem_foco)return `<li><b>${h(k.key||"?")}</b>: não testada — o jogo não estava em primeiro plano</li>`;
    const news=(k.new_windows||[]).map(win),changed=(k.changed_windows||[]).map(win);
    const hit=news.length||changed.length||Number(k.diff_pct)>3;
    return `<li${hit?' data-warn="1"':""}><b>${h(k.key||"?")}</b>: ${h([news.length?"janela nova: "+news.join(" | "):"",changed.length?"janela mudou: "+changed.join(" | "):"",
      "tela mudou "+Number(k.diff_pct||0).toLocaleString("pt-BR")+"%"+(Number(k.diff_pct)>3?" (voltou a "+Number(k.closed_diff_pct||0).toLocaleString("pt-BR")+"% ao apertar de novo)":"")].filter(Boolean).join(" · "))}</li>`;}).join("");
  // App 1.7.0 (protocolo v1.9): se a tela "Conectando o computador ao sistema" apareceu e se o jogador ficou sem mouse/teclado.
  const COVER={mostrada:"apareceu",desligada:"saiu no meio (o jogo perdeu o foco ou bateu o teto de 30 s)",sem_cobertura:"não apareceu"};
  const LOCK={ativo:"mouse e teclado bloqueados",teto_30s:"bloqueio solto pelo teto de 30 s",sem_bloqueio:"sem bloqueio (app sem administrador)"};
  const extra=[d.cobertura&&"Tela do Hidra: "+(COVER[d.cobertura]||d.cobertura),d.bloqueio&&(LOCK[d.bloqueio]||d.bloqueio)].filter(Boolean).join(" · ");
  return `<ul class="bh-hd-probe">${rows}</ul>${extra?`<p class="bh-hd-sub">${h(extra)}</p>`:""}`;
}

function findingRows(session,list,back,{showPlayer=true}={}){
  return list.map(f=>`<li class="bh-hd-find" data-sev="${h(f.severity)}">
      <div class="bh-hd-find-head">${sev(f.severity)}${TAG[f.code]?`<span class="bh-hd-tag">${TAG[f.code]}</span>`:""}<b>${h(CODE_LABEL[f.code]||f.code)}</b>${f.label?`<span>· ${h(f.label)}</span>`:""}
        ${f.status!=="open"?`<span class="bh-hd-sub">· ${f.status==="dismissed"?"descartado":"confirmado"}${f.note?": “"+h(f.note)+"”":""}</span>`:""}</div>
      ${f.detail?`<code class="bh-hd-detail">${h(f.detail)}</code>`:""}${probeSummary(f)}
      <p class="bh-hd-sub">${showPlayer?`<a href="/admin/hidra/jogador/${h(f.discord_id)}">${h(f.name)}</a> · `:""}${h(f.device_name||"PC")}${f.game_id?" · "+h(gameName(f.game_id)):""} · ${h(when(f.first_seen))}${f.hits>1?` · visto ${Number(f.hits)}× até ${h(when(f.last_seen))}`:""}</p>
      <div class="bh-hd-actions">${f.status==="open"
        ?form(session,"/admin/hidra/achado",{id:f.id,acao:"dismiss"},"Descartar (falso alarme)","ghost",back)+form(session,"/admin/hidra/achado",{id:f.id,acao:"confirm"},"Confirmar","danger",back)+markFileButton(session,f,back)
        :form(session,"/admin/hidra/achado",{id:f.id,acao:"reopen"},"Reabrir","ghost",back)}</div>
    </li>`).join("");
}

function adminPage(session,{tab="",tournamentId=null,q="",rules={},auditType=""}={}){
  const J=require("./hidra-jogadores");
  const {shell,panel,table,tabsNav}=adminKit();
  const alerts=hidra.findings({status:"open"});
  const banned=hidra.bans();
  const tabs=[["ao-vivo","Ao vivo"],["jogadores","Jogadores"],["telas","Telas"],["alertas","Alertas",alerts.length],["banidos","Banidos",banned.length],["acoes","Ações"],["regras","Regras"],["assinaturas","Assinaturas"],["auditoria","Auditoria"]];
  const current=tabs.some(([k])=>k===tab)?tab:"ao-vivo";
  const back="/admin/hidra"+(current==="ao-vivo"?(tournamentId?"?torneio="+tournamentId:""):"?aba="+current+(current==="telas"&&tournamentId?"&torneio="+tournamentId:""));
  let content="";
  if(current==="ao-vivo")content=liveTab(session,tournamentId,back);
  else if(current==="telas")content=screensTab(session,tournamentId,back);
  else if(current==="jogadores")content=J.playersTab(session,q,back);
  else if(current==="regras")content=require("./hidra-regras").rulesTab(session,back,rules);
  else if(current==="assinaturas")content=require("./hidra-assinaturas").signaturesTab(session,back);
  else if(current==="auditoria")content=J.auditTab(session,{only:["acoes","acessos"].includes(auditType)?auditType:""});
  else if(current==="acoes")content=actionsTab(session,back);
  else if(current==="alertas")content=panel("Alertas abertos",alerts.length?`<ul class="bh-hd-finds">${findingRows(session,alerts,back)}</ul>`:'<p class="bh-adm-empty">Nenhum alerta aberto.</p>',
    {hint:"Só aparecem alertas médios e graves. Descartar = falso alarme (ex.: programa legítimo). Confirmar não bane: o banimento é feito na página do jogador."});
  else content=panel("Banidos do Hidra AC",table("Banidos",'<th>Jogador</th><th>Motivo</th><th>Desde</th><th>Ação</th>',banned.map(b=>`<tr>
      <td><a href="/admin/hidra/jogador/${h(b.discord_id)}">${h(b.name)}</a></td><td>${h(b.reason)}</td><td>${h(when(b.created_at))}</td>
      <td>${form(session,"/admin/hidra/desbanir",{discord_id:b.discord_id},"Tirar banimento","ghost",back)}</td></tr>`).join(""),"Ninguém banido.",4),
    {hint:"O banimento pega a conta e os PCs dela (basta 2 das 3 peças do PC baterem). Tirar o banimento libera os dois.",flush:true});
  const TITLES={"ao-vivo":["Ao vivo","Quem está protegido agora, quem está com alerta e quem está sem sinal."],telas:["Telas","O último print de cada jogador, atualizado sozinho."],
    alertas:["Alertas"+(alerts.length?" ("+alerts.length+")":""),"O que o Hidra AC achou e ainda precisa de revisão."],banidos:["Banidos","Contas e PCs banidos do Hidra AC."],
    regras:["Regras","Escreva regras que juntam sinais fracos em alertas fortes. Valem para todos os PCs na hora."],
    jogadores:["Jogadores","Todo mundo que já usou o Hidra AC. Clique num jogador para ver o PC e o histórico."],
    auditoria:["Auditoria","Quem da staff fez o quê no Hidra AC e quem abriu os dados de cada jogador."],
    acoes:["Ações","Todos os botões do Hidra AC num lugar só: teste de menu, parar a análise e apagar dados."],
    assinaturas:["Assinaturas","O que o Hidra AC reconhece como cheat. Cada arquivo marcado passa a ser acusado em qualquer PC, mesmo renomeado."]};
  content=J.pausedBanner()+content;
  return shell(session,"hidra-"+current,{title:TITLES[current][0],pageTitle:"Hidra AC · "+TITLES[current][0],lead:TITLES[current][1],
    content,styles:["hidra.css"],scripts:current==="ao-vivo"||current==="telas"?["ui/hidra-painel.js"]:[]});
}

/*
 * Aba Ações (dono, 2026-12-02: "uma aba só de botões e tirar esses botões de lugares aleatórios").
 * Botões que agem sobre um alerta (Confirmar/Descartar) ou um banido da lista continuam ao lado dele.
 */
const MENU_HINT="Com o jogo aberto, o app aperta sozinho as teclas mais usadas para abrir menu de cheat, tira um print a cada tecla e avisa se apareceu janela nova. Enquanto testa, o jogador vê a tela do Hidra \"Conectando o computador ao sistema\" e fica sem mouse e teclado por alguns segundos (app 1.7.0 ou mais novo). O resultado chega nos Avisos do jogador.";
function menuButton(session,x,back){
  if(x.revoked_at||!x.online)return '<span class="bh-hd-sub">PC desligado ou sem sinal</span>';
  if(x.command==="teste-menu")return '<span class="bh-hd-sub">Teste de menu pedido… (roda quando o jogo estiver aberto e na frente)</span>';
  return form(session,"/admin/hidra/comando",{device_id:x.id,comando:"teste-menu"},"Teste de menu","primary",back);
}
function actionsTab(session,back){
  const J=require("./hidra-jogadores");
  const {panel,table}=adminKit();
  const online=hidra.liveBoard({}).devices.filter(d=>d.online);
  const rows=online.map(d=>`<tr><td><a href="/admin/hidra/jogador/${h(d.discord_id)}"><b>${h(d.name)}</b></a><small class="bh-hd-sub">${h(d.device_name||"PC")} · v${h(d.app_version||"?")}</small></td>
      <td>${h(gameName(d.game_id))}</td><td>${menuButton(session,d,back)}</td></tr>`).join("");
  const paused=hidra.isPaused();
  return panel("Teste de menu (revelar cheat escondido)",table("PCs conectados agora",'<th>Jogador</th><th>Jogo aberto</th><th></th>',rows,"Nenhum PC conectado agora.",3),{hint:MENU_HINT,flush:true})
    +panel("Análise",`<p>${paused?"<b>Parada.</b> Os apps não conferem os PCs, não tiram prints nem fazem telagem.":"<b>Rodando.</b> Os apps conferem os PCs, tiram prints com o jogo aberto e fazem telagem."}</p>${J.pauseForm(session,back)}`,
      {hint:"Parar a análise serve para manutenção ou teste. Para o jogador continua aparecendo \"Protegido\"."})
    +panel("Apagar dados",J.wipeAllForm(session,back),{hint:"Apaga alertas, prints, telagens e arquivos vistos de todos os jogadores. Para apagar de um jogador só, use a aba Ações na página dele."});
}

// ---- página do jogador (dono, 2026-12-02): abas Linha do tempo (registro com horário), Prints, Avisos e PC ----
const SEV_TAG={high:"GRAVE",medium:"MÉDIO",low:"LEVE",info:"INFO"};
const clock=new Intl.DateTimeFormat("pt-BR",{timeZone:TZ,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
/** "02/12 00:27:12" no horário de Brasília. */
function stamp(ms){
  const p=Object.fromEntries(clock.formatToParts(new Date(Number(ms))).map(x=>[x.type,x.value]));
  return `${p.day}/${p.month} ${p.hour==="24"?"00":p.hour}:${p.minute}:${p.second}`;
}
/** "14:32" no horário de Brasília. */
const hhmm=ms=>stamp(ms).slice(6,11);

// v1.11 (dono, 2026-12-02): análise de screenshare. Enquanto dura, o app vigia mais de perto (varredura a cada 10 s,
// prints sem jogo, cabo USB e limpeza na hora) e Hidra fechado/caído ou rastro apagado viram grave.
const REVIEW_HINT="Aperte quando chamar o jogador para a análise (screenshare). Por 30 min o Hidra confere o PC a cada 10 s, tira prints mesmo sem jogo e vigia cabo USB e limpeza de rastros na hora. Se o Hidra for fechado, cair, o PC desligar ou rastros forem apagados nesse tempo, vira aviso grave. O jogador não é avisado. Mandar teste de menu ou print também abre 20 min de análise, e depois de um banimento todos os PCs conectados ficam 15 min em análise.";
function reviewBox(session,d,back){
  const r=d.review;
  if(r)return `<p class="bh-hd-flash">Em análise desde ${h(hhmm(r.from))} até ${h(hhmm(r.until))}${r.by==="banimento"?" (aberta pelo banimento de outro jogador)":""}.</p>`
    +form(session,"/admin/hidra/analise",{discord_id:d.discord_id,acao:"iniciar"},"Reiniciar 30 min","primary",back)
    +form(session,"/admin/hidra/analise",{discord_id:d.discord_id,acao:"encerrar"},"Encerrar análise","ghost",back);
  if(!d.devices.some(x=>!x.revoked_at))return '<p class="bh-adm-empty">O jogador não tem PC conectado ao Hidra AC.</p>';
  return form(session,"/admin/hidra/analise",{discord_id:d.discord_id,acao:"iniciar"},"Iniciar análise (30 min)","primary",back);
}
/** Print tirado perto do momento de um aviso (até 3 min depois, ou 1 min antes); prefere o do alerta. */
function printNear(prints,ms){
  let best=null,score=Infinity;
  for(const p of prints){
    const d=Number(p.created_at)-Number(ms);
    if(d<-60000||d>180000)continue;
    const sc=Math.abs(d)-(p.reason==="achado"?60000:0);
    if(sc<score){score=sc;best=p;}
  }
  return best;
}
/** Tudo o que aconteceu com a conta, em ordem de horário. */
function timeline(d,reports){
  const ev=[];
  for(const x of d.devices){
    ev.push({at:x.created_at,sev:"info",text:`Pareou o PC ${x.device_name||"PC"}`,detail:`app v${x.app_version||"?"}`});
    if(x.revoked_at)ev.push({at:x.revoked_at,sev:"medium",text:`PC ${x.device_name||"PC"} desconectado pela staff`,detail:""});
    else if(!x.online&&x.last_seen)ev.push({at:x.last_seen,sev:"medium",text:`Último sinal do PC ${x.device_name||"PC"}`,detail:"app fechado, PC desligado ou sem internet"});
    if(x.review_from&&x.review_until)ev.push({at:x.review_from,sev:"info",text:`Análise da staff no PC ${x.device_name||"PC"}`,
      detail:`até ${hhmm(x.review_until)}${x.review_by==="banimento"?" · aberta pelo banimento de outro jogador":""}`});
  }
  for(const f of d.findings){
    ev.push({at:f.first_seen,sev:f.severity,text:CODE_LABEL[f.code]||f.code,detail:[f.label,f.detail].filter(Boolean).join(" · ")+(f.hits>1?` · visto ${Number(f.hits)}× até ${stamp(f.last_seen)}`:""),
      print:printNear(d.prints,f.first_seen),tab:"avisos"});
    if(f.status!=="open"&&f.decided_at)ev.push({at:f.decided_at,sev:"info",text:`Staff ${f.status==="dismissed"?"descartou":"confirmou"}: ${CODE_LABEL[f.code]||f.code}`,detail:f.note||""});
  }
  for(const p of d.prints)ev.push({at:p.created_at,sev:"info",text:p.reason==="achado"?"Print do alerta":p.reason==="pedido"?"Print pedido pela staff":"Print automático",
    detail:[p.game_id?gameName(p.game_id):"",p.monitors>1?`${Number(p.monitors)} monitores`:"",printNote(p)].filter(Boolean).join(" · "),print:p});
  for(const r of reports){const s=r.summary||{};ev.push({at:r.created_at,sev:s.flags?(s.high?"high":"medium"):"info",text:"Telagem do PC",
    detail:s.flags?`${Number(s.flags)} suspeito(s)`:"sem destaques",href:"/admin/hidra/telagem/"+Number(r.id)});}
  if(d.ban)ev.push({at:d.ban.created_at,sev:"high",text:"Banido pela staff",detail:d.ban.reason||""});
  return ev.filter(e=>Number(e.at)>0).sort((a,b)=>Number(a.at)-Number(b.at));
}

// ---- aba Discord (dono, 2026-12-02): ID, nomes e servidores do jogador, para achar servidor de cheat ----
const sqlTime=t=>t?when(Date.parse(String(t).replace(" ","T")+(/[zZ]|[+-]\d\d:?\d\d$/.test(String(t))?"":"Z"))):"—";
function discordTab(session,d,dc,back){
  const {panel,table}=adminKit();
  const a=dc.account;
  const avatar=require("../../src/community").avatarUrl({discord_id:d.discord_id,avatar_hash:a?.avatar_hash});
  const age=dc.discord_created_at?Math.floor((Date.now()-dc.discord_created_at)/86400000):0;
  const facts=[
    ["ID do Discord",`<code class="bh-hd-detail">${h(d.discord_id)}</code>`],
    ["Nome de exibição",h(a?.display_name||d.name||"—")],
    ["Usuário",a?.username?"@"+h(a.username):"—"],
    ["Conta do Discord criada",dc.discord_created_at?`${h(when(dc.discord_created_at))} <small class="bh-hd-sub">(${age} dia(s))</small>${age<30?' <span class="bh-hd-sev" data-sev="medium">CONTA NOVA</span>':""}`:"—"],
    ["No site desde",h(sqlTime(a?.site_since))],
    ["Último login",h(sqlTime(a?.last_login))]
  ].map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  const who=`<div class="bh-hd-dc-head">${avatar?`<img src="${h(avatar)}" alt="" width="72" height="72" loading="lazy">`:""}<dl class="bh-hd-dc-facts">${facts}</dl></div>`;
  const icon=g=>g.icon?`<img src="https://cdn.discordapp.com/icons/${h(g.guild_id)}/${h(g.icon)}.webp?size=64" alt="" width="32" height="32" loading="lazy">`:`<span class="bh-hd-dc-noicon">${h(String(g.name).slice(0,1).toUpperCase())}</span>`;
  const rows=dc.guilds.map(g=>`<tr${g.bad?' data-sev="high"':g.keyword?' data-sev="medium"':""}>
      <td><span class="bh-hd-dc-guild">${icon(g)}<span><b>${h(g.name)}</b><small class="bh-hd-sub">${h(g.guild_id)}${g.owner?" · dono do servidor":""}</small></span></span></td>
      <td>${g.bad?`<span class="bh-hd-sev" data-sev="high">MARCADO COMO CHEAT</span>${g.bad_note?`<small class="bh-hd-sub">${h(g.bad_note)}</small>`:""}`:g.keyword?`<span class="bh-hd-sev" data-sev="medium">nome com “${h(g.keyword)}”</span>`:"—"}</td>
      <td class="is-num">${Number(g.others)}</td>
      <td>${g.bad?form(session,"/admin/hidra/servidor",{guild_id:g.guild_id,acao:"desmarcar"},"Desmarcar","ghost",back)
        :form(session,"/admin/hidra/servidor",{guild_id:g.guild_id,acao:"marcar"},"Marcar como cheat","danger",back)}</td></tr>`).join("");
  const synced=a?.guilds_synced_at?`Lista do login de ${when(a.guilds_synced_at)}.`:"Ainda sem lista: aparece quando o jogador entrar de novo no site com o Discord.";
  const n=dc.counts;
  const summary=`<p class="bh-hd-sub">${n.total} servidor(es) · <b>${n.bad}</b> marcado(s) como cheat · <b>${n.keyword}</b> com nome suspeito. ${h(synced)}</p>`;
  return panel("Conta do Discord",who,{hint:"Dados que o próprio Discord entrega no login. Conta criada há poucos dias pode ser conta secundária (smurf) de quem já foi banido."})
    +panel("Servidores em que ele está",summary+table("Servidores do Discord",'<th>Servidor</th><th>Pista</th><th class="is-num">Outros jogadores do site</th><th></th>',rows,"Nenhum servidor guardado ainda.",4),
      {hint:"Marcar como cheat vale para todos: o servidor aparece em vermelho em qualquer jogador que esteja nele. Nome suspeito é só pista (ex.: servidor de macro de mouse). Estar num servidor não é prova: nada aqui bane ou alerta sozinho.",flush:true});
}

function adminPlayer(session,discordId,{tab=""}={}){
  const {shell,panel,table}=adminKit();
  const d=hidra.playerDetail(discordId);
  const base="/admin/hidra/jogador/"+d.discord_id;
  const now=Date.now();
  const TABS=[["tempo","Linha do tempo"],["prints","Prints"],["avisos","Avisos"],["pc","PC"],["discord","Discord"],["acoes","Ações"]];
  const dc=require("../../src/hidra-discord").forPlayer(d.discord_id);
  const current=TABS.some(([k])=>k===tab)?tab:"tempo";
  const back=base+(current==="tempo"?"":"?aba="+current);
  const reports=require("../../src/hidra-telagem").reportsFor(d.discord_id);
  const events=timeline(d,reports);
  const alerts=d.findings.filter(f=>f.severity==="high"||f.severity==="medium").sort((a,b)=>Number(b.first_seen)-Number(a.first_seen)); // mais recente primeiro
  const counts={tempo:events.length,prints:d.prints.length,avisos:alerts.filter(f=>f.status==="open").length||alerts.length,pc:d.devices.filter(x=>!x.revoked_at).length,discord:dc.counts.bad+dc.counts.keyword||dc.counts.total};
  const tabsHtml=`<nav class="bh-hd-ptabs" aria-label="Seções do jogador">${TABS.map(([k,t])=>`<a href="${base}${k==="tempo"?"":"?aba="+k}"${k===current?' aria-current="page"':""}>${h(t)}${k in counts?`<span>${Number(counts[k])}</span>`:""}</a>`).join("")}</nav>`;
  const live=d.devices.find(x=>!x.revoked_at&&x.online)||null;
  const pc=d.devices.find(x=>!x.revoked_at)||null;
  // Botões do jogador ficam na aba Ações (dono, 2026-12-02); no topo só Voltar e Marcar como cheater.
  const lead=`Discord ${d.discord_id}${pc?" · "+(pc.device_name||"PC"):""}${live&&live.game_id?" · "+gameName(live.game_id):""} · ${d.ban?"banido":live?"online agora":pc?"último sinal "+ago(pc.last_seen,now):"nunca conectou"}${d.review?" · em análise até "+hhmm(d.review.until):""}`;
  let content="";
  if(current==="tempo"){
    const shown=events.slice(-300);
    const lines=shown.map(e=>`<li data-sev="${h(e.sev)}"><time>[${h(stamp(e.at))}]</time> <b class="bh-hd-log-sev">${h(SEV_TAG[e.sev]||"INFO")}</b> <span class="bh-hd-log-text">${h(e.text)}</span>${e.detail?` <span class="bh-hd-log-detail">— ${h(e.detail)}</span>`:""}${e.print?` <a href="/admin/hidra/print/${Number(e.print.id)}" target="_blank" rel="noopener">ver print</a>`:""}${e.href?` <a href="${h(e.href)}">abrir</a>`:""}</li>`).join("");
    content=panel("Linha do tempo",lines?`<ol class="bh-hd-log">${lines}</ol>`:'<p class="bh-adm-empty">Nada registrado ainda.</p>',
      {hint:`Tudo o que aconteceu com esta conta, com horário de Brasília (o mais recente embaixo).${events.length>shown.length?` Mostrando os últimos ${shown.length} de ${events.length}.`:""} Prints e telagens ficam 7 dias.`});
  }else if(current==="prints"){
    const cards=d.prints.map(p=>`<li><a href="/admin/hidra/print/${Number(p.id)}" target="_blank" rel="noopener"><img src="/admin/hidra/print/${Number(p.id)}" alt="Print de ${h(stamp(p.created_at))}" loading="lazy" width="320" height="180"><b class="bh-hd-shot-time">${h(stamp(p.created_at))}</b></a>
      <small>${h(REASON_LABEL[p.reason]||p.reason)}${p.game_id?" · "+h(gameName(p.game_id)):""}${p.monitors>1?` · ${Number(p.monitors)} monitores`:""}${printNote(p)?" · "+h(printNote(p)):""}</small></li>`).join("");
    content=panel("Prints (últimos 7 dias)",cards?`<ul class="bh-hd-prints bh-hd-prints--big">${cards}</ul>`:'<p class="bh-adm-empty">Nenhum print guardado.</p>',
      {hint:"Automáticos a cada 1 min com o jogo aberto e na hora de um alerta grave. Clique para ampliar."});
  }else if(current==="avisos"){
    const rows=alerts.map(f=>{const p=probePrint(d.prints,f)||printNear(d.prints,f.first_seen);
      return `<li class="bh-hd-aviso" data-sev="${h(f.severity)}"><div class="bh-hd-aviso-text">
        <div class="bh-hd-aviso-top">${sev(f.severity)}<time>${h(stamp(f.first_seen))}</time>${f.status!=="open"?`<span class="bh-hd-sub">${f.status==="dismissed"?"descartado":"confirmado"}${f.note?": “"+h(f.note)+"”":""}</span>`:""}</div>
        <b>${h(CODE_LABEL[f.code]||f.code)}</b>${f.label?`<span class="bh-hd-sub">${h(f.label)}</span>`:""}
        ${f.detail?`<code class="bh-hd-detail">${h(f.detail)}</code>`:""}${probeSummary(f)}${probeStrip(d.prints,f)}
        <p class="bh-hd-sub">${h(f.device_name||"PC")}${f.game_id?" · "+h(gameName(f.game_id)):""}${f.hits>1?` · visto ${Number(f.hits)}× até ${h(stamp(f.last_seen))}`:""}</p>
        <div class="bh-hd-actions">${f.status==="open"
          ?form(session,"/admin/hidra/achado",{id:f.id,acao:"confirm"},"Confirmar","danger",back)+form(session,"/admin/hidra/achado",{id:f.id,acao:"dismiss"},"Descartar (falso alarme)","ghost",back)+markFileButton(session,f,back)
          :form(session,"/admin/hidra/achado",{id:f.id,acao:"reopen"},"Reabrir","ghost",back)}</div></div>
        ${p?`<a class="bh-hd-aviso-shot" href="/admin/hidra/print/${Number(p.id)}" target="_blank" rel="noopener"><img src="/admin/hidra/print/${Number(p.id)}" alt="Print do momento" loading="lazy" width="320" height="180"><b class="bh-hd-shot-time">${h(stamp(p.created_at))} · print do momento</b></a>`
          :'<span class="bh-hd-aviso-shot is-empty">Sem print deste momento</span>'}</li>`;}).join("");
    content=panel("Avisos",rows?`<ul class="bh-hd-avisos">${rows}</ul>`:'<p class="bh-adm-empty">Nenhum aviso médio ou grave.</p>',
      {hint:"Avisos médios e graves, com o print tirado no momento. Confirmar não bane: para banir, use \"Marcar como cheater\" no topo."});
  }else if(current==="discord"){
    content=discordTab(session,d,dc,back);
  }else if(current==="acoes"){
    const pcs=d.devices.filter(x=>!x.revoked_at).map(x=>`<tr><td><b>${h(x.device_name||"PC")}</b><small class="bh-hd-sub">v${h(x.app_version||"?")}</small></td>
      <td>${h(gameName(x.online?x.game_id:null))}</td><td>${menuButton(session,x,back)}</td></tr>`).join("");
    const banBox=d.ban
      ?`<p class="bh-hd-flash is-error">Banido desde ${h(when(d.ban.created_at))}. Motivo: ${h(d.ban.reason)}</p>${form(session,"/admin/hidra/desbanir",{discord_id:d.discord_id},"Tirar banimento","ghost",back)}`
      :`<form method="post" action="/admin/hidra/banir" class="bh-hd-ban">${adminKit().csrf(session)}<input type="hidden" name="discord_id" value="${h(d.discord_id)}"><input type="hidden" name="voltar" value="${h(back)}">
          <label for="hd-motivo">Motivo (o jogador vê)</label><input class="bh-input" id="hd-motivo" name="motivo" required minlength="3" maxlength="200" placeholder="Ex.: Cheat Engine aberto durante a final">
          ${c.button({label:"Banir conta e PCs",variant:"danger",type:"submit"})}</form>`;
    content=panel("Análise (screenshare)",reviewBox(session,d,back),{hint:REVIEW_HINT})
      +panel("Teste de menu (revelar cheat escondido)",table("PCs do jogador",'<th>PC</th><th>Jogo aberto</th><th></th>',pcs,"Nenhum PC conectado.",3),{hint:MENU_HINT,flush:true})
      +`<div id="banimento">${panel("Banimento",banBox,{hint:"Bane a conta e os PCs já pareados por ela. Revise os prints e avisos antes. Dá para desfazer."})}</div>`
      +panel("Apagar dados deste jogador",require("./hidra-jogadores").wipePlayerButton(session,d.discord_id,back),{hint:"Apaga alertas, prints, telagens e arquivos vistos só deste jogador. O PC continua conectado."});
  }else{
    const devices=d.devices.map(x=>`<tr>
      <td><b>${h(x.device_name||"PC")}</b><small class="bh-hd-sub">v${h(x.app_version||"?")} · pareado ${h(when(x.created_at))}${x.revoked_at?" · desconectado":""}</small></td>
      <td>${x.revoked_at?"—":x.online?"Conectado":"Último sinal "+h(ago(x.last_seen,now))}</td>
      <td>${h(gameName(x.online?x.game_id:null))}</td>
      <td>${x.services.length?x.services.map(s=>`<span class="${s.running?"":"bh-hd-warn"}">${h(s.name)}${s.running?"":" ("+(s.start==="disabled"?"desativado":"parado")+")"}</span>`).join(", "):"—"}</td>
    </tr>`).join("");
    const J=require("./hidra-jogadores");
    content=J.pcInfoPanel(d.devices)+`${panel("PCs",table("PCs do jogador",'<th>PC</th><th>Situação</th><th>Jogo</th><th>Serviços</th>',devices,"Nunca conectou o Hidra AC.",4),{hint:"Teste de menu, banimento e apagar dados ficam na aba Ações.",flush:true})}
      ${require("./hidra-assinaturas").filesPanel(session,d.discord_id,back)}
      ${panel("Telagem (últimos 7 dias)",telagemList(d.discord_id),{hint:"Relatórios de rastros do PC (diário do disco, Prefetch, BAM, lixeira, downloads, logs de jogo). Saem sozinhos ao abrir o app e quando o jogo abre.",flush:true})}`;
  }
  content=require("./hidra-jogadores").pausedBanner()+content;
  // Tela cheia sem o menu lateral, só "Voltar" e "Marcar como cheater" ao lado do nome (dono, 2026-12-02).
  // Banir pede motivo: o botão leva ao painel Banimento da aba Ações, que continua sendo onde o ban é feito.
  const actions=c.button({label:"← Voltar",href:"/admin/hidra?aba=jogadores",variant:"ghost",size:"sm"})
    +(d.review&&!d.ban?`<span class="bh-hd-sev" data-sev="medium">Em análise até ${h(hhmm(d.review.until))}</span>`:"")
    +(d.ban?`<span class="bh-hd-sev" data-sev="high">Banido</span>`
      :c.button({label:"Marcar como cheater",href:base+"?aba=acoes#banimento",variant:"danger",size:"sm"}));
  return shell(session,"hidra-jogadores",{title:d.name,pageTitle:"Hidra AC · "+d.name,crumbs:[["Hidra AC","/admin/hidra"],["Jogadores","/admin/hidra?aba=jogadores"],[d.name]],
    lead,actions,tabs:tabsHtml,content,styles:["hidra.css"],side:false});
}

/** Lista dos relatórios de telagem de uma conta (página do jogador no painel). */
function telagemList(discordId){
  const {table}=adminKit();
  const telagem=require("../../src/hidra-telagem");
  const REASON={inicio:"ao abrir o app",jogo:"jogo abriu",pedido:"pedido pela staff"};
  const rows=telagem.reportsFor(discordId).map(r=>{const s=r.summary||{},c=s.counts||{};
    const total=Object.values(c).reduce((a,b)=>a+Number(b||0),0);
    return `<tr><td><a href="/admin/hidra/telagem/${Number(r.id)}"><b>${h(when(r.created_at))}</b></a></td><td>${h(REASON[r.reason]||r.reason)}${r.game_id?" · "+h(gameName(r.game_id)):""}</td>
      <td>${total} itens${c.usn!=null?` · USN ${Number(c.usn)}`:""}${c.prefetch!=null?` · Prefetch ${Number(c.prefetch)}`:""}</td>
      <td>${s.flags?`<span class="bh-hd-sev" data-sev="${s.high?"high":"medium"}">${Number(s.flags)} suspeito(s)</span>`:"—"}</td>
      <td><a href="/admin/hidra/telagem/${Number(r.id)}">Abrir</a></td></tr>`;}).join("");
  return table("Relatórios de telagem",'<th>Quando</th><th>Motivo</th><th>Conteúdo</th><th>Destaques</th><th></th>',rows,"Nenhum relatório ainda.",5);
}
const adminReport=(session,id)=>require("./hidra-telagem").reportPage(session,id);

module.exports={memberPage,downloadPage,adminPage,adminPlayer,adminReport,CODE_LABEL};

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
  GAME_HANDLE_ACCESS:"Programa com acesso à memória do jogo",RULE_MATCH:"Regra",
  REPORT_FLAG:"Telagem",HASH_MATCH:"Arquivo de cheat já conhecido",STRING_MATCH:"Texto de cheat dentro de um executável"
};
// Etiquetas curtas (como nas ferramentas de telagem): IMP injetor, MSQ disfarce, ELV elevado...
const TAG={INJECTOR_IMPORTS:"IMP",MASQUERADE:"MSQ",ELEVATED_PROCESS:"ELV",WINDOW_HIDDEN_FROM_CAPTURE:"HID",OVERLAY_WINDOW:"OVL",
  GAME_HANDLE_ACCESS:"ACC",HASH_MATCH:"HASH",STRING_MATCH:"STR",RULE_MATCH:"REGRA",REPORT_FLAG:"TEL",DEVICE_MATCH:"HW",USN_JOURNAL_RESET:"USN"};
const SEV_LABEL={high:"Grave",medium:"Médio",low:"Leve",info:"Info"};
const STATUS_LABEL={protegido:"Protegido",servicos:"Serviços desligados",alerta:"Alerta","sem-sinal":"Sem sinal",fechou:"Fechou o app"};
const sev=s=>`<span class="bh-hd-sev" data-sev="${h(s)}">${h(SEV_LABEL[s]||s)}</span>`;
const pill=st=>`<span class="bh-hd-pill" data-st="${h(st)}">${h(STATUS_LABEL[st]||st)}</span>`;

// ---- página do jogador ------------------------------------------------------------------------
/** Versão e impressão digital do instalador publicado (para o jogador conferir que é o original). */
function installerInfo(){
  let inst=null;try{inst=require("../../src/routes/hidra").installer();}catch{inst=null;}
  if(!inst)return "";
  const mb=(inst.size/1048576).toFixed(0);
  return `<small class="bh-hd-small">${inst.version?"Versão "+h(inst.version)+" · ":""}${mb} MB${inst.sha256?` · SHA-256 <code class="bh-hd-hash">${h(inst.sha256)}</code>`:""}<br>Na primeira vez o Windows pode mostrar "O Windows protegeu o computador": clique em <b>Mais informações</b> e depois em <b>Executar assim mesmo</b>.</small>`;
}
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
    <header class="bh-hd-head"><img class="bh-hd-logo" src="${assetUrl("images/hidra-logo.webp")}" alt="Hidra Ant Cheater" width="390" height="360"><span class="bh-hd-eyebrow">Anti-cheat dos campeonatos</span><h1>Hidra AC</h1>
      <p>Deixe o Hidra AC aberto durante as partidas do campeonato. Ele confere o seu PC e avisa a organização que você está jogando limpo.</p></header>
    ${error?`<p class="bh-hd-flash is-error" role="alert">${h(error)}</p>`:""}
    ${ban?`<p class="bh-hd-flash is-error" role="alert">Esta conta está banida do Hidra AC. Motivo: ${h(ban.reason)}. Para contestar, fale com a organização.</p>`:""}
    <div class="bh-hd-grid">
      <section class="bh-hd-card" aria-labelledby="hd-passos">
        <h2 id="hd-passos">Como conectar</h2>
        <ol class="bh-hd-steps">
          <li><b>Baixe e abra o Hidra AC.</b> Ele pede permissão de administrador para conseguir conferir o PC.
            <a class="bh-hd-cta" href="/hidra/baixar">Baixar Hidra AC</a>${installerInfo()}</li>
          <li><b>Gere o seu código.</b>
            ${ban?"":`<form method="post" action="/hidra/codigo">${csrf}<button class="bh-hd-cta" type="submit">Gerar código</button></form>`}
            ${codeBox}</li>
          <li><b>Digite o código no app.</b> Pronto: ele fica perto do relógio do Windows e trabalha sozinho.</li>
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
      <td class="bh-hd-actions">${d.online?form(session,"/admin/hidra/comando",{device_id:d.id,comando:"print"},d.command==="print"?"Print pedido…":"Print agora","ghost",back):'<span class="bh-hd-sub">—</span>'}</td>
    </tr>`).join("");
  const missing=board.missing.length?panel("Inscritos sem o Hidra AC",`<ul class="bh-hd-missing">${board.missing.map(m=>`<li><a href="/admin/hidra/jogador/${h(m.discord_id)}">${h(m.name)}</a></li>`).join("")}</ul>`,
    {hint:"Jogadores deste campeonato que nunca conectaram o app. Cobre antes de começar a partida."}):"";
  const connect=`<p class="bh-hd-connect">Para conectar um PC: o jogador abre o Hidra AC e digita o código gerado na página <a href="/hidra">/hidra</a> (cada um gera o seu, logado com a própria conta). ${c.button({label:"Gerar código para o meu PC",href:"/hidra",variant:"ghost",size:"sm"})}</p>`;
  return `${picker}${connect}<div class="bh-adm-stats">${stat(board.devices.filter(d=>d.online).length,"conectados agora")}${stat(count("alerta"),"com alerta",count("alerta")?"warn":"")}
      ${stat(count("servicos"),"com serviço desligado",count("servicos")?"warn":"")}${stat(count("sem-sinal")+count("fechou"),"sem sinal ou fecharam o app",(count("sem-sinal")+count("fechou"))?"warn":"")}</div>
    ${panel("Ao vivo",table("PCs com o Hidra AC",'<th>Jogador</th><th>Situação</th><th>Jogo aberto</th><th>Serviços</th><th>Alertas</th><th>Último sinal</th><th>Ações</th>',rows,
      tournamentId?"Nenhum jogador deste campeonato conectou o Hidra AC.":"Nenhum PC conectado ainda. Para conectar: abra o Hidra AC no PC e digite o código gerado em blackholecup.com.br/hidra (menu Conectar PC).",7),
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
        ${p.note==="tela-preta"?'<span class="bh-hd-screen-note">O jogo bloqueou a captura (tela preta)</span>':""}</a>
      <div class="bh-hd-screen-info"><span class="bh-hd-dot" data-on="${p.online?"1":"0"}" aria-hidden="true"></span>
        <a href="/admin/hidra/jogador/${h(p.discord_id)}"><b>${h(p.name)}</b></a>
        <small>${h(ago(p.created_at,now))} · ${h(REASON_LABEL[p.reason]||p.reason)}${p.game_id?" · "+h(gameName(p.game_id)):""}${p.monitors>1?` · ${Number(p.monitors)} monitores na imagem`:""}</small></div>
      ${p.online?form(session,"/admin/hidra/comando",{device_id:p.device_id,comando:"print"},p.command==="print"?"Print pedido…":"Print agora","ghost",back):'<small class="bh-hd-sub">Sem sinal</small>'}
    </li>`).join("");
  return panel("Telas dos jogadores",cards?`<ul class="bh-hd-screens">${cards}</ul>`:'<p class="bh-adm-empty">Nenhum print ainda. Os prints chegam sozinhos a cada 2 minutos enquanto o jogo do campeonato está aberto.</p>',
    {hint:"Último print de cada PC. Chegam sozinhos a cada 2 min com o jogo aberto, na hora de um alerta grave e quando você pede. \"Print agora\" chega em até ~15 s. Clique para ampliar."});
}

/** Alerta que aponta para um arquivo já visto (com impressão digital): "Marcar arquivo como cheat". */
function markFileButton(session,f,back){
  const sha=require("../../src/hidra-assinaturas").shaForPath(f.device_id,f.detail);
  return sha?require("./hidra-assinaturas").markForm(session,sha,f.label||"Arquivo marcado como cheat",back,"Marcar arquivo como cheat (todos os PCs)"):"";
}

function findingRows(session,list,back,{showPlayer=true}={}){
  return list.map(f=>`<li class="bh-hd-find" data-sev="${h(f.severity)}">
      <div class="bh-hd-find-head">${sev(f.severity)}${TAG[f.code]?`<span class="bh-hd-tag">${TAG[f.code]}</span>`:""}<b>${h(CODE_LABEL[f.code]||f.code)}</b>${f.label?`<span>· ${h(f.label)}</span>`:""}
        ${f.status!=="open"?`<span class="bh-hd-sub">· ${f.status==="dismissed"?"descartado":"confirmado"}${f.note?": “"+h(f.note)+"”":""}</span>`:""}</div>
      ${f.detail?`<code class="bh-hd-detail">${h(f.detail)}</code>`:""}
      <p class="bh-hd-sub">${showPlayer?`<a href="/admin/hidra/jogador/${h(f.discord_id)}">${h(f.name)}</a> · `:""}${h(f.device_name||"PC")}${f.game_id?" · "+h(gameName(f.game_id)):""} · ${h(when(f.first_seen))}${f.hits>1?` · visto ${Number(f.hits)}× até ${h(when(f.last_seen))}`:""}</p>
      <div class="bh-hd-actions">${f.status==="open"
        ?form(session,"/admin/hidra/achado",{id:f.id,acao:"dismiss"},"Descartar (falso alarme)","ghost",back)+form(session,"/admin/hidra/achado",{id:f.id,acao:"confirm"},"Confirmar","danger",back)+markFileButton(session,f,back)
        :form(session,"/admin/hidra/achado",{id:f.id,acao:"reopen"},"Reabrir","ghost",back)}</div>
    </li>`).join("");
}

function adminPage(session,{tab="",tournamentId=null,q="",rules={}}={}){
  const J=require("./hidra-jogadores");
  const {shell,panel,table,tabsNav}=adminKit();
  const alerts=hidra.findings({status:"open"});
  const banned=hidra.bans();
  const tabs=[["ao-vivo","Ao vivo"],["jogadores","Jogadores"],["telas","Telas"],["alertas","Alertas",alerts.length],["banidos","Banidos",banned.length],["regras","Regras"],["assinaturas","Assinaturas"]];
  const current=tabs.some(([k])=>k===tab)?tab:"ao-vivo";
  const back="/admin/hidra"+(current==="ao-vivo"?(tournamentId?"?torneio="+tournamentId:""):"?aba="+current+(current==="telas"&&tournamentId?"&torneio="+tournamentId:""));
  let content="";
  if(current==="ao-vivo")content=liveTab(session,tournamentId,back);
  else if(current==="telas")content=screensTab(session,tournamentId,back);
  else if(current==="jogadores")content=J.playersTab(session,q,back);
  else if(current==="regras")content=require("./hidra-regras").rulesTab(session,back,rules);
  else if(current==="assinaturas")content=require("./hidra-assinaturas").signaturesTab(session,back);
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
    assinaturas:["Assinaturas","O que o Hidra AC reconhece como cheat. Cada arquivo marcado passa a ser acusado em qualquer PC, mesmo renomeado."]};
  content=J.pausedBanner()+content;
  return shell(session,"hidra-"+current,{title:TITLES[current][0],pageTitle:"Hidra AC · "+TITLES[current][0],lead:TITLES[current][1],actions:J.controls(session,back),
    content,styles:["hidra.css"],scripts:current==="ao-vivo"||current==="telas"?["ui/hidra-painel.js"]:[]});
}

function adminPlayer(session,discordId){
  const {shell,panel,table}=adminKit();
  const d=hidra.playerDetail(discordId);
  const back="/admin/hidra/jogador/"+d.discord_id;
  const now=Date.now();
  const devices=d.devices.map(x=>`<tr>
      <td><b>${h(x.device_name||"PC")}</b><small class="bh-hd-sub">v${h(x.app_version||"?")} · pareado ${h(when(x.created_at))}${x.revoked_at?" · desconectado":""}</small></td>
      <td>${x.revoked_at?"—":x.online?"Conectado":"Último sinal "+h(ago(x.last_seen,now))}</td>
      <td>${h(gameName(x.online?x.game_id:null))}</td>
      <td>${x.services.length?x.services.map(s=>`<span class="${s.running?"":"bh-hd-warn"}">${h(s.name)}${s.running?"":" ("+(s.start==="disabled"?"desativado":"parado")+")"}</span>`).join(", "):"—"}</td>
      <td class="bh-hd-actions">${x.revoked_at?"":form(session,"/admin/hidra/comando",{device_id:x.id,comando:"print"},"Print agora","ghost",back)+form(session,"/admin/hidra/comando",{device_id:x.id,comando:"rescan"},x.command==="rescan"?"Conferindo…":"Conferir PC agora","ghost",back)+form(session,"/admin/hidra/comando",{device_id:x.id,comando:"report"},x.command==="report"?"Telagem pedida…":"Pedir telagem","ghost",back)+form(session,"/admin/hidra/revogar",{discord_id:d.discord_id,device_id:x.id},"Desconectar","ghost",back)}</td>
    </tr>`).join("");
  const prints=d.prints.map(p=>`<li><a href="/admin/hidra/print/${Number(p.id)}" target="_blank" rel="noopener"><img src="/admin/hidra/print/${Number(p.id)}" alt="Print de ${h(when(p.created_at))}" loading="lazy" width="320" height="180"></a>
      <small>${h(when(p.created_at))} · ${h(REASON_LABEL[p.reason]||p.reason)}${p.game_id?" · "+h(gameName(p.game_id)):""}${p.monitors>1?` · ${Number(p.monitors)} monitores`:""}${p.note==="tela-preta"?" · tela preta (o jogo bloqueou)":""}</small></li>`).join("");
  const banBox=d.ban
    ?`<p class="bh-hd-flash is-error">Banido desde ${h(when(d.ban.created_at))}. Motivo: ${h(d.ban.reason)}</p>${form(session,"/admin/hidra/desbanir",{discord_id:d.discord_id},"Tirar banimento","ghost",back)}`
    :`<form method="post" action="/admin/hidra/banir" class="bh-hd-ban">${adminKit().csrf(session)}<input type="hidden" name="discord_id" value="${h(d.discord_id)}"><input type="hidden" name="voltar" value="${h(back)}">
        <label for="hd-motivo">Motivo (o jogador vê)</label><input class="bh-input" id="hd-motivo" name="motivo" required minlength="3" maxlength="200" placeholder="Ex.: Cheat Engine aberto durante a final">
        ${c.button({label:"Banir conta e PCs",variant:"danger",type:"submit"})}</form>`;
  const J=require("./hidra-jogadores");
  const content=J.pausedBanner()+J.pcInfoPanel(d.devices)+`${panel("Banimento",banBox,{hint:"Bane a conta e os PCs já pareados por ela. Revise os prints e alertas antes. Dá para desfazer."})}
    ${panel("PCs",table("PCs do jogador",'<th>PC</th><th>Situação</th><th>Jogo</th><th>Serviços</th><th>Ações</th>',devices,"Nunca conectou o Hidra AC.",5),{flush:true})}
    ${panel("Alertas e achados",d.findings.length?`<ul class="bh-hd-finds">${findingRows(session,d.findings,back,{showPlayer:false})}</ul>`:'<p class="bh-adm-empty">Nenhum achado.</p>')}
    ${require("./hidra-assinaturas").filesPanel(session,d.discord_id,back)}
    ${panel("Telagem (últimos 7 dias)",telagemList(d.discord_id),{hint:"Relatórios de rastros do PC (diário do disco, Prefetch, BAM, lixeira, downloads, logs de jogo). Saem sozinhos ao abrir o app e quando o jogo abre; \"Pedir telagem\" gera um na hora.",flush:true})}
    ${panel("Prints (últimos 7 dias)",prints?`<ul class="bh-hd-prints">${prints}</ul>`:'<p class="bh-adm-empty">Nenhum print guardado.</p>')}`;
  return shell(session,"hidra-ao-vivo",{title:d.name,pageTitle:"Hidra AC · "+d.name,crumbs:[["Hidra AC","/admin/hidra"],[d.name]],
    lead:"Tudo o que o Hidra AC relatou desta conta.",content,styles:["hidra.css"]});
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

module.exports={memberPage,adminPage,adminPlayer,adminReport,CODE_LABEL};

"use strict";
/*
 * Telas do Hidra Ant Cheater (Hidra AC), dono 2026-12-01.
 *  - downloadPage: /hidra — página única do jogador: baixar o app e os passos (o código sai da sala).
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
const gameName=id=>id?(hidra.gameNameOf(id)||findGame(id)?.name||id):"—";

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
  INJECTOR_IMPORTS:"Injetor",MASQUERADE:"Disfarce de programa conhecido",CHEAT_FILE_NAME:"Arquivo com nome de cheat",ELEVATED_PROCESS:"Rodando como administrador",
  WINDOW_HIDDEN_FROM_CAPTURE:"Janela escondida da captura de tela",OVERLAY_WINDOW:"Overlay por cima do jogo",
  GAME_HANDLE_ACCESS:"Programa com acesso à memória do jogo",MENU_PROBE:"Teste de menu (teclas de abrir cheat)",RULE_MATCH:"Regra",
  APP_UNOFFICIAL:"Hidra AC modificado (não é a versão oficial)",DEVICE_MISMATCH:"Sinal vindo de outro PC",
  HW_LINK_BANNED:"Peça de PC de conta banida",DISCORD_CHEAT_GUILD:"Está em Discord de cheat",
  APP_FLOOD:"App mandando dados demais",APP_UPLOAD_LOSS:"Prints não estão chegando",APP_SUSPENDED:"Hidra AC foi congelado (processo suspenso)",HEARTBEAT_GAP:"Hidra AC ficou sem falar com o site",
  APP_CLOSED_IN_GAME:"Fechou o Hidra AC com o jogo aberto",APP_SILENT_IN_GAME:"Hidra AC parou de responder com o jogo aberto",
  GAME_NOT_SEEN:"Jogo do campeonato não abriu no PC do Hidra",AUTO_BAN_HELD:"Teria banido sozinho (modo piloto)",VM_DETECTED:"Hidra rodando em máquina virtual",APP_OFFLINE_IN_MATCH:"Hidra AC sumiu depois da senha da sala",
  REPORT_FLAG:"Telagem",HASH_MATCH:"Arquivo de cheat já conhecido",STRING_MATCH:"Texto de cheat dentro de um executável",
  // v1.11: queda do Hidra, cabo de pânico e limpeza durante a análise.
  APP_KILLED:"Hidra AC encerrado à força",APP_CRASHED:"Hidra AC travou (erro do app)",PC_POWER_CUT:"PC desligou de repente (tomada/botão)",
  PC_SHUTDOWN:"PC desligado com o Hidra aberto",APP_TRACE_MISSING:"Registro da sessão do Hidra apagado",
  USB_PANIC:"Cabo/pendrive puxado logo antes do Hidra cair",APP_CLOSED_IN_REVIEW:"Fechou o Hidra AC durante a análise",
  APP_SILENT_IN_REVIEW:"Hidra AC caiu durante a análise",DEADMAN_TRIGGER:"Gatilho de pânico configurado no PC",USB_REMOVED_IN_REVIEW:"USB removido durante a análise",
  CLEANUP_BURST:"Rastros sendo apagados agora",
  // App 1.10–1.14.
  CHEAT_PANEL:"Painel de cheat na tela",INPUT_SECOND_DEVICE:"Segundo mouse/teclado mexendo junto",INPUT_REGULARITY:"Mira com movimento regular demais",
  INPUT_DEVICE_CLONE:"Dois aparelhos iguais (clone de mouse)",PCA_MATCH:"Cheat rodou e foi apagado (PCA)",PCA_DRIVER_BLOCKED:"Driver barrado pelo Windows (PCA)",
  PCA_DISABLED:"Registro de programas do Windows desligado (PCA)",AMCACHE_MATCH:"Cheat rodou neste PC (Amcache)",EMULATOR_REG_CHANGED:"Mouse/teclado falso (emulador) instalado",
  FINGERPRINT_NEAR:"Cheat recompilado (parecido com um conhecido)",EVIDENCE_COVERAGE:"O que o Hidra conseguiu conferir",EVIDENCE_GAP:"Fonte de prova sem leitura",
  APP_DISCONNECTED:"Desconectou o PC do Hidra AC",
  APP_CLOSED:"Fechou o Hidra AC (sem jogo aberto)",
  PE_PROFILE_MATCH:"Programa igual a cheat cadastrado",
  // v1.19 (app 1.17.0): pistas novas - Uso de dados, data de compilacao, eventos 500/501 do NTFS e nome sem sentido.
  DATA_USAGE_MATCH:"Programa com nome de cheat usou a internet",DATA_USAGE_GONE:"Programa apagado que usou a internet",
  PE_STAMP_MATCH:"Mesma data de compila\u00e7\u00e3o de um cheat conhecido",NTFS_USN_DELETED:"Di\u00e1rio do disco apagado (evento 501)",
  NTFS_USN_CREATED:"Di\u00e1rio do disco criado por programa (evento 500)",RANDOM_NAME_EXE:"Programa com nome sem sentido",
  WATCH_TOKEN_BANNED:"PC tem conta antiga banida",
  // Painel de controle (dono, 2026-12-04): motivo da fila quando a staff marca o jogador como suspeito.
  MANUAL_SUSPECT:"Marcado suspeito pela staff"
};
// Etiquetas curtas (como nas ferramentas de telagem): IMP injetor, MSQ disfarce, ELV elevado...
const TAG={HW_LINK_BANNED:"PC",DISCORD_CHEAT_GUILD:"DC",CHEAT_FILE_NAME:"NOME",INJECTOR_IMPORTS:"IMP",MASQUERADE:"MSQ",ELEVATED_PROCESS:"ELV",WINDOW_HIDDEN_FROM_CAPTURE:"HID",OVERLAY_WINDOW:"OVL",
  GAME_HANDLE_ACCESS:"ACC",HASH_MATCH:"HASH",STRING_MATCH:"STR",RULE_MATCH:"REGRA",REPORT_FLAG:"TEL",DEVICE_MATCH:"HW",USN_JOURNAL_RESET:"USN",
  APP_KILLED:"KILL",PC_POWER_CUT:"PWR",USB_PANIC:"USB",DEADMAN_TRIGGER:"PANIC",CLEANUP_BURST:"LIMP",USB_REMOVED_IN_REVIEW:"USB",APP_TRACE_MISSING:"RAST",
  CHEAT_PANEL:"MENU",INPUT_SECOND_DEVICE:"2MOUSE",INPUT_REGULARITY:"MIRA",INPUT_DEVICE_CLONE:"CLONE",PCA_MATCH:"PCA",PCA_DRIVER_BLOCKED:"PCA",AMCACHE_MATCH:"AMC",
  EMULATOR_REG_CHANGED:"EMU",FINGERPRINT_NEAR:"RECOMP",EVIDENCE_GAP:"GAP",APP_DISCONNECTED:"DESC",PE_PROFILE_MATCH:"PERFIL",WATCH_TOKEN_BANNED:"PC BAN",
  DATA_USAGE_MATCH:"DADOS",DATA_USAGE_GONE:"DADOS",PE_STAMP_MATCH:"DATA",NTFS_USN_DELETED:"USN",NTFS_USN_CREATED:"USN",RANDOM_NAME_EXE:"ALEAT"};
const SEV_LABEL={high:"Grave",medium:"Médio",low:"Leve",info:"Info"};
const STATUS_LABEL={protegido:"Protegido",servicos:"Serviços desligados",alerta:"Alerta","sem-sinal":"Sem sinal",fechou:"Fechou o app"};
const sev=s=>`<span class="bh-hd-sev" data-sev="${h(s)}">${h(SEV_LABEL[s]||s)}</span>`;
const pill=st=>`<span class="bh-hd-pill" data-st="${h(st)}">${h(STATUS_LABEL[st]||st)}</span>`;

// ---- painel de download (dono, 2026-12-02) ------------------------------------------------------
// Página /hidra: logo, botão Baixar (/hidra/arquivo), passos. O código de pareamento sai da sala do campeonato.
const LOGO=()=>`<img class="bh-dl-logo" src="${assetUrl("images/hidra-anticheater.webp")}" alt="Hidra Anti Cheater" width="620" height="620">`;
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
/** A única página do Hidra AC para o jogador (dono, 2026-12-02): baixar + passos. Exige login com Discord. */
function downloadPage({inst=null,ban=null,colab=false}={}){
  const ready=Boolean(inst);
  const mb=ready?Math.round(inst.size/1048576):0;
  return downloadShell(`<section class="bh-dl-card">${LOGO()}
    <span class="bh-dl-eyebrow">Anti-cheat oficial dos campeonatos</span><h1>Hidra AC</h1>
    <p class="bh-dl-lead">Deixe aberto durante as partidas. Ele confere o PC e mostra para a organização que você está jogando limpo.</p>
    ${ban?`<p class="bh-dl-flash is-ban" role="alert">Esta conta está banida do Hidra AC. Motivo: ${h(ban.reason)}. Para contestar, fale com a organização.</p>`:""}
    ${ready?`<a class="bh-dl-btn" href="/hidra/arquivo" download>${ICON_WIN}<span>Baixar para Windows<small>${inst.version?"Versão "+h(inst.version)+" · ":""}${mb} MB</small></span></a>`
      :'<p class="bh-dl-flash" role="status">O instalador ainda não foi publicado. Volte daqui a pouco.</p>'}
    <ul class="bh-dl-meta"><li>Windows 10 e 11 (64 bits)</li><li>Não mexe no jogo</li></ul>
    ${STEPS}
    <p class="bh-dl-note">Durante o campeonato o Hidra AC confere programas, serviços e aparelhos do PC e envia <b>prints da tela</b> para a organização (guardados por 7 dias). Não lê memória do jogo, arquivos pessoais, conversas nem senhas.</p>
    ${colab?`<a class="bh-dl-note" href="/hidra/cofre"><b>Colaborador:</b> mandar arquivos para o cofre de cheats →</a>`:""}
    ${ready&&inst.sha256?`<details class="bh-dl-sha"><summary>Conferir o arquivo (SHA-256)</summary><code>${h(inst.sha256)}</code></details>`:""}
    </section>`);
}

// ---- painel da staff --------------------------------------------------------------------------
function adminKit(){return require("./admin");}
const form=(session,action,fields,label,variant="ghost",back="")=>`<form method="post" action="${h(action)}" class="bh-hd-inline">${adminKit().csrf(session)}${back?`<input type="hidden" name="voltar" value="${h(back)}">`:""}${Object.entries(fields).map(([k,v])=>`<input type="hidden" name="${h(k)}" value="${h(String(v))}">`).join("")}${c.button({label,variant,type:"submit",size:"sm"})}</form>`;

/** Alertas: o que os PCs de teste pegaram nas últimas 24 h (fechado; não conta em nada). */
function testLog(now){
  let list=[];try{list=require("../../src/hidra-pc-teste").recentFindings({now});}catch{list=[];}
  if(!list.length)return "";
  const rows=list.map(f=>`<li>${sev(f.severity)}<b>${h(CODE_LABEL[f.code]||f.code)}</b>${f.detail?`<code class="bh-hd-detail">${h(localDetail(f.detail))}</code>`:""}<small>${h(f.device_name||"PC")} · ${h(ago(f.last_seen,now))}${f.hits>1?` · ${Number(f.hits)}×`:""}</small></li>`).join("");
  return `<details class="bh-hd-testlog"><summary>PC de teste: ${list.length} ${list.length===1?"achado":"achados"} nas últimas 24 h (não contam em nada)</summary><ul>${rows}</ul></details>`;
}
/** Selo "TESTE" ao lado do nome do PC marcado como PC de teste da staff. */
function testTag(deviceId){
  try{return require("../../src/hidra-pc-teste").isTestDevice(deviceId)?'<span class="bh-hd-testtag" title="PC de teste da staff: os achados ficam fora dos Alertas, do Suspeito e do Discord">TESTE</span>':"";}
  catch{return "";}
}
/**
 * PC de teste (Fase 1): só o dono vê e marca. Testar o Hidra sem desligar o Hidra System nem apagar a prova dos outros.
 */
function testPcPanel(session,d,back){
  const T=require("../../src/hidra-pc-teste");
  if(!T.canMark(session.userId))return "";
  const {panel,table}=adminKit();
  const now=Date.now();
  const rows=d.devices.filter(x=>!x.revoked_at).map(x=>{
    const t=T.testOf(x.id,now);
    return `<tr><td><b>${h(x.device_name||"PC")}</b>${t?testTag(x.id):""}<small class="bh-hd-sub">${t?"teste até "+h(when(t.until)):"PC normal"}</small></td>
      <td>${t?form(session,"/admin/hidra/pc-teste",{device_id:x.id,acao:"tirar"},"Tirar marca de teste","ghost",back)
        :form(session,"/admin/hidra/pc-teste",{device_id:x.id,acao:"marcar"},"Marcar como PC de teste","ghost",back)}</td></tr>`;
  }).join("");
  return panel("PC de teste (só o dono)",table("PCs de teste",'<th>PC</th><th></th>',rows,"Nenhum PC conectado.",2),
    {hint:"Para testar o Hidra sem desligar o Hidra System. Tudo o que esse PC mandar fica gravado, mas já descartado como \"PC de teste\": não aparece nos Alertas, não deixa Suspeito, não avisa o Discord e não bane sozinho. Banir esta conta não bane as peças do PC nem chama os outros jogadores. O PC de teste não libera a senha da sala. A marca cai sozinha em 7 dias.",flush:true});
}

/** Falso alarme que ensina (Fase 1): "Não avisar mais" neste PC ou em todos. Só onde a regra deixa (ver canLearn). */
function learnForm(session,f,back){
  if(f.status&&f.status!=="open")return "";
  if(!require("../../src/hidra-excecoes").canLearn(f.code)||/^Durante a análise/.test(String(f.label||"")))return "";
  const id="hd-ex-"+Number(f.id);
  return `<form method="post" action="/admin/hidra/excecao" class="bh-hd-inline bh-hd-learn">${adminKit().csrf(session)}${back?`<input type="hidden" name="voltar" value="${h(back)}">`:""}<input type="hidden" name="id" value="${Number(f.id)}">
    <label class="bh-visually-hidden" for="${id}">Onde parar de avisar</label><select class="bh-input" id="${id}" name="escopo"><option value="pc">neste PC</option>${f.severity==="high"?"":'<option value="todos">em todos os PCs</option>'}</select>${c.button({label:"Não avisar mais",variant:"ghost",type:"submit",size:"sm"})}</form>`;
}

/** Filtro de campeonato do Ao vivo: no canto direito do topo (dono, 2026-12-04). */
const LIVE_ICON='<svg class="bh-hd-onair" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><circle cx="24" cy="24" r="6.5"/><path class="w1" d="M15.5 15.5a12 12 0 0 0 0 17M32.5 15.5a12 12 0 0 1 0 17"/><path class="w2" d="M9.5 9.5a20.5 20.5 0 0 0 0 29M38.5 9.5a20.5 20.5 0 0 1 0 29"/></svg>';
function liveFilter(tournamentId){
  const events=store.tournaments().filter(t=>t.status==="open"||t.status==="closed").slice(0,40);
  const picker=`<form method="get" action="/admin/hidra" class="bh-hd-filter"><label for="hd-t" class="bh-visually-hidden">Campeonato</label>
    <select class="bh-input" id="hd-t" name="torneio" data-hidra-autosubmit aria-label="Campeonato"><option value="">Todos os campeonatos</option>
    ${events.map(t=>`<option value="${Number(t.id)}"${Number(t.id)===tournamentId?" selected":""}>${h(t.title)}${t.status==="closed"?" · em andamento":""}</option>`).join("")}</select>
    <noscript><button class="bh-btn" type="submit">Filtrar</button></noscript></form>`;
  return events.length?picker:"";
}

function liveTab(session,tournamentId,back,{target="",done=""}={}){
  const {panel}=adminKit();
  const board=hidra.liveBoard({tournamentId});
  const count=st=>board.devices.filter(d=>d.status===st).length;
  const missing=board.missing.length?panel("Inscritos sem o Hidra AC",`<ul class="bh-hd-missing">${board.missing.map(m=>`<li><a href="/admin/hidra/jogador/${h(m.discord_id)}">${h(m.name)}</a></li>`).join("")}</ul>`,
    {hint:"Jogadores deste campeonato que nunca conectaram o app. Cobre antes de começar a partida."}):"";
  // Atalhos em destaque (dono, 2026-12-03: "dando destaque a telas, alertas..."): o que a staff mais abre, com o número na cara.
  const online=board.devices.filter(d=>d.online).length,quiet=count("sem-sinal")+count("fechou");
  const alerts=hidra.countOpenAlerts();
  const ico=p=>`<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const card=(href,tone,label,value,sub,path)=>`<a class="bh-hd-hero" href="${href}" data-tone="${tone}">${ico(path)}<span class="bh-hd-hero-txt"><b class="bh-num">${h(String(value))}</b><span>${h(label)}</span><small>${h(sub)}</small></span><i aria-hidden="true">→</i></a>`;
  const heroes=`<nav class="bh-hd-heroes" aria-label="Atalhos do Hidra AC">
    ${card("/admin/hidra?aba=telas"+(tournamentId?"&torneio="+tournamentId:""),"tela","Telas ao vivo",online,online===1?"PC conectado agora":"PCs conectados agora",'<rect x="3.5" y="5" width="7.5" height="6" rx="1"/><rect x="13" y="5" width="7.5" height="6" rx="1"/><rect x="3.5" y="13" width="7.5" height="6" rx="1"/><rect x="13" y="13" width="7.5" height="6" rx="1"/>')}
    ${card("/admin/hidra?aba=alertas",alerts?"alerta":"ok","Alertas",alerts,alerts?"esperando revisão":"nada para revisar",'<path d="M12 4 21 19H3z"/><path d="M12 10v4M12 16.5v.5"/>')}
    ${card("/admin/hidra?aba=jogadores",quiet||count("servicos")?"aviso":"ok","Sem sinal",quiet,count("servicos")?count("servicos")+" com serviço desligado":"fecharam o app ou caíram",'<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5v.01"/><path d="M4 4l16 16"/>')}
  </nav>`;
  const C=require("./hidra-controle");
  // Dashboard em cima, botões embaixo (dono, 2026-12-04). No topo fica só o estado do Hidra System (atalho para os Controles).
  // Sem a tabela "PCs conectados" (dono, 2026-12-04: os jogadores já ficam na aba Jogadores).
  return `${heroes}
    ${missing}
    ${C.controls(session,back,{target,tournamentId,done,online:tournamentId?null:online})}`;
}

const REASON_LABEL={periodico:"automático",achado:"por alerta",pedido:"pedido pela staff"};
/** Aba Telas: o último print de cada PC, como uma parede de câmeras (atualiza a cada 10 s). */
/*
 * Telas falsas de teste (dono, 2026-12-03: "coloque 48 telas fakes para sabermos como organizar"): /admin/hidra?aba=telas&teste=48.
 * Só desenho (SVG na própria página): não cria jogador, PC nem print no banco.
 */
function fakeScreens(n,now){
  const games=["SuperHero","Free Fire","VALORANT","Fate Trigger"];
  return Array.from({length:Math.min(96,Math.max(1,n))},(_,i)=>{
    const hue=(i*47)%360,k=i+1;
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,28%)"/><stop offset="1" stop-color="hsl(${(hue+60)%360},60%,10%)"/></linearGradient></defs><rect width="480" height="270" fill="url(#g)"/><path d="M0 200 L90 150 L170 185 L260 120 L350 170 L480 110 L480 270 L0 270Z" fill="rgba(0,0,0,.35)"/><circle cx="240" cy="135" r="9" fill="none" stroke="#fff" stroke-width="2" opacity=".8"/><rect x="16" y="16" width="120" height="10" rx="5" fill="rgba(255,255,255,.25)"/><rect x="16" y="16" width="${40+(i*13)%80}" height="10" rx="5" fill="#22c55e"/><rect x="380" y="16" width="84" height="64" rx="6" fill="rgba(0,0,0,.45)" stroke="rgba(255,255,255,.2)"/><rect x="16" y="236" width="160" height="18" rx="4" fill="rgba(0,0,0,.4)"/><text x="24" y="249" font-family="Arial" font-size="11" fill="#fff">${games[i%4]} · teste ${k}</text><text x="464" y="258" text-anchor="end" font-family="Arial" font-size="30" font-weight="700" fill="rgba(255,255,255,.18)">#${k}</text></svg>`;
    return {id:-k,src:"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg),discord_id:"teste-"+k,name:"Jogador teste "+k,online:i%7!==6,
      created_at:now-((i*17)%60)*1000,reason:i%9===0?"achado":"periodico",game_id:null,game_label:games[i%4],note:"",hidden_windows:0,monitors:1,fake:true};
  });
}
const OFF_ICON='<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="12.5" rx="1.8"/><path d="M9 20.5h6M12 16.5v4"/><path d="M12 7.6v2.6"/><path d="M9.6 8.7a3.4 3.4 0 1 0 4.8 0"/></svg>';
function screensTab(session,tournamentId,back,demo=0){
  const now=Date.now();
  const list=demo?fakeScreens(demo,now):hidra.latestScreens({tournamentId,now});
  // Parede de câmeras (dono, 2026-12-03): clique abre em tela cheia (ui/hidra-painel.js); os prints trocam sozinhos.
  const cards=list.map((p,i)=>`<li class="bh-hd-screen" data-on="${p.online?"1":"0"}" data-shot="${Number(p.id)}" data-player="${h(p.discord_id)}" style="--i:${i}">
      <a href="${p.fake?"#":"/admin/hidra/print/"+Number(p.id)}" target="_blank" rel="noopener" class="bh-hd-screen-img" data-hd-open aria-label="Ver a tela de ${h(p.name)} em tela cheia"><img src="${p.fake?h(p.src):"/admin/hidra/print/"+Number(p.id)}" alt="Tela de ${h(p.name)}" loading="lazy" width="480" height="270">
        ${p.online?'<span class="bh-hd-live">AO VIVO</span>':""}<span class="bh-hd-screen-zoom" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></span>
        ${p.note==="tela-preta"?'<span class="bh-hd-screen-note">O jogo bloqueou a captura (tela preta)</span>':""}${p.hidden_windows>0?`<span class="bh-hd-screen-note">${Number(p.hidden_windows)} janela(s) escondida(s) do print</span>`:""}</a>
      <div class="bh-hd-screen-info"><span class="bh-hd-dot" data-on="${p.online?"1":"0"}" aria-hidden="true"></span>
        <a href="${p.fake?"/admin/hidra?aba=telas&amp;teste=48":"/admin/hidra/jogador/"+h(p.discord_id)}"><b>${h(p.name)}</b></a>
        <small>${h(ago(p.created_at,now))} · ${h(REASON_LABEL[p.reason]||p.reason)}${p.game_id?" · "+h(gameName(p.game_id)):p.game_label?" · "+h(p.game_label):""}${p.monitors>1?` · ${Number(p.monitors)} monitores na imagem`:""}</small></div>
      ${p.online?"":'<small class="bh-hd-sub">Sem sinal</small>'}
    </li>`).join("");
  const demoBar=demo?`<p class="bh-hd-demo">Modo teste: ${list.length} telas falsas, só para ver a organização. Nada disso existe no banco. <a href="/admin/hidra?aba=telas">Sair do teste</a></p>`:"";
  // Sem título, explicação nem aviso (dono, 2026-12-04: "poluição"). Telas desligadas completam a 1ª fileira só para preencher;
  // ui/hidra-painel.js esconde as que passariam para a 2ª fileira.
  const blanks=Array.from({length:8},()=>`<li class="bh-hd-blank" aria-hidden="true"><div class="bh-hd-blank-img">${OFF_ICON}</div><div class="bh-hd-blank-info"><span class="bh-hd-dot" data-on="0"></span><b>Tela desligada</b></div></li>`).join("");
  // Título da parede (dono, 2026-12-04): "HIDRA SECURITY" no meio, entre duas linhas finas.
  const wallHead=`<h1 class="bh-hd-wallhead"><span>Hidra Security</span></h1>`;
  return wallHead+demoBar+`<ul class="bh-hd-screens" aria-label="Telas dos jogadores">${cards}${blanks}</ul>`;
}

/** Alerta que aponta para um arquivo já visto (com impressão digital): "Marcar arquivo como cheat". */
function markFileButton(session,f,back,{alertOnly=false}={}){
  const sha=require("../../src/hidra-assinaturas").shaForPath(f.device_id,f.detail);
  if(!sha)return "";
  const sig=require("../../src/store").row("SELECT id,auto_ban FROM hidra_signatures WHERE kind='hash' AND value=? AND removed_at IS NULL",sha);
  // Fase 1 (2026-12-05): no alerta só "Marcar como cheat" (só alerta). "Hacker confirmado" (bane sozinho) fica na
  // página de Executáveis do PC, longe do botão "É cheat", para ninguém banir no clique errado.
  if(alertOnly&&!sig?.auto_ban)return sig?'<span class="bh-hd-sev" data-sev="medium">Marcado como cheat · só alerta</span>':require("./hidra-assinaturas").markForm(session,sha,f.label||"Arquivo marcado como cheat",back);
  return require("./hidra-assinaturas").fileActions(session,sha,f.label||"Arquivo marcado como cheat",back,{signatureId:sig?.id,autoBan:sig?.auto_ban});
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

/** Nome extra do alerta só quando diz algo além do título (evita "Fechou o Hidra AC..." repetido). */
const extraLabel=f=>f.label&&f.label.trim().toLowerCase()!==String(CODE_LABEL[f.code]||f.code).trim().toLowerCase()?f.label:"";
/** Horários antigos gravados em UTC ("2026-12-02 16:16Z") aparecem no horário de Brasília ("2 Dez · 13:16"). */
const localDetail=t=>String(t||"").replace(/\b(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})Z\b/g,(m,d,hm)=>fmtDayTime(d+"T"+hm+":00Z")||m);
// ---- aba Alertas (dono, 2026-12-04: "como podemos melhorar a tela de alertas") ------------------------------
// Título no meio entre linhas finas (igual às Telas), contadores (Graves, Médios, Revisados hoje), filtros
// (gravidade, jogo, campeonato, busca por jogador), alertas agrupados por jogador em linhas compactas com o
// detalhe técnico fechado, e uma tela vazia "Tudo limpo". Nada muda na decisão: Descartar/Confirmar são os de sempre.
const GRAV={grave:"high",medio:"medium"};
/** Pedaço de endereço só com letras, números, _ e - (o resto vira %XX), para caber no "voltar" que o servidor aceita. */
const urlPart=v=>Array.from(Buffer.from(String(v),"utf8")).map(b=>(b>=48&&b<=57)||(b>=65&&b<=90)||(b>=97&&b<=122)||b===95||b===45?String.fromCharCode(b):"%"+b.toString(16).toUpperCase().padStart(2,"0")).join("");
function alertsHref(o={}){
  const fit=u=>u.length-"/admin/hidra?".length<=120;
  let u=alertsUrl(o);
  if(!fit(u))u=alertsUrl({...o,q:""});
  if(!fit(u))u=alertsUrl({...o,q:"",jogo:""});
  return u;
}
function alertsUrl({grav="",jogo="",torneio=null,q="",ver=""}={}){
  const p=["aba=alertas"];
  if(GRAV[grav])p.push("grav="+grav);
  if(jogo)p.push("jogo="+urlPart(jogo));
  if(torneio)p.push("torneio="+Number(torneio));
  if(q)p.push("q="+urlPart(q));
  if(ID_RE.test(String(ver||"")))p.push("ver="+ver);
  return "/admin/hidra?"+p.join("&");
}
const ID_RE=/^\d{16,22}$/;
const fold=t=>String(t||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase();
const ICON_SHIELD_OK='<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M24 5 39 10.5v11.2c0 9.6-6.3 17.4-15 20.8-8.7-3.4-15-11.2-15-20.8V10.5z"/><path class="ok" d="m16.8 24.2 5 5 9.4-10"/></svg>';
const ICON_FILTER_OFF='<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M8 11h32L28 25.5V37l-8 4V25.5z"/><path class="ok" d="m31 31 8 8m0-8-8 8"/></svg>';

/**
 * Print do momento do aviso: no teste de menu, o da tecla que fez algo aparecer; nos outros, o mais perto do
 * alerta (até 1 min antes ou 3 min depois), do mesmo PC. Usa o índice (discord_id, created_at) de hidra_prints.
 */
function alertPrint(f){
  const at=Number(f.first_seen);
  if(!at||!f.discord_id)return null;
  let rows=[];
  try{rows=store.all("SELECT id,device_id,reason,note,created_at FROM hidra_prints WHERE discord_id=? AND created_at BETWEEN ? AND ? ORDER BY id DESC LIMIT 40",
    String(f.discord_id),at-120000,at+180000);}catch{return null;}
  if(f.device_id)rows=rows.filter(p=>Number(p.device_id)===Number(f.device_id));
  return probePrint(rows,f)||printNear(rows,at);
}
/** Uma linha por alerta: gravidade, nome, quando; o detalhe técnico abre ao clicar. */
function alertRow(session,f,back,now){
  // Fase 3 (dono, 2026-12-05): força da prova no título, "o que é / pode ser inocente / o que fazer" no Detalhes e
  // o print do momento no próprio cartão (antes só aparecia no perfil do jogador).
  const X=require("./hidra-explica");
  const more=[X.explainBlock(f.code),f.detail?`<code class="bh-hd-detail">${h(localDetail(f.detail))}</code>`:"",probeSummary(f)].join("");
  const shot=alertPrint(f);
  const shotHtml=shot?`<a class="bh-hd-al-shot" href="/admin/hidra/print/${Number(shot.id)}" target="_blank" rel="noopener" title="Print do momento (${h(when(shot.created_at))})"><img src="/admin/hidra/print/${Number(shot.id)}" alt="Print do momento do aviso" loading="lazy" width="128" height="72"></a>`:"";
  const meta=[h(f.device_name||"PC"),f.game_id?h(gameName(f.game_id)):"",`<time datetime="${h(new Date(Number(f.last_seen||f.first_seen)).toISOString())}" title="${h(when(f.last_seen||f.first_seen))}">${h(ago(f.last_seen||f.first_seen,now))}</time>`,
    f.hits>1?`visto ${Number(f.hits)}×`:""].filter(Boolean).join(" · ");
  return `<li class="bh-hd-al" data-sev="${h(f.severity)}">
      <div class="bh-hd-al-main">
        <div class="bh-hd-al-title">${sev(f.severity)}${TAG[f.code]?`<span class="bh-hd-tag">${TAG[f.code]}</span>`:""}<b>${h(CODE_LABEL[f.code]||f.code)}</b>${X.forcaBadge(f.code,f.detail,f.severity)}${extraLabel(f)?`<span class="bh-hd-al-extra">${h(extraLabel(f))}</span>`:""}</div>
        <p class="bh-hd-al-meta">${meta}</p>
        ${more?`<details class="bh-hd-al-more"><summary>Entender este aviso</summary>${more}</details>`:""}
      </div>
      ${shotHtml}
      <div class="bh-hd-al-act">${form(session,"/admin/hidra/achado",{id:f.id,acao:"dismiss"},"Descartar","ghost",back)}${form(session,"/admin/hidra/achado",{id:f.id,acao:"confirm"},"É cheat","danger",back)}${markFileButton(session,f,back,{alertOnly:true})}${learnForm(session,f,back)}</div>
    </li>`;
}

/**
 * Um cartão por jogador (dono, 2026-12-04): fechado mostra a foto na cor do pior alerta, o nome, o número de alertas
 * ao lado e o botão AVALIAR; ao clicar abre para baixo com os alertas. Depois de Descartar/Confirmar a página volta
 * com o mesmo cartão aberto (?ver=ID), para seguir revisando sem procurar de novo.
 */
const CHEVRON='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>';
function alertGroups(session,list,backFor,now,openId="",verdicts=new Map()){
  const groups=new Map();
  for(const f of list){
    const k=String(f.discord_id);
    if(!groups.has(k))groups.set(k,{id:k,name:f.name,items:[],devices:new Set()});
    const g=groups.get(k);g.items.push(f);g.devices.add(f.device_name||"PC");
  }
  return [...groups.values()].map(g=>{
    const worst=g.items.some(f=>f.severity==="high")?"high":"medium";
    const n=g.items.length,back=backFor(g.id);
    const initial=(Array.from(String(g.name||"?").trim())[0]||"?").toUpperCase();
    return `<details class="bh-hd-alg" data-sev="${worst}" id="al-${h(g.id)}"${g.id===openId?" open":""}>
      <summary class="bh-hd-alg-head"><span class="bh-hd-alg-av" aria-hidden="true">${h(initial)}</span>
        <span class="bh-hd-alg-who"><span class="bh-hd-alg-line"><b>${h(g.name)}</b><span class="bh-hd-alg-count">${n} ${n===1?"alerta":"alertas"}</span>${verdicts.get(g.id)?.verdict==="suspeito"?'<span class="bh-hd-alg-sus">Suspeito</span>':""}${reviewBadge(g.id,now)}</span><small>${h([...g.devices].join(", "))}</small></span>
        <span class="bh-hd-alg-go"><span class="is-closed">Avaliar</span><span class="is-open">Fechar</span>${CHEVRON}</span></summary>
      <ul class="bh-hd-als">${g.items.map(f=>alertRow(session,f,back,now)).join("")}</ul>
      ${groupFoot(session,g.id,back,verdicts.get(g.id)?.verdict==="suspeito")}</details>`;
  }).join("");
}
/**
 * Selo "Em análise até 21:40" no cartão do jogador (Fase 3, dono 2026-12-05): a análise escondida de 30 min está
 * rodando; depois desse horário a staff já tem os prints e pode chamar o jogador.
 */
function reviewBadge(id,now){
  let r=null;try{r=hidra.reviewOf(id,now);}catch{r=null;}
  return r?`<span class="bh-hd-alg-rev" title="Análise escondida: prints e vigia reforçada até esse horário">Em análise até ${h(hhmm(r.until))}</span>`:"";
}
/** Rodapé do cartão: perfil e, se for Suspeito, "Liberar (falso alarme)" (descarta os alertas abertos dele, até os leves). */
function groupFoot(session,id,back,suspect){
  const free=suspect?form(session,"/admin/hidra/fila/liberar",{discord_id:id},"Liberar (falso alarme)","ghost",back):"";
  return `<div class="bh-hd-alg-foot"><a href="/admin/hidra/jogador/${h(id)}">Ver perfil do jogador<span aria-hidden="true"> →</span></a>${free}</div>`;
}
/**
 * Suspeitos sem alerta médio/grave aberto (marcados pela staff, ou só com avisos leves somados): também aparecem nos
 * Alertas (a aba Fila saiu, dono 2026-12-04), com os motivos e o Liberar, para ninguém ficar Suspeito sem ser visto.
 */
const SEV_NAME={high:"Grave",medium:"Médio",low:"Leve"};
function suspectGroups(session,list,backFor,openId,days){
  return list.map(v=>{
    const back=backFor(v.discord_id);
    const worst=v.manual||v.graves?"high":v.medios?"medium":"low";
    const pill=v.confirmados?v.confirmados+" "+(v.confirmados===1?"marcado É cheat":"marcados É cheat"):v.manual&&!v.leves?"marcado pela staff":v.leves+" "+(v.leves===1?"aviso leve":"avisos leves");
    const initial=(Array.from(String(v.name||"?").trim())[0]||"?").toUpperCase();
    const rows=v.reasons.map(r=>{
      const kind=CODE_LABEL[r.code]||r.code,extra=r.label&&r.label!==kind?r.label:"";
      const meta=r.code==="MANUAL_SUSPECT"?(v.manual?.at?"marcado "+when(v.manual.at):"marcado pela staff"):`${r.count}× nos últimos ${days} ${days===1?"dia":"dias"}`;
      return `<li class="bh-hd-al" data-sev="${h(r.severity)}"><div class="bh-hd-al-main"><div class="bh-hd-al-title"><span class="bh-hd-sev" data-sev="${h(r.severity)}">${h(SEV_NAME[r.severity]||r.severity)}</span><b>${h(kind)}</b>${extra?`<span class="bh-hd-al-extra">${h(extra)}</span>`:""}</div><p class="bh-hd-al-meta">${h(meta)}</p></div></li>`;
    }).join("");
    return `<details class="bh-hd-alg" data-sev="${worst}" id="al-${h(v.discord_id)}"${v.discord_id===openId?" open":""}>
      <summary class="bh-hd-alg-head"><span class="bh-hd-alg-av" aria-hidden="true">${h(initial)}</span>
        <span class="bh-hd-alg-who"><span class="bh-hd-alg-line"><b>${h(v.name)}</b><span class="bh-hd-alg-count">${h(pill)}</span><span class="bh-hd-alg-sus">Suspeito</span></span><small>${v.confirmados?"já revisado: a staff marcou É cheat":"sem alerta grave ou médio aberto"}</small></span>
        <span class="bh-hd-alg-go"><span class="is-closed">Avaliar</span><span class="is-open">Fechar</span>${CHEVRON}</span></summary>
      <ul class="bh-hd-als">${rows}</ul>
      ${groupFoot(session,v.discord_id,back,true)}</details>`;
  }).join("");
}

function alertsTab(session,{tournamentId=null,q="",grav="",jogo="",ver="",now=Date.now()}={}){
  const all=hidra.findings({status:"open",limit:5000});
  grav=GRAV[grav]?grav:"";
  q=String(q||"").trim().slice(0,40);
  jogo=String(jogo||"").slice(0,40);
  const only=tournamentId?new Set(hidra.participants(tournamentId)):null;
  const needle=fold(q);
  // Graves/Médios contam com os outros filtros ligados (jogo, campeonato, busca); a gravidade escolhe a lista.
  const scoped=all.filter(f=>(!jogo||f.game_id===jogo)&&(!only||only.has(String(f.discord_id)))
    &&(!needle||fold(f.name).includes(needle)||String(f.discord_id).includes(needle)));
  const matched=scoped.filter(f=>!grav||f.severity===GRAV[grav]);
  const SHOW=200,list=matched.slice(0,SHOW);
  let verdicts=new Map();try{verdicts=require("../../src/hidra-veredito").verdicts({now});}catch{/* sem veredito: sem o selo */}
  const back=alertsHref({grav,jogo,torneio:tournamentId,q});
  const highs=scoped.filter(f=>f.severity==="high").length,mediums=scoped.length-highs;
  // Só médios e graves, como a lista (os leves nunca aparecem aqui).
  const reviewed=store.row("SELECT COUNT(*) n FROM hidra_findings WHERE status<>'open' AND severity IN ('medium','high') AND COALESCE(decided_by,'')<>'hidra-teste' AND decided_at>=?",hidra.lastMidnightBrt(now)).n;
  const filtered=Boolean(grav||jogo||tournamentId||q);
  const paused=hidra.isPaused();

  // Contadores: Graves e Médios também filtram (clicar de novo tira o filtro).
  const stat=(key,label,n,tone)=>{
    const on=grav===key;
    return `<a class="bh-hd-alstat" data-tone="${tone}" href="${h(alertsHref({grav:on?"":key,jogo,torneio:tournamentId,q}))}"${on?' aria-current="true"':""}>
      <b>${n}</b><span>${label}</span></a>`;
  };
  const stats=`<div class="bh-hd-alstats">${stat("grave","Graves",highs,"high")}${stat("medio","Médios",mediums,"medium")}
    <div class="bh-hd-alstat" data-tone="ok"><b>${Number(reviewed)}</b><span>Revisados hoje</span></div></div>`;

  // Filtros: jogos que aparecem nos alertas abertos, campeonatos abertos/em andamento e busca por nome ou ID.
  const games=[...new Set(all.map(f=>f.game_id).filter(Boolean))].map(id=>({id,name:gameName(id)})).sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
  if(jogo&&!games.some(g=>g.id===jogo))games.unshift({id:jogo,name:gameName(jogo)});
  const events=store.tournaments().filter(t=>t.status==="open"||t.status==="closed").slice(0,40);
  if(tournamentId&&!events.some(t=>Number(t.id)===tournamentId)){const t=store.tournament(tournamentId);events.unshift({id:tournamentId,title:t?.title||"Campeonato "+tournamentId});}
  const bar=`<form method="get" action="/admin/hidra" class="bh-hd-albar" role="search" aria-label="Filtrar alertas">
      <input type="hidden" name="aba" value="alertas">${grav?`<input type="hidden" name="grav" value="${h(grav)}">`:""}
      <label for="hd-al-q" class="bh-visually-hidden">Buscar jogador</label>
      <input class="bh-input bh-hd-albar-q" id="hd-al-q" type="search" name="q" value="${h(q)}" maxlength="40" placeholder="Buscar jogador por nome ou ID" autocomplete="off">
      <label for="hd-al-j" class="bh-visually-hidden">Jogo</label>
      <select class="bh-input" id="hd-al-j" name="jogo" data-hd-autosend><option value="">Todos os jogos</option>${games.map(g=>`<option value="${h(g.id)}"${g.id===jogo?" selected":""}>${h(g.name)}</option>`).join("")}</select>
      ${events.length?`<label for="hd-al-t" class="bh-visually-hidden">Campeonato</label>
      <select class="bh-input" id="hd-al-t" name="torneio" data-hd-autosend><option value="">Todos os campeonatos</option>${events.map(t=>`<option value="${Number(t.id)}"${Number(t.id)===tournamentId?" selected":""}>${h(t.title)}</option>`).join("")}</select>`:""}
      <button class="bh-btn bh-hd-albar-go" type="submit" data-variant="ghost" data-size="sm">Filtrar</button>
      ${filtered?`<a class="bh-hd-albar-clear" href="/admin/hidra?aba=alertas">Limpar filtros</a>`:""}
    </form>`;

  const empty=(icon,title,text,extra="")=>`<div class="bh-hd-alempty">${icon}<h2>${title}</h2><p>${text}</p>${extra}</div>`;
  const backFor=id=>alertsHref({grav,jogo,torneio:tournamentId,q,ver:id});
  const inList=new Set(list.map(f=>String(f.discord_id)));
  let quiet=[];
  if(!grav&&!jogo){try{quiet=require("../../src/hidra-veredito").reviewQueue({now}).filter(v=>!inList.has(String(v.discord_id))&&(!only||only.has(String(v.discord_id)))
    &&(!needle||fold(v.name).includes(needle)||String(v.discord_id).includes(needle)));}catch{quiet=[];}}
  let days=7;try{days=require("../../src/hidra-veredito").limits().dias;}catch{/* padrão */}
  const cards=(list.length?alertGroups(session,list,backFor,now,String(ver||""),verdicts):"")+suspectGroups(session,quiet,backFor,String(ver||""),days);
  const body=cards?`<div class="bh-hd-algs">${cards}</div>`
    :all.length?empty(ICON_FILTER_OFF,"Nada com esses filtros",`Há ${all.length} ${all.length===1?"alerta aberto":"alertas abertos"} fora deste filtro.`,'<a class="bh-hd-albar-clear" href="/admin/hidra?aba=alertas">Limpar filtros</a>')
    :paused?empty(ICON_FILTER_OFF,"Hidra System desligado","Sem alertas porque o Hidra não está conferindo nada agora. Ligue em Ao vivo → Iniciar Hidra System.")
    :empty(ICON_SHIELD_OK,"Tudo limpo","Nenhum alerta grave ou médio esperando revisão.");
  const cut=matched.length>SHOW?`<p class="bh-hd-sub">Mostrando os ${SHOW} mais importantes de ${matched.length}. Revise estes para ver os próximos.</p>`:"";
  const fail=hidra.discordFail();
  const discordBar=fail?`<p class="bh-hd-warnbar" role="status"><b>Aviso no Discord não saiu</b> (${h(fail.why)}, ${h(ago(fail.at,now))}). Os alertas continuam aqui no painel.</p>`:"";
  return `<h1 class="bh-hd-wallhead"><span>Alertas</span></h1>${discordBar}${stats}${bar}${cut}${body}${testLog(now)}${require("./hidra-fila").limitsPanel(session,back)}`;
}

/** Banidos (dono, 2026-12-05: "ajeitada leve, só a lista"): título no meio e a mesma lista limpa dos Jogadores. */
function bannedTab(session,banned,back){
  const rows=banned.map(b=>{
    const id=String(b.discord_id);
    return `<li><div class="bh-hd-pl" data-tone="high">
      <span class="bh-hd-pl-av" aria-hidden="true">${h(require("./hidra-jogadores").initialOf(b.name))}</span>
      <span class="bh-hd-pl-who"><span class="bh-hd-pl-line"><a class="bh-hd-pl-name" href="/admin/hidra/jogador/${h(id)}">${h(b.name)}</a></span>
        <small>${h(b.reason||"Sem motivo anotado")}</small></span>
      <span class="bh-hd-pl-facts">desde <b>${h(when(b.created_at))}</b></span>
      ${form(session,"/admin/hidra/desbanir",{discord_id:id},"Tirar banimento","ghost",back)}</div></li>`;
  }).join("");
  const body=rows?`<ul class="bh-hd-pls" aria-label="Banidos do Hidra AC">${rows}</ul>`
    :`<div class="bh-hd-alempty">${ICON_SHIELD_OK}<h2>Ninguém banido</h2><p>Quando alguém for banido, aparece aqui.</p></div>`;
  return `<h1 class="bh-hd-wallhead"><span>Banidos</span></h1>${body}
    <p class="bh-hd-sub bh-hd-ban-note">O banimento pega a conta e os PCs dela (basta 2 das 3 peças do PC baterem). Tirar o banimento libera os dois.</p>`;
}

function adminPage(session,{tab="",tournamentId=null,q="",rules={},auditType="",demo=0,target="",done="",grav="",jogo="",ver="",st=""}={}){
  const J=require("./hidra-jogadores");
  const {shell,panel,table,tabsNav}=adminKit();
  // Só a contagem (o selo da aba e o título): a lista dos alertas abertos fica para a própria aba Alertas.
  const alertCount=hidra.countOpenAlerts();
  const banned=hidra.bans();
  const tabs=[["ao-vivo","Ao vivo"],["jogadores","Jogadores"],["telas","Telas"],["alertas","Alertas",alertCount],["banidos","Banidos",banned.length],["regras","Regras"],["assinaturas","Assinaturas"],["auditoria","Auditoria"],["piloto","Piloto"],["cofre","Cofre"],["manual","Manual"]];
  if(tab==="fila")tab="alertas"; // a Fila de revisão saiu (dono, 2026-12-04); links antigos abrem os Alertas
  const current=tabs.some(([k])=>k===tab)?tab:"ao-vivo";
  const back="/admin/hidra"+(current==="ao-vivo"?(tournamentId?"?torneio="+tournamentId:""):"?aba="+current+(current==="telas"&&tournamentId?"&torneio="+tournamentId:""));
  let content="";
  if(current==="ao-vivo")content=liveTab(session,tournamentId,back,{target,done});
  else if(current==="telas")content=screensTab(session,tournamentId,back,demo);
  else if(current==="jogadores")content=J.playersTab(session,q,back,{st});
  else if(current==="regras")content=require("./hidra-regras").rulesTab(session,back,rules);
  else if(current==="assinaturas")content=require("./hidra-assinaturas").signaturesTab(session,back);
  else if(current==="auditoria")content=J.auditTab(session,{only:["acoes","acessos"].includes(auditType)?auditType:""});
  else if(current==="alertas")content=alertsTab(session,{tournamentId,q,grav,jogo,ver});
  else if(current==="piloto")content=require("./hidra-piloto").pilotTab(session,back);
  else if(current==="cofre")content=require("./hidra-cofre").cofreTab(session,back);
  else if(current==="manual")content=require("./hidra-manual").manualTab();
  else content=bannedTab(session,banned,back);
  const TITLES={"ao-vivo":["Ao vivo",""],telas:["Telas",""],
    alertas:["Alertas"+(alertCount?" ("+alertCount+")":""),"O que o Hidra AC achou e ainda precisa de revisão."],banidos:["Banidos","Contas e PCs banidos do Hidra AC."],
    regras:["Regras","Escreva regras que juntam sinais fracos em alertas fortes. Valem para todos os PCs na hora."],
    jogadores:["Jogadores","Todo mundo que já usou o Hidra AC. Clique num jogador para ver o PC e o histórico."],
    piloto:["Piloto","Antes de valer: PCs de jogadores reais usam o Hidra só observando."],
    cofre:["Cofre de cheats","Os arquivos de cheat que os PCs mandaram, guardados com segurança."],
    manual:["Manual da staff","Como usar o Hidra AC do começo ao fim, e o que cada aviso quer dizer."],
    auditoria:["Auditoria","Quem da staff fez o quê no Hidra AC e quem abriu os dados de cada jogador."],
    assinaturas:["Assinaturas","O que o Hidra AC reconhece como cheat. Cada arquivo marcado passa a ser acusado em qualquer PC, mesmo renomeado."]};
  // No Ao vivo o estado do Hidra System aparece no topo e nos Controles; nas outras abas fica a faixa vermelha.
  // Sem a faixa "Hidra System desligado" nas abas (dono, 2026-12-04: aviso que fica aparecendo é poluição); o estado fica nos Controles do Ao vivo.
  // Telas agora fica no menu como as outras abas (dono, 2026-12-04): para ganhar espaço, recolha o menu clicando na logo.
  return shell(session,"hidra-"+current,{title:TITLES[current][0],...(current==="ao-vivo"?{eyebrow:"",titleIcon:LIVE_ICON,actions:liveFilter(tournamentId)}:["telas","alertas","jogadores","banidos","piloto"].includes(current)?{head:false}:{}),pageTitle:"Hidra AC · "+TITLES[current][0],lead:TITLES[current][1],
    content,styles:["hidra.css"],scripts:current==="ao-vivo"||current==="telas"?["ui/hidra-painel.js","ui/hidra-calma.js"]:["ui/hidra-calma.js"]});
}

// Aba Ações saiu do menu (dono, 2026-12-04: "já temos tudo no Ao vivo"); o teste de menu PC por PC fica na página do jogador.
const MENU_HINT="Com o jogo aberto, o app aperta sozinho as teclas mais usadas para abrir menu de cheat, tira um print a cada tecla e avisa se apareceu janela nova. Enquanto testa, o jogador vê a tela do Hidra \"Conectando o computador ao sistema\" e fica sem mouse e teclado por alguns segundos (app 1.7.0 ou mais novo). O resultado chega nos Avisos do jogador.";
function menuButton(session,x,back){
  if(x.revoked_at||!x.online)return '<span class="bh-hd-sub">PC desligado ou sem sinal</span>';
  if(x.command==="teste-menu")return '<span class="bh-hd-sub">Teste de menu pedido… (roda quando o jogo estiver aberto e na frente)</span>';
  return form(session,"/admin/hidra/comando",{device_id:x.id,comando:"teste-menu"},"Teste de menu","primary",back);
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
// Dono, 2026-12-02: "queria evitar total manual... temos muitos botões já" — a análise liga sozinha; aqui só o estado.
const REVIEW_HINT="Liga sozinha, sem botão: quando o jogador fica Suspeito (alerta novo), quando a staff pede print ou teste de menu (20 min) e, depois de um banimento, em todos os PCs conectados (15 min). Por 30 min o Hidra confere o PC a cada 10 s, tira prints mesmo sem jogo e vigia cabo USB e limpeza de rastros. Se o Hidra for fechado, cair, o PC desligar ou rastros forem apagados nesse tempo, vira aviso grave. O jogador não é avisado.";
/** Por que a análise abriu (review_by): sozinha pelo veredito, pelo banimento de outro jogador ou por pedido da staff. */
function reviewWhy(by){
  if(by===hidra.AUTO_REVIEW_BY)return "ligada sozinha: o jogador ficou suspeito";
  if(by==="banimento")return "aberta pelo banimento de outro jogador";
  return "aberta por pedido da staff (print ou teste de menu)";
}
function reviewBox(d){
  const r=d.review;
  if(r)return `<p class="bh-hd-flash">Em análise desde ${h(hhmm(r.from))} até ${h(hhmm(r.until))} · ${h(reviewWhy(r.by))}.</p>`;
  if(!d.devices.some(x=>!x.revoked_at))return '<p class="bh-adm-empty">O jogador não tem PC conectado ao Hidra AC.</p>';
  return '<p class="bh-adm-empty">Sem análise agora. Ela liga sozinha se o jogador ficar suspeito.</p>';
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
    if(x.review_from&&x.review_until)ev.push({at:x.review_from,sev:"info",text:`Análise no PC ${x.device_name||"PC"}`,
      detail:`até ${hhmm(x.review_until)} · ${reviewWhy(x.review_by)}`});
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
    ["Conta do Discord criada",dc.discord_created_at?`${h(when(dc.discord_created_at))} <small class="bh-hd-sub">(${age} dia(s))</small>${age<30?' <span class="bh-hd-sev" data-sev="medium">Conta nova</span>':""}`:"—"],
    ["No site desde",h(sqlTime(a?.site_since))],
    ["Último login",h(sqlTime(a?.last_login))]
  ].map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  const who=`<div class="bh-hd-dc-head">${avatar?`<img src="${h(avatar)}" alt="" width="72" height="72" loading="lazy">`:""}<dl class="bh-hd-dc-facts">${facts}</dl></div>`;
  const icon=g=>g.icon?`<img src="https://cdn.discordapp.com/icons/${h(g.guild_id)}/${h(g.icon)}.webp?size=64" alt="" width="32" height="32" loading="lazy">`:`<span class="bh-hd-dc-noicon">${h(String(g.name).slice(0,1).toUpperCase())}</span>`;
  const rows=dc.guilds.map(g=>`<tr${g.bad?' data-sev="high"':g.keyword?' data-sev="medium"':""}>
      <td><span class="bh-hd-dc-guild">${icon(g)}<span>${require("./hidra-servidor").guildName(g,{sub:g.owner?`<small class="bh-hd-sub">dono do servidor</small>`:""})}</span></span></td>
      <td>${g.bad?`<span class="bh-hd-sev" data-sev="high">Marcado como cheat</span>${g.bad_note?`<small class="bh-hd-sub">${h(g.bad_note)}</small>`:""}`:g.keyword?`<span class="bh-hd-sev" data-sev="medium">nome com “${h(g.keyword)}”</span>`:"—"}</td>
      <td class="is-num">${Number(g.others)}</td>
      <td>${g.bad?form(session,"/admin/hidra/servidor",{guild_id:g.guild_id,acao:"desmarcar"},"Desmarcar","ghost",back)
        :form(session,"/admin/hidra/servidor",{guild_id:g.guild_id,acao:"marcar"},"Marcar como cheat","danger",back)}</td></tr>`).join("");
  const synced=a?.guilds_synced_at?`Lista do login de ${when(a.guilds_synced_at)}.`:"Ainda sem lista: aparece quando o jogador entrar de novo no site com o Discord.";
  const n=dc.counts;
  const summary=`<p class="bh-hd-sub">${n.total} servidor(es) · <b>${n.bad}</b> marcado(s) como cheat · <b>${n.keyword}</b> com nome suspeito. ${h(synced)}</p>`;
  // Contas ligadas (dono, 2026-12-03): outras contas do Discord da mesma pessoa, por navegador, PC e internet.
  const linked=require("../../src/contas-ligadas").linkedAccounts(d.discord_id);
  const linkRows=linked.map(x=>`<tr${x.banned?' data-sev="high"':""}>
      <td><a href="/admin/hidra/jogador/${h(x.discord_id)}"><b>${h(x.name)}</b></a><small class="bh-hd-sub">${h(x.discord_id)}</small></td>
      <td><span class="bh-hd-links">${x.reasons.map(r=>`<span class="bh-hd-link" data-strong="${r.strong?"1":"0"}" title="${h(when(r.at))}">${h(r.text)}</span>`).join("")}</span></td>
      <td>${x.banned?'<span class="bh-hd-sev" data-sev="high">Banida</span>':x.strong?'<span class="bh-hd-sev" data-sev="medium">pista forte</span>':'<span class="bh-hd-sub">pista fraca</span>'}</td></tr>`).join("");
  return panel("Conta do Discord",who,{hint:"Dados que o próprio Discord entrega no login. Conta criada há poucos dias pode ser conta secundária (smurf) de quem já foi banido."})
    +panel("Contas ligadas"+(linked.length?" ("+linked.length+")":""),table("Contas ligadas",'<th>Conta</th><th>Por quê</th><th></th>',linkRows,
      "Nenhuma conta ligada. O navegador e a internet passam a ser anotados a cada login com o Discord (desde 3 Dez); o PC vem do Hidra AC.",3),
      {hint:"Prováveis contas secundárias do mesmo jogador. Mesmo navegador e mesmo PC são pistas fortes. Mesma internet é pista fraca: pode ser família ou lan house (internet com mais de 5 contas não aparece). Nada aqui bane ou alerta sozinho.",flush:true})
    +panel("Servidores em que ele está",summary+table("Servidores do Discord",'<th>Servidor</th><th>Pista</th><th class="is-num">Outros jogadores do site</th><th></th>',rows,"Nenhum servidor guardado ainda.",4),
      {hint:"Marcar como cheat vale para todos: o servidor aparece em vermelho em qualquer jogador que esteja nele. Nome suspeito é só pista (ex.: servidor de macro de mouse). Estar num servidor não é prova: nada aqui bane ou alerta sozinho.",flush:true});
}

function adminPlayer(session,discordId,{tab=""}={}){
  const {shell,panel,table}=adminKit();
  const d=hidra.playerDetail(discordId);
  const base="/admin/hidra/jogador/"+d.discord_id;
  const now=Date.now();
  const TABS=[["tempo","Linha do tempo"],["prints","Prints"],["avisos","Avisos"],["pc","PC"],["discord","Discord"],["arquivos","Arquivos"],["acoes","Ações"]];
  const dc=require("../../src/hidra-discord").forPlayer(d.discord_id);
  const current=TABS.some(([k])=>k===tab)?tab:"tempo";
  const back=base+(current==="tempo"?"":"?aba="+current);
  const reports=require("../../src/hidra-telagem").reportsFor(d.discord_id);
  const events=timeline(d,reports);
  const alerts=d.findings.filter(f=>f.severity==="high"||f.severity==="medium").sort((a,b)=>Number(b.first_seen)-Number(a.first_seen)); // mais recente primeiro
  const counts={tempo:events.length,prints:d.prints.length,avisos:alerts.filter(f=>f.status==="open").length||alerts.length,pc:d.devices.filter(x=>!x.revoked_at).length,discord:dc.counts.bad+dc.counts.keyword||dc.counts.total,arquivos:require("./hidra-arquivos").count(d.discord_id)};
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
        <div class="bh-hd-aviso-top">${sev(f.severity)}<time>${h(when(f.first_seen))}</time>${f.status!=="open"?`<span class="bh-hd-sub">${f.status==="dismissed"?"descartado":"marcado É cheat"}${f.note?": “"+h(f.note)+"”":""}</span>`:""}</div>
        <b>${h(CODE_LABEL[f.code]||f.code)}</b>${require("./hidra-explica").forcaBadge(f.code,f.detail,f.severity)}${extraLabel(f)?`<span class="bh-hd-sub">${h(extraLabel(f))}</span>`:""}
        ${require("./hidra-explica").explainBlock(f.code)?`<details class="bh-hd-al-more"><summary>Entender este aviso</summary>${require("./hidra-explica").explainBlock(f.code)}</details>`:""}
        ${f.detail?`<code class="bh-hd-detail">${h(localDetail(f.detail))}</code>`:""}${probeSummary(f)}${probeStrip(d.prints,f)}
        <p class="bh-hd-sub">${h(f.device_name||"PC")}${f.game_id?" · "+h(gameName(f.game_id)):""}${f.hits>1?` · visto ${Number(f.hits)}× até ${h(stamp(f.last_seen))}`:""}</p>
        <div class="bh-hd-actions">${f.status==="open"
          ?form(session,"/admin/hidra/achado",{id:f.id,acao:"confirm"},"É cheat","danger",back)+form(session,"/admin/hidra/achado",{id:f.id,acao:"dismiss"},"Descartar (falso alarme)","ghost",back)+markFileButton(session,f,back,{alertOnly:true})+learnForm(session,f,back)
          :form(session,"/admin/hidra/achado",{id:f.id,acao:"reopen"},"Reabrir","ghost",back)}</div></div>
        ${p?`<a class="bh-hd-aviso-shot" href="/admin/hidra/print/${Number(p.id)}" target="_blank" rel="noopener"><img src="/admin/hidra/print/${Number(p.id)}" alt="Print do momento" loading="lazy" width="320" height="180"><b class="bh-hd-shot-time">${h(stamp(p.created_at))} · print do momento</b></a>`
          :'<span class="bh-hd-aviso-shot is-empty">Sem print deste momento</span>'}</li>`;}).join("");
    content=panel("Avisos",rows?`<ul class="bh-hd-avisos">${rows}</ul>`:'<p class="bh-adm-empty">Nenhum aviso médio ou grave.</p>',
      {hint:"Avisos médios e graves, com o print tirado no momento. “É cheat” não bane, mas o alerta continua contando no Suspeito. Para banir, use \"Marcar como cheater\" no topo."});
  }else if(current==="discord"){
    content=discordTab(session,d,dc,back);
  }else if(current==="arquivos"){
    content=require("./hidra-arquivos").tab(session,d.discord_id,back);
  }else if(current==="acoes"){
    const pcs=d.devices.filter(x=>!x.revoked_at).map(x=>`<tr><td><b>${h(x.device_name||"PC")}</b><small class="bh-hd-sub">v${h(x.app_version||"?")}</small></td>
      <td>${h(gameName(x.online?x.game_id:null))}</td><td>${menuButton(session,x,back)}</td></tr>`).join("");
    const banBox=d.ban
      ?`<p class="bh-hd-flash is-error">Banido desde ${h(when(d.ban.created_at))}. Motivo: ${h(d.ban.reason)}</p>${form(session,"/admin/hidra/desbanir",{discord_id:d.discord_id},"Tirar banimento","ghost",back)}`
      :`<form method="post" action="/admin/hidra/banir" class="bh-hd-ban">${adminKit().csrf(session)}<input type="hidden" name="discord_id" value="${h(d.discord_id)}"><input type="hidden" name="voltar" value="${h(back)}">
          <label for="hd-motivo">Motivo (o jogador vê)</label><input class="bh-input" id="hd-motivo" name="motivo" required minlength="3" maxlength="200" placeholder="Ex.: Cheat Engine aberto durante a final">
          ${c.button({label:"Banir conta e PCs",variant:"danger",type:"submit"})}</form>`;
    content=panel("Análise automática",reviewBox(d),{hint:REVIEW_HINT})
      +panel("Teste de menu (revelar cheat escondido)",table("PCs do jogador",'<th>PC</th><th>Jogo aberto</th><th></th>',pcs,"Nenhum PC conectado.",3),{hint:MENU_HINT,flush:true})
      +`<div id="banimento">${panel("Banimento",banBox,{hint:"Bane a conta e os PCs já pareados por ela. Revise os prints e avisos antes. Dá para desfazer."})}</div>`
      +testPcPanel(session,d,back)
      +panel("Apagar dados deste jogador",require("./hidra-jogadores").wipePlayerButton(session,d.discord_id,back),{hint:"Apaga alertas, prints, telagens e arquivos vistos só deste jogador. O PC continua conectado. Ficam os alertas marcados “É cheat”; jogador banido não pode ser limpo enquanto o ban estiver ativo (é a prova)."});
  }else{
    const devices=d.devices.map(x=>`<tr>
      <td><b>${h(x.device_name||"PC")}</b>${testTag(x.id)}<small class="bh-hd-sub">v${h(x.app_version||"?")} · pareado ${h(when(x.created_at))}${x.revoked_at?" · desconectado":""}</small></td>
      <td>${x.revoked_at?"—":x.online?"Conectado":"Último sinal "+h(ago(x.last_seen,now))}</td>
      <td>${h(gameName(x.online?x.game_id:null))}</td>
      <td>${x.services.length?x.services.map(s=>`<span class="${s.running?"":"bh-hd-warn"}">${h(s.name)}${s.running?"":" ("+(s.start==="disabled"?"desativado":"parado")+")"}</span>`).join(", "):"—"}</td>
    </tr>`).join("");
    const J=require("./hidra-jogadores");
    content=J.pcInfoPanel(d.devices)+`${panel("PCs",table("PCs do jogador",'<th>PC</th><th>Situação</th><th>Jogo</th><th>Serviços</th>',devices,"Nunca conectou o Hidra AC.",4),{hint:"Teste de menu, banimento e apagar dados ficam na aba Ações.",flush:true})}
      ${panel("Telagem (últimos 7 dias)",telagemList(d.discord_id),{hint:"Relatórios de rastros do PC (diário do disco, Prefetch, BAM, lixeira, downloads, logs de jogo). Saem sozinhos ao abrir o app e quando o jogo abre.",flush:true})}`;
  }
  // Suspeito marcado à mão (Controles do Ao vivo): o motivo fica no topo da página do jogador.
  const sus=d.ban?null:require("../../src/hidra-veredito").suspectOf(d.discord_id);
  if(sus)content=`<p class="bh-hd-flash bh-hd-suspect-note" role="status"><b>Suspeito de cheater</b> (marcado pela staff em ${h(when(sus.created_at))}): ${h(sus.reason)} · <a href="/admin/hidra?alvo=${h(d.discord_id)}#controles">Controles</a></p>`+content;
  // Tela cheia sem o menu lateral, só "Voltar" e "Marcar como cheater" ao lado do nome (dono, 2026-12-02).
  // Banir pede motivo: o botão leva ao painel Banimento da aba Ações, que continua sendo onde o ban é feito.
  const actions=c.button({label:"← Voltar",href:"/admin/hidra?aba=jogadores",variant:"ghost",size:"sm"})
    +require("./hidra-fila").verdictBadge(require("../../src/hidra-veredito").verdictOf(d.discord_id))
    +(d.review&&!d.ban?`<span class="bh-hd-sev" data-sev="medium">Em análise até ${h(hhmm(d.review.until))}</span>`:"")
    +(d.ban?`<span class="bh-hd-sev" data-sev="high">Banido</span>`
      :c.button({label:"Marcar como cheater",href:base+"?aba=acoes#banimento",variant:"danger",size:"sm"}));
  return shell(session,"hidra-jogadores",{title:d.name,pageTitle:"Hidra AC · "+d.name,crumbs:[["Hidra AC","/admin/hidra"],["Jogadores","/admin/hidra?aba=jogadores"],[d.name]],
    lead,actions,tabs:tabsHtml,content,styles:["hidra.css"],scripts:["ui/hidra-calma.js"],side:false});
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

module.exports={downloadPage,adminPage,adminPlayer,adminReport,CODE_LABEL};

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

/** Faixa vermelha nas outras telas do Hidra enquanto a análise estiver parada (o botão fica no Ao vivo). */
function pausedBanner(){
  const p=hidra.pausedInfo();
  if(!p)return "";
  return `<p class="bh-hd-flash is-error bh-hd-paused" role="status"><b>Hidra System desligado.</b> Os apps não conferem os PCs, não tiram prints nem fazem telagem até alguém clicar em “Iniciar Hidra System” nos Controles do <a href="/admin/hidra#controles">Ao vivo</a> (desligado por ${h(p.display_name||p.username||"organização")} em ${h(when(p.updated_at))}).</p>`;
}
// Ligar/desligar (antes "Parar/Retomar análise") e "Limpar histórico de todos" foram para os Controles do Ao vivo
// (web/components/hidra-controle.js, dono 2026-12-04).

/*
 * Aba Jogadores (dono, 2026-12-05: "melhoria nessa aba"): mesmo visual dos Alertas. Título no centro, 4 contadores
 * que também filtram (Conectados agora, Com alerta, Suspeitos, Banidos), busca e um cartão por jogador com a
 * inicial na cor da situação, o veredito, os números do histórico e "Abrir perfil".
 */
const PL_FILTERS={online:"Conectados agora",alerta:"Com alerta",suspeito:"Suspeitos",banido:"Banidos"};
const PL_LIMIT=500;
function playersHref({q="",st=""}={}){
  return "/admin/hidra?aba=jogadores"+(st?"&st="+encodeURIComponent(st):"")+(q?"&q="+encodeURIComponent(q):"");
}
const plural=(n,one,many)=>`<b>${Number(n)||0}</b> ${Number(n)===1?one:many}`;
const ICON_PEOPLE='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2c2.6.2 4.4 1.8 5 4.8"/></svg>';
const ICON_SEARCH_OFF='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/><path d="M8 8.5l5 4M13 8.5l-5 4"/></svg>';
const ARROW='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
/** Letra do avatar: a primeira letra ou número do nome (pula símbolos como "!" e emojis). */
const initialOf=name=>(Array.from(String(name||"")).find(ch=>/[\p{L}\p{N}]/u.test(ch))||"?").toLocaleUpperCase("pt-BR");

function playersTab(session,q,back,{st="",now=Date.now()}={}){
  q=String(q||"").trim().slice(0,60);
  st=PL_FILTERS[st]?st:"";
  const all=hidra.players({q,now,limit:0}); // tudo: os contadores e filtros contam todo mundo; só a lista é cortada
  // Selo de origem (dono, 17 Dez 2026): quem entrou pelo campeonato de um organizador do Hidra Controle.
  let org=new Map();try{org=require("../../src/hidra-painel").origens();}catch{/* sem origem: sem o selo */}
  let verdicts=new Map();try{verdicts=require("../../src/hidra-veredito").verdicts({now});}catch{/* sem veredito: sem o selo */}
  const verdictOf=p=>verdicts.get(String(p.discord_id));
  const is={
    online:p=>p.online,
    alerta:p=>Number(p.alerts)>0,
    suspeito:p=>!p.banned&&verdictOf(p)?.verdict==="suspeito",
    banido:p=>p.banned,
  };
  const matched=st?all.filter(is[st]):all,list=matched.slice(0,PL_LIMIT);

  // Contadores: contam com a busca ligada; clicar filtra (clicar de novo tira o filtro).
  const stat=(key,tone)=>{
    const on=st===key,n=all.filter(is[key]).length;
    return `<a class="bh-hd-alstat" data-tone="${tone}" href="${h(playersHref({q,st:on?"":key}))}"${on?' aria-current="true"':""}><b>${n}</b><span>${PL_FILTERS[key]}</span></a>`;
  };
  const stats=`<div class="bh-hd-alstats is-4">${stat("online","ok")}${stat("alerta","medium")}${stat("suspeito","sus")}${stat("banido","high")}</div>`;

  const filtered=Boolean(q||st);
  const bar=`<form method="get" action="/admin/hidra" class="bh-hd-albar" role="search" aria-label="Buscar jogadores">
      <input type="hidden" name="aba" value="jogadores">${st?`<input type="hidden" name="st" value="${h(st)}">`:""}
      <label for="hd-q" class="bh-visually-hidden">Buscar jogador</label>
      <input class="bh-input bh-hd-albar-q" id="hd-q" type="search" name="q" value="${h(q)}" maxlength="60" placeholder="Buscar por nome, ID do Discord ou nome do PC" autocomplete="off">
      <button class="bh-btn" type="submit" data-variant="ghost" data-size="sm">Buscar</button>
      <span class="bh-hd-pl-total">${matched.length===1?"1 jogador":matched.length+" jogadores"}</span>
      ${filtered?`<a class="bh-hd-albar-clear" href="/admin/hidra?aba=jogadores">Limpar filtros</a>`:""}
    </form>`;

  // Visual limpo (dono, 2026-12-05: "deixa mais clean"): a linha inteira abre o perfil, selo só para Suspeito/Banido,
  // números só quando existem (1 PC e zeros somem), alerta em laranja e uma seta discreta no lugar do botão.
  const cards=list.map(p=>{
    const id=String(p.discord_id),profile="/admin/hidra/jogador/"+id,v=verdictOf(p);
    const tone=p.banned?"high":v?.verdict==="suspeito"?"sus":Number(p.alerts)>0?"medium":p.online?"ok":"idle";
    const badge=p.banned?'<span class="bh-hd-pl-tag" data-tone="high">Banido</span>':v?.verdict==="suspeito"?'<span class="bh-hd-pl-tag" data-tone="sus">Suspeito</span>':"";
    const facts=[Number(p.pcs)>1?plural(p.pcs,"PC","PCs"):"",Number(p.reports)>0?plural(p.reports,"telagem","telagens"):"",Number(p.prints)>0?plural(p.prints,"print","prints"):""].filter(Boolean).join(" · ");
    const alerts=Number(p.alerts)>0?`<span class="bh-hd-pl-alert">${plural(p.alerts,"alerta","alertas")}</span>`:"";
    return `<li><a class="bh-hd-pl" data-tone="${tone}" href="${h(profile)}">
      <span class="bh-hd-pl-av" aria-hidden="true">${h(initialOf(p.name))}<i class="bh-hd-dot" data-on="${p.online?"1":"0"}"></i></span>
      <span class="bh-hd-pl-who"><span class="bh-hd-pl-line"><b class="bh-hd-pl-name">${h(p.name)}</b>${badge}${org.has(id)?`<span class="bh-hd-org" title="Entrou pelo campeonato do organizador">${h(org.get(id).nome)} · ${h(org.get(id).dono)}</span>`:""}</span>
        <small>${p.online?'<span class="bh-hd-pl-on">Conectado agora</span>':"Visto "+h(when(p.last_seen))} · <span class="bh-hd-pl-id">ID ${h(id)}</span></small></span>
      ${facts?`<span class="bh-hd-pl-facts">${facts}</span>`:""}${alerts}<span class="bh-hd-pl-go" aria-hidden="true">${ARROW}</span></a></li>`;
  }).join("");

  const empty=(icon,title,text,extra="")=>`<div class="bh-hd-alempty">${icon}<h2>${title}</h2><p>${text}</p>${extra}</div>`;
  const body=cards?`<ul class="bh-hd-pls" aria-label="Jogadores do Hidra AC">${cards}</ul>`
    :filtered?empty(ICON_SEARCH_OFF,"Ninguém encontrado",q?"Nenhum jogador com esse nome, ID ou PC"+(st?" neste filtro.":"."):"Nenhum jogador neste filtro agora.",'<a class="bh-hd-albar-clear" href="/admin/hidra?aba=jogadores">Limpar filtros</a>')
    :empty(ICON_PEOPLE,"Ninguém conectou ainda","Quando alguém conectar o PC no Hidra AC, ele aparece aqui.");
  const cut=matched.length>PL_LIMIT?`<p class="bh-hd-sub">Mostrando os ${PL_LIMIT} primeiros de ${matched.length} (conectados e com alerta vêm antes). Use a busca para achar os outros.</p>`:"";
  return `<h1 class="bh-hd-wallhead"><span>Jogadores</span></h1>${stats}${bar}${cut}${body}`;
}

/*
 * Informações dos PCs do jogador (sinal do app, protocolo v1.5). Estilo das ferramentas de telagem:
 * sistema, hardware com marca e modelo, discos, monitores, rede/VPN, contas Steam e QUANDO cada serviço
 * do sistema começou a rodar — serviço reiniciado minutos antes da partida é sinal de limpeza de rastros.
 */
const agoShort=(iso,now=Date.now())=>{const t=Date.parse(iso||"");if(!t)return "—";const s=Math.max(0,Math.round((now-t)/1000));
  const d=Math.floor(s/86400),hh=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return (d?d+"d ":"")+(d||hh?hh+"h ":"")+m+"min atrás";};
const fmtIso=iso=>{const t=Date.parse(iso||"");return t?when(t):"—";};
/** Saúde do app (v1.8): erros na varredura e quanto do que o app mandou chegou. Em destaque quando falta muito. */
const HEALTH_LABEL={achados:"alertas",prints:"prints",arquivos:"arquivos",relatorios:"telagens"};
function healthCells(d,cell){
  let hl={};try{hl=JSON.parse(d.health_json||"{}")||{};}catch{hl={};}
  const parts=Object.entries(HEALTH_LABEL).map(([k,label])=>{const c=hl.counters?.[k];return c&&c.sent>0?{label,sent:Number(c.sent),acked:Number(c.acked)}:null;}).filter(Boolean);
  const lost=parts.some(p=>p.sent>=10&&p.acked*2<p.sent);
  return cell("Erros na última varredura",hl.scan_errors>0?hl.scan_errors+" verificação(ões) não conseguiram ler algo":hl.scan_errors===0?"Nenhum":"",hl.scan_errors>=20)
    +cell("Envios aceitos nesta abertura",parts.map(p=>`${p.label} ${p.acked}/${p.sent}`).join(" · "),lost);
}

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
        ${healthCells(d,cell)}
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
  // Fase 1: banido não se limpa — a prova fica enquanto o ban estiver ativo.
  if(hidra.activeBan({discordId:String(discordId)}))return `<p class="bh-hd-note">Jogador banido: a prova fica guardada enquanto o banimento estiver ativo. Tire o banimento antes de limpar.</p>`;
  return `<details class="bh-hd-wipe" data-bh-center><summary class="bh-btn" data-variant="danger" data-size="sm">Limpar histórico deste jogador</summary>
    <form method="post" action="/admin/hidra/limpar-jogador" class="bh-hd-wipe-form">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="discord_id" value="${h(discordId)}">
      <p>Apaga o histórico <b>só deste jogador</b>: alertas, prints, telagens e arquivos vistos. Não tem volta. O PC continua conectado. Os alertas marcados “É cheat” ficam.</p>
      <label>Digite <b>LIMPAR</b> para confirmar<input class="bh-input" name="confirmar" required autocomplete="off" pattern="[Ll][Ii][Mm][Pp][Aa][Rr]"></label>
      ${c.button({label:"Apagar o histórico deste jogador",variant:"danger",type:"submit",size:"sm"})}</form></details>`;
}

/*
 * Auditoria (dono, 2026-12-02, segurança): tudo que a staff fez no Hidra AC e quem abriu os dados de
 * qual jogador (perfil, prints, telagens). Só leitura; nada aqui pode ser apagado pelo painel.
 */
const AUDIT_LABEL={
  "hidra.view.player":"Abriu o perfil","hidra.view.print":"Viu print","hidra.view.report":"Abriu telagem",
  "hidra.paired":"PC conectado","hidra.revoked":"PC desconectado","hidra.ban":"Baniu","hidra.unban":"Tirou banimento",
  "hidra.paused":"Desligou o Hidra System","hidra.resumed":"Ligou o Hidra System","hidra.suspect":"Marcou suspeito","hidra.unsuspect":"Tirou suspeita","hidra.command.teste-menu.todos":"Teste de menu em todos","hidra.autoban":"Banido sozinho (Hacker confirmado)","hidra.wipe":"Limpou o histórico de todos",
  "hidra.wipe.player":"Limpou o histórico de um jogador","hidra.rules.save":"Salvou regras","hidra.rules.restore":"Restaurou regras",
  "hidra.probe_keys":"Trocou as teclas do teste de menu","hidra.game_exes":"Trocou os executáveis de um jogo","hidra.game_add":"Adicionou um jogo","hidra.exception.add":"Falso alarme: não avisar mais","hidra.test_pc.on":"Marcou PC de teste","hidra.pilot.on":"Começou o piloto","hidra.pilot.off":"Encerrou o piloto","hidra.autoban.held":"Teria banido sozinho (piloto)","hidra.test_pc.off":"Tirou a marca de PC de teste","hidra.exception.remove":"Voltou a avisar um falso alarme","hidra.game_remove":"Removeu um jogo","hidra.signature.add":"Adicionou assinatura","hidra.signature.remove":"Removeu assinatura",
  "hidra.finding.confirmed":"Confirmou alerta","hidra.finding.dismissed":"Descartou alerta",
};
const auditLabel=e=>AUDIT_LABEL[e]||(String(e).startsWith("hidra.command.")?"Mandou comando: "+String(e).slice(14):String(e).replace(/^hidra\./,""));
const SENSITIVE=new Set(["hidra.ban","hidra.suspect","hidra.wipe","hidra.wipe.player","hidra.paused","hidra.signature.remove","hidra.rules.save","hidra.rules.restore"]);
function auditTab(session,{only=""}={}){
  const {panel,table}=kit();
  const store=require("../../src/store");
  const filter=only==="acessos"?"l.event LIKE 'hidra.view.%'":only==="acoes"?"l.event LIKE 'hidra.%' AND l.event NOT LIKE 'hidra.view.%'":"l.event LIKE 'hidra.%'";
  const rows=store.all(`SELECT l.id,l.event,CAST(l.entity_id AS TEXT) AS entity_id,l.actor,l.metadata,l.created_at,a.display_name,a.username FROM audit_logs l LEFT JOIN user_accounts a ON a.discord_id=l.actor
    WHERE ${filter} ORDER BY l.id DESC LIMIT 300`);
  const target=meta=>{const m=/(\d{16,22})/.exec(String(meta||""));return m?`<a href="/admin/hidra/jogador/${h(m[1])}">${h(hidra.accountName(m[1]))}</a>`:"";};
  const body=rows.map(r=>`<tr${SENSITIVE.has(r.event)?' data-st="alerta"':""}>
      <td>${h(when(Date.parse(String(r.created_at).replace(" ","T")+"Z")))}</td>
      <td>${h(r.display_name||r.username||r.actor||"—")}</td>
      <td>${h(auditLabel(r.event))}</td>
      <td>${target(r.metadata)} <small class="bh-hd-sub">${h(String(r.metadata||"").replace(/^(id:)?\d{16,22}:?\s*/,"").slice(0,140))}</small></td></tr>`).join("");
  const crypto=require("../../src/hidra-crypto").enabled();
  const sec=`<p class="bh-hd-flash ${crypto?"is-ok":"is-error"}" role="status">${crypto
    ?"<b>Prints e telagens criptografados no servidor.</b> Quem copiar os arquivos do servidor não consegue abrir sem a chave."
    :"<b>Prints e telagens NÃO estão criptografados.</b> Falta configurar a variável HIDRA_DATA_KEY no servidor."}</p>`;
  const tabs=[["","Tudo"],["acoes","Ações"],["acessos","Acessos"]].map(([k,t])=>`<a href="/admin/hidra?aba=auditoria${k?"&tipo="+k:""}"${k===only?' aria-current="page"':""}>${t}</a>`).join("");
  return sec+`<p class="bh-hd-sub">A auditoria é apagada sozinha todo dia à meia-noite (horário de Brasília).</p><nav class="bh-hd-ptabs" aria-label="Filtro da auditoria">${tabs}</nav>`+panel("Auditoria",table("Auditoria do Hidra AC",'<th>Quando</th><th>Quem</th><th>O que fez</th><th>Jogador / detalhe</th>',body,"Nada registrado ainda.",4),
    {hint:"Últimos 300 registros. Acessos contam uma vez a cada 10 minutos por pessoa e jogador. Em destaque: ações que apagam dados, banem ou mudam regras.",flush:true});
}

module.exports={initialOf,pausedBanner,playersTab,pcInfoPanel,wipePlayerButton,auditTab,auditLabel};

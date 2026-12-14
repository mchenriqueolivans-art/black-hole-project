"use strict";
/*
 * Telas do login e das licenças do Hermes Optimizer (dono, 2026-12-03). Ver src/hermes-licenca.js.
 *  - connectPage: /hermes/entrar — "Conectar o Hermes a esta conta" (o app abriu esta página no navegador).
 *  - handoffPage: depois do clique, leva o código ao app em 127.0.0.1 (meta refresh + link).
 *  - adminPage:   /admin/hermes — licenças, PCs e ações da staff.
 */
const c=require("./index");
const {assetUrl}=require("../../src/static-assets");
const {html:h,fmtDayTime}=require("../../src/security");

// Licença vitalícia (HERMES MAX) tem fim no ano 9999: mostra "pra sempre" em vez da data.
const LIFETIME_FROM=Date.UTC(9999,0,1);
const when=ms=>Number(ms)>=LIFETIME_FROM?"pra sempre":ms?fmtDayTime(new Date(Number(ms)).toISOString())||"—":"—";
// Logo do cabeçalho (30 px) em arquivo próprio de 96 px: se usasse o mesmo hermes-logo.webp do herói, o
// pedido saía antes com prioridade baixa e a imagem principal da página ficava presa nela.
const smallLogo=()=>{try{return assetUrl("images/hermes-logo-96.webp");}catch{return assetUrl("images/hermes-logo.webp");}};
const BRAND=()=>({name:"HIDRA OPTIMIZER",href:"/otimizador",logo:smallLogo()});
const LOGO=()=>`<img class="bh-hm-logo" src="${assetUrl("images/hermes-logo.webp")}" alt="HIDRA Optimizer" width="220" height="220">`;
const DISCORD='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.5 0L8.7 3a19.6 19.6 0 0 0-4.9 1.5C.7 9 0 13.6.3 18.1a19.8 19.8 0 0 0 6 3l1.3-2.1c-.7-.3-1.4-.6-2-1l.5-.4a14 14 0 0 0 12 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.7 19.7 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.7ZM8.5 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm7 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>';

function shell(inner,title="Entrar no HIDRA Optimizer",head="",{wide=false,description="Login do HIDRA Optimizer com a conta do Discord.",seo={}}={}){
  const body=`<div class="bh-hm"><div class="bh-hm-glow" aria-hidden="true"></div><main class="bh-hm-wrap${wide?" is-wide":""}">${inner}</main></div>`;
  return c.page({title,description,body,motion:false,styles:["hermes.css"],seo,brand:BRAND()}).replace("</head>",head+"</head>");
}

// Prévia de link das páginas públicas do Hermes (WhatsApp, Discord, Google). Arte do soldado + nome, 1200x630.
const OG_IMAGE={file:"images/og-hermes.jpg",w:1200,h:630,alt:"HIDRA Optimizer, otimizador de PC para jogos da BLACK HOLE"};

const mb=bytes=>`${Math.round(Number(bytes)/1048576)} MB`;

/**
 * /hermes/baixar — instalador oficial (3 Dez 2026). A página é aberta a todos; o arquivo (/otimizador/baixar/arquivo)
 * pede login com Discord. O arquivo é o mesmo pacote da atualização automática (BlackHole.exe na raiz).
 */
function downloadPage({session=null,pkg=null,licensed=false}={}){
  const file=pkg?`<p class="bh-hm-ok">Versão ${h(pkg.version)} · ${h(mb(pkg.size))} · Windows 10 e 11 (64 bits)</p>`:"";
  const button=!pkg
    ?`<p class="bh-hm-flash" role="status">O instalador ainda não foi publicado. Volte em breve.</p>`
    :session&&licensed
      ?`<a class="bh-hm-btn" href="/otimizador/baixar/arquivo" download><span>⬇ Baixar o HIDRA Optimizer</span></a>`
      :`<a class="bh-hm-btn" href="/entrar/discord?next=${encodeURIComponent("/otimizador/baixar")}">${DISCORD}<span>Entrar com Discord para baixar</span></a>`;
  return shell(`<section class="bh-hm-card">${LOGO()}
    <span class="bh-hm-eyebrow">HIDRA Optimizer</span>
    <h1>Baixar o instalador</h1>
    ${file}${button}
    <ol class="bh-hm-steps">
      <li><b>Extraia o arquivo .zip</b> (clique direito → Extrair tudo). Abrir de dentro do .zip não funciona.</li>
      <li><b>Abra o BlackHole.exe</b> e clique em <b>INSTALAR</b>. O Windows pede permissão de administrador: aceite.</li>
      <li>Se aparecer <b>"O Windows protegeu o computador"</b>, clique em <b>Mais informações → Executar assim mesmo</b>. O aviso aparece porque o instalador ainda não tem assinatura digital.</li>
      <li><b>Entre com o Discord</b> no app. Para otimizar é preciso ter um plano ativo, e a licença fica ligada a 1 PC.</li>
    </ol>
    ${pkg?`<p class="bh-hm-note bh-hm-hash">Conferência do arquivo (SHA-256):<br><code>${h(pkg.sha256)}</code></p>`:""}
    <p class="bh-hm-note">Antes de comprar, leia os <a href="/otimizador/termos">termos de uso e a política de reembolso</a>. Planos na <a href="/loja#destaque">loja</a>.</p>
  </section>`,"Baixar o HIDRA Optimizer","",{description:"Baixe o instalador oficial do HIDRA Optimizer, o otimizador de PC para jogos da BLACK HOLE, para Windows 10 e 11 (64 bits).",
    seo:{path:"/otimizador/baixar",title:"Baixar o HIDRA Optimizer",image:OG_IMAGE}});
}

/**
 * /hermes/termos — termos de uso e reembolso (3 Dez 2026). O texto descreve só o que o app e o site fazem hoje
 * (ver src/hermes-licenca.js e o catálogo do app). Mudou o app ou a cobrança? Atualize aqui também.
 */
function termsPage(){
  return shell(`<article class="bh-hm-card bh-hm-doc">
    <span class="bh-hm-eyebrow">HIDRA Optimizer</span>
    <h1>Termos de uso e reembolso</h1>
    <p class="bh-hm-note">Atualizado em 3 Dez 2026.</p>

    <h2>O que o HIDRA faz</h2>
    <p>O HIDRA Optimizer é um programa para Windows 10 e 11 (64 bits) que ajusta configurações do Windows para jogo: energia, serviços, prioridade dos jogos, inicialização de programas e o timer do sistema. Ele também mostra um diagnóstico do PC. O Modo de Jogo fecha programas que pesam enquanto você joga e nunca fecha o jogo escolhido, o navegador nem a chamada de voz.</p>
    <p>O resultado varia de PC para PC. Não prometemos um número de FPS. Ao fim de cada etapa o app mostra o que fez de verdade no seu PC.</p>

    <h2>O que muda no seu Windows</h2>
    <ul>
      <li>Antes de cada mudança o app guarda o valor original. Tudo pode ser desfeito em <b>Restauração → Desfazer</b>.</li>
      <li>Ao desinstalar, ou quando o plano acaba, o app desfaz sozinho os ajustes que fez.</li>
      <li>A etapa 1 <b>pausa o Windows Update</b>. Ele fica pausado até você religar em <b>Restauração</b>.</li>
      <li>A etapa 1 roda a verificação de arquivos do Windows (sfc). Os reparos que ela fizer não têm volta, porque consertam arquivos do próprio Windows.</li>
      <li>O HIDRA não altera arquivos de jogo e não injeta nada em jogo. Ele ajusta o Windows e a prioridade do processo do jogo. Não conhecemos punição de anti-cheat por isso, mas não podemos responder pelas regras das empresas de jogos.</li>
    </ul>

    <h2>Plano e licença</h2>
    <ul>
      <li>O plano vale pelo período comprado (15 dias, 30 dias, 3 meses ou 1 ano) e não renova sozinho.</li>
      <li>A licença é da sua conta do Discord e fica ligada a <b>1 PC</b>. Você pode trocar de PC 1 vez a cada 30 dias, ou pedir à equipe.</li>
      <li>O app confere a licença pela internet. Sem internet ele continua funcionando por alguns dias e depois pede conexão.</li>
      <li>Repassar a conta, quebrar a proteção ou revender a licença leva ao cancelamento sem reembolso.</li>
    </ul>

    <h2>Direito de arrependimento e reembolso</h2>
    <ul>
      <li>Você pode desistir da compra em até <b>7 dias</b> depois do pagamento e recebe o valor integral de volta (Código de Defesa do Consumidor, art. 49).</li>
      <li>Para pedir, fale com a equipe no Discord da Black Hole informando a conta usada na compra.</li>
      <li>O reembolso volta pelo mesmo meio usado na compra. A licença é cancelada quando o reembolso sai, e o app desfaz os ajustes no PC.</li>
      <li>Depois dos 7 dias, cada caso é avaliado pela equipe.</li>
    </ul>

    <h2>Dados que o app envia</h2>
    <ul>
      <li>A identificação da sua conta do Discord (pelo login).</li>
      <li>Códigos do PC transformados em SHA-256 (Windows, placa-mãe, disco, processador e placa de vídeo), usados só para prender a licença a 1 PC. Não dá para voltar desses códigos ao número de série.</li>
      <li>O nome do PC, a versão do app, o endereço IP e a data do último acesso.</li>
      <li>O diagnóstico e o relatório do PC ficam no seu computador. Eles só saem dele se você mesmo exportar e enviar.</li>
    </ul>

    <h2>Garantia</h2>
    <p>O HIDRA é oferecido como está. Faça backup dos seus arquivos importantes antes de otimizar, como em qualquer programa que muda o Windows. Se algo der errado, use <b>Restauração</b> no app ou fale com a equipe no Discord.</p>

    <p class="bh-hm-note"><a href="/otimizador/baixar">Baixar o instalador</a> · <a href="/loja#destaque">Ver os planos</a></p>
  </article>`,"Termos do HIDRA Optimizer","",{wide:true,description:"Termos de uso, licença e reembolso do HIDRA Optimizer.",
    seo:{path:"/otimizador/termos",title:"Termos do HIDRA Optimizer",image:OG_IMAGE}});
}

/** Página aberta pelo app: mostra a conta logada e o botão Conectar. Sem licença ativa, avisa antes. */
function connectPage({session=null,target=null,who=null,license=null,error=""}={}){
  if(error||!session||!target)
    return shell(`<section class="bh-hm-card">${LOGO()}<h1>HIDRA Optimizer</h1><p class="bh-hm-flash is-error" role="alert">${h(error||"Pedido inválido.")}</p></section>`);
  const active=Boolean(license?.active);
  const until=license?.staff?"Licença de equipe":license?.endsAt>=LIFETIME_FROM?"HIDRA MAX · vitalício":license?.endsAt?`Plano ativo até ${h(when(license.endsAt))}`:"";
  return shell(`<section class="bh-hm-card">${LOGO()}
    <span class="bh-hm-eyebrow">HIDRA Optimizer</span>
    <h1>Conectar este PC à sua conta</h1>
    <div class="bh-hm-who">${who?.avatar?`<img src="${h(who.avatar)}" alt="" width="48" height="48">`:""}<div><b>${h(who?.nome||session.username||"Conta do Discord")}</b><small>${who?.usuario?"@"+h(who.usuario):""}</small></div></div>
    ${active?`<p class="bh-hm-ok">${until}</p>`:`<p class="bh-hm-flash" role="status">${h(license?.message||"Esta conta não tem plano do HIDRA.")} Você pode conectar assim mesmo: o app mostra os planos.</p>`}
    <form method="post" action="/otimizador/entrar" class="bh-hm-form">
      <input type="hidden" name="csrf" value="${h(session.csrf)}"><input type="hidden" name="porta" value="${h(target.porta)}"><input type="hidden" name="estado" value="${h(target.estado)}">
      <button type="submit" class="bh-hm-btn">${DISCORD}<span>Conectar ao HIDRA</span></button>
    </form>
    <p class="bh-hm-note">A licença fica ligada a <b>um PC</b>. Depois de conectar, o login fica salvo no HIDRA.</p>
  </section>`);
}

/** Leva o código ao app (http://127.0.0.1:porta). form-action 'self' impede redirecionar o POST; meta refresh pode. */
function handoffPage(url){
  const head=`<meta http-equiv="refresh" content="0;url=${h(url)}">`;
  return shell(`<section class="bh-hm-card">${LOGO()}<h1>Voltando para o HIDRA…</h1>
    <p class="bh-hm-lead">Se o app não abrir sozinho, clique abaixo.</p>
    <a class="bh-hm-btn" href="${h(url)}"><span>Voltar para o HIDRA</span></a></section>`,"Conectando o HIDRA",head);
}

// ---- painel ----------------------------------------------------------------------------------------------
const OK_TEXT={revogar:"Licença revogada. O app trava na próxima vez que conferir (ao abrir ou em até 6 h).",reativar:"Licença reativada.",dias:"Dias adicionados.","tirar-dias":"Dias dados pela organização removidos.","soltar-pc":"PC solto: a conta pode entrar de novo em qualquer PC."};
function adminPage(session,{q="",ok="",publicKey=""}={}){
  const adm=require("./admin");
  const lic=require("../../src/hermes-licenca");
  const rows=lic.adminList({q});
  const form=(id,action,label,variant="ghost",extra="")=>`<form method="post" action="/admin/hermes/acao" class="bh-hm-inline">${adm.csrf(session)}<input type="hidden" name="conta" value="${h(id)}"><input type="hidden" name="acao" value="${h(action)}"><input type="hidden" name="q" value="${h(q)}">${extra}${c.button({label,variant,type:"submit",size:"sm"})}</form>`;
  const status=r=>r.license.active?`<span class="bh-hm-pill" data-st="on">${r.license.staff?"Equipe":"Ativa"}</span>`
    :`<span class="bh-hm-pill" data-st="${r.license.reason==="revogada"?"rev":"off"}">${r.license.reason==="revogada"?"Revogada":r.license.reason==="vencida"?"Vencida":"Sem plano"}</span>`;
  // Mais de 3 ativações na semana, ou de mais de 2 IPs, fica em destaque (pode ser 1 licença em vários PCs).
  const ACT_ALERT=3,IP_ALERT=2;
  const activations=r=>{
    const n=Number(r.ativacoes_7d||0),ips=Number(r.ips_7d||0);
    if(!n)return "";
    const warn=n>ACT_ALERT||ips>IP_ALERT;
    return `<small class="bh-hm-sub${warn?" is-warn":""}" data-hm-ativacoes="${n}">${n} ${n===1?"ativação":"ativações"} em 7 dias, de ${ips} ${ips===1?"IP":"IPs"}${warn?" (conferir: pode ser a mesma licença em mais de um PC)":""}</small>`;
  };
  const body=rows.map(r=>`<tr>
    <td><div class="bh-hm-row-who">${r.who.avatar?`<img src="${h(r.who.avatar)}" alt="" width="28" height="28">`:""}<div><b>${h(r.who.nome)}</b><small>${h(r.id)}</small></div></div></td>
    <td>${status(r)}${r.license.endsAt?`<small class="bh-hm-sub">até ${h(when(r.license.endsAt))}</small>`:""}${r.license.plan?`<small class="bh-hm-sub">${h(r.license.plan)}</small>`:""}${r.refunds?`<small class="bh-hm-sub is-warn">${r.refunds} compra(s) reembolsada(s)/cancelada(s)</small>`:""}</td>
    <td>${r.device?`<b>${h(r.device.label||"PC")}</b><small class="bh-hm-sub">visto ${h(when(r.device.last_seen_at))}${r.device.app_version?" · v"+h(r.device.app_version):""}</small>`:'<small class="bh-hm-sub">Nenhum PC</small>'}${activations(r)}</td>
    <td><div class="bh-hm-actions">
      ${r.license.reason==="revogada"?form(r.id,"reativar","Reativar","primary"):form(r.id,"revogar","Revogar","ghost",'<input type="hidden" name="motivo" value="Licença revogada pela organização.">')}
      ${form(r.id,"dias","+30 dias","ghost",'<input type="hidden" name="dias" value="30">')}
      ${Number(r.account?.granted_until||0)>0?form(r.id,"tirar-dias","Tirar dias dados"):""}
      ${r.device?form(r.id,"soltar-pc","Soltar PC"):""}
    </div></td></tr>`).join("");
  const give=`<form method="post" action="/admin/hermes/acao" class="bh-hm-give">${adm.csrf(session)}<input type="hidden" name="acao" value="dias">
    <label>ID do Discord<input class="bh-input" name="conta" inputmode="numeric" pattern="\\d{16,22}" required placeholder="1005627760485597236"></label>
    <label>Dias<input class="bh-input" name="dias" type="number" min="1" max="3650" value="30" required></label>${c.button({label:"Liberar",type:"submit",size:"sm"})}</form>`;
  const search=`<form method="get" action="/admin/hermes" class="bh-hm-give"><label>Buscar<input class="bh-input" name="q" value="${h(q)}" placeholder="nome ou ID"></label>${c.button({label:"Buscar",type:"submit",size:"sm",variant:"ghost"})}</form>`;
  const keyNote=publicKey?"":`<p class="bh-adm-flash is-error" role="alert">HERMES_LICENSE_KEY não está configurada: o app não consegue ativar ninguém.</p>`;
  const content=`${keyNote}
    ${adm.panel("Licenças",adm.table("Licenças do HIDRA",'<th scope="col">Conta</th><th scope="col">Licença</th><th scope="col">PC ligado</th><th scope="col">Ações</th>',body,"Ninguém comprou ou entrou no HIDRA ainda.",4),
      {hint:"A licença vem das compras pagas na loja. Reembolso ou cancelamento derruba sozinho. Uma conta = um PC; o jogador troca sozinho 1 vez a cada 30 dias.",actions:search})}
    ${adm.panel("Liberar sem compra",give,{hint:"Para testes, parceiros ou suporte. Soma aos dias que a conta já tem."})}
    ${adm.panel("Telemetria",'<p><a class="bh-hm-link" href="/admin/hermes/telemetria">Ver os relatórios enviados pelos apps</a></p>',{hint:"Só de quem ligou \"Ativar Telemetria\" nas Configurações do app. Fica 30 dias."})}`;
  return adm.shell(session,"hermes",{title:"HIDRA Optimizer",lead:"Quem pode usar o app e em qual PC.",content,
    flash:OK_TEXT[ok]?`<p class="bh-adm-flash" role="status">${h(OK_TEXT[ok])}</p>`:"",styles:["hermes.css"]});
}

/*
 * /hermes — página de apresentação aberta a todos (divulgação, 2026-12-06). É a página que o Google e os links de
 * redes sociais mostram. Texto honesto: só o que o app faz hoje (ver termsPage), sem número de FPS ([[nota-pc-honesta]]).
 * Mudou o app? Atualize aqui, nos termos e no banner da home (HERMES_POINTS em home.js).
 */
const LANDING_DESCRIPTION="HIDRA Optimizer: otimizador de PC para jogos no Windows 10 e 11. Diagnóstico do PC, Modo de Jogo e ajustes reversíveis para menos travadas e FPS mais estável.";
// Texto para quem busca "otimizador" no Google (dono, 12 Dez 2026). Honesto: só o que o app faz hoje, sem número de FPS.
const SEO_TEXT=[
  ["O que é um otimizador de PC para jogos?","É um programa que ajusta o Windows para o jogo ter prioridade: menos programas rodando por trás, plano de energia no máximo e serviços desnecessários fora do caminho durante a partida. O HIDRA Optimizer faz isso com a sua confirmação e anota cada ajuste para você desfazer quando quiser."],
  ["Para quais jogos serve?","Para qualquer jogo de PC no Windows 10 ou 11: VALORANT, CS2, Fortnite, League of Legends, Warzone, Apex, Roblox, Minecraft e outros. O HIDRA ajusta o Windows, não o jogo, então não mexe em arquivo de jogo nem de anti-cheat."],
  ["Otimizar o PC para jogar é seguro?","Com o HIDRA, sim: ele pede permissão antes de cada etapa, mostra o que vai fazer e guarda tudo para o Desfazer. Nada de “limpador milagroso” nem de apagar arquivo do sistema."]
];
const FEATURES=[
  ["Diagnóstico do PC","Lê o seu PC e aponta o que atrapalha o jogo: memória RAM em canal único ou sem XMP, driver de vídeo antigo, tela abaixo da taxa máxima, programas pesados que abrem com o Windows, aceleração do mouse e até a trava de FPS do VALORANT. Cada ponto vem com o passo a passo ou com o botão CORRIGIR."],
  ["Otimização em 2 etapas","Ajusta energia, serviços, prioridade dos jogos, inicialização e o timer do Windows. Antes de cada etapa o app diz quanto tempo leva e pede a sua confirmação. Cada etapa termina com um reinício, e no fim ele mostra o que fez."],
  ["Modo de Jogo","Libera depois das 2 etapas e fecha o que pesa enquanto você joga. Nunca fecha o jogo escolhido, o navegador principal nem a chamada de voz."],
  ["Desfazer","Cada ajuste fica anotado. Um clique e as configurações do Windows voltam como estavam."],
  ["Relatório em PDF","Salve em PDF o relatório do PC (modelo, peças, telas, discos e o que foi conferido) para guardar ou mandar para quem vai te ajudar."],
  ["Em 6 idiomas","Português, inglês, espanhol, hindi, japonês e coreano, trocando na hora."]
];
const STEPS=[
  ["Baixe e instale","Windows 10 ou 11 (64 bits). O instalador é gratuito."],
  ["Entre com o Discord","Ative o plano na sua conta. A licença fica ligada a 1 PC."],
  ["Diagnostique e otimize","Veja o que pesa no seu PC e rode as 2 etapas (2 reinícios). Depois é só usar o Modo de Jogo. A otimização vale 6 dias e então é refeita."]
];
const FAQ=[
  ["O HIDRA aumenta o meu FPS?","Depende do PC. Ele tira do caminho o que atrapalha o jogo (programas em segundo plano, energia no modo econômico, prioridade baixa), e isso costuma deixar o FPS mais estável e com menos quedas. Ele não faz milagre: se a placa de vídeo for fraca para o jogo, o Diagnóstico mostra isso com sinceridade."],
  ["Funciona em notebook?","Sim. Funciona em desktop e em notebook com Windows 10 ou 11 de 64 bits."],
  ["Dá para voltar como estava?","As configurações do Windows voltam pelo Desfazer, inclusive o Windows Update. Não voltam: os componentes que ele instala (Visual C++ e DirectX), os arquivos temporários e o cache do Windows Update apagados, os registros de eventos limpos e os reparos da verificação dos arquivos do Windows."],
  ["Ele mexe nos arquivos do jogo?","Não. O HIDRA ajusta o Windows. Ele não altera arquivos de jogo nem de anti-cheat."],
  ["Por que o Windows pede permissão de administrador?","Porque energia, serviços e prioridade são configurações do sistema. Sem essa permissão, o Windows não deixa nenhum programa mudar essas configurações."],
  ["Por que aparece \"O Windows protegeu o computador\"?","O instalador ainda não tem assinatura digital. Clique em Mais informações e depois em Executar assim mesmo. O código do arquivo (SHA-256) fica na página de download para você conferir."],
  ["Em quantos PCs posso usar?","Em 1 PC por licença, ligada à sua conta do Discord."],
  ["E se eu não gostar?","Você tem 7 dias para pedir o reembolso. Veja os termos de uso e a política de reembolso."]
];
// Página de venda em verde esmeralda (dono, 2026-12-12: "muda toda essa tela pro tema verde, logo nova, marketing e
// botão de comprar agora"). Preços lidos dos planos cadastrados; texto continua honesto (sem número de FPS).
const PAINS=[
  ["Queda de FPS do nada","Programas abrindo com o Windows, atualizações e serviços rodando no meio da partida."],
  ["PC no modo economia","Energia em modo equilibrado, prioridade baixa no jogo e timer do Windows sem ajuste."],
  ["Sem saber o que pesa","RAM sem XMP, tela abaixo da taxa máxima, driver velho. O Diagnóstico aponta tudo."]
];
// Faixa verde passando no topo (dono, 12 Dez 2026).
const TICKER=["O problema nunca foi seu computador, foram suas configura\u00e7\u00f5es","Jogando como um hacker nas partidas","Libere todo o seu potencial oculto","Seu computador merece aten\u00e7\u00e3o"];
const HX_ICON={
  bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  shield:'<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  win:'<path d="M3 5.5 10.5 4.5v7H3zM12 4.3 21 3v8.5h-9zM3 12.5h7.5v7L3 18.5zM12 12.5h9V21l-9-1.3z"/>',
  pix:'<path d="m12 3 4 4-4 4-4-4z"/><path d="m12 13 4 4-4 4-4-4z"/><path d="m3 12 4-4 4 4-4 4z"/><path d="m13 12 4-4 4 4-4 4z"/>',
  check:'<path d="m5 12 5 5L20 7"/>',
  cart:'<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3h2.6l2.6 12.2a1.6 1.6 0 0 0 1.6 1.3h8.6a1.6 1.6 0 0 0 1.6-1.2L21.5 7H6"/>',
  down:'<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'
};
const hxSvg=(n,size=20)=>`<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${HX_ICON[n]}</svg>`;
function hxPlans(){
  try{
    const lic=require("../../src/licensing");
    const order=require("./checkout").ORDER;
    return order.map(slug=>lic.product(slug)).filter(p=>p&&p.active&&Number(p.price_cents)>0);
  }catch{return [];}
}
const HX_MONTHS={"hermes-15-dias":.5,"hermes-30-dias":1,"hermes-3-meses":3,"hermes-1-ano":12};
const hxName=p=>p.slug==="hermes-max"?"HIDRA MAX":String(p.name).replace(/^(?:Hermes|HIDRA) Optimizer\s*·\s*/,"");
const buyUrl=slug=>"/loja/checkout?plano="+encodeURIComponent(slug);
function landingPage(){
  const {money}=require("../../src/security");
  const plans=hxPlans();
  const base=plans.find(p=>p.slug==="hermes-30-dias")||plans[0]||null;
  const cheapest=plans.reduce((m,p)=>!m||p.price_cents<m.price_cents?p:m,null);
  const buyMain=base?buyUrl(base.slug):"/loja#hermes";
  const buyBtn=(cls="")=>`<a class="bh-hx-buy${cls}" href="${buyMain}">${hxSvg("cart",20)}<span>Comprar agora</span>${base?`<em>${h(money(base.price_cents))}</em>`:""}</a>`;
  const planCards=plans.map(p=>{
    const m=HX_MONTHS[p.slug]||0,top=p.slug==="hermes-30-dias",max=p.slug==="hermes-max";
    const promo=require("../../src/promo-natal"),cheio=promo.riscado(p);
    const ref=cheio||(base&&m>=3?Math.round(m*base.price_cents):0),save=ref>p.price_cents?Math.round((1-p.price_cents/ref)*100):0;
    const tag=max?(cheio?"Vitalício · Natal":"Vitalício"):top?"Mais escolhido":save>0?`Economize ${save}%`:m<1?"Para testar":"";
    const per=m>=1?`<small>${h(money(Math.round(p.price_cents/m)))}/mês</small>`:"";
    return `<li class="bh-hx-plan${top?" is-top":""}${max?" is-max":""}">
      ${tag?`<span class="bh-hx-tag">${h(tag)}</span>`:""}
      <h3>${h(hxName(p))}</h3>
      <p class="bh-hx-price">${ref>p.price_cents?`<s>${h(money(ref))}</s>`:""}<b>${h(money(p.price_cents))}</b>${per}</p>
      ${max?`<p class="bh-hx-bonus"><b>+100 ajustes manuais</b> de bônus: a gente acessa e configura o seu PC na mão.</p>`:""}
      ${cheio?`<div class="bh-hx-xmas" aria-label="Black Friday: promoção de Natal até ${h(promo.fimCurto())}"><i class="bh-hx-snow" aria-hidden="true"></i><span>Black Friday</span><b>Promoção de Natal</b><small>de ${h(money(cheio))} por ${h(money(p.price_cents))} · até ${h(promo.fimCurto())}</small></div>`:""}
      <a class="bh-hx-plan-btn" href="${buyUrl(p.slug)}">Comprar</a>
    </li>`;}).join("");
  const tickRow=hidden=>`<div class="bh-hx-ticker-row"${hidden?' aria-hidden="true"':""}>${TICKER.map(t=>`<span>${h(t)}</span><i aria-hidden="true">\u25c6</i>`).join("")}</div>`;
  const body=`<div class="bh-hx">
  <div class="bh-hx-ticker" role="marquee" aria-label="Destaques do HIDRA Optimizer"><div class="bh-hx-ticker-track">${tickRow(false)}${tickRow(true)}</div></div>
  <div class="bh-dg" aria-hidden="true" data-v="${[["a",90],["b",45],["c",60]].flatMap(([l,n])=>Array.from({length:n},(_,i)=>assetUrl("images/dragao2/"+l+String(i).padStart(3,"0")+".webp").split("v=")[1])).join(",")}"><canvas></canvas></div>
  <div class="bh-dg-palco">
  <section class="bh-hx-hero" aria-label="HIDRA Optimizer">
    <div class="bh-hx-glow" aria-hidden="true"></div>
    <div class="bh-wrap bh-hx-hero-in">
      <div class="bh-hx-copy">
        <span class="bh-hx-eyebrow"><i></i> Otimizador de PC para jogos</span>
        <h1 class="bh-hx-title"><span>HIDRA</span> <span>Optimizer</span></h1>
        <p class="bh-hx-slogan">Seu PC no <b>modo competitivo</b>.</p>
        <p class="bh-hx-lead">O HIDRA descobre o que está travando o seu jogo e deixa o Windows pronto pra partida: menos coisa rodando por trás, energia no máximo e prioridade pro jogo. Tudo com a sua confirmação e com <b>Desfazer</b> em 1 clique.</p>
        <div class="bh-hx-cta">${buyBtn()}<a class="bh-hx-ghost" href="#planos">Ver planos</a><a class="bh-hx-aff" href="/otimizador/afiliados">Seja afiliado</a></div>
        <ul class="bh-hx-trust">
          <li>${hxSvg("undo",16)}Reversível</li><li>${hxSvg("win",16)}Windows 10 e 11</li>
          <li>${hxSvg("shield",16)}7 dias de reembolso</li><li>${hxSvg("pix",16)}Pix ou cartão</li>
        </ul>
      </div>
      <div class="bh-hx-art">
        <div class="bh-hx-ring" aria-hidden="true"></div>
        <img src="${assetUrl("images/hermes-logo.webp")}" alt="Logo do HIDRA Optimizer: dragão verde" width="440" height="440" fetchpriority="high" decoding="async">
      </div>
    </div>
  </section>
  </div>

  <section class="bh-hx-sec" aria-labelledby="hx-dor"><div class="bh-wrap">
    <span class="bh-hx-kicker">O problema</span>
    <h2 id="hx-dor">Seu jogo trava e você nem sabe por quê</h2>
    <ul class="bh-hx-pains">${PAINS.map(([t,d],i)=>`<li><em>0${i+1}</em><h3>${h(t)}</h3><p>${h(d)}</p></li>`).join("")}</ul>
  </div></section>

  <section class="bh-hx-sec" aria-labelledby="hx-faz"><div class="bh-wrap">
    <span class="bh-hx-kicker">A solução</span>
    <h2 id="hx-faz">Tudo que o HIDRA faz pelo seu PC</h2>
    <p class="bh-hx-sub">Sem promessa vazia: ele mostra o que encontrou, pede a sua confirmação e anota cada ajuste pra você poder voltar atrás.</p>
    <ul class="bh-hx-grid">${FEATURES.map(([t,d])=>`<li class="bh-hx-card"><span class="bh-hx-ico">${hxSvg("check",18)}</span><h3>${h(t)}</h3><p>${h(d)}</p></li>`).join("")}</ul>
  </div></section>

  <section class="bh-hx-sec bh-hx-plans-sec" id="planos" aria-labelledby="hx-planos"><div class="bh-wrap">
    <span class="bh-hx-kicker">Planos</span>
    <h2 id="hx-planos">Escolha o seu plano</h2>
    <p class="bh-hx-sub">${cheapest?`A partir de <b>${h(money(cheapest.price_cents))}</b>. `:""}Pague no Pix, no cartão ou com o saldo da carteira. A licença ativa sozinha na sua conta do Discord (1 PC).</p>
    ${planCards?`<ul class="bh-hx-plans">${planCards}</ul>`:`<p class="bh-hx-sub"><a href="/loja#hermes">Ver planos na loja</a></p>`}
    <p class="bh-hx-mini"><a href="/loja#hermes">Comparar na loja</a> · <a href="/otimizador/termos">Termos e reembolso</a></p>
  </div></section>

  <section class="bh-hx-sec" aria-labelledby="hx-como"><div class="bh-wrap">
    <span class="bh-hx-kicker">Como começar</span>
    <h2 id="hx-como">Pronto em 3 passos</h2>
    <ol class="bh-hx-steps">${STEPS.map(([t,d])=>`<li><b>${h(t)}</b><span>${h(d)}</span></li>`).join("")}</ol>
    <p class="bh-hx-mini">Já comprou? <a href="/otimizador/baixar">${hxSvg("down",15)} Baixar o HIDRA</a></p>
  </div></section>

  <section class="bh-hx-sec" aria-labelledby="hx-seo"><div class="bh-wrap">
    <span class="bh-hx-kicker">Otimizador de PC</span>
    <h2 id="hx-seo">O otimizador de PC feito para quem joga</h2>
    <div class="bh-hx-grid">${SEO_TEXT.map(([t,d])=>`<article class="bh-hx-card"><h3>${h(t)}</h3><p>${h(d)}</p></article>`).join("")}</div>
  </div></section>

  <section class="bh-hx-sec" aria-labelledby="hx-faq"><div class="bh-wrap">
    <span class="bh-hx-kicker">Dúvidas</span>
    <h2 id="hx-faq">Perguntas frequentes</h2>
    <div class="bh-hx-faq">${FAQ.map(([q,a])=>`<details><summary>${h(q)}</summary><p>${h(a)}</p></details>`).join("")}</div>
  </div></section>

  <section class="bh-hx-end"><div class="bh-wrap">
    <img src="${assetUrl("images/hermes-logo.webp")}" alt="" width="96" height="96" loading="lazy" decoding="async">
    <h2>Bora jogar sem travada?</h2>
    <p>Ative hoje e rode o Diagnóstico no seu PC em minutos.</p>
    ${buyBtn(" is-lg")}
    <p class="bh-dg-credito">Dragão 3D: <a href="https://sketchfab.com/3d-models/chinese-dragon-a5ad5ec06f43461f95bb93e95fe7553b" target="_blank" rel="noopener">"Chinese dragon" por MAXDESIGN-3D</a> · CC BY 4.0 · repintado</p>
  </div></section>
  <div class="bh-hx-dock" aria-hidden="false">${buyBtn(" is-dock")}</div>
</div>`;
  const jsonLd={"@context":"https://schema.org","@type":"SoftwareApplication",name:"HIDRA Optimizer",
    applicationCategory:"UtilitiesApplication",operatingSystem:"Windows 10, Windows 11",inLanguage:"pt-BR",
    description:LANDING_DESCRIPTION,publisher:{"@type":"Organization",name:"BLACK HOLE"}};
  if(cheapest)jsonLd.offers={"@type":"Offer",price:(cheapest.price_cents/100).toFixed(2),priceCurrency:"BRL"};
  const siteBase=String(require("../../src/config").config.publicBaseUrl||"").replace(/\/+$/,"");
  if(siteBase){jsonLd.url=siteBase+"/otimizador";jsonLd.image=siteBase+assetUrl(OG_IMAGE.file);jsonLd.downloadUrl=siteBase+"/otimizador/baixar";}
  return c.page({title:"HIDRA Optimizer",description:LANDING_DESCRIPTION,body,styles:["hermes.css"],scripts:["ui/dragao.js"],brand:BRAND(),
    seo:{path:"/otimizador",title:"HIDRA Optimizer: otimizador de PC para jogos",image:OG_IMAGE,jsonLd,
      // Exce\u00e7\u00e3o \u00e0 aba "BLACK HOLE" autorizada pelo dono (12 Dez 2026), s\u00f3 nesta p\u00e1gina: o t\u00edtulo pesa no Google.
      tabTitle:"HIDRA Optimizer \u2013 Otimizador de PC para jogos | BLACK HOLE",
      // Perguntas no formato que o Google lê (pode mostrar direto na busca).
      jsonLdExtra:[{"@context":"https://schema.org","@type":"FAQPage",mainEntity:[...SEO_TEXT,...FAQ].map(([q,a])=>({"@type":"Question",name:q,acceptedAnswer:{"@type":"Answer",text:a}}))}]}});
}

// ---- telemetria (dono, 14 Dez 2026) ------------------------------------------------------------------------
// Tudo que veio do app passa por h() (o texto é do PC do jogador, nunca HTML).
const whoName=r=>r.display_name||r.username||r.discord_id;
function telemetryList(session,rows){
  const adm=require("./admin");
  const body=rows.map(r=>`<tr>
    <td>${h(when(r.created_at))}</td>
    <td><b>${h(whoName(r))}</b><small class="bh-hm-sub">${h(r.discord_id)}</small></td>
    <td><b>${h(r.pc_label||"PC")}</b><small class="bh-hm-sub">${h(r.cpu||"")}</small><small class="bh-hm-sub">${h(r.windows||"")}</small></td>
    <td>${r.app_version?"v"+h(r.app_version):"—"}</td>
    <td>${Number(r.errors_count)?`<span class="bh-hm-pill" data-st="rev">${Number(r.errors_count)} erro(s)</span>`:'<span class="bh-hm-pill" data-st="on">sem erro</span>'}</td>
    <td>${Number(r.changes_count)}</td>
    <td><a class="bh-hm-link" href="/admin/hermes/telemetria?id=${Number(r.id)}">Abrir</a></td></tr>`).join("");
  const content=adm.panel("Relatórios",adm.table("Telemetria do HIDRA",'<th scope="col">Quando</th><th scope="col">Conta</th><th scope="col">PC</th><th scope="col">Versão</th><th scope="col">Erros</th><th scope="col">Mudanças</th><th scope="col"></th>',
    body,"Nenhum app mandou telemetria ainda.",7),{hint:"Só de quem ligou a telemetria no app (ligada à conta do Discord). O usuário do Windows, o nome do PC e os IDs da conta do Windows são apagados antes de enviar. Fica 30 dias.",
    actions:'<a class="bh-hm-link" href="/admin/hermes">Voltar às licenças</a>'});
  return adm.shell(session,"hermes",{title:"Telemetria do HIDRA",lead:"Erros e mudanças enviados pelos apps.",content,styles:["hermes.css"]});
}
function telemetryDetail(session,item){
  const adm=require("./admin");
  const d=item.data||{},r=d.resumo||{};
  const info=`<dl class="bh-hm-tel-info">
    <dt>Conta</dt><dd>${h(whoName(item))} <small>${h(item.discord_id)}</small></dd>
    <dt>PC</dt><dd>${h(item.pc_label||"PC")}</dd>
    <dt>Quando</dt><dd>${h(when(item.created_at))}</dd>
    <dt>Versão do app</dt><dd>${h(item.app_version||"—")}</dd>
    <dt>Windows</dt><dd>${h([r.windows,r.build].filter(Boolean).join(" · ")||"—")}</dd>
    <dt>Processador</dt><dd>${h(r.cpu||"—")}</dd>
    <dt>Placa de vídeo</dt><dd>${h((Array.isArray(r.gpu)?r.gpu:[]).join(" + ")||"—")}</dd>
    <dt>Memória</dt><dd>${Number(r.ram_gb)?h(Number(r.ram_gb)+" GB"):"—"}</dd>
    <dt>Idioma</dt><dd>${h(r.idioma||"—")}</dd></dl>`;
  const errors=(Array.isArray(d.erros)?d.erros:[]).map((e,i)=>`<details class="bh-hm-tel-err"${i===0?" open":""}><summary>Erro ${i+1}</summary><pre>${h(e)}</pre></details>`).join("")||"<p>Nenhum erro neste envio.</p>";
  const changes=(Array.isArray(d.mudancas)?d.mudancas:[]).map(m=>`<tr><td>${h(m.quando?when(Date.parse(m.quando)):"—")}</td><td><b>${h(m.titulo||m.acao)}</b><small class="bh-hm-sub">${h(m.acao)}</small></td>
    <td>${h(m.tipo)}<small class="bh-hm-sub">${h(m.alvo)}</small></td><td>${h(m.status)}</td><td>${h(m.nota)}</td></tr>`).join("");
  const content=`${adm.panel("Resumo",info,{actions:'<a class="bh-hm-link" href="/admin/hermes/telemetria">Voltar à lista</a>'})}
    ${adm.panel("Erros",errors)}
    ${adm.panel("Mudanças",adm.table("Mudanças no PC",'<th scope="col">Quando</th><th scope="col">O quê</th><th scope="col">Onde</th><th scope="col">Situação</th><th scope="col">Nota</th>',changes,"Nenhuma mudança neste envio.",5))}`;
  return adm.shell(session,"hermes",{title:"Relatório de telemetria",lead:"O que o app deste PC mandou.",content,styles:["hermes.css"]});
}

module.exports={connectPage,handoffPage,adminPage,downloadPage,termsPage,landingPage,telemetryList,telemetryDetail};

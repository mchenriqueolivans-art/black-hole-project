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

const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString())||"—":"—";
const LOGO=()=>`<img class="bh-hm-logo" src="${assetUrl("images/hermes-logo.webp")}" alt="Hermes Optimizer" width="220" height="220">`;
const DISCORD='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.5 0L8.7 3a19.6 19.6 0 0 0-4.9 1.5C.7 9 0 13.6.3 18.1a19.8 19.8 0 0 0 6 3l1.3-2.1c-.7-.3-1.4-.6-2-1l.5-.4a14 14 0 0 0 12 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.7 19.7 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.7ZM8.5 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm7 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>';

function shell(inner,title="Entrar no Hermes Optimizer",head="",{wide=false,description="Login do Hermes Optimizer com a conta do Discord."}={}){
  const body=`<div class="bh-hm"><div class="bh-hm-glow" aria-hidden="true"></div><main class="bh-hm-wrap${wide?" is-wide":""}">${inner}</main></div>`;
  return c.page({title,description,body,motion:false,styles:["hermes.css"]}).replace("</head>",head+"</head>");
}

const mb=bytes=>`${Math.round(Number(bytes)/1048576)} MB`;

/**
 * /hermes/baixar — instalador oficial (3 Dez 2026). A página é aberta a todos; o arquivo (/hermes/baixar/arquivo)
 * pede login com Discord. O arquivo é o mesmo pacote da atualização automática (BlackHole.exe na raiz).
 */
function downloadPage({session=null,pkg=null}={}){
  const file=pkg?`<p class="bh-hm-ok">Versão ${h(pkg.version)} · ${h(mb(pkg.size))} · Windows 10 e 11 (64 bits)</p>`:"";
  const button=!pkg
    ?`<p class="bh-hm-flash" role="status">O instalador ainda não foi publicado. Volte em breve.</p>`
    :session
      ?`<a class="bh-hm-btn" href="/hermes/baixar/arquivo" download><span>⬇ Baixar o Hermes Optimizer</span></a>`
      :`<a class="bh-hm-btn" href="/entrar/discord?next=${encodeURIComponent("/hermes/baixar")}">${DISCORD}<span>Entrar com Discord para baixar</span></a>`;
  return shell(`<section class="bh-hm-card">${LOGO()}
    <span class="bh-hm-eyebrow">Hermes Optimizer</span>
    <h1>Baixar o instalador</h1>
    ${file}${button}
    <ol class="bh-hm-steps">
      <li><b>Extraia o arquivo .zip</b> (clique direito → Extrair tudo). Abrir de dentro do .zip não funciona.</li>
      <li><b>Abra o BlackHole.exe</b> e clique em <b>INSTALAR</b>. O Windows pede permissão de administrador: aceite.</li>
      <li>Se aparecer <b>"O Windows protegeu o computador"</b>, clique em <b>Mais informações → Executar assim mesmo</b>. O aviso aparece porque o instalador ainda não tem assinatura digital.</li>
      <li><b>Entre com o Discord</b> no app. Para otimizar é preciso ter um plano ativo, e a licença fica ligada a 1 PC.</li>
    </ol>
    ${pkg?`<p class="bh-hm-note bh-hm-hash">Conferência do arquivo (SHA-256):<br><code>${h(pkg.sha256)}</code></p>`:""}
    <p class="bh-hm-note">Antes de comprar, leia os <a href="/hermes/termos">termos de uso e a política de reembolso</a>. Planos na <a href="/loja#destaque">loja</a>.</p>
  </section>`,"Baixar o Hermes Optimizer","",{description:"Instalador oficial do Hermes Optimizer para Windows."});
}

/**
 * /hermes/termos — termos de uso e reembolso (3 Dez 2026). O texto descreve só o que o app e o site fazem hoje
 * (ver src/hermes-licenca.js e o catálogo do app). Mudou o app ou a cobrança? Atualize aqui também.
 */
function termsPage(){
  return shell(`<article class="bh-hm-card bh-hm-doc">
    <span class="bh-hm-eyebrow">Hermes Optimizer</span>
    <h1>Termos de uso e reembolso</h1>
    <p class="bh-hm-note">Atualizado em 3 Dez 2026.</p>

    <h2>O que o Hermes faz</h2>
    <p>O Hermes Optimizer é um programa para Windows 10 e 11 (64 bits) que ajusta configurações do Windows para jogo: energia, serviços, prioridade dos jogos, inicialização de programas e o timer do sistema. Ele também mostra um diagnóstico do PC. O Modo de Jogo fecha programas que pesam enquanto você joga e nunca fecha o jogo escolhido, o navegador nem a chamada de voz.</p>
    <p>O resultado varia de PC para PC. Não prometemos um número de FPS. Ao fim de cada etapa o app mostra o que fez de verdade no seu PC.</p>

    <h2>O que muda no seu Windows</h2>
    <ul>
      <li>Antes de cada mudança o app guarda o valor original. Tudo pode ser desfeito em <b>Restauração → Desfazer</b>.</li>
      <li>Ao desinstalar, ou quando o plano acaba, o app desfaz sozinho os ajustes que fez.</li>
      <li>A etapa 1 <b>pausa o Windows Update</b>. Ele fica pausado até você religar em <b>Restauração</b>.</li>
      <li>A etapa 1 roda a verificação de arquivos do Windows (sfc). Os reparos que ela fizer não têm volta, porque consertam arquivos do próprio Windows.</li>
      <li>O Hermes não altera arquivos de jogo e não injeta nada em jogo. Ele ajusta o Windows e a prioridade do processo do jogo. Não conhecemos punição de anti-cheat por isso, mas não podemos responder pelas regras das empresas de jogos.</li>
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
    <p>O Hermes é oferecido como está. Faça backup dos seus arquivos importantes antes de otimizar, como em qualquer programa que muda o Windows. Se algo der errado, use <b>Restauração</b> no app ou fale com a equipe no Discord.</p>

    <p class="bh-hm-note"><a href="/hermes/baixar">Baixar o instalador</a> · <a href="/loja#destaque">Ver os planos</a></p>
  </article>`,"Termos do Hermes Optimizer","",{wide:true,description:"Termos de uso, licença e reembolso do Hermes Optimizer."});
}

/** Página aberta pelo app: mostra a conta logada e o botão Conectar. Sem licença ativa, avisa antes. */
function connectPage({session=null,target=null,who=null,license=null,error=""}={}){
  if(error||!session||!target)
    return shell(`<section class="bh-hm-card">${LOGO()}<h1>Hermes Optimizer</h1><p class="bh-hm-flash is-error" role="alert">${h(error||"Pedido inválido.")}</p></section>`);
  const active=Boolean(license?.active);
  const until=license?.staff?"Licença de equipe":license?.endsAt?`Plano ativo até ${h(when(license.endsAt))}`:"";
  return shell(`<section class="bh-hm-card">${LOGO()}
    <span class="bh-hm-eyebrow">Hermes Optimizer</span>
    <h1>Conectar este PC à sua conta</h1>
    <div class="bh-hm-who">${who?.avatar?`<img src="${h(who.avatar)}" alt="" width="48" height="48">`:""}<div><b>${h(who?.nome||session.username||"Conta do Discord")}</b><small>${who?.usuario?"@"+h(who.usuario):""}</small></div></div>
    ${active?`<p class="bh-hm-ok">${until}</p>`:`<p class="bh-hm-flash" role="status">${h(license?.message||"Esta conta não tem plano do Hermes.")} Você pode conectar assim mesmo: o app mostra os planos.</p>`}
    <form method="post" action="/hermes/entrar" class="bh-hm-form">
      <input type="hidden" name="csrf" value="${h(session.csrf)}"><input type="hidden" name="porta" value="${h(target.porta)}"><input type="hidden" name="estado" value="${h(target.estado)}">
      <button type="submit" class="bh-hm-btn">${DISCORD}<span>Conectar ao Hermes</span></button>
    </form>
    <p class="bh-hm-note">A licença fica ligada a <b>um PC</b>. Depois de conectar, o login fica salvo no Hermes.</p>
  </section>`);
}

/** Leva o código ao app (http://127.0.0.1:porta). form-action 'self' impede redirecionar o POST; meta refresh pode. */
function handoffPage(url){
  const head=`<meta http-equiv="refresh" content="0;url=${h(url)}">`;
  return shell(`<section class="bh-hm-card">${LOGO()}<h1>Voltando para o Hermes…</h1>
    <p class="bh-hm-lead">Se o app não abrir sozinho, clique abaixo.</p>
    <a class="bh-hm-btn" href="${h(url)}"><span>Voltar para o Hermes</span></a></section>`,"Conectando o Hermes",head);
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
    ${adm.panel("Licenças",adm.table("Licenças do Hermes",'<th scope="col">Conta</th><th scope="col">Licença</th><th scope="col">PC ligado</th><th scope="col">Ações</th>',body,"Ninguém comprou ou entrou no Hermes ainda.",4),
      {hint:"A licença vem das compras pagas na loja. Reembolso ou cancelamento derruba sozinho. Uma conta = um PC; o jogador troca sozinho 1 vez a cada 30 dias.",actions:search})}
    ${adm.panel("Liberar sem compra",give,{hint:"Para testes, parceiros ou suporte. Soma aos dias que a conta já tem."})}`;
  return adm.shell(session,"hermes",{title:"Hermes Optimizer",lead:"Quem pode usar o app e em qual PC.",content,
    flash:OK_TEXT[ok]?`<p class="bh-adm-flash" role="status">${h(OK_TEXT[ok])}</p>`:"",styles:["hermes.css"]});
}

module.exports={connectPage,handoffPage,adminPage,downloadPage,termsPage};

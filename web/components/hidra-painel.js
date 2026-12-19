"use strict";
// Hidra Controle (dono, 16 Dez 2026): tela do responsável pelo campeonato, na 4ª aba do launcher (/hidra/controle).
// Sem os campeonatos do site: no topo do menu ele escreve o nome do campeonato dele e gera, na hora, um código
// para cada jogador. Seções: Ao vivo, Telas, Jogadores, Alertas e Banidos.
const c=require("./index");
const {html:h,fmtDayTime}=require("../../src/security");

const ICO={
  live:'<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
  ban:'<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  screen:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  off:'<path d="M2 2l20 20"/><path d="M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.3-1.6M12 20h.01"/>',
  trophy:'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>',
  lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
};
const ico=(k,s=20)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICO[k]}</svg>`;
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString()):"";
// Hora de Brasília (UTC-3), para o "vale até 21:40" do código.
const hora=ms=>{const d=new Date(Number(ms)-3*3600000);return String(d.getUTCHours()).padStart(2,"0")+":"+String(d.getUTCMinutes()).padStart(2,"0");};
const TABS=[["ao-vivo","Ao vivo","live"],["telas","Telas","grid"],["jogadores","Jogadores","users"],["alertas","Alertas","alert"],["banidos","Banidos","ban"]];
const STATUS={protegido:["Protegido","ok"],alerta:["Alerta","bad"],servicos:["Serviço parado","warn"],"sem-sinal":["Sem sinal","warn"],fechou:["Fechou o app","off"]};
const pill=([t,k])=>`<span class="hc-pill is-${k}">${h(t)}</span>`;

const hidden=(session,fields)=>`<input type="hidden" name="csrf" value="${h(session.csrf)}">`+Object.entries(fields).map(([k,v])=>`<input type="hidden" name="${h(k)}" value="${h(String(v))}">`).join("");
const actionForm=(session,fields,label,cls="")=>`<form method="post" action="/hidra/controle/acao" class="hc-inline">${hidden(session,fields)}<button type="submit" class="hc-btn ${cls}">${h(label)}</button></form>`;

/** Topo do menu: criar o campeonato ou, com ele aberto, o código do jogador gerado na hora. */
function campeonatoBox(session,{sala,tab,codigo,contagem,camp=null}){
  if(!sala&&camp)return "";
  if(!sala)return `<form class="hc-camp" method="post" action="/hidra/controle/acao">${hidden(session,{acao:"criar",aba:tab})}
    <span class="hc-camp-k">${ico("trophy",15)} SEU CAMPEONATO</span>
    <label class="hc-sr" for="hc-nome">Nome do campeonato</label>
    <input class="hc-input" id="hc-nome" name="nome" required minlength="3" maxlength="60" placeholder="Nome do campeonato" autocomplete="off">
    <button type="submit" class="hc-btn hc-btn-wide">Criar campeonato</button>
    <small class="hc-camp-help">Depois é só gerar um código para cada jogador.</small>
  </form>`;
  const n=contagem||{};
  return `<div class="hc-camp is-on">
    <span class="hc-camp-k">${camp?ico("shield",15)+" ANTI-CHEAT":ico("trophy",15)+" SEU CAMPEONATO"}</span>
    ${camp?"":`<b class="hc-camp-name" title="${h(sala.nome)}">${h(sala.nome)}</b>`}
    <div class="hc-code${codigo?(codigo.usado?" is-used":""):" is-empty"}">
      <span class="hc-code-k">CÓDIGO DO JOGADOR</span>
      <output class="hc-code-v" data-hc-code>${codigo?h(codigo.code):"————"}</output>
      <small>${codigo?(codigo.usado?"Já usado. Gere outro para o próximo jogador.":"Uso único · vale até "+h(hora(codigo.ate))):"Gere um código para cada jogador."}</small>
      <div class="hc-code-act">
        ${codigo&&!codigo.usado?`<button type="button" class="hc-btn is-ghost" data-hc-copy>Copiar</button>`:""}
        ${actionForm(session,{acao:"codigo",aba:tab},"Gerar código")}
      </div>
    </div>
    <small class="hc-camp-help">O jogador cola o código no launcher BLACK HOLE (HIDRA SECURITY) e depois no app. ${Number(n.usados||0)} usado(s) · ${Number(n.abertos||0)} esperando.</small>
    ${camp?"":`<details class="hc-end"><summary>Encerrar campeonato</summary>
      <p>Os códigos que ainda não foram usados param de valer.</p>${actionForm(session,{acao:"encerrar",aba:tab},"Encerrar agora","is-danger")}
    </details>`}
  </div>`;
}

/** Erro de ação: painel no meio da tela com o motivo e o botão Entendi (dono, 18 Dez 2026). Funciona sem script. */
function erroPainel(text){
  return `<dialog class="pc-dlg" open data-pc-erro aria-labelledby="pc-dlg-t"><b id="pc-dlg-t">Não deu certo</b><p>${h(text)}</p><form method="dialog"><button class="hc-btn is-gold" autofocus>Entendi</button></form></dialog>`;
}

/** Forma de pagar ainda não escolhida: 10 s depois de abrir o painel, vai sozinho para Pagamentos com este aviso (dono, 18 Dez 2026). */
function formaFalta(camp){
  const t=camp&&camp.t;
  return Boolean(t&&camp.caixa&&!camp.caixa.forma&&camp.fase!=="encerrado"&&t.status!=="draft"&&t.status!=="cancelled");
}
function avisoForma(){
  return `<dialog class="pc-dlg is-info" data-pc-aviso aria-labelledby="pc-av-t"><b id="pc-av-t">Pagamento dos vencedores</b>
    <p>Escolha como os vencedores do seu campeonato vão receber o pagamento.</p>
    <p class="pc-dlg-tag">Sem taxas: o prêmio cai inteiro no saldo de quem ganhou.</p>
    <form method="dialog"><button class="hc-btn is-gold">Fechar</button></form></dialog>`;
}

function shell({session,acc,sala,tab,body,flash,codigo,contagem,camp}){
  const PC=require("./painel-campeonato");
  const falta=formaFalta(camp)&&!TABS.some(([id])=>id===tab);
  const link=([id,label,i],icone,extra="")=>`<a class="hc-nav${tab===id?" is-on":""}" href="/hidra/controle?aba=${id}"${tab===id?' aria-current="page"':""}>${icone(i)}<span>${h(label)}</span>${extra}</a>`;
  const acTab=TABS.some(([id])=>id===tab);
  const lock=acc.ok?"":`<span class="pc-navlock" aria-label="precisa do HIDRA Security">${ico("shield",14)}</span>`;
  const acNav=`<nav class="hc-navs" aria-label="Anti-cheat">${TABS.map(x=>link(x,i=>ico(i,18),lock)).join("")}</nav>`;
  let side;
  if(camp){
    // Campeonato criado no CRIAR (dono, 18 Dez 2026): duas seções, troca com um clique no topo do menu.
    const sw=`<nav class="pc-switch" aria-label="Seção"><a class="${acTab?"":"is-on"}" href="/hidra/controle?aba=resumo"${acTab?"":' aria-current="true"'}>${ico("trophy",16)}Campeonato</a><a class="${acTab?"is-on":""}" href="/hidra/controle?aba=ao-vivo"${acTab?' aria-current="true"':""}>${ico("shield",16)}Anti-cheat</a></nav>`;
    side=PC.cartao(camp)+sw+(acTab
      ?(acc.ok&&sala?campeonatoBox(session,{sala,tab,codigo,contagem,camp}):"")+acNav
      :`<nav class="hc-navs" aria-label="Campeonato">${PC.abas(camp).map(([id,label,i])=>PC.travada(camp,id)
        ?`<span class="hc-nav is-locked" aria-disabled="true" title="Campeonato finalizado: só Pagamentos">${PC.icoMenu(i)}<span>${h(label)}</span><span class="pc-navlock">${ico("lock",14)}</span></span>`
        :link([id,label,i],()=>PC.icoMenu(i))).join("")}</nav>`);
  }else side=campeonatoBox(session,{sala,tab,codigo,contagem})+acNav;
  return c.page({title:"Hidra Controle",bare:true,motion:false,styles:["hidra-painel.css","painel-campeonato.css"],scripts:["ui/hidra-controle-vivo.js","ui/painel-campeonato.js"],
    body:`<div class="hc"${sala&&(tab==="ao-vivo"||tab==="telas")?" data-hc-vivo":""}${falta?` data-pc-forma="${Number(camp.t.id)}"`:""}>${falta&&tab==="pagamentos"?avisoForma():""}
  <aside class="hc-side">
    <div class="hc-brand">${ico("shield",30)}<div><small>BLACK HOLE</small><b>Hidra Controle</b></div></div>
    ${side}
    <div class="hc-who">${acc.staff?"Acesso da organização":!acc.ok?"Organizador do campeonato":acc.ate>Date.parse("2900-01-01")?"HIDRA Security vitalício":"HIDRA Security até "+h(when(acc.ate))}</div>
  </aside>
  <section class="hc-main">
    ${flash&&!flash.bad?`<p class="hc-flash" role="status">${h(flash.text)}</p>`:""}
    ${body}
  </section>
  ${flash&&flash.bad?erroPainel(flash.text):""}
</div>`});
}

/** Anti-cheat de quem organiza sem o plano: o que ele ganha e onde assinar (a compra abre no navegador). */
function acTravado(){
  const item=(i,b,t)=>`<li>${ico(i,20)}<div><b>${b}</b><span>${t}</span></div></li>`;
  return `<div class="pc-ac">
    <span class="pc-ac-ico">${ico("shield",40)}</span>
    <h1 class="hc-h1">Anti-cheat do seu campeonato</h1>
    <p>Com o HIDRA Security, cada jogador entra com um código e você acompanha tudo daqui, ao vivo.</p>
    <ul class="pc-ac-list">
      ${item("live","Ao vivo","Quem está protegido, quem caiu e quem fechou o app.")}
      ${item("grid","Telas","A tela de cada jogador durante o campeonato.")}
      ${item("alert","Alertas","Programa proibido aberto aparece na hora.")}
      ${item("ban","Banir","Tire o trapaceiro do campeonato com um clique.")}
    </ul>
    <div class="pc-ac-buy"><a class="hc-btn is-gold" href="/loja/checkout?plano=hidra-controle-7-dias">Assinar 7 dias</a><a class="hc-btn is-ghost" href="/loja/checkout?plano=hidra-controle-vitalicio">Vitalício</a></div>
    <small class="hc-dim">A compra abre no seu navegador. Quando o pagamento confirmar, esta seção libera sozinha.</small>
  </div>`;
}
/** Tem o plano, mas o campeonato foi criado sem anti-cheat: um botão liga. */
function acLigar(session,camp){
  if(camp.fase==="encerrado")return `<h1 class="hc-h1">Anti-cheat</h1><p class="hc-empty">Este campeonato já terminou. O anti-cheat liga no próximo campeonato que você criar.</p>`;
  return `<div class="pc-ac">
    <span class="pc-ac-ico">${ico("shield",40)}</span>
    <h1 class="hc-h1">Ligar o anti-cheat</h1>
    <p>O seu campeonato foi criado sem o anti-cheat. Ligue agora e gere um código para cada jogador.</p>
    <form method="post" action="/hidra/controle/acao">${hidden(session,{acao:"camp-anticheat",id:Number(camp.t.id),aba:"ao-vivo"})}<button type="submit" class="hc-btn is-gold">Ligar anti-cheat neste campeonato</button></form>
  </div>`;
}

function vazio(){
  return `<div class="hc-start">
    ${ico("trophy",40)}
    <h1 class="hc-h1">Crie o seu campeonato</h1>
    <ol class="hc-steps">
      <li><b>Escreva o nome</b><span>No topo do menu, à esquerda, e clique em Criar campeonato.</span></li>
      <li><b>Gere um código para cada jogador</b><span>O código é criado na hora, vale 30 minutos e serve para uma pessoa só.</span></li>
      <li><b>O jogador cola no launcher</b><span>Na aba HIDRA SECURITY: baixa o anti-cheat e conecta o PC com o mesmo código.</span></li>
      <li><b>Acompanhe aqui</b><span>Ao vivo, telas, alertas e, se alguém trapacear, banir do campeonato.</span></li>
    </ol>
  </div>`;
}

function aoVivo(r){
  const card=(n,label,sub,i,k,href)=>`<a class="hc-stat is-${k}" href="${href}">${ico(i,22)}<b>${n}</b><span>${h(label)}</span><small>${h(sub)}</small></a>`;
  const rows=r.devices.length?r.devices.map(d=>`<li><span class="hc-name">${h(d.name)}</span><span class="hc-dim">${h(d.device_name||"PC")}</span>${pill(STATUS[d.status]||["—","off"])}<span class="hc-dim">${d.online?"agora":h(when(d.last_seen))}</span><span>${d.open_alerts?`<span class="hc-pill is-bad">${Number(d.open_alerts)} alerta(s)</span>`:""}</span></li>`).join("")
    :'<li class="hc-empty">Nenhum PC conectado ainda. Gere um código para cada jogador no menu à esquerda.</li>';
  return `<h1 class="hc-h1"><span class="hc-dot"></span>Ao vivo</h1>
  <div class="hc-stats">
    ${card(r.aoVivo,"Telas ao vivo","PCs conectados agora","screen","info","/hidra/controle?aba=telas")}
    ${card(r.alertas,"Alertas","esperando revisão","alert","bad","/hidra/controle?aba=alertas")}
    ${card(r.semSinal,"Sem sinal","fecharam o app ou caíram","off","warn","/hidra/controle?aba=ao-vivo#pcs")}
    ${card(r.faltando,"Sem o anti-cheat",`de ${r.jogadores} jogador(es) que entraram`,"users","off","/hidra/controle?aba=jogadores")}
  </div>
  <h2 class="hc-h2" id="pcs">PCs do campeonato</h2>
  <ul class="hc-list">${rows}</ul>
  <p class="hc-note">Atualiza sozinho a cada 20 segundos.</p>`;
}

function telasTab(list){
  const cards=list.length?list.map(t=>`<figure class="hc-shot">
      <a href="/hidra/controle/tela/${Number(t.id)}" target="_blank" rel="noopener"><img src="/hidra/controle/tela/${Number(t.id)}" alt="Tela de ${h(t.name)}" loading="lazy"></a>
      <figcaption><b>${h(t.name)}</b>${pill(t.online?["Ao vivo","ok"]:["Fora do ar","off"])}<small>${h(when(t.created_at))}${t.device_name?" · "+h(t.device_name):""}</small></figcaption>
    </figure>`).join(""):'<p class="hc-empty">Nenhuma tela ainda. Elas aparecem quando os jogadores conectam o HIDRA Security.</p>';
  return `<h1 class="hc-h1">Telas</h1><div class="hc-shots">${cards}</div>
  <p class="hc-note">A última tela de cada PC, só de quem entrou no seu campeonato, a partir da entrada e por até 24 horas. Atualiza sozinho a cada 20 segundos.</p>`;
}

function jogadoresTab(session,list){
  if(!list.length)return `<h1 class="hc-h1">Jogadores</h1><p class="hc-empty">Ninguém entrou ainda. Gere um código no menu à esquerda e mande para o jogador.</p>`;
  const rows=list.map(p=>{
    const acao=p.banido
      ?actionForm(session,{acao:"desbanir",jogador:p.discord_id,aba:"jogadores"},"Tirar banimento","is-ghost")
      :`<details class="hc-ban"><summary class="hc-btn is-danger">Banir</summary><form method="post" action="/hidra/controle/acao">${hidden(session,{acao:"banir",jogador:p.discord_id,aba:"jogadores"})}
        <label class="hc-label" for="m${h(p.discord_id)}">Motivo (fica registrado)</label><input class="hc-input" id="m${h(p.discord_id)}" name="motivo" required minlength="3" maxlength="200" placeholder="Ex.: programa proibido aberto na partida">
        <button type="submit" class="hc-btn is-danger">Banir deste campeonato</button></form></details>`;
    return `<li class="hc-player${p.banido?" is-banned":""}">
      <span class="hc-name">${h(p.name)}${p.banGeral?' <span class="hc-pill is-bad">Banido do Hidra</span>':""}</span>
      <span class="hc-dim">Entrou ${h(when(p.entrou))}</span>
      <span>${p.banido?pill(["Banido do campeonato","bad"]):p.pc?pill(STATUS[p.pc.status]||["—","off"]):pill(["Ainda não conectou","warn"])}</span>
      <span>${p.pc&&p.pc.alerts?`<span class="hc-pill is-bad">${Number(p.pc.alerts)} alerta(s)</span>`:""}</span>
      <span class="hc-acts">${acao}</span>
    </li>`;}).join("");
  return `<h1 class="hc-h1">Jogadores</h1>
  <div class="hc-thead"><span>Jogador</span><span>Entrou</span><span>Anti-cheat</span><span>Alertas</span><span></span></div><ul class="hc-list hc-players">${rows}</ul>
  <p class="hc-note">Aparece aqui quem usou um código do seu campeonato. O nome é o do Discord da pessoa.</p>`;
}

function alertasTab(r){
  const SEV={high:["Grave","bad"],medium:["Médio","warn"],low:["Leve","info"],info:["Info","off"]};
  const rows=r.listaAlertas.length?r.listaAlertas.map(a=>`<li><span class="hc-name">${h(a.name)}</span>${pill(SEV[a.severity]||["—","off"])}<span>${h(a.title)}</span><span class="hc-dim">${h(when(a.last_seen))}</span><span></span></li>`).join("")
    :'<li class="hc-empty">Nenhum alerta aberto no seu campeonato.</li>';
  return `<h1 class="hc-h1">Alertas</h1><ul class="hc-list">${rows}</ul>
  <p class="hc-note">Alerta não é prova: confira a tela do jogador antes de decidir. Para tirar alguém do campeonato, use Banir em Jogadores.</p>`;
}

function banidosTab(session,list){
  const ban=list.filter(p=>p.banido);
  const rows=ban.length?ban.map(p=>`<li><span class="hc-name">${h(p.name)}</span><span>${h(p.motivo)}</span><span></span><span></span><span class="hc-acts">${actionForm(session,{acao:"desbanir",jogador:p.discord_id,aba:"banidos"},"Tirar banimento","is-ghost")}</span></li>`).join("")
    :'<li class="hc-empty">Ninguém banido do seu campeonato.</li>';
  return `<h1 class="hc-h1">Banidos do campeonato</h1><ul class="hc-list">${rows}</ul>
  <p class="hc-note">Banido aqui não entra mais no seu campeonato com código. Banimento geral do Hidra (todos os campeonatos) é com a organização.</p>`;
}

/** Página principal do painel. */
function painelPage(session,{acc,sala,tab,flash,codigo,contagem,resumo,telas,jogadores,camp=null,extra={}}){
  let body;
  const acTab=TABS.some(([id])=>id===tab);
  if(camp&&!acTab)body=require("./painel-campeonato").corpo(session,camp,tab,extra);
  else if(!acc.ok)body=acTravado();
  else if(!sala)body=camp?acLigar(session,camp):vazio();
  else if(tab==="telas")body=telasTab(telas);
  else if(tab==="jogadores")body=jogadoresTab(session,jogadores);
  else if(tab==="alertas")body=alertasTab(resumo);
  else if(tab==="banidos")body=banidosTab(session,jogadores);
  else body=aoVivo(resumo);
  return shell({session,acc,sala,tab,body,flash,codigo,contagem,camp});
}

/** Sem acesso: a página de venda do HIDRA Security (a compra abre no navegador da pessoa). */
function semAcessoPage(session,{banido=false}={}){
  return require("./security").landingPage({bare:true,
    aviso:banido?"Esta conta está banida do Hidra e não pode usar o painel.":"Você ainda não tem o Hidra Controle. Escolha um plano: assim que o pagamento confirmar, esta aba vira o seu painel."});
}

module.exports={painelPage,semAcessoPage,TABS};

"use strict";
// Hidra Controle (dono, 16 Dez 2026): tela do responsável pelo campeonato. Aberta na 4ª aba do launcher
// (/hidra/controle), sem o topo e o rodapé do site. Resumida: Ao vivo, Jogadores e códigos, Alertas e Banidos.
const c=require("./index");
const {html:h,fmtDayTime,money}=require("../../src/security");

const ICO={
  live:'<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
  ban:'<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  screen:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  off:'<path d="M2 2l20 20"/><path d="M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.3-1.6M12 20h.01"/>',
  key:'<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>'
};
const ico=(k,s=20)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICO[k]}</svg>`;
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString()):"";
const TABS=[["ao-vivo","Ao vivo","live"],["jogadores","Jogadores e códigos","users"],["alertas","Alertas","alert"],["banidos","Banidos","ban"]];
const STATUS={protegido:["Protegido","ok"],alerta:["Alerta","bad"],servicos:["Serviço parado","warn"],"sem-sinal":["Sem sinal","warn"],fechou:["Fechou o app","off"]};
const CODIGO={conectado:["PC conectado","ok"],pegou:["Pegou o código","info"],vencido:["Código venceu","warn"],"nao-pegou":["Ainda não pegou","off"]};
const pill=([t,k])=>`<span class="hc-pill is-${k}">${h(t)}</span>`;

function hidden(session,fields){
  return `<input type="hidden" name="csrf" value="${h(session.csrf)}">`+Object.entries(fields).map(([k,v])=>`<input type="hidden" name="${h(k)}" value="${h(String(v))}">`).join("");
}
const actionForm=(session,fields,label,cls="")=>`<form method="post" action="/hidra/controle/acao" class="hc-inline">${hidden(session,fields)}<button type="submit" class="hc-btn ${cls}">${h(label)}</button></form>`;

function shell({session,acc,cups,t,tab,body,flash}){
  const nav=TABS.map(([id,label,i])=>`<a class="hc-nav${tab===id?" is-on":""}" href="/hidra/controle?t=${t?Number(t.id):""}&aba=${id}"${tab===id?' aria-current="page"':""}>${ico(i,18)}<span>${h(label)}</span></a>`).join("");
  const chips=cups.length?cups.map(x=>`<a class="hc-cup${t&&x.id===t.id?" is-on":""}" href="/hidra/controle?t=${Number(x.id)}&aba=${h(tab)}"${t&&x.id===t.id?' aria-current="true"':""}><b>${h(x.title)}</b><small>${h(x.status==="open"?"Inscrições abertas":x.status==="closed"?"Em andamento / encerrado":"Rascunho")}</small></a>`).join(""):"";
  return c.page({title:"Hidra Controle",bare:true,motion:false,styles:["hidra-painel.css"],scripts:tab==="ao-vivo"&&t?["ui/hidra-controle-vivo.js"]:[],
    seo:{tabTitle:"Hidra Controle · BLACK HOLE"},
    body:`<div class="hc">
  <aside class="hc-side">
    <div class="hc-brand">${ico("shield",30)}<div><small>BLACK HOLE</small><b>Hidra Controle</b></div></div>
    <nav class="hc-navs" aria-label="Seções">${nav}</nav>
    <div class="hc-who">${acc.staff?"Acesso da organização":"Assinatura até "+h(when(acc.ate))}</div>
  </aside>
  <section class="hc-main">
    ${flash?`<p class="hc-flash${flash.bad?" is-bad":""}" role="status">${h(flash.text)}</p>`:""}
    <div class="hc-cups" aria-label="Campeonato">${chips||'<p class="hc-empty">Nenhum campeonato seu ainda. Crie um no painel do campeonato e ele aparece aqui.</p>'}</div>
    ${body}
  </section>
</div>`});
}

function aoVivo(session,t,r){
  const card=(n,label,sub,i,k,href)=>`<a class="hc-stat is-${k}" href="${href}">${ico(i,22)}<b>${n}</b><span>${h(label)}</span><small>${h(sub)}</small></a>`;
  const rows=r.devices.length?r.devices.map(d=>`<li><span class="hc-name">${h(d.name)}</span><span class="hc-dim">${h(d.device_name||"PC")}</span>${pill(STATUS[d.status]||["—","off"])}<span class="hc-dim">${d.online?"agora":h(when(d.last_seen))}</span>${d.open_alerts?`<span class="hc-pill is-bad">${Number(d.open_alerts)} alerta(s)</span>`:""}</li>`).join("")
    :'<li class="hc-empty">Nenhum PC deste campeonato conectou o Hidra Security ainda.</li>';
  return `<h1 class="hc-h1"><span class="hc-dot"></span>Ao vivo</h1>
  <div class="hc-stats">
    ${card(r.aoVivo,"Telas ao vivo","PCs conectados agora","screen","info",`/hidra/controle?t=${t.id}&aba=ao-vivo#pcs`)}
    ${card(r.alertas,"Alertas","esperando revisão","alert","bad",`/hidra/controle?t=${t.id}&aba=alertas`)}
    ${card(r.semSinal,"Sem sinal","fecharam o app ou caíram","off","warn",`/hidra/controle?t=${t.id}&aba=ao-vivo#pcs`)}
    ${card(r.faltando,"Sem o anti-cheat",`de ${r.jogadores} jogador(es) do campeonato`,"users","off",`/hidra/controle?t=${t.id}&aba=jogadores`)}
  </div>
  <h2 class="hc-h2" id="pcs">PCs do campeonato</h2>
  <ul class="hc-list">${rows}</ul>
  <p class="hc-note">Atualiza sozinho a cada 20 segundos.</p>`;
}

function jogadoresTab(session,t,list){
  const manual=Number(t.hidra_liberacao_manual)===1;
  const head=`<h1 class="hc-h1">Jogadores e códigos</h1>
  <div class="hc-mode${manual?" is-on":""}">
    <div>${ico(manual?"lock":"key",22)}<b>${manual?"Liberação manual LIGADA":"Liberação automática"}</b>
    <small>${manual?"Cada jogador só pega o código do anti-cheat na sala depois que você liberar.":"Todo jogador do campeonato pega o código na sala quando o campeonato começa."}</small></div>
    <div class="hc-mode-act">${manual?actionForm(session,{acao:"liberar-todos",t:t.id,aba:"jogadores"},"Liberar todos"):""}
    ${actionForm(session,{acao:manual?"manual-off":"manual-on",t:t.id,aba:"jogadores"},manual?"Desligar liberação manual":"Ligar liberação manual",manual?"is-ghost":"")}</div>
  </div>`;
  if(!list.length)return head+'<p class="hc-empty">Ninguém inscrito neste campeonato ainda.</p>';
  const rows=list.map(p=>{
    const acoes=p.banido
      ?actionForm(session,{acao:"desbanir",t:t.id,jogador:p.discord_id,aba:"jogadores"},"Tirar banimento","is-ghost")
      :`${p.manual?(p.liberado?actionForm(session,{acao:"bloquear",t:t.id,jogador:p.discord_id,aba:"jogadores"},"Bloquear código","is-ghost"):actionForm(session,{acao:"liberar",t:t.id,jogador:p.discord_id,aba:"jogadores"},"Liberar código")):""}
        <details class="hc-ban"><summary class="hc-btn is-danger">Banir</summary><form method="post" action="/hidra/controle/acao">${hidden(session,{acao:"banir",t:t.id,jogador:p.discord_id,aba:"jogadores"})}
        <label class="hc-label" for="m${h(p.discord_id)}">Motivo (o jogador vê)</label><input class="hc-input" id="m${h(p.discord_id)}" name="motivo" required minlength="3" maxlength="200" placeholder="Ex.: programa proibido aberto na partida">
        <button type="submit" class="hc-btn is-danger">Banir deste campeonato</button></form></details>`;
    const cod=p.banido?pill(["Banido do campeonato","bad"]):!p.liberado?pill(["Aguardando você liberar","warn"]):pill(CODIGO[p.codigo]||["—","off"]);
    return `<li class="hc-player${p.banido?" is-banned":""}">
      <span class="hc-name">${h(p.name)}${p.banGeral?' <span class="hc-pill is-bad">Banido do Hidra</span>':""}</span>
      <span class="hc-dim">${h(p.time||"Sem time")}</span>
      <span>${cod}${p.codigoEm&&!p.banido?`<small class="hc-dim"> ${h(when(p.codigoEm))}</small>`:""}</span>
      <span>${p.pc?pill(STATUS[p.pc.status]||["—","off"]):'<span class="hc-dim">Sem PC</span>'}</span>
      <span class="hc-acts">${acoes}</span>
    </li>`;}).join("");
  return head+`<div class="hc-thead"><span>Jogador</span><span>Time</span><span>Código</span><span>PC</span><span></span></div><ul class="hc-list hc-players">${rows}</ul>
  <p class="hc-note">O código é de cada jogador: ele pega na sala do time e cola no Hidra Security. Aqui você vê quando ele pegou e quando o PC conectou. O código nunca aparece para você (nem na live).</p>`;
}

function alertasTab(t,r){
  const SEV={high:["Grave","bad"],medium:["Médio","warn"],low:["Leve","info"],info:["Info","off"]};
  const rows=r.listaAlertas.length?r.listaAlertas.map(a=>`<li><span class="hc-name">${h(a.name)}</span>${pill(SEV[a.severity]||["—","off"])}<span>${h(a.title)}</span><span class="hc-dim">${h(when(a.last_seen))}</span></li>`).join("")
    :'<li class="hc-empty">Nenhum alerta aberto neste campeonato.</li>';
  return `<h1 class="hc-h1">Alertas</h1><ul class="hc-list">${rows}</ul>
  <p class="hc-note">Alerta não é prova: quem decide se é cheat é a organização do Hidra. Se precisar tirar alguém da partida agora, use Banir em Jogadores e códigos.</p>`;
}

function banidosTab(session,t,list){
  const ban=list.filter(p=>p.banido);
  const rows=ban.length?ban.map(p=>`<li><span class="hc-name">${h(p.name)}</span><span class="hc-dim">${h(p.time||"")}</span><span>${h(p.motivo)}</span><span class="hc-acts">${actionForm(session,{acao:"desbanir",t:t.id,jogador:p.discord_id,aba:"banidos"},"Tirar banimento","is-ghost")}</span></li>`).join("")
    :'<li class="hc-empty">Ninguém banido deste campeonato.</li>';
  return `<h1 class="hc-h1">Banidos do campeonato</h1><ul class="hc-list">${rows}</ul>
  <p class="hc-note">Banir aqui vale só para este campeonato. Banimento geral do Hidra (todos os campeonatos) é com a organização.</p>`;
}

/** Página principal do painel. */
function painelPage(session,{acc,cups,t,tab,resumo,jogadores,flash}){
  let body;
  if(!t)body='<p class="hc-empty hc-big">Escolha um campeonato acima.</p>';
  else if(tab==="jogadores")body=jogadoresTab(session,t,jogadores);
  else if(tab==="alertas")body=alertasTab(t,resumo);
  else if(tab==="banidos")body=banidosTab(session,t,jogadores);
  else body=aoVivo(session,t,resumo);
  return shell({session,acc,cups,t,tab,body,flash});
}

/** Sem acesso: explica e oferece a assinatura (a compra abre no navegador da pessoa). */
function semAcessoPage(session,{product,banido=false}){
  const price=product?money(product.price_cents):"";
  return c.page({title:"Hidra Controle",bare:true,motion:false,styles:["hidra-painel.css"],seo:{tabTitle:"Hidra Controle · BLACK HOLE"},
    body:`<div class="hc-gate">
  <div class="hc-gate-card">
    ${ico("shield",46)}
    <small class="hc-eyebrow">PAINEL DO RESPONSÁVEL PELO CAMPEONATO</small>
    <h1>Hidra Controle</h1>
    <p>Acompanhe o anti-cheat do seu campeonato ao vivo: quem está com o Hidra Security ligado, alertas, quem caiu, e libere o código de cada jogador. Se precisar, bana o jogador do campeonato.</p>
    <ul class="hc-gate-list">
      <li>${ico("live",18)}Ao vivo: telas conectadas, alertas e sem sinal</li>
      <li>${ico("key",18)}Códigos: veja quem pegou e libere um por um</li>
      <li>${ico("ban",18)}Banir do campeonato, com motivo</li>
      <li>${ico("users",18)}Nomes do Discord de cada jogador</li>
    </ul>
    ${banido?'<p class="hc-flash is-bad">Esta conta está banida do Hidra e não pode usar o painel.</p>'
      :product&&product.active?`<a class="hc-buy" href="/loja/checkout?plano=${h(product.slug)}">Assinar Hidra Controle · ${h(price)} / 30 dias</a>
    <p class="hc-note">A compra abre no seu navegador. Assim que o pagamento confirmar, esta tela vira o painel.</p>`:'<p class="hc-note">A assinatura ainda não está à venda. Fale com a organização.</p>'}
    <p class="hc-note">Já é da organização? O acesso vem pelo cargo no Discord da BLACK HOLE.</p>
  </div>
</div>`});
}

module.exports={painelPage,semAcessoPage,TABS};

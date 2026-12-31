"use strict";
// Telas do campeonato criado pelo jogador no Painel Hidra Controle (dono, 18 Dez 2026; refeito no mesmo dia).
// Menu enxuto: Início, Pontuação (lançar e corrigir cada queda + classificação geral), Cronograma, Times e
// Configurar (dados e regras de pontos). Mata-mata: Início, Chave, Times e Configurar.
// Lógica e travas em src/painel-campeonato.js; aqui só o HTML (tudo escapado com h()).
const {html:h}=require("../../src/security");

const ICO={
  trophy:'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  home:'<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  play:'<path d="M7 4v16l13-8z"/>',
  score:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16M15 4v16"/>',
  cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  bracket:'<path d="M4 5h5v6H4M4 13h5v6H4M9 8h4v8H9M13 12h7"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  cash:'<rect x="2.5" y="6" width="19" height="13" rx="2"/><circle cx="12" cy="12.5" r="2.5"/><path d="M6 9.5v.01M18 15.5v.01"/>',
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  trash:'<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/>',
  door:'<path d="M14 3H6v18h8M14 12h7M18 9l3 3-3 3"/>',
  wallet:'<path d="M4 7h15a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12v3"/><path d="M16 13.5h.01"/>',
  pix:'<path d="m12 3 4 4-4 4-4-4z"/><path d="m12 13 4 4-4 4-4-4z"/><path d="m3 12 4-4 4 4-4 4z"/><path d="m13 12 4-4 4 4-4 4z"/>'
};
const dinheiro=c=>(Number(c)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
/** Data/hora de Brasília para o campo datetime-local, a partir de um instante UTC (ISO). */
const localDe=v=>{const ms=Date.parse(String(v||""));return Number.isFinite(ms)?new Date(ms-3*3600000).toISOString().slice(0,16):"";};
const ico=(k,s=18)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICO[k]}</svg>`;
const hidden=(session,fields)=>`<input type="hidden" name="csrf" value="${h(session.csrf)}">`+Object.entries(fields).map(([k,v])=>`<input type="hidden" name="${h(k)}" value="${h(String(v))}">`).join("");
const form=(session,s,acao,aba,inner,cls="",extra={},attrs="")=>`<form method="post" action="/hidra/controle/acao" class="${cls}"${attrs}>${hidden(session,{acao:"camp-"+acao,id:Number(s.t.id),aba,...extra})}${inner}</form>`;
const btn=(label,cls="")=>`<button type="submit" class="hc-btn ${cls}">${h(label)}</button>`;
const pill=(t,k)=>`<span class="hc-pill is-${k}">${h(t)}</span>`;
const FASE={rascunho:["Rascunho","off"],inscricoes:["Inscrições abertas","info"],andamento:["Em andamento","ok"],encerrado:["Encerrado","warn"]};
const MESES=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
/** "2026-12-20T20:00" (hora de Brasília) -> "20 Dez · 20:00". */
function quando(v){
  const m=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(String(v||""));
  if(!m)return "";
  return `${Number(m[3])} ${MESES[Number(m[2])-1]} · ${m[4]}:${m[5]}`;
}
/** starts_at em UTC (ISO) -> mesmo formato, em Brasília. */
function quandoIso(v){
  const ms=Date.parse(String(v||""));
  if(!Number.isFinite(ms))return "";
  return quando(new Date(ms-3*3600000).toISOString().slice(0,16));
}
const ehChave=t=>t.format==="mata-mata";
const link=(aba,extra="")=>`/hidra/controle?aba=${aba}${extra}`;

/** Itens do menu do campeonato: [aba, rótulo, ícone]. */
function abas(s){
  if(ehChave(s.t))return [["resumo","Início","home"],["chave","Chave","bracket"],["times","Times","users"],["pagamentos","Pagamentos","cash"],["config","Configurar","gear"]];
  return [["resumo","Início","home"],["pontuacao","Pontuação","score"],...(s.chave?[["chave","Chave final","bracket"]]:[]),
    ["cronograma","Cronograma","cal"],["times","Times","users"],["pagamentos","Pagamentos","cash"],["config","Configurar","gear"]];
}

/** Finalizado: do campeonato, só Pagamentos fica aberto. */
const travada=(s,id)=>s.fase==="encerrado"&&id!=="pagamentos";

function cabeca(s,titulo,sub=""){
  const [ft,fk]=FASE[s.fase]||["—","off"];
  return `<header class="pc-head"><div><h1 class="hc-h1">${h(titulo)}</h1>${sub?`<p class="pc-sub">${sub}</p>`:""}</div>${pill(ft,fk)}</header>`;
}

// ---- Início -------------------------------------------------------------------------------------------
function proximoPasso(session,s){
  const t=s.t,q=s.quedas;
  const card=(icon,cls,titulo,texto,acao)=>`<div class="pc-next${cls}">${ico(icon,26)}<div><b>${titulo}</b><small>${texto}</small></div>${acao}</div>`;
  if(s.fase==="rascunho")return card("play","","Publique para abrir as inscrições","Enquanto for rascunho, ninguém vê o campeonato.",form(session,s,"publicar","resumo",btn("Publicar e abrir inscrições","is-gold")));
  if(s.fase==="encerrado"){
    const campeao=ehChave(t)?(s.chave&&s.chave.champion?s.chave.champion.name:""):(s.tabela[0]?s.tabela[0].team_name:"");
    return card("trophy"," is-done","Campeonato encerrado"+(campeao?": "+h(campeao)+" é o campeão":""),"O resultado final está publicado na página do campeonato.","");
  }
  if(s.fase==="inscricoes")return card("play","","Começa sozinho "+h(quandoIso(t.starts_at))+" (com 2 times ou mais)",
    ehChave(t)?"Quer começar antes? Precisa de pelo menos 2 times confirmados. As inscrições fecham na hora.":"Quer começar antes, ou com 1 time só? Inicie agora ou lance os pontos da Queda 1 direto na Pontuação: as inscrições fecham na hora.",
    form(session,s,"iniciar","resumo",btn("Iniciar campeonato agora","is-gold")));
  if(ehChave(t))return card("bracket","","Marque o vencedor de cada jogo na chave","Quem vence avança. Ao marcar o vencedor da final, o campeonato termina.",`<a class="hc-btn is-gold" href="${link("chave")}">Abrir a chave</a>`);
  if(s.metaBatida){
    const ult=s.lancadas.length?Math.max(...s.lancadas):1;
    return card("trophy","",h(s.tabela[0]?s.tabela[0].team_name:"Um time")+" bateu a meta de pontos","Confira a classificação e finalize: o pódio sai e os pagamentos abrem. Errou um número? Corrija a última queda antes. Se esquecer, finaliza sozinho 24 h depois da última queda.",
      `<a class="hc-btn is-gold" href="${link("pontuacao","&q="+ult)}">Finalizar campeonato</a>`);
  }
  if(q&&q.vez){
    const v=q.vez,n=Number(v.round_no);
    if(v.status==="live"||v.status==="finished")return card("play"," is-live",h(v.label)+" está ao vivo","Quando a queda terminar, lance a colocação e os abates de cada time.",`<a class="hc-btn is-gold" href="${link("pontuacao","&q="+n)}">Lançar pontos da ${h(v.label)}</a>`);
    return card("play","","Próxima: "+h(v.label)+(v.scheduled_at?" · "+h(quando(v.scheduled_at)):""),"Ela abre sozinha no horário. Pode começar agora ou já lançar os pontos.",
      `<div class="pc-acts">${form(session,s,"comecar-queda","resumo",btn("Começar agora","is-ghost"),"",{round:n})}<a class="hc-btn is-gold" href="${link("pontuacao","&q="+n)}">Lançar pontos</a></div>`);
  }
  if(s.chave&&!s.chave.champion)return card("bracket","","Quedas encerradas: agora a chave final","Os 4 melhores jogam 1º x 4º e 2º x 3º, depois a final.",`<a class="hc-btn is-gold" href="${link("chave")}">Abrir a chave</a>`);
  const lista=(q&&q.lista)||[],ult=lista.length?Math.max(...lista.map(m=>Number(m.round_no))):Number(t.rounds);
  return card("trophy","","Todas as quedas lançadas","Confira a classificação e finalize: o pódio sai e os pagamentos abrem. Se esquecer, finaliza sozinho 24 h depois da última queda.",
    `<a class="hc-btn is-gold" href="${link("pontuacao","&q="+ult)}">Finalizar campeonato</a>`);
}

function resumo(session,s){
  const t=s.t,c=s.counts,q=s.quedas;
  const stat=(icon,n,label,sub,href)=>`<a class="hc-stat is-info" href="${href}">${ico(icon,22)}<b>${n}</b><span>${h(label)}</span><small>${h(sub)}</small></a>`;
  const top=!ehChave(t)&&s.tabela.length&&s.lancadas.length?`<section class="pc-card"><div class="pc-card-h"><h2 class="hc-h2">Classificação</h2><a href="${link("pontuacao","&q=geral")}">Ver tudo e editar pontos</a></div>
    <ol class="pc-top">${s.tabela.slice(0,8).map((r,i)=>`<li><span class="pc-pos">${i+1}º</span><span class="hc-name">${h(r.team_name)}</span><span class="hc-dim">${Number(r.kills)} abates</span><b>${Number(r.points)} pts</b></li>`).join("")}</ol></section>`:"";
  return cabeca(s,t.title,`<a href="/torneio/${Number(t.id)}">Ver a página do campeonato</a>`)+proximoPasso(session,s)+`
  <div class="hc-stats pc-stats">
    ${stat("users",Number(c.confirmed||0)+"/"+Number(t.capacity),"Times",c.pending?Number(c.pending)+" pagando agora":"confirmados",link("times"))}
    ${ehChave(t)?stat("bracket",s.chave?s.chave.rounds.length:0,"Rodadas","da chave",link("chave"))
      :stat("score",(q?q.feitas:0)+"/"+(q?q.total:t.rounds),"Quedas","lançadas",link("pontuacao"))}
    ${stat("cal",h(quandoIso(t.starts_at))||"—","Início","Dia 1",link(ehChave(t)?"config":"cronograma"))}
    ${stat("cash",s.caixa?dinheiro(s.caixa.saldo):"—","No caixa do prêmio",s.caixa&&s.caixa.falta?"falta "+dinheiro(s.caixa.falta):"veja em Pagamentos",link("pagamentos"))}
  </div>
  ${top}${gerenciar(session,s)}`;
}

/** Botões de gerenciar do Início: cada um abre a confirmação no lugar (sem janela). */
function gerenciar(session,s){
  const t=s.t,itens=[];
  const caixa=(icon,titulo,texto,inner,cls="")=>`<details class="pc-act${cls?" "+cls:""}"><summary>${ico(icon,20)}<span><b>${titulo}</b><small>${texto}</small></span></summary><div class="pc-act-in">${inner}</div></details>`;
  const ativo=(t.status==="open"||t.status==="closed")&&s.fase!=="encerrado";
  if(t.status==="open")itens.push(caixa("play","Iniciar campeonato","Fecha as inscrições e começa agora.",
    form(session,s,"iniciar","resumo",`<p class="hc-note">Precisa de pelo menos 1 time confirmado.</p>`+btn("Iniciar campeonato agora","is-gold"))));
  if(ativo&&!s.temResultado){
    const fechado=t.status==="closed";
    itens.push(caixa("door",fechado?"Reabrir inscrições":"Mudar a data de início",fechado?"Volta a aceitar times até a data que você escolher.":"Mantém as inscrições abertas até outra data.",
      form(session,s,"reabrir","resumo",`<label class="pc-field"><span>Inscrições abertas até (Brasília)</span><input class="hc-input" name="inicio" type="datetime-local" required value="${h(localDe(t.starts_at))}"></label>
        <p class="hc-note">O campeonato começa nessa hora. O cronograma das quedas anda junto.</p>`+btn(fechado?"Reabrir inscrições":"Salvar nova data","is-gold"))));
  }
  if(!ehChave(t)&&ativo||(!ehChave(t)&&s.fase==="encerrado"&&s.podioRecente)){
    const lista=(s.quedas&&s.quedas.lista)||[];
    const ultima=s.lancadas.length?Math.max(...s.lancadas):0;
    const viva=lista.find(m=>!s.lancadas.includes(Number(m.round_no))&&(m.status==="live"||m.status==="finished"));
    const alvo=viva||(ultima?lista.find(m=>Number(m.round_no)===ultima):null);
    if(alvo&&!(s.caixa&&s.caixa.algumPago))itens.push(caixa("undo","Cancelar "+h(alvo.label)+" para refazer",viva?"Ela volta para Agendada.":"O resultado sai e a classificação recalcula.",
      form(session,s,"cancelar-queda","resumo",`<label class="pc-check"><input type="checkbox" name="ack" value="yes"> Cancelar a ${h(alvo.label)}${viva?"":" e apagar o resultado dela"}</label>`+btn("Cancelar "+alvo.label,"is-danger"),"",{round:Number(alvo.round_no)})));
  }
  if(s.fase==="andamento"&&!ehChave(t)&&s.lancadas.length&&!s.chave)itens.push(caixa("trophy","Finalizar agora","Publica o pódio com as quedas já lançadas.",
    `<p class="hc-note">Encerra com as ${s.lancadas.length} queda(s) já lançadas. As que faltam saem da conta.</p>`+
    form(session,s,"encerrar","resumo",`<label class="pc-check"><input type="checkbox" name="ack" value="yes"> Entendi, finalizar agora</label>`+btn("Finalizar campeonato","is-danger"))));
  if(s.fase!=="encerrado"&&!(s.caixa&&s.caixa.algumPago))itens.push(caixa("trash","Apagar campeonato","As inscrições pagas voltam para cada jogador e a taxa de R$ 1,00 volta para você.",
    form(session,s,"apagar","resumo",`<p class="hc-note">Não dá para desfazer. O Pix que você pôs no prêmio também volta para o seu saldo.</p>
      <label class="pc-field"><span>Para confirmar, escreva APAGAR</span><input class="hc-input" name="confirma" autocomplete="off" maxlength="10" required></label>`+btn("Apagar campeonato","is-danger")),"is-danger"));
  if(!itens.length)return "";
  return `<section class="pc-card"><div class="pc-card-h"><h2 class="hc-h2">Gerenciar</h2></div><div class="pc-acts-grid">${itens.join("")}</div></section>`;
}

// ---- Pontuação -----------------------------------------------------------------------------------------
function abasQuedas(s,sel){
  const lista=(s.quedas&&s.quedas.lista)||[];
  const feitas=new Set(s.lancadas),vez=s.quedas&&s.quedas.vez?Number(s.quedas.vez.round_no):0;
  const item=(q,label,mark,on)=>`<a class="pc-qtab${on?" is-on":""}" href="${link("pontuacao","&q="+q)}"${on?' aria-current="page"':""}>${mark}${h(label)}</a>`;
  return `<nav class="pc-qtabs" aria-label="Quedas">${item("geral","Geral","",sel==="geral")}${lista.map(m=>{const n=Number(m.round_no);
    const mark=feitas.has(n)?`<i class="pc-qm is-ok">${ico("check",12)}</i>`:m.status==="live"?'<i class="pc-qm is-live"></i>':n===vez?'<i class="pc-qm is-next"></i>':'<i class="pc-qm"></i>';
    return item(n,m.label||"Queda "+n,mark,sel===n);}).join("")}</nav>`;
}

function tabelaGeral(g){
  if(!g||!g.rows.length)return `<p class="hc-empty pc-empty">Nenhum time confirmado ainda. Quando os times se inscreverem, eles aparecem aqui.</p>`;
  const qs=Array.from({length:g.rounds},(_,i)=>`<th class="pc-c">Q${i+1}</th>`).join("");
  const rows=g.rows.map((r,i)=>`<tr><td class="pc-pos">${i+1}º</td><td class="hc-name">${h(r.team_name)}</td>${r.porQueda.map(v=>`<td class="pc-c${v===null?" hc-dim":""}">${v===null?"—":Number(v)}</td>`).join("")}<td class="pc-c">${Number(r.kills)}</td><td class="pc-c pc-total">${Number(r.points)}</td></tr>`).join("");
  return `<div class="pc-scroll"><table class="pc-table"><thead><tr><th>#</th><th>Time</th>${qs}<th class="pc-c">Abates</th><th class="pc-c">Total</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p class="hc-note">Para mudar os pontos de uma queda, clique nela aqui em cima.</p>`;
}

function tabelaQueda(session,s,qd){
  const meta=qd.meta||{},n=qd.n,ed=qd.editavel||{ok:false};
  const st=qd.lancada?pill("Lançada","ok"):meta.status==="live"?pill("Ao vivo","bad"):pill(meta.scheduled_at?"Agendada · "+quando(meta.scheduled_at):"Ainda não lançada","info");
  const head=`<div class="pc-qhead"><div><h2 class="hc-h2">${h(meta.label||"Queda "+n)}</h2><small class="hc-dim">Mapa: ${h(meta.map_name||"Livre")}</small></div>${st}</div>`;
  if(s.fase==="rascunho")return `<section class="pc-card">${head}<div class="pc-warn">Publique o campeonato para os times se inscreverem e você lançar os pontos.${form(session,s,"publicar","pontuacao",btn("Publicar e abrir inscrições","is-gold"),"",{q:n})}</div></section>`;
  if(!qd.times.length)return `<section class="pc-card">${head}<p class="hc-empty">Nenhum time confirmado ainda. Quando os times se inscreverem, eles aparecem aqui para você lançar os pontos.</p></section>`;
  const r=s.regras||{placements:{},killPoints:1};
  const tr=qd.times.map(x=>{const id=Number(x.id),dis=ed.ok?"":" disabled";
    return `<tr data-pc-row${x.wo?' class="is-wo"':""}><td class="hc-name">${h(x.team_name)}</td>
      <td><label class="hc-sr" for="p${id}">Colocação de ${h(x.team_name)}</label><input class="hc-input pc-num" id="p${id}" name="pos_${id}" type="number" min="1" max="${qd.times.length}" inputmode="numeric" value="${x.placement===null?"":Number(x.placement)}" placeholder="—" data-pc-pos data-nome="${h(x.team_name)}"${dis}></td>
      <td><label class="hc-sr" for="k${id}">Abates de ${h(x.team_name)}</label><input class="hc-input pc-num" id="k${id}" name="kills_${id}" type="number" min="0" max="999" inputmode="numeric" value="${x.kills===null?"":Number(x.kills)}" placeholder="0" data-pc-kills${dis}></td>
      <td><label class="hc-sr" for="a${id}">Bônus ou punição de ${h(x.team_name)}</label><input class="hc-input pc-num" id="a${id}" name="ajuste_${id}" type="number" min="-1000" max="1000" inputmode="numeric" value="${x.bonus?Number(x.bonus):""}" placeholder="0" data-pc-bonus${dis}></td>
      <td><label class="hc-sr" for="m${id}">Pontos de ${h(x.team_name)}</label><input class="hc-input pc-num pc-pts-in" id="m${id}" name="pontos_${id}" type="number" min="-10000" max="100000" inputmode="numeric" value="${x.manual===null?"":Number(x.manual)}" placeholder="${x.score===null?"auto":Number(x.score)}" data-pc-manual${dis}></td>
      <td class="pc-c"><label class="pc-wo"><input type="checkbox" name="wo_${id}" value="1" data-pc-wo${x.wo?" checked":""}${dis}><span class="hc-sr">${h(x.team_name)} não jogou (W.O.)</span></label></td>
    </tr>`;}).join("");
  const aviso=!ed.ok?`<div class="pc-warn">${h(ed.motivo||"Esta queda não pode ser lançada agora.")}</div>`
    :s.t.status==="open"?`<div class="pc-warn is-info">As inscrições estão abertas. Ao lançar, elas fecham e o campeonato começa.</div>`
    :ed.lancada&&s.fase==="encerrado"?`<div class="pc-warn is-info">O campeonato já encerrou. Ao salvar, o pódio é calculado de novo.</div>`:"";
  const label=ed.lancada?"Salvar correção da "+(meta.label||"Queda "+n):"Lançar "+(meta.label||"Queda "+n);
  const ultima=s.lancadas.length?Math.max(...s.lancadas):0;
  const lista=(s.quedas&&s.quedas.lista)||[];
  const derradeira=lista.length?Math.max(...lista.map(m=>Number(m.round_no))):Number(s.t.rounds);
  const metaAqui=s.metaBatida&&qd.lancada&&n===ultima;
  const finalizar=s.fase==="encerrado"||ehChave(s.t)||(n!==derradeira&&!metaAqui)?""
    :s.chave?`<div class="pc-fin is-wait">${ico("bracket",22)}<div><b>Última queda</b><small>Depois dela vem a Chave final: o pódio sai lá.</small></div><a class="hc-btn is-ghost" href="${link("chave")}">Ir para a Chave final</a></div>`
    :metaAqui&&n!==derradeira?`<div class="pc-fin">${ico("trophy",26)}<div><b>Meta de pontos batida</b><small>As quedas que faltam saem. Finalizar publica o pódio; depois disso só a aba Pagamentos fica aberta.</small></div>
      ${form(session,s,"encerrar","pagamentos",`<label class="pc-check"><input type="checkbox" name="ack" value="yes" required> Conferi a classificação</label>`+btn("Finalizar campeonato","is-gold"),"pc-fin-f")}</div>`
    :!qd.lancada?`<div class="pc-fin is-wait">${ico("trophy",22)}<div><b>Esta é a última queda</b><small>Lance os pontos dela e o botão <b>Finalizar campeonato</b> aparece aqui.</small></div></div>`
    :`<div class="pc-fin">${ico("trophy",26)}<div><b>Todas as quedas lançadas</b><small>Finalizar publica o pódio. Depois disso o campeonato não muda mais: só a aba Pagamentos fica aberta.</small></div>
      ${form(session,s,"encerrar","pagamentos",`<label class="pc-check"><input type="checkbox" name="ack" value="yes" required> Conferi a classificação</label>`+btn("Finalizar campeonato","is-gold"),"pc-fin-f")}</div>`;
  const cancelar=ed.ok&&qd.lancada&&n===ultima?`<details class="hc-end pc-end"><summary>Cancelar esta queda para refazer</summary>
    ${form(session,s,"cancelar-queda","pontuacao",`<p class="hc-note">O resultado dela sai e a classificação recalcula. Depois você lança de novo.</p><label class="pc-check"><input type="checkbox" name="ack" value="yes"> Cancelar a ${h(meta.label||"Queda "+n)}</label>`+btn("Cancelar "+(meta.label||"Queda "+n),"is-danger"),"",{round:n,q:n})}</details>`:"";
  const tabela=`<div class="pc-scroll"><table class="pc-table pc-edit"><thead><tr><th>Time</th><th class="pc-c">Colocação</th><th class="pc-c">Abates</th><th class="pc-c" title="Pontos a mais (bônus) ou a menos (punição, com -)">Bônus / Punição</th><th class="pc-c">Pontos</th><th class="pc-c" title="O time não jogou esta queda: fica com 0 ponto, depois do último que jogou">W.O.</th></tr></thead><tbody>${tr}</tbody></table></div>
    <p class="hc-note"><b>Bônus / Punição</b>: pontos a mais ou a menos, só deste time nesta queda. Ex.: <b>5</b> dá 5 pontos de bônus; <b>-10</b> tira 10 pontos (punição por regra quebrada). Deixe vazio se não tiver.</p>
    <p class="hc-note"><b>Pontos</b> calcula sozinho: colocação + abates × ${Number(r.killPoints)} + bônus/punição. Quer outro total? Escreva nele, e ele vale no lugar do cálculo.</p>`;
  return `<section class="pc-card">${head}${aviso}${ed.ok?form(session,s,"lancar","pontuacao",tabela+`<div class="pc-save">${btn(label,"is-gold")}</div>`,"",{round:n,q:n},
    ` novalidate data-pc-pontos data-p="${h(JSON.stringify(r.placements||{}))}" data-k="${Number(r.killPoints)||0}" data-total="${qd.times.length}"`):tabela}${cancelar}</section>${finalizar}`;
}

function pontuacao(session,s,x){
  const sel=x&&x.q==="geral"?"geral":Number(x&&x.q)||"geral";
  const corpo=sel==="geral"?`<section class="pc-card">${tabelaGeral(x&&x.geral)}</section>`:tabelaQueda(session,s,x.quadro);
  return cabeca(s,"Pontuação","Lance a colocação e os abates de cada queda. Dá para corrigir depois.")+abasQuedas(s,sel)+corpo;
}

// ---- Chave ---------------------------------------------------------------------------------------------
function chave(session,s){
  const b=s.chave;
  if(!b||!b.rounds||!b.teams)return cabeca(s,ehChave(s.t)?"Chave":"Chave final")+`<p class="hc-empty">${ehChave(s.t)?"A chave aparece quando houver times confirmados.":"A chave final aparece depois da última queda: os 4 melhores jogam 1º x 4º e 2º x 3º, depois a final."}</p>`;
  // Mata-mata: dá para corrigir até depois da final (não há pódio oficial). Chave final do Profissional: até 48 h depois do pódio.
  const pode=s.t.status==="closed"&&(ehChave(s.t)||s.fase!=="encerrado"||s.podioRecente);
  const ultimaRodada=b.rounds.length?Number(b.rounds[b.rounds.length-1].round):0;
  // A final encerra o campeonato: escolhe o time e marca "Conferi" (rodada de testes, 19 Dez 2026).
  const decidirFinal=m=>form(session,s,"vencedor","chave",
    `<div class="pc-final-pick">${[m.a,m.b].map(x=>`<label class="pc-team${m.winner===x.reg?" is-win":""}"><input type="radio" name="vencedor" value="${Number(x.reg)}" required${m.winner===x.reg?" checked":""}> ${h(x.name)}</label>`).join("")}</div>
     <label class="pc-check"><input type="checkbox" name="ack" value="yes" required> Conferi o vencedor: a final encerra o campeonato</label>${btn(m.winner?"Trocar o campeão":"Decidir a final","is-gold")}`,
    "pc-final-f",{rodada:Number(m.round),jogo:Number(m.slot)});
  const col=b.rounds.map(r=>`<div class="pc-col"><span class="pc-k">${h(r.name)}</span>${r.matches.map(m=>{
    if(pode&&Number(m.round)===ultimaRodada&&m.a&&m.b&&!m.bye){
      const limparF=m.winner?form(session,s,"vencedor","chave",`<button type="submit" class="pc-clear">Apagar resultado</button>`,"pc-inline",{rodada:Number(m.round),jogo:Number(m.slot),limpar:1}):"";
      return `<div class="pc-match is-final">${decidirFinal(m)}${limparF}</div>`;
    }
    const lado=x=>{
      if(!x)return `<span class="pc-team is-empty">${m.bye&&r.round===1?"Passa direto":"A definir"}</span>`;
      const win=m.winner===x.reg;
      if(!pode||!m.a||!m.b||m.bye)return `<span class="pc-team${win?" is-win":""}">${h(x.name)}</span>`;
      return form(session,s,"vencedor","chave",`<button type="submit" class="pc-team${win?" is-win":""}" title="Marcar ${h(x.name)} como vencedor">${h(x.name)}</button>`,"pc-inline",{rodada:Number(m.round),jogo:Number(m.slot),vencedor:Number(x.reg)});
    };
    const limpar=pode&&m.winner&&!m.bye?form(session,s,"vencedor","chave",`<button type="submit" class="pc-clear">Apagar resultado</button>`,"pc-inline",{rodada:Number(m.round),jogo:Number(m.slot),limpar:1}):"";
    return `<div class="pc-match">${lado(m.a)}${lado(m.b)}${limpar}</div>`;}).join("")}</div>`).join("");
  const sub=pode?"Clique no time que venceu cada jogo. Trocar ou apagar um vencedor apaga também os resultados das rodadas seguintes."
    :s.fase==="encerrado"?"Pódio publicado: a chave ficou definitiva.":"A chave libera quando o campeonato começar.";
  return cabeca(s,ehChave(s.t)?"Chave":"Chave final",sub)+
    (b.champion?`<div class="pc-next is-done">${ico("trophy",26)}<div><b>${h(b.champion.name)} é o campeão</b><small>${pode?"Errou? Escolha o outro time da final e confirme"+(ehChave(s.t)?"":" (até 48 h depois do pódio)")+".":"O resultado está publicado na página do campeonato."}</small></div></div>`:"")+
    `<div class="pc-bracket">${col}</div>`;
}

// ---- Cronograma, Times, Configurar -----------------------------------------------------------------------
function cronograma(session,s){
  const lista=(s.quedas&&s.quedas.lista)||[];
  const feitas=new Set(s.lancadas);
  const st=m=>feitas.has(m.round_no)?pill("Lançada","ok"):m.status==="live"?pill("Ao vivo","bad"):m.status==="finished"?pill("Corrigindo","warn"):pill("Agendada","info");
  const rows=lista.map(m=>{
    const livre=!feitas.has(m.round_no)&&m.status==="scheduled"&&s.fase!=="encerrado";
    const n=Number(m.round_no),dis=livre?"":" disabled";
    return `<tr class="${livre?"":"is-lock"}">
      <td><label class="hc-sr" for="l${n}">Nome da queda ${n}</label><input class="hc-input" id="l${n}" name="label_${n}" maxlength="50" value="${h(m.label)}"${dis}></td>
      <td><label class="hc-sr" for="mp${n}">Mapa da queda ${n}</label><input class="hc-input" id="mp${n}" name="map_${n}" maxlength="50" value="${h(m.map_name||"Livre")}"${dis}></td>
      <td><label class="hc-sr" for="w${n}">Data e hora da queda ${n}</label><input class="hc-input" id="w${n}" name="when_${n}" type="datetime-local" value="${h(String(m.scheduled_at||"").slice(0,16))}"${dis}></td>
      <td class="pc-c">${st(m)}</td></tr>`;}).join("");
  return cabeca(s,"Cronograma","No horário, a queda abre sozinha para os jogadores. Queda lançada ou ao vivo não muda.")+
    form(session,s,"cronograma","cronograma",`<section class="pc-card"><div class="pc-scroll"><table class="pc-table pc-cronos"><thead><tr><th>Queda</th><th>Mapa</th><th>Data e hora (Brasília)</th><th class="pc-c">Situação</th></tr></thead><tbody>${rows||'<tr><td colspan="4" class="hc-empty">Sem quedas.</td></tr>'}</tbody></table></div></section>
    ${s.fase==="encerrado"?"":`<div class="pc-save">${btn("Salvar cronograma","is-gold")}</div>`}`);
}

function times(session,s){
  const ST={confirmed:["Confirmado","ok"],pending:["Pagando","warn"],expired:["Reserva venceu","off"],review:["Em análise","warn"],refunded:["Devolvido","off"],cancelled:["Cancelado","off"],desclassificado:["Desclassificado","bad"]};
  const pode=s.t.status==="open";
  // Desclassificar (rodada de testes, 19 Dez 2026): com o campeonato rolando, antes do pódio e de pagar prêmio.
  const podeDesc=s.t.status==="closed"&&s.fase!=="encerrado"&&!(s.caixa&&s.caixa.algumPago);
  const rows=s.times.map(r=>{
    const [tt,tk]=ST[r.status]||[r.status,"off"];
    const rec=pode&&(r.status==="confirmed"||r.status==="pending")?`<details class="hc-ban"><summary class="hc-btn is-danger">Recusar</summary>
      ${form(session,s,"recusar-time","times",`<p class="hc-note">O time sai do campeonato e o que ele pagou volta para a carteira de quem pagou.</p>`+btn("Recusar "+r.team_name,"is-danger")+`<button type="button" class="hc-btn" data-pc-fechar>Fechar</button>`,"",{inscricao:Number(r.id)})}</details>`
      :podeDesc&&r.status==="confirmed"?`<details class="hc-ban"><summary class="hc-btn is-danger">Desclassificar</summary>
      ${form(session,s,"desclassificar","times",`<p class="hc-note">Para teaming, cheat ou regra quebrada. O time sai da classificação e da chave e <b>não recebe a inscrição de volta</b>.</p>
        <label class="hc-label" for="dm${Number(r.id)}">Motivo (fica registrado)</label><textarea class="hc-input" id="dm${Number(r.id)}" name="motivo" rows="3" minlength="6" maxlength="300" required placeholder="Ex.: teaming com o time X na Queda 2, provado no vídeo."></textarea>
        <label class="pc-check"><input type="checkbox" name="ack" value="yes" required> Confirmo a desclassificação</label>`+btn("Desclassificar "+r.team_name,"is-danger")+`<button type="button" class="hc-btn" data-pc-fechar>Fechar</button>`,"",{inscricao:Number(r.id)})}</details>`:"";
    const motivo=r.motivo?`<small class="hc-dim pc-motivo" title="${h(r.motivo)}">${h(r.motivo)}</small>`:"";
    return `<tr><td class="hc-name">${h(r.team_name)}${motivo}</td><td class="hc-dim">${h(r.captain_name||"")}</td><td class="pc-c hc-dim">${(r.players||[]).length}</td><td class="pc-c">${pill(tt,tk)}</td><td class="pc-r">${rec}</td></tr>`;}).join("");
  const conf=s.times.filter(r=>r.status==="confirmed").length;
  return cabeca(s,"Times",`${conf} confirmado(s) de ${Number(s.t.capacity)} vagas. ${pode?"Dá para recusar um time até o campeonato começar.":podeDesc?"O campeonato começou: um time pego em teaming ou cheat pode ser desclassificado (sem devolução).":"Depois que o campeonato começa, os times ficam travados."}`)+
    `<section class="pc-card">${rows?`<div class="pc-scroll"><table class="pc-table pc-times"><thead><tr><th>Time</th><th>Capitão</th><th class="pc-c">Jogadores</th><th class="pc-c">Situação</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
      :'<p class="hc-empty">Nenhum time inscrito ainda. Divulgue a página do campeonato para os times se inscreverem.</p>'}</section>`;
}

// ---- Pagamentos -----------------------------------------------------------------------------------------
// Caixa do prêmio (dono, 18 Dez 2026). Antes da tela, a barra de vidro pergunta como pagar os vencedores
// (Pix, Saldo + Pix, Inscrições, Inscrições + Pix). Cada prêmio em dinheiro é liberado daqui para o saldo de quem
// ganhou; o item (skin etc.) é entregue por fora; o que sobra no caixa é do organizador.
const FORMA_ICO={pix:["pix"],carteira:["wallet","pix"],inscricoes:["users"],inscricoes_pix:["users","pix"]};
function formaPainel(session,s,inicial){
  const c=s.caixa,CPm=require("../../src/camp-pagamentos");
  const cobre=v=>c.totalPremios?Math.min(100,Math.round(v*100/c.totalPremios)):100;
  const prev={pix:"Você coloca "+dinheiro(c.totalPremios)+" por Pix.",carteira:"Seu saldo entra primeiro; o resto, por Pix.",
    inscricoes:c.totalPremios?`Hoje as inscrições cobrem ${cobre(c.inscricoes)}% dos prêmios.`:"Sem prêmio em dinheiro cadastrado.",
    inscricoes_pix:c.totalPremios&&c.inscricoes<c.totalPremios?`Inscrições ${dinheiro(c.inscricoes)} + Pix ${dinheiro(c.totalPremios-c.inscricoes)}.`:"As inscrições já cobrem tudo; Pix só se quiser."};
  const opcoes=Object.entries(CPm.FORMAS).map(([k,f],i)=>`<label class="pp-opt"><input type="radio" name="forma" value="${k}"${(c.forma||"inscricoes_pix")===k?" checked":""} required>
      <span class="pp-opt-ico">${FORMA_ICO[k].map(x=>ico(x,16)).join('<i aria-hidden="true">+</i>')}</span>
      <span class="pp-opt-tx"><b>${h(f.nome)}</b><small>${h(f.desc)}</small><em>${h(prev[k])}</em></span><span class="pp-opt-dot" aria-hidden="true"></span></label>`).join("");
  return `<div class="pp-sheet${inicial?" is-open":""}" id="forma-pagar" role="dialog" aria-modal="true" aria-labelledby="pp-sheet-t">
    ${inicial?'<div class="pp-sheet-bg" aria-hidden="true"></div>':'<a class="pp-sheet-bg" href="#" aria-label="Fechar"></a>'}
    <aside class="pp-glass">
      <span class="pc-k">${ico("cash",14)} PAGAMENTOS</span>
      <h2 id="pp-sheet-t">Como deseja pagar os vencedores?</h2>
      <p>Prêmio em dinheiro: <b>${dinheiro(c.totalPremios)}</b> · Inscrições pagas até agora: <b>${dinheiro(c.inscricoes)}</b></p>
      ${form(session,s,"forma","pagamentos",`<div class="pp-opts">${opcoes}</div>
        <p class="pp-sheet-note">Dá para trocar depois, até o primeiro prêmio ser pago. O que sobrar no caixa no fim fica para você.</p>
        <div class="pp-sheet-btns">${btn(c.forma?"Salvar":"Continuar","is-gold")}${inicial?"":'<a class="hc-btn is-ghost" href="#">Cancelar</a>'}</div>`)}
    </aside></div>`;
}
function pagamentos(session,s){
  const c=s.caixa,t=s.t;
  if(!c)return cabeca(s,"Pagamentos")+`<p class="hc-empty">Não deu para carregar os pagamentos agora. Atualize a página.</p>`;
  const aberto=t.status!=="draft"&&t.status!=="cancelled"&&!c.sobraPaga;
  const pixOk=aberto&&c.forma&&c.podePix,saldoOk=aberto&&c.forma&&c.podeSaldo;
  const pagoPremio=c.pagos-c.sobraPaga;
  const comTaxa=c.usaInscricoes&&c.pct&&!c.sobraPaga?Math.max(0,c.aPagar+c.taxaCents-c.paraPremios):0;
  const termo=(cls,label,valor,sub="")=>`<div class="pp-t${cls}"><span>${label}</span><b>${dinheiro(valor)}</b>${sub?`<small>${sub}</small>`:""}</div>`;
  const partes=[];
  if(c.usaInscricoes)partes.push(termo("","Das inscrições",c.inscricoes,c.pct?`sua taxa: ${Number(c.pct)}%`:"pagas até agora"));
  if(c.podePix||c.fundos)partes.push(termo("","Do seu bolso",c.fundos,c.podeSaldo?"saldo + Pix":"por Pix"));
  if(pagoPremio)partes.push(termo(" is-out","Já pago",pagoPremio,"para os vencedores"));
  const ops=partes.map((x,i)=>i===0?x:`<i aria-hidden="true">${x.includes("is-out")?"−":"+"}</i>${x}`).join("");
  const conta=`<div class="pp-eq">${ops}<i aria-hidden="true">=</i>${termo(" is-box"+(c.falta?" is-bad":" is-ok"),"Para os prêmios",c.paraPremios)}</div>
    ${!c.usaInscricoes&&c.inscricoes?`<p class="pp-side">${ico("users",14)} Inscrições pagas: <b>${dinheiro(c.inscricoes)}</b>. Ficam para você no fim.</p>`:""}`;
  const cobre=c.totalPremios?Math.min(100,Math.round((c.paraPremios+pagoPremio)*100/c.totalPremios)):100;
  const barra=c.totalPremios?`<div class="pp-bar"><div class="pp-bar-h"><span>Prêmios em dinheiro <b>${dinheiro(c.totalPremios)}</b></span><span class="${c.falta?"is-bad":"is-ok"}">${c.falta?`Falta ${dinheiro(c.falta)}`:"Caixa cobre tudo"}</span></div>
      <div class="pp-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${cobre}" aria-label="O caixa cobre ${cobre}% dos prêmios"><i class="pp-w${Math.round(cobre/5)*5}"></i></div></div>`
    :`<p class="hc-note">Nenhum prêmio em dinheiro. Para pagar alguém pelo caixa, coloque um valor em R$ no <a href="${link("config")}">Configurar</a>.</p>`;
  // Só o que pode sair: o recebido de outros jogadores fica na espera, como na doação e no aluguel.
  let saldoCart=0,trava="";
  if(saldoOk)try{
    const R=require("../../src/referrals"),SS=require("../../src/senha-saque"),eu=String(session.userId),e=SS.estado(eu);
    saldoCart=Math.max(0,(Number(R.balance(eu).available)||0)-R.heldIncoming(eu));
    trava=require("../../src/situacoes").emSituacao(eu)?"Seu saldo está pausado: uma partida sua está com a staff."
      :!e.cadastrada?"Primeiro cadastre seu CPF e sua senha de saque na carteira do site."
      :e.liberaEm?`Por segurança, seu saldo libera em ${SS.quando(e.liberaEm)}.`:"";
  }catch{saldoCart=0;}
  const sugere=c.falta||comTaxa,sugTxt=sugere?(sugere/100).toFixed(2).replace(".",","):"";
  const acoes=[];
  if(saldoOk)acoes.push(`<div class="pp-src"><span>${ico("wallet",18)} <b>Do seu saldo</b><small>Disponível: ${dinheiro(saldoCart)}</small></span>
    ${trava?`<small class="pp-trava">${h(trava)}</small>`:form(session,s,"saldo","pagamentos",`<label class="hc-sr" for="pp-saldo">Valor do saldo</label><input id="pp-saldo" class="hc-input" name="valor" inputmode="decimal" maxlength="10" placeholder="0,00" value="${h(saldoCart?((Math.min(saldoCart,sugere||saldoCart))/100).toFixed(2).replace(".",","):"")}" required><label class="hc-sr" for="pp-senha">Senha de saque</label><input id="pp-senha" class="hc-input" name="senha" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="Senha de saque" required>`+btn("Usar saldo","is-gold"),"pp-src-f")}</div>`);
  if(pixOk)acoes.push(`<div class="pp-src"><span>${ico("pix",18)} <b>Por Pix</b><small>Abre no navegador; entra sozinho quando aprovar.</small></span><a class="hc-btn ${sugere?"is-gold":"is-ghost"}" href="/loja/premio/${Number(t.id)}">Colocar ${sugTxt?"R$ "+sugTxt:"por Pix"}</a></div>`);
  const aviso=!c.forma?"":c.falta&&!pixOk&&!saldoOk?`<div class="pc-warn"><span>As inscrições ainda não cobrem os prêmios: faltam <b>${dinheiro(c.falta)}</b>. Espere mais inscrições ou <a href="#forma-pagar">troque a forma de pagar</a> para incluir Pix.</span></div>`
    :comTaxa>c.falta&&(pixOk||saldoOk)?`<p class="pp-side">${ico("cash",14)} Para ainda ficar com sua taxa de ${Number(c.pct)}%, coloque <b>${dinheiro(comTaxa)}</b>.</p>`:"";
  const forma=c.forma?`<div class="pp-forma"><span>${FORMA_ICO[c.forma].map(x=>ico(x,16)).join("")} Pagando com <b>${h(c.formaNome)}</b></span>${c.algumPago?"":'<a href="#forma-pagar">Trocar</a>'}</div>`:"";
  const topo=`<section class="pc-card pp-cash"><div class="pc-card-h"><h2 class="hc-h2">Caixa do prêmio</h2>${forma}</div>${conta}${barra}${aviso}${acoes.length?`<div class="pp-srcs">${acoes.join("")}</div>`:""}</section>`;

  const MED={"1":["1","gold"],"2":["2","silver"],"3":["3","bronze"],"4":["4","plain"],mvp:["★","mvp"]};
  const linhas=c.premios.filter(p=>p.status!=="sem").map(p=>{
    const [sym,cor]=MED[p.place]||["?","plain"];
    const valor=`<div class="pp-val">${p.cents?`<b>${dinheiro(p.cents)}</b>`:""}${p.extra?`<span class="pp-item">${p.cents?"+ ":""}${h(p.extra)}</span>`:""}</div>`;
    const quem=p.quem?`<span class="pp-who">${ico("trophy",14)} ${h(p.quem)}</span>`:`<span class="pp-who is-dim">${h(p.why||(c.fim?"—":"Sai quando o pódio for publicado"))}</span>`;
    let acao="";
    if(p.status==="pago")acao=`${pill("Pago","ok")}${p.extra?`<small class="pp-hint">Item por fora</small>`:""}`;
    else if(p.status==="fora")acao=pill("Item: entregar por fora","off");
    else if(p.status==="sem-time")acao=pill("Sem ganhador","off");
    else if(!c.fim)acao=`<span class="pp-wait">${ico("cal",14)} Depois do pódio</span>`;
    else if(!c.forma)acao=`<a class="pp-wait" href="#forma-pagar">Escolha como pagar</a>`;
    else if(p.cents>c.paraPremios)acao=`<span class="pp-wait is-bad">Falta ${dinheiro(p.cents-c.paraPremios)}</span>`;
    else acao=`<details class="pp-pay"><summary class="hc-btn is-gold">Liberar pagamento</summary><div class="pp-pay-in">
        ${form(session,s,"liberar","pagamentos",`<p>${dinheiro(p.cents)} sai do caixa e cai no saldo de <b>${h(p.quem||"quem ganhou")}</b>${p.place==="mvp"?"":" (dividido entre o time, como a sala combinou)"}. Não dá para desfazer, e o resultado do campeonato trava.</p>
          <label class="pc-check"><input type="checkbox" name="ack" value="yes" required> Confirmo o pagamento do ${h(p.label)}</label>`+btn("Pagar "+dinheiro(p.cents),"is-gold"),"",{place:p.place})}</div></details>`;
    return `<li class="pp-row is-${cor}${p.status==="pago"?" is-paid":""}"><span class="pp-medal" aria-hidden="true">${sym}</span>
      <div class="pp-main"><span class="pp-place">${h(p.label)}</span>${valor}</div>${quem}<div class="pp-act">${acao}</div></li>`;}).join("");
  const podio=`<section class="pc-card"><div class="pc-card-h"><h2 class="hc-h2">Pagar os vencedores</h2><a href="${link("config")}">Mudar os prêmios</a></div>
    ${linhas?`<ol class="pp-list">${linhas}</ol>`:`<p class="hc-empty">Nenhum prêmio cadastrado.</p>`}</section>`;

  const sobra=c.sobraPaga?`<section class="pc-card"><div class="pc-next is-done">${ico("check",24)}<div><b>Você recebeu ${dinheiro(c.sobraPaga)} da sobra</b><small>Os pagamentos deste campeonato estão fechados.</small></div></div></section>`
    :c.sobra>0?`<section class="pc-card"><div class="pc-next">${ico("cash",24)}<div><b>Sobrou ${dinheiro(c.sobra)} no caixa: é sua</b><small>Todos os prêmios em dinheiro foram pagos. Vai para o seu saldo.</small></div>
      ${form(session,s,"sobra","pagamentos",`<label class="pc-check"><input type="checkbox" name="ack" value="yes" required> Receber no meu saldo</label>`+btn("Receber "+dinheiro(c.sobra),"is-gold"))}</div></section>`:"";

  const passo=(n,tt,tx,on)=>`<li class="${on?"is-on":""}"><em>${n}</em><span><b>${tt}</b><small>${tx}</small></span></li>`;
  const como=`<section class="pc-card pp-how"><h2 class="hc-h2">Como funciona</h2><ol>
      ${passo(1,"Encha o caixa",c.usaInscricoes?"As inscrições pagas entram sozinhas"+(c.podePix?"; o que faltar, você completa.":"."):"Coloque o valor dos prêmios"+(c.podeSaldo?" do seu saldo ou por Pix.":" por Pix."),!c.fim)}
      ${passo(2,"Pague o pódio","Quando o pódio sair, libere cada prêmio. Cai no saldo dos jogadores na hora.",c.fim&&!!c.aPagar)}
      ${passo(3,"Fique com a sobra","Pagou tudo? O que sobrar no caixa é seu"+(c.usaInscricoes?", inclusive a sua taxa.":", inclusive as inscrições."),c.fim&&!c.aPagar)}
    </ol><p class="hc-note">O saque do saldo é aprovado pela BLACK HOLE. Item (skin, diamantes...) é entregue por você, fora do site.</p></section>`;
  const sheet=aberto||!c.forma?formaPainel(session,s,!c.forma&&aberto):"";
  return cabeca(s,"Pagamentos","O prêmio em dinheiro sai daqui direto para o saldo de quem ganhou.")+`<div class="pp${!c.forma&&aberto?" is-blur":""}">${topo+podio+sobra+como}</div>`+sheet;
}

/** Prêmios no Configurar: em cada colocação, dinheiro (R$, só número) + item (texto). */
function premiosCampos(s){
  const v=s.caixa?Object.fromEntries(s.caixa.premios.map(p=>[p.place,p])):{};
  const pagos=new Set(s.caixa?s.caixa.premios.filter(p=>p.pago).map(p=>p.place):[]);
  const reais=c=>c?(c/100).toFixed(2).replace(".",",").replace(/,00$/,""):"";
  const L=[["1","premio1","1º lugar","gold"],["2","premio2","2º lugar","silver"],["3","premio3","3º lugar","bronze"],["4","premio4","4º lugar","plain"],["mvp","premiomvp","MVP","mvp"]];
  const linhas=L.map(([pl,k,label,cor])=>{const p=v[pl]||{},pago=pagos.has(pl);
    return `<div class="pc-prow is-${cor}"><b>${label}${pl==="4"?' <small>opcional</small>':""}</b>
      <label class="pc-rs"><span aria-hidden="true">R$</span><input class="hc-input" name="${k}_rs" inputmode="decimal" maxlength="12" placeholder="0" value="${h(reais(p.cents))}" aria-label="Dinheiro do ${label} em reais"${pago?" readonly":""}></label>
      <input class="hc-input" name="${k}" maxlength="90" placeholder="+ item (opcional). Ex.: skin" value="${h(p.extra||"")}" aria-label="Item do ${label}">
      ${pago?'<span class="pc-prow-tag">Pago</span>':""}</div>`;}).join("");
  return `<div class="pc-field"><span>Premiação</span></div><div class="pc-prows">${linhas}</div>
    <p class="hc-note"><b>Dinheiro</b>: só o número; sai do caixa para o saldo de quem ganhar (aba Pagamentos). <b>Item</b>: skin, diamantes etc., você entrega por fora. Pode ter os dois.</p>`;
}

function config(session,s){
  const t=s.t,trava=s.fase==="encerrado";
  const campo=(name,label,val,max)=>`<label class="pc-field"><span>${h(label)}</span><input class="hc-input" name="${name}" maxlength="${max}" value="${h(val||"")}"${trava?" disabled":""}></label>`;
  const dados=form(session,s,"dados","config",`<section class="pc-card"><h2 class="hc-h2">Nome e prêmios</h2>
    ${campo("titulo","Nome do campeonato",t.title,80)}
    ${ehChave(t)&&t.status==="open"?`<label class="pc-field"><span>Início do campeonato (Brasília)</span><input class="hc-input" name="inicio" type="datetime-local" value="${h(new Date(Date.parse(t.starts_at)-3*3600000).toISOString().slice(0,16))}"></label>`:""}
    ${premiosCampos(s)}
    ${trava?"":`<div class="pc-save">${btn("Salvar nome e prêmios","is-gold")}</div>`}</section>`);
  let regras="";
  if(!ehChave(t)){
    const r=s.regras||{placements:{},killPoints:1};
    const total=Math.max(1,Math.min(50,Number(t.capacity)||12));
    const dis=s.regrasTrava?" disabled":"";
    const linhas=Array.from({length:total},(_,i)=>{const n=i+1,v=r.placements[n];
      return `<label class="pc-pt"><span>${n}º</span><input class="hc-input pc-num" name="p_${n}" type="number" min="0" max="1000" inputmode="numeric" value="${v===undefined?"":Number(v)}"${dis}></label>`;}).join("");
    regras=form(session,s,"regras","config",`<section class="pc-card"><h2 class="hc-h2">Regras de pontos</h2>
      ${s.regrasTrava?`<div class="pc-warn">${h(s.regrasTrava)}</div>`:s.lancadas.length?`<div class="pc-warn is-info">Mudar agora recalcula as quedas já lançadas.</div>`:""}
      <span class="pc-lbl">Pontos por colocação</span><div class="pc-pts">${linhas}</div>
      <p class="hc-note">Deixe vazio a partir da colocação que não pontua.</p>
      <label class="pc-pt is-wide"><span>Pontos por abate</span><input class="hc-input pc-num" name="abate" type="number" min="0" max="100" inputmode="numeric" value="${Number(r.killPoints)}"${dis}></label>
      ${s.regrasTrava?"":`<div class="pc-save">${btn("Salvar regras de pontos","is-gold")}</div>`}</section>`);
  }
  const api=t.resultado==="api"?`<section class="pc-card"><h2 class="hc-h2">API do jogo</h2><p class="hc-note">Os resultados chegam pela API e publicam sozinhos. A chave e o endereço da API ficam na <a href="/criar/meu/${Number(t.id)}">página do campeonato</a>.</p></section>`:"";
  const meu=Boolean(t.banner_url);
  const banner=trava?"":form(session,s,"banner","config",`<section class="pc-card"><h2 class="hc-h2">Banner</h2>
    <div class="pc-radios"><label class="pc-check"><input type="radio" name="banner_modo" value="oficial"${meu?"":" checked"}> Arte oficial do jogo</label>
      <label class="pc-check"><input type="radio" name="banner_modo" value="meu"${meu?" checked":""}> Meu banner (link de imagem HTTPS)</label></div>
    <label class="pc-field"><span>Link do banner</span><input class="hc-input" name="banner" type="url" maxlength="1000" placeholder="https://..." value="${h(t.banner_url||"")}"></label>
    <div class="pc-save">${btn("Salvar banner","is-gold")}</div></section>`);
  const MODOS=require("../../src/criar-campeonato").MODOS;
  const travaModo=t.status==="closed"?"O campeonato já começou: o modo de jogo não muda mais.":s.inscritos?"Já tem time inscrito: o modo de jogo só muda antes do primeiro time entrar.":"";
  const modo=trava?"":form(session,s,"modo","config",`<section class="pc-card"><h2 class="hc-h2">Modo de jogo</h2>
    ${travaModo?`<div class="pc-warn">${h(travaModo)}</div>`:""}
    <div class="pc-radios">${MODOS.map(m=>`<label class="pc-check"><input type="radio" name="modo" value="${h(m.id)}"${s.modoId===m.id?" checked":""}${travaModo?" disabled":""}> ${h(m.nome)}</label>`).join("")}</div>
    ${travaModo?"":`<div class="pc-save">${btn("Salvar modo de jogo","is-gold")}</div>`}</section>`);
  return cabeca(s,"Configurar")+dados+banner+modo+regras+api;
}

/** Corpo da aba do campeonato. extra: {q, quadro, geral} da aba Pontuação. */
function corpo(session,s,aba,extra={}){
  if(aba==="pontuacao"&&!ehChave(s.t))return pontuacao(session,s,extra);
  if(aba==="chave"&&s.chave)return chave(session,s);
  if(aba==="cronograma"&&!ehChave(s.t))return cronograma(session,s);
  if(aba==="times")return times(session,s);
  if(aba==="pagamentos")return pagamentos(session,s);
  if(aba==="config")return config(session,s);
  return resumo(session,s);
}
/** Cartão do topo do menu. */
function cartao(s){
  const [ft,fk]=FASE[s.fase]||["—","off"];
  return `<a class="hc-camp is-on pc-side" href="${link("resumo")}"><span class="hc-camp-k">${ico("trophy",15)} SEU CAMPEONATO</span><b class="hc-camp-name" title="${h(s.t.title)}">${h(s.t.title)}</b>${pill(ft,fk)}</a>`;
}
/** Aba padrão da Pontuação: a queda da vez com o campeonato rodando; senão a classificação geral. */
function quedaPadrao(s){
  if(ehChave(s.t))return "geral";
  if(s.fase!=="encerrado"&&s.quedas&&s.quedas.vez)return Number(s.quedas.vez.round_no);
  return "geral";
}

module.exports={abas,travada,corpo,cartao,quedaPadrao,icoMenu:k=>ico(k,18),quando,quandoIso,FASE};

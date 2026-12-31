"use strict";
// Painel › Resolver situação (dono, 29 Dez 2026): partidas negadas, quem ganhou, punições e o botão Concluído.
const {html:h,money}=require("../../src/security");
function adminSituacoes(session,{ok=false,erro=""}={}){
  const {shell,panel,csrf}=require("./admin");
  const sit=require("../../src/situacoes");
  const conf=(texto,titulo,botao)=>` data-bh-confirm="${h(texto)}" data-bh-confirm-title="${h(titulo)}" data-bh-confirm-ok="${h(botao)}"`;
  const form=(acao,campos,botoes,cls="")=>`<form method="post" action="/admin/situacoes/${acao}"${cls?` class="${cls}"`:""}>${csrf(session)}${Object.entries(campos).map(([k,v])=>`<input type="hidden" name="${k}" value="${h(v)}">`).join("")}${botoes}</form>`;
  const botao=(texto,variant,extra="")=>`<button class="bh-btn" data-variant="${variant}" type="submit"${extra}>${h(texto)}</button>`;
  const card=s=>{
    const azul=s.v.origem!=="sala"||s.v.modoJogo==="clash",L=l=>azul?(["","Time Azul","Time Vermelho"][l]||"Time "+l):"Time "+String(l).padStart(2,"0");   // o mesmo nome que o jogador vê
    const v=s.v,times=v.lados.filter(l=>l.jogadores.length),fim=["finalizada","cancelada"].includes(v.status);
    const gente=times.flatMap(l=>l.jogadores.map(j=>({...j,lado:l.lado}))),quem=gente.find(j=>j.id===s.abertaPor);
    const jogador=j=>`<li class="bh-adm-report"><div class="bh-adm-report-head"><span><b>${h(j.name)}</b> <small>· ${L(j.lado)}${j.capitao?" · capitão":""}</small></span>
        <small>${s.pun[j.id]?h(s.pun[j.id]):""}${s.saques[j.id]?`${s.pun[j.id]?" · ":""}${s.saques[j.id].saindo?"ATENÇÃO: já tem Pix saindo de ":"Saque pausado de "}${h(money(s.saques[j.id].valor))}`:""}</small></div>
      <div class="bh-adm-actions">${sit.DIAS.map(d=>form("punir",{id:s.id,alvo:j.id,acao:d},botao(d===1?"1 dia":d+" dias","ghost",conf(`${j.name} fica sem jogar por ${d===1?"1 dia":d+" dias"}.`,"Suspender jogador?","Suspender")))).join("")}
        ${form("punir",{id:s.id,alvo:j.id,acao:"banir"},botao("Banir","danger",conf(`${j.name} sai do site e não consegue mais entrar. Dá para desfazer nesta tela.`,"Banir da plataforma?","Banir")))}</div></li>`;
    const disse=v.resultados.map(r=>`${L(r.lado)} disse que ganhou: <b>${L(r.vencedor)}</b>${/^https:\/\//i.test(r.prova||"")?` · <a href="${h(r.prova)}" target="_blank" rel="noopener noreferrer">ver print</a>`:""}`).join("<br>")||"Nenhum capitão disse quem ganhou.";
    const passo1=fim?`<p class="bh-hint" role="status">${v.status==="finalizada"?`${L(v.vencedor)} ganhou. O prêmio já caiu na carteira do time.`:"Partida cancelada. Todos receberam de volta."}</p>`
      :`<div class="bh-adm-actions">${times.map(l=>form("decidir",{id:s.id,acao:"lado"+l.lado},botao((l.jogadores.length===1?l.jogadores[0].name+" ("+L(l.lado)+")":L(l.lado))+" ganhou","gold",conf(`${L(l.lado)} (${l.jogadores.map(j=>j.name).join(", ")}) recebe ${money(v.pote)}. Não dá para desfazer.`,"Dar a vitória?","Dar a vitória")))).join("")}
        ${form("decidir",{id:s.id,acao:"cancelar"},botao("Cancelar e devolver","ghost",conf("Todos recebem de volta o que pagaram. Não dá para desfazer.","Cancelar a partida?","Cancelar e devolver")))}</div>`;
    return panel(v.nome,`<p class="bh-hint">Negada por <b>${h(quem?quem.name:"capitão")}</b>${s.motivo?`: “${h(s.motivo)}”`:". Não escreveu o motivo."}<br>${disse}</p>
      <h3>1. Quem ganhou?</h3>${passo1}
      <h3>2. Punir alguém? (se precisar)</h3><ul class="bh-adm-reports">${gente.map(jogador).join("")}</ul>
      <h3>3. Terminou?</h3>${fim?`<div class="bh-adm-actions">${form("concluir",{id:s.id},botao("Concluído","gold"))}</div><p class="bh-hint">Libera o saque dos jogadores e fecha esta situação.</p>`:'<p class="bh-hint">O botão Concluído aparece depois que você disser quem ganhou ou cancelar.</p>'}`,
      {hint:`${v.codigo} · ${v.modoNome} · ${money(v.valor)} por jogador · prêmio ${money(v.pote)}`});
  };
  const lista=sit.paraStaff(),punidos=sit.punidos();
  const msg=erro?`<p class="bh-adm-empty" role="alert">${h(erro)}</p>`:ok?'<p class="bh-adm-empty" role="status">Feito.</p>':"";
  const content=msg+(lista.length?lista.map(card).join(""):panel("Nada para resolver",'<p class="bh-adm-empty">Nenhuma partida negada agora.</p>'))
    +(punidos.length?panel("Punidos agora",`<ul class="bh-adm-reports">${punidos.map(p=>`<li class="bh-adm-report"><div class="bh-adm-report-head"><span><b>${h(p.nome)}</b> <small>· ${h(p.texto)}</small></span><small>${h(p.motivo)}</small></div>
      <div class="bh-adm-actions">${form("tirar",{id:p.id},botao("Tirar punição","ghost"))}</div></li>`).join("")}</ul>`):"");
  return shell(session,"situacoes",{title:"Resolver situação",pageTitle:"Resolver situação · Painel",crumbs:[["Administração","/admin"],["Resolver situação"]],
    lead:"Partidas que um capitão negou. O saque dos jogadores fica pausado até você apertar Concluído.",content});
}
module.exports={adminSituacoes};

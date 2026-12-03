"use strict";
// Cofre (dono, 2026-12-03): telas do painel privado de pagamentos. Regras em src/cofre.js.
const {shell,panel,stat,table}=require("./admin");
const {html:h}=require("../../src/security");
const cofre=require("../../src/cofre");

const OK_TEXT={"senha-criada":"Senha do cofre criada. Agora abra o cofre com ela.","aberto":"Cofre aberto por 10 minutos.",
  "saque-pago":"Saque marcado como pago.","saque-recusado":"Saque recusado. O valor voltou para o saldo da pessoa.",
  "deposito-aceito":"Depósito aceito. O valor entrou no saldo da pessoa.","deposito-recusado":"Depósito recusado.","fechado":"Cofre fechado."};
const ERR_TEXT={senha:"Senha errada. Depois de 5 erros seguidos o cofre trava por 30 minutos.",travado:"Cofre travado por excesso de senhas erradas. Espere 30 minutos.",
  resolvido:"Esse pedido já tinha sido resolvido. Nada mudou.",invalido:"Pedido inválido. Nada mudou.",
  fraca:"Senha fraca: use pelo menos 10 caracteres, misturando letras, números e símbolos.",diferente:"As duas senhas não são iguais.",
  "sem-senha":"Crie a senha do cofre primeiro.",negado:"O cofre fechou (10 minutos). Digite a senha para abrir de novo.",
  csrf:"O formulário venceu. Recarregue a página e tente de novo."};
const flash=({ok,err})=>err?`<p class="bh-adm-flash bh-cofre-flash" data-tone="danger" role="alert">${h(ERR_TEXT[err]||"")}</p>`
  :ok?`<p class="bh-adm-flash bh-cofre-flash" role="status">${h(OK_TEXT[ok]||"")}</p>`:"";
const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const pass=(label,name="senha",auto="current-password")=>`<div class="bh-field"><label for="cofre-${name}">${h(label)}</label><input class="bh-input" id="cofre-${name}" name="${name}" type="password" autocomplete="${auto}" required maxlength="128"></div>`;
const btn=(label,attrs="",variant="")=>`<button class="bh-btn" type="submit"${variant?` data-variant="${variant}"`:""}${attrs}>${h(label)}</button>`;
const backLink=`<a class="bh-btn" data-variant="ghost" href="/admin">Voltar ao Painel</a>`;
const money=c=>cofre.money(Number(c)||0);
const when=t=>h(String(t||"").slice(0,16).replace("T"," "));
const who=x=>`<a class="bh-adm-link" href="/perfil/${h(x.discord_id)}">${h(x.name||x.discord_id)}</a>${x.username?`<div class="bh-hint">@${h(x.username)}</div>`:""}`;

function page(session,{title,lead,content,state={}}){
  return shell(session,"",{side:false,title,pageTitle:"BLACK HOLE",eyebrow:"Cofre · pagamentos",lead,flash:flash(state),content,actions:backLink});
}

function setupPage(session,state={}){
  const content=panel("Criar a senha do cofre",`<form method="post" action="${cofre.base()}/criar-senha" class="bh-cofre-form">${csrf(session)}
      ${pass("Nova senha (mínimo 10 caracteres)","senha","new-password")}${pass("Repita a senha","confirmar","new-password")}
      ${btn("Criar senha")}</form>`,
    {hint:"Essa senha é pedida para abrir o cofre e para cada pagamento. Ela fica guardada só embaralhada (hash): nem quem tiver o banco consegue ler. Não use a mesma senha do Discord."});
  return page(session,{title:"Cofre",lead:"Primeiro acesso: crie a senha que protege os pagamentos.",content,state});
}

function unlockPage(session,state={}){
  const content=panel("Abrir o cofre",`<form method="post" action="${cofre.base()}/entrar" class="bh-cofre-form">${csrf(session)}
      ${pass("Senha do cofre")}${btn("Abrir")}</form>`,
    {hint:"O cofre fica aberto por 10 minutos. 5 senhas erradas seguidas travam tudo por 30 minutos."});
  return page(session,{title:"Cofre",lead:"Aceite ou recuse saques e depósitos.",content,state});
}

const W_LABEL={requested:"Aguardando você",paid:"Pago",rejected:"Recusado",cancelled:"Cancelado pelo jogador"};
const D_LABEL={pending:"Esperando o Pix",approved:"Confirmado",review:"Em análise",refused:"Recusado",reversed:"Estornado"};

function decision(session,path,id,yes,no,yesLabel,noLabel){
  return `<form method="post" action="${cofre.base()}${path}" class="bh-cofre-decide">${csrf(session)}<input type="hidden" name="id" value="${Number(id)}">
    <input class="bh-input" name="senha" type="password" autocomplete="current-password" required maxlength="128" placeholder="Senha do cofre" aria-label="Senha do cofre">
    <input class="bh-input" name="motivo" type="text" maxlength="200" placeholder="Motivo (opcional)" aria-label="Motivo">
    <div class="bh-adm-inline">${yes?btn(yesLabel,` name="acao" value="${yes}"`):""}${btn(noLabel,` name="acao" value="${no}"`,"danger")}</div></form>`;
}

function dashboard(session,data,state={}){
  const wRows=data.withdrawals.map(w=>`<tr${w.status==="requested"?' data-open="1"':""}><td>${who(w)}</td>
    <td class="is-num"><b>${h(money(w.amount_cents))}</b></td>
    <td><code>${h(w.pix_key)}</code>${Number(w.recent_deposits)>0&&w.status==="requested"?`<div class="bh-cofre-warn">Depositou ${h(money(w.recent_deposits))} nos últimos 7 dias. Confira antes de pagar.</div>`:""}</td>
    <td>${when(w.created_at)}</td><td>${h(W_LABEL[w.status]||w.status)}${w.decided_at?`<div class="bh-hint">${when(w.decided_at)}</div>`:""}</td>
    <td>${w.status==="requested"?decision(session,"/saque",w.id,"pagar","recusar","Já paguei o Pix","Recusar"):""}</td></tr>`).join("");
  const dRows=data.deposits.map(d=>`<tr${d.status==="review"?' data-open="1"':""}><td>${who(d)}</td>
    <td class="is-num"><b>${h(money(d.amount_cents))}</b></td><td>${h(D_LABEL[d.status]||d.status)}</td>
    <td><code>${h(d.payment_id||"—")}</code></td><td>${when(d.created_at)}</td>
    <td>${d.status==="review"?decision(session,"/deposito",d.id,"aceitar","recusar","Aceitar","Recusar")
      :d.status==="pending"?decision(session,"/deposito",d.id,"","recusar","","Cancelar"):""}</td></tr>`).join("");
  const logRows=data.log.map(l=>`<tr><td>${when(l.created_at)}</td><td>${h(l.event.replace(/^cofre\.|^wallet\./,""))}</td><td>${h(l.actor||"")}</td><td><small>${h(String(l.metadata||"").slice(0,140))}</small></td></tr>`).join("");
  const content=`<div class="bh-adm-stats">${stat(data.openCount,"saques esperando você",data.openCount?"warn":"")}${stat(money(data.openTotal),"a pagar")}
      ${stat(data.reviewCount,"depósitos em análise",data.reviewCount?"warn":"")}${stat(money(data.depositedToday),"depositado nas últimas 24 h")}</div>
    ${panel("Saques",table("Saques",'<th>Jogador</th><th>Valor</th><th>Pix (CPF)</th><th>Pedido em</th><th>Situação</th><th>Decisão</th>',wRows,"Nenhum saque pedido ainda.",6),
      {hint:"Faça o Pix pelo app do banco para o CPF mostrado e só depois clique em \"Já paguei o Pix\". Recusar devolve o valor ao saldo da pessoa. Cada decisão pede a senha do cofre.",flush:true})}
    ${panel("Depósitos",table("Depósitos",'<th>Jogador</th><th>Valor</th><th>Situação</th><th>Pagamento (Mercado Pago)</th><th>Criado em</th><th>Decisão</th>',dRows,"Nenhum depósito ainda.",6),
      {hint:"O Mercado Pago confirma os depósitos sozinho. Só o que não bateu (valor, moeda ou recebedor) fica Em análise esperando você aceitar ou recusar.",flush:true})}
    ${panel("Histórico do cofre",table("Histórico",'<th>Quando</th><th>O quê</th><th>Quem</th><th>Detalhe</th>',logRows,"Nada registrado ainda.",4),{flush:true})}`;
  const actions=backLink+`<form method="post" action="${cofre.base()}/sair">${csrf(session)}${btn("Fechar cofre","","ghost")}</form>`;
  return shell(session,"",{side:false,title:"Cofre",pageTitle:"BLACK HOLE",eyebrow:"Cofre · pagamentos",lead:"Só você vê esta página. Ela fecha sozinha em 10 minutos.",
    flash:flash(state),content,actions});
}

module.exports={setupPage,unlockPage,dashboard};

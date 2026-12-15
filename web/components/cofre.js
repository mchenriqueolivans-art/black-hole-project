"use strict";
// Cofre (dono, 2026-12-03): telas do painel privado de pagamentos. Regras em src/cofre.js.
const {shell,panel,stat,table}=require("./admin");
const c=require("./index");
const {html:h}=require("../../src/security");
const cofre=require("../../src/cofre");

const OK_TEXT={"senha-criada":"Senha do cofre criada. Agora abra o cofre com ela.","aberto":"Cofre aberto por 10 minutos.",
  "saque-travado":"Saque travado: o jogador não consegue mais cancelar. Agora faça o Pix para o CPF mostrado e depois clique em \"Já paguei o Pix\".",
  "saque-pago":"Saque marcado como pago.","saque-recusado":"Saque recusado. O valor voltou para o saldo da pessoa.",
  "deposito-aceito":"Depósito aceito. O valor entrou no saldo da pessoa.","deposito-recusado":"Depósito recusado.","hidra-venda":"Venda do Hidra registrada. A comissão fica a liberar por 7 dias.","comissao-cancelada":"Comissão cancelada. Nada entra no saldo da pessoa.","limpo":"Registros limpos. Ficou só o que ainda espera decisão.","fechado":"Cofre fechado.",
  "saque-asaas":"Enviado ao Asaas. Se o Asaas pedir, aprove a transferência no app dele (token). O saque fica \"pago\" sozinho quando o Pix cair."};
const ERR_TEXT={senha:"Senha errada. Depois de 5 erros seguidos o cofre trava por 30 minutos.",travado:"Cofre travado por excesso de senhas erradas. Espere 30 minutos.",
  resolvido:"Esse pedido já tinha sido resolvido. Nada mudou.",invalido:"Pedido inválido. Nada mudou.",
  fraca:"Senha fraca: use pelo menos 10 caracteres, misturando letras, números e símbolos.",diferente:"As duas senhas não são iguais.",
  "sem-senha":"Crie a senha do cofre primeiro.",negado:"O cofre fechou (10 minutos). Digite a senha para abrir de novo.",
  csrf:"O formulário venceu. Recarregue a página e tente de novo.",
  "hh-codigo":"Código de afiliado não encontrado. Nada foi registrado.",
  "hh-venda":"Confira o valor (R$ 1 a R$ 100.000) e o nome do organizador. Nada foi registrado.",
  "cancelado-jogador":"NÃO faça o Pix: o jogador cancelou esse saque. Nada foi marcado como pago.",
  "sem-trava":"Clique em \"Vou pagar agora\" antes de fazer o Pix. Nada mudou.",
  "ja-travado":"Esse saque já estava travado para pagamento. Faça o Pix e clique em \"Já paguei o Pix\".",
  estorno:"NÃO pague: essa conta tem depósito estornado. O saque continua aberto; recuse se for o caso.",
  "saldo-negativo":"NÃO pague: o saldo dessa conta fica negativo com este saque. Recuse se for o caso.",
  "mp-desligado":"Aceitar depósito precisa do Mercado Pago ligado no site para conferir o Pix. Nada mudou.",
  "sem-pagamento":"Esse depósito não tem pagamento do Mercado Pago ligado. Não dá para aceitar; recuse se for o caso.",
  "mp-erro":"Não deu para consultar o Mercado Pago agora. Tente de novo em instantes. Nada mudou.",
  "mp-recusado":"O Mercado Pago não mostra esse Pix como aprovado (ou o valor não confere). Nada entrou no saldo.",
  "asaas-desligado":"O Asaas ainda não está ligado no site. Pague pelo app do banco.",
  "asaas-ja-enviado":"Esse saque já foi enviado ao Asaas. Não pague de novo: confira no painel do Asaas.",
  "asaas-em-andamento":"Esse saque já está no Asaas. Não recuse nem pague na mão: o site fecha sozinho quando a transferência cair ou falhar.",
  "asaas-incerto":"O Asaas não confirmou o envio. Confira no painel do Asaas ANTES de tentar de novo ou pagar na mão.",
  "asaas-erro":"O Asaas recusou o envio. Nada saiu. Tente de novo ou pague pelo app do banco."};
const flash=({ok,err})=>err?`<p class="bh-adm-flash bh-cofre-flash" data-tone="danger" role="alert">${h(ERR_TEXT[err]||"")}</p>`
  :ok?`<p class="bh-adm-flash bh-cofre-flash" role="status">${h(OK_TEXT[ok]||"")}</p>`:"";
const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const pass=(label,name="senha",auto="current-password")=>`<div class="bh-field"><label for="cofre-${name}">${h(label)}</label><input class="bh-input" id="cofre-${name}" name="${name}" type="password" autocomplete="${auto}" required maxlength="128"></div>`;
const btn=(label,attrs="",variant="")=>`<button class="bh-btn" type="submit"${variant?` data-variant="${variant}"`:""}${attrs}>${h(label)}</button>`;
const backLink=`<a class="bh-btn" data-variant="ghost" href="/admin">Voltar ao Painel</a>`;
const money=c=>cofre.money(Number(c)||0);
const when=t=>h(String(t||"").slice(0,16).replace("T"," "));
const who=x=>`<a class="bh-adm-link" href="/perfil/${h(x.discord_id)}">${h(x.name||x.discord_id)}</a>${x.username?`<div class="bh-hint">@${h(x.username)}</div>`:""}`;

/* Porta do cofre em SVG (anel com trancas, porta, volante de 3 braços e luz). Animação em admin.css
   (.bh-vault*) e ui/cofre.js: o volante gira ao enviar a senha e a porta abre quando o cofre libera. */
function vault(extra=""){
  const bolts=Array.from({length:12},(_,i)=>{const a=i*30*Math.PI/180;return `<circle class="bh-vault-bolt" cx="${(100+84*Math.cos(a)).toFixed(1)}" cy="${(100+84*Math.sin(a)).toFixed(1)}" r="4.2"/>`;}).join("");
  const ticks=Array.from({length:24},(_,i)=>`<line x1="100" y1="49" x2="100" y2="${i%2?53:56}" transform="rotate(${i*15} 100 100)"/>`).join("");
  return `<div class="bh-vault${extra}" aria-hidden="true"><div class="bh-vault-light"></div>
    <svg viewBox="0 0 200 200" class="bh-vault-svg">
      <defs>
        <radialGradient id="bhVaultDoor" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#2a1a4a"/><stop offset=".6" stop-color="#120a24"/><stop offset="1" stop-color="#07040f"/></radialGradient>
        <linearGradient id="bhVaultRim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c4b5fd"/><stop offset=".5" stop-color="#7c3aed"/><stop offset="1" stop-color="#3b1d80"/></linearGradient>
      </defs>
      <circle cx="100" cy="100" r="96" class="bh-vault-frame"/>
      <g class="bh-vault-bolts">${bolts}</g>
      <g class="bh-vault-door">
        <circle cx="100" cy="100" r="76" fill="url(#bhVaultDoor)" stroke="url(#bhVaultRim)" stroke-width="3"/>
        <circle cx="100" cy="100" r="62" class="bh-vault-ring"/>
        <g class="bh-vault-ticks">${ticks}</g>
        <g class="bh-vault-wheel">
          <circle cx="100" cy="100" r="30" class="bh-vault-wheel-rim"/>
          <path d="M100 100 L100 66 M100 100 L129.4 117 M100 100 L70.6 117" class="bh-vault-spoke"/>
          <circle cx="100" cy="66" r="5" class="bh-vault-knob"/><circle cx="129.4" cy="117" r="5" class="bh-vault-knob"/><circle cx="70.6" cy="117" r="5" class="bh-vault-knob"/>
          <circle cx="100" cy="100" r="11" class="bh-vault-hub"/>
        </g>
        <circle cx="100" cy="36" r="3.4" class="bh-vault-led"/>
      </g>
    </svg></div>`;
}

function lockScreen(session,{heading,lead,form,state={},hint}){
  const tone=state.err?" is-error":"";
  const body=`<main class="bh-cofre-lock${tone}" data-cofre-stage>
    ${vault()}
    <p class="bh-cofre-kicker">Cofre · pagamentos</p>
    <h1>${h(heading)}</h1><p class="bh-cofre-lead">${h(lead)}</p>
    ${flash(state)}
    ${form}
    <p class="bh-cofre-hint">${h(hint)}</p>
    <a class="bh-cofre-back" href="/admin">Voltar ao Painel</a>
  </main>`;
  return c.page({title:"BLACK HOLE",body,motion:false,styles:["admin.css"],scripts:["ui/cofre.js"]});
}

function setupPage(session,state={}){
  return lockScreen(session,{heading:"Criar a senha do cofre",lead:"Primeiro acesso: crie a senha que protege os pagamentos.",state,
    hint:"Ela fica guardada só embaralhada (hash): nem quem tiver o banco consegue ler. Não use a mesma senha do Discord.",
    form:`<form method="post" action="${cofre.base()}/criar-senha" class="bh-cofre-form" data-cofre-open>${csrf(session)}
      ${pass("Nova senha (mínimo 10 caracteres)","senha","new-password")}${pass("Repita a senha","confirmar","new-password")}
      ${btn("Criar senha")}</form>`});
}

function unlockPage(session,state={}){
  return lockScreen(session,{heading:"Cofre",lead:"Aceite ou recuse saques e depósitos.",state,
    hint:"Fica aberto por 10 minutos. 5 senhas erradas seguidas travam tudo por 30 minutos.",
    form:`<form method="post" action="${cofre.base()}/entrar" class="bh-cofre-form" data-cofre-open>${csrf(session)}
      ${pass("Senha do cofre")}${btn("Abrir o cofre")}</form>`});
}

const W_LABEL={requested:"Aguardando você",paid:"Pago",rejected:"Recusado",cancelled:"Cancelado pelo jogador"};
const D_LABEL={pending:"Esperando o Pix",approved:"Confirmado",review:"Em análise",refused:"Recusado",reversed:"Estornado"};

const ASAAS_STATE={enviando:"Enviando ao Asaas",enviado:"Enviado ao Asaas: aguardando o Pix cair",incerto:"Asaas não confirmou: confira no painel do Asaas",pago:"Pago pelo Asaas"};
function asaasButton(session,w){
  const asaas=require("../../src/asaas");
  if(!asaas.ready())return "";
  const st=asaas.payoutState(w.id);
  if(st)return `<div class="bh-hint" data-asaas-state="${h(st.state)}">${h(ASAAS_STATE[st.state]||st.state)}${st.owner?" · recebedor: "+h(st.owner):""}</div>`;
  return `<form method="post" action="${cofre.base()}/saque" class="bh-cofre-decide">${csrf(session)}<input type="hidden" name="id" value="${Number(w.id)}">
    <input class="bh-input" name="senha" type="password" autocomplete="current-password" required maxlength="128" placeholder="Senha do cofre" aria-label="Senha do cofre">
    <div class="bh-adm-inline">${btn("Pagar pelo Asaas",' name="acao" value="asaas"')}</div></form>`;
}
function decision(session,path,id,yes,no,yesLabel,noLabel){
  return `<form method="post" action="${cofre.base()}${path}" class="bh-cofre-decide">${csrf(session)}<input type="hidden" name="id" value="${Number(id)}">
    <input class="bh-input" name="senha" type="password" autocomplete="current-password" required maxlength="128" placeholder="Senha do cofre" aria-label="Senha do cofre">
    <input class="bh-input" name="motivo" type="text" maxlength="200" placeholder="Motivo (opcional)" aria-label="Motivo">
    <div class="bh-adm-inline">${yes?btn(yesLabel,` name="acao" value="${yes}"`):""}${btn(noLabel,` name="acao" value="${no}"`,"danger")}</div></form>`;
}

// CPF inteiro só quando o saque está travado para pagamento (ou já pago); antes disso, mascarado.
const pixShown=w=>{
  const d=String(w.pix_key||"").replace(/\D/g,"");
  const full=w.status==="paid"||(w.status==="requested"&&w.paying_at);
  return full||d.length!==11?String(w.pix_key||""):`${d.slice(0,3)}.***.***-${d.slice(9)}`;
};
const REVIEW_REASON={"receiver-mismatch":"recebedor diferente","amount-currency-or-mode":"valor, moeda ou modo diferente"};
function depositInfo(d){
  if(d.paid_cents==null&&!d.mp_status&&!d.review_reason)return "";
  const parts=[];
  if(d.paid_cents!=null)parts.push(`Pago no Mercado Pago: ${money(d.paid_cents)}`);
  if(d.mp_status)parts.push(`situação lá: ${d.mp_status}`);
  if(d.review_reason)parts.push(`motivo: ${REVIEW_REASON[d.review_reason]||d.review_reason}`);
  return `<div class="bh-hint">${h(parts.join(" · "))}</div>`;
}
function withdrawalActions(session,w){
  if(w.status!=="requested")return "";
  const inAsaas=w.paying_at&&(()=>{try{const st=require("../../src/asaas").payoutState(w.id);return Boolean(st&&["enviando","enviado","incerto","pago"].includes(st.state));}catch{return false;}})();
  if(inAsaas)return asaasButton(session,w);
  return w.paying_at?asaasButton(session,w)+decision(session,"/saque",w.id,"pagar","recusar","Já paguei o Pix","Recusar")
    :decision(session,"/saque",w.id,"iniciar","recusar","Vou pagar agora","Recusar");
}
const C_LABEL={a_liberar:"A liberar",liberada:"Liberada",cancelada:"Cancelada",estornada:"Estornada"};
function hhPanel(session,list){
  const rows=(list||[]).map(x=>`<tr><td>${who(x)}${x.code?`<div class="bh-hint">código ${h(x.code)}</div>`:""}</td>
    <td>${h(x.product==="hidra"?"Hidra AC · "+(x.buyer_label||""):"HIDRA Optimizer")}</td>
    <td class="is-num">${h(money(x.paid_cents))}</td><td class="is-num"><b>${h(money(x.amount_cents))}</b><div class="bh-hint">${Number(x.rate_pct)}%</div></td>
    <td>${h(C_LABEL[x.status]||x.status)}</td>
    <td>${x.status==="a_liberar"?decision(session,"/comissao-cancelar",x.id,"","cancelar","","Cancelar"):""}</td></tr>`).join("");
  const form=`<form method="post" action="${cofre.base()}/hidra-venda" class="bh-cofre-form">${csrf(session)}
    <div class="bh-field"><label for="hh-codigo">Código de afiliado</label><input class="bh-input" id="hh-codigo" name="codigo" required maxlength="21" placeholder="@nick" autocomplete="off"></div>
    <div class="bh-field"><label for="hh-valor">Valor da venda (R$)</label><input class="bh-input" id="hh-valor" name="valor" required inputmode="decimal" maxlength="12" placeholder="1.500,00"></div>
    <div class="bh-field"><label for="hh-comprador">Organizador</label><input class="bh-input" id="hh-comprador" name="comprador" required maxlength="80" placeholder="Nome da liga"></div>
    ${pass("Senha do cofre","senha")}${btn("Registrar venda do Hidra")}</form>`;
  return panel("Afiliados HH · Hidra e comissões",form+table("Comissões",'<th>Afiliado</th><th>Venda</th><th>Pago</th><th>Comissão</th><th>Situação</th><th>Ação</th>',rows,"Nenhuma comissão ainda.",6),
    {hint:"Venda do Hidra a organizador de fora: 30% para o dono do código, a liberar por 7 dias. Cancelar só vale antes de liberar.",flush:true});
}
function dashboard(session,data,state={}){
  const wRows=data.withdrawals.map(w=>`<tr${w.status==="requested"?' data-open="1"':""}><td>${who(w)}</td>
    <td class="is-num"><b>${h(money(require("../../src/referrals").payoutCents(w)))}</b>${Number(w.fee_cents)>0?`<div class="bh-hint">Pix a pagar. Pedido ${h(money(w.amount_cents))} · taxa ${h(money(w.fee_cents))}</div>`:""}</td>
    <td><code>${h(pixShown(w))}</code>${w.status==="requested"&&!w.paying_at?`<div class="bh-hint">O CPF inteiro aparece depois de "Vou pagar agora".</div>`:""}${Number(w.recent_deposits)>0&&w.status==="requested"?`<div class="bh-cofre-warn">Depositou ${h(money(w.recent_deposits))} nos últimos 7 dias. Confira antes de pagar.</div>`:""}${w.risk?`<div class="bh-cofre-warn" role="alert">${h(w.risk)}</div>`:""}</td>
    <td>${when(w.created_at)}</td><td>${h(w.status==="requested"&&w.paying_at?"Em pagamento (travado)":W_LABEL[w.status]||w.status)}${w.status==="requested"&&w.paying_at?`<div class="bh-hint">${when(w.paying_at)}</div>`:w.decided_at?`<div class="bh-hint">${when(w.decided_at)}</div>`:""}</td>
    <td>${withdrawalActions(session,w)}</td></tr>`).join("");
  const dRows=data.deposits.map(d=>`<tr${d.status==="review"?' data-open="1"':""}><td>${who(d)}</td>
    <td class="is-num"><b>${h(money(d.amount_cents))}</b></td><td>${h(D_LABEL[d.status]||d.status)}${depositInfo(d)}</td>
    <td><code>${h(d.payment_id||"—")}</code></td><td>${when(d.created_at)}</td>
    <td>${d.status==="review"?decision(session,"/deposito",d.id,"aceitar","recusar","Aceitar","Recusar")
      :d.status==="pending"?decision(session,"/deposito",d.id,"","recusar","","Cancelar"):""}</td></tr>`).join("");
  const logRows=data.log.map(l=>`<tr><td>${when(l.created_at)}</td><td>${h(l.event.replace(/^cofre\.|^wallet\./,""))}</td><td>${h(l.actor||"")}</td><td><small>${h(String(l.metadata||"").slice(0,140))}</small></td></tr>`).join("");
  const content=`<div class="bh-adm-stats">${stat(data.openCount,"saques esperando você",data.openCount?"warn":"")}${stat(money(data.openTotal),"a pagar")}${stat(money(data.feesTotal||0),"taxas da BLACK HOLE")}
      ${stat(data.reviewCount,"depósitos em análise",data.reviewCount?"warn":"")}${stat(money(data.depositedToday),"depositado nas últimas 24 h")}</div>
    ${panel("Saques",table("Saques",'<th>Jogador</th><th>Valor</th><th>Pix (CPF)</th><th>Pedido em</th><th>Situação</th><th>Decisão</th>',wRows,"Nenhum saque pedido ainda.",6),
      {hint:"1) Clique em \"Vou pagar agora\": o saque trava, o jogador não cancela mais e o CPF aparece. 2) Faça o Pix pelo app do banco. 3) Clique em \"Já paguei o Pix\". Recusar devolve o valor ao saldo da pessoa. Cada decisão pede a senha do cofre.",flush:true})}
    ${panel("Depósitos",table("Depósitos",'<th>Jogador</th><th>Valor</th><th>Situação</th><th>Pagamento (Mercado Pago)</th><th>Criado em</th><th>Decisão</th>',dRows,"Nenhum depósito ainda.",6),
      {hint:"O Mercado Pago confirma os depósitos sozinho. Só o que não bateu (valor, moeda ou recebedor) fica Em análise. Aceitar confere o Pix no Mercado Pago na hora e põe no saldo o menor valor entre o pago e o pedido.",flush:true})}
    ${hhPanel(session,data.commissions)}
    ${panel("Histórico do cofre",table("Histórico",'<th>Quando</th><th>O quê</th><th>Quem</th><th>Detalhe</th>',logRows,"Nada registrado ainda.",4),{flush:true})}`;
  const actions=backLink+`<form method="post" action="${cofre.base()}/limpar" class="bh-cofre-clear">${csrf(session)}<input class="bh-input" name="senha" type="password" autocomplete="current-password" required maxlength="128" placeholder="Senha do cofre" aria-label="Senha do cofre para limpar">${btn("Limpar registros","","danger")}</form>`+`<form method="post" action="${cofre.base()}/sair">${csrf(session)}${btn("Fechar cofre","","ghost")}</form>`;
  return shell(session,"",{side:false,title:"Cofre",pageTitle:"BLACK HOLE",eyebrow:"Cofre · pagamentos",lead:"Só você vê esta página. Ela fecha sozinha em 10 minutos.",
    flash:flash(state),content:(state.ok==="aberto"?`<div class="bh-cofre-intro">${vault(" is-open")}</div>`:"")+content,actions,scripts:["ui/cofre.js"]});
}

module.exports={setupPage,unlockPage,dashboard};

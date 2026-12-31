"use strict";
// Cofre (dono, 2026-12-03): telas do painel privado de pagamentos. Regras em src/cofre.js.
const {shell,panel,stat,table}=require("./admin");
const c=require("./index");
const {html:h}=require("../../src/security");
const cofre=require("../../src/cofre");

const OK_TEXT={"senha-criada":"Senha do cofre criada. Agora abra o cofre com ela.","aberto":"Cofre aberto. Ele fecha sozinho depois de 10 minutos sem uso.",
  "saque-travado":"Saque travado: o jogador não consegue mais cancelar. Agora faça o Pix para o CPF da janela e confirme.",
  "saque-pago":"Saque marcado como pago.","saque-recusado":"Saque recusado. O valor voltou para o saldo da pessoa.","saque-cancelado":"Saque cancelado, como o jogador pediu. O valor voltou para o saldo dele.",
  "deposito-aceito":"Depósito aceito. O valor entrou no saldo da pessoa.","deposito-recusado":"Depósito recusado.","hidra-venda":"Venda do Hidra registrada. A comissão fica a liberar por 7 dias.","comissao-cancelada":"Comissão cancelada. Nada entra no saldo da pessoa.","senha-zerada":"Senha de saque zerada. O jogador cadastra outra na carteira e espera 24 h para sacar.","limpo":"Registros limpos. Ficou só o que ainda espera decisão.","fechado":"Cofre fechado.",
  "saque-asaas":"Enviado ao Asaas. Se o Asaas pedir, aprove a transferência no app dele (token). O saque fica \"pago\" sozinho quando o Pix cair.",
  "saque-mp":"Pix enviado pelo Mercado Pago. O saque fica \"pago\" sozinho quando o Mercado Pago confirmar (em poucos minutos).",
  "saque-mp-liberado":"Envio liberado. Agora dá para tentar de novo pelo Mercado Pago, pagar na mão ou recusar."};
const ERR_TEXT={senha:"Senha errada. Depois de 5 erros seguidos o cofre trava por 30 minutos.",travado:"Cofre travado por excesso de senhas erradas. Espere 30 minutos.",
  resolvido:"Esse pedido já tinha sido resolvido. Nada mudou.",invalido:"Pedido inválido. Nada mudou.",
  fraca:"Senha fraca: use pelo menos 10 caracteres, misturando letras, números e símbolos.",diferente:"As duas senhas não são iguais.",
  "sem-senha":"Crie a senha do cofre primeiro.",negado:"O cofre fechou (10 minutos sem uso). Digite a senha para abrir de novo.",
  "sem-senha-saque":"Esse jogador não tem senha de saque. Nada mudou.",
  csrf:"O formulário venceu. Recarregue a página e tente de novo.",
  "hh-codigo":"Código de afiliado não encontrado. Nada foi registrado.",
  "hh-venda":"Confira o valor (R$ 1 a R$ 100.000) e o nome do organizador. Nada foi registrado.",
  "cancelar-pedido":"NÃO faça o Pix: o jogador pediu para cancelar esse saque. Responda ao pedido na linha dele.",
  "cancelado-jogador":"NÃO faça o Pix: o jogador cancelou esse saque. Nada foi marcado como pago.",
  "sem-trava":"Clique em Pagar para travar o saque antes de fazer o Pix. Nada mudou.",
  "ja-travado":"Esse saque já estava travado para pagamento. Clique em Pagar para ver o CPF, faça o Pix e confirme.",
  estorno:"NÃO pague: essa conta tem depósito estornado. O saque continua aberto; recuse se for o caso.",
  "em-situacao":"Pausado: esse jogador está numa partida negada. Resolva em Painel › Resolver situação e aperte Concluído. Nada mudou.",
  "saldo-negativo":"NÃO pague: o saldo dessa conta fica negativo com este saque. Recuse se for o caso.",
  "mp-desligado":"Aceitar depósito precisa do Mercado Pago ligado no site para conferir o Pix. Nada mudou.",
  "sem-pagamento":"Esse depósito não tem pagamento do Mercado Pago ligado. Não dá para aceitar; recuse se for o caso.",
  "mp-erro":"Não deu para consultar o Mercado Pago agora. Tente de novo em instantes. Nada mudou.",
  "mp-recusado":"O Mercado Pago não mostra esse Pix como aprovado (ou o valor não confere). Nada entrou no saldo.",
  "asaas-desligado":"O Asaas ainda não está ligado no site. Pague pelo app do banco.",
  "asaas-ja-enviado":"Esse saque já foi enviado ao Asaas. Não pague de novo: confira no painel do Asaas.",
  "asaas-em-andamento":"Esse saque já está no Asaas. Não recuse nem pague na mão: o site fecha sozinho quando a transferência cair ou falhar.",
  "asaas-incerto":"O Asaas não confirmou o envio. Confira no painel do Asaas ANTES de tentar de novo ou pagar na mão.",
  "asaas-erro":"O Asaas recusou o envio. Nada saiu. Tente de novo ou pague pelo app do banco.",
  "mps-desligado":"O saque automático do Mercado Pago ainda não está ligado no site. Pague pelo app do banco.",
  "mp-ja-enviado":"Esse saque já foi enviado ao Mercado Pago. Não pague de novo.",
  "mp-em-andamento":"Esse saque está no Mercado Pago. Não recuse nem pague na mão: o site fecha sozinho quando o Pix cair ou falhar.",
  "mp-incerto":"O Mercado Pago não confirmou o envio. Clique em \"Tentar de novo\" (não paga duas vezes) ou confira no app do Mercado Pago.",
  "mps-erro":"O Mercado Pago recusou o envio. Nada saiu. Tente de novo ou pague pelo app do banco.",
  "outro-meio":"Esse saque já foi mandado por outro meio (Asaas ou Mercado Pago). Não mande de novo."};
const flash=({ok,err})=>err?`<p class="bh-adm-flash bh-cofre-flash" data-tone="danger" role="alert">${h(ERR_TEXT[err]||"")}</p>`
  :ok?`<p class="bh-adm-flash bh-cofre-flash" role="status">${h(OK_TEXT[ok]||"")}</p>`:"";
const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const pass=(label,name="senha",auto="current-password")=>`<div class="bh-field"><label for="cofre-${name}">${h(label)}</label><input class="bh-input" id="cofre-${name}" name="${name}" type="password" autocomplete="${auto}" required maxlength="128"></div>`;
const btn=(label,attrs="",variant="")=>`<button class="bh-btn" type="submit"${variant?` data-variant="${variant}"`:""}${attrs}>${h(label)}</button>`;
const backLink=`<a class="bh-btn" data-variant="ghost" href="/admin">Voltar ao Painel</a>`;
const money=c=>cofre.money(Number(c)||0);
const when=t=>h(String(t||"").slice(0,16).replace("T"," "));
const who=x=>`<a class="bh-adm-link" href="${cofre.base()}/jogadores/${h(x.discord_id)}" title="Ver dinheiro, partidas e alertas desse jogador">${h(x.name||x.discord_id)}</a>${x.username?`<div class="bh-hint">@${h(x.username)}</div>`:""}`;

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
  return lockScreen(session,{heading:"Cofre",lead:"Saques, depósitos, financeiro e jogadores.",state,
    hint:"Fecha sozinho depois de 10 minutos sem uso. 5 senhas erradas seguidas travam tudo por 30 minutos.",
    form:`<form method="post" action="${cofre.base()}/entrar" class="bh-cofre-form" data-cofre-open>${csrf(session)}${state.volta?`<input type="hidden" name="volta" value="${h(state.volta)}">`:""}
      ${pass("Senha do cofre")}${btn("Abrir o cofre")}</form>`});
}

const W_LABEL={requested:"Aguardando você",paid:"Pago",rejected:"Recusado",cancelled:"Cancelado pelo jogador"};
const D_LABEL={pending:"Esperando o Pix",approved:"Confirmado",review:"Em análise",refused:"Recusado",reversed:"Estornado"};

const ASAAS_STATE={enviando:"Enviando ao Asaas",enviado:"Enviado ao Asaas: aguardando o Pix cair",incerto:"Asaas não confirmou: confira no painel do Asaas",pago:"Pago pelo Asaas"};
// Situação do saque automático no topo da lista de saques (o que falta para ligar, sem segredo nenhum).
function mpHint(){
  try{
    const mp=require("../../src/mp-saque");
    if(mp.ready())return `Automático: Pagar trava o saque e manda o Pix para o CPF na hora pelo Mercado Pago${mp.modo()==="producao"?"":" (modo "+mp.modo()+")"}. `;
    const falta=mp.issues();
    return falta.length&&String(process.env.MP_SAQUE_AUTOMATICO||"")==="1"?"Saque automático do Mercado Pago desligado: "+falta.join(" ")+" ":"";
  }catch{return "";}
}
const MP_STATE={enviando:"Enviando pelo Mercado Pago",enviado:"Pix enviado pelo Mercado Pago: aguardando confirmar",incerto:"O Mercado Pago não confirmou o envio",pago:"Pago pelo Mercado Pago"};
const estado=(mod,id)=>{try{return require(mod).payoutState(id)||null;}catch{return null;}};
const pronto=mod=>{try{return Boolean(require(mod).ready());}catch{return false;}};
/**
 * Botões de um saque (dono, 27 Dez 2026: "opção de pagar que aí abre um embed pedindo a senha e confirmar ou
 * cancelar"). Cada botão leva os textos da janela; a senha é pedida nela, a cada decisão. O caminho de pagar depende do
 * que está ligado: Mercado Pago automático (um passo) ou na mão (1º trava e mostra o CPF, 2º confirma que pagou).
 */
function acoesSaque(w){
  if(w.status!=="requested")return "";
  const referrals=require("../../src/referrals"),id=Number(w.id),nome=w.name||w.discord_id;
  const vai=money(referrals.payoutCents(w)),pedido=money(w.amount_cents),taxa=Number(w.fee_cents)||0,cpf=w.paying_at?String(w.pix_key||""):"";
  const b=(rotulo,acao,titulo,texto,confirma,{tom="",mostraCpf=false,motivo=false}={})=>`<button type="button" class="bh-btn bh-cofre-bt" data-size="sm"${tom?` data-variant="${tom}"`:""} aria-haspopup="dialog" data-cofre-saque="${h(JSON.stringify({id,acao,titulo,texto,confirma,tom,motivo,
    linhas:[["Jogador",nome],["Vai no Pix",vai],...(taxa?[["Pediu",`${pedido} (taxa ${money(taxa)})`]]:[])],cpf:mostraCpf?cpf:""}))}">${h(rotulo)}</button>`;
  const as=estado("../../src/asaas",id);
  if(as)return `<div class="bh-hint" data-asaas-state="${h(as.state)}">${h(ASAAS_STATE[as.state]||as.state)}${as.owner?" · recebedor: "+h(as.owner):""}</div>`;
  const mp=estado("../../src/mp-saque",id);
  if(mp){
    const info=`<div class="bh-hint" data-mp-state="${h(mp.state)}">${h(MP_STATE[mp.state]||mp.state)}${mp.erro?" · "+h(mp.erro):""}</div>`;
    if(mp.state!=="incerto")return info;
    return info+`<div class="bh-cofre-bts">${b("Tentar de novo","mp-tentar","Tentar o Pix de novo","O site repete o mesmo pedido. O Mercado Pago não paga duas vezes.","Tentar de novo")}
      ${b("O Pix caiu","mp-caiu","O Pix caiu","Só confirme depois de ver no app do Mercado Pago que o Pix saiu. O saque fica como pago.","Confirmar",{tom:"ghost"})}
      ${b("Não saiu nada","mp-nao-saiu","Não saiu nada","Só confirme depois de ver no app do Mercado Pago que o Pix NÃO saiu. O saque volta a poder ser pago.","Confirmar",{tom:"danger"})}</div>`;
  }
  const recusar=b("Recusar","recusar","Recusar o saque",`${pedido} voltam para o saldo de ${nome}. Só recuse se você ainda não fez o Pix.`,"Confirmar",{tom:"danger",motivo:true});
  const jaPaguei=(rotulo="Pagar")=>b(rotulo,"pagar","Pagar o saque",`Faça o Pix de ${vai} para o CPF acima no app do banco. Depois digite a senha e confirme que pagou.`,"Confirmar: já paguei",{mostraCpf:true});
  // O jogador pediu para cancelar depois da trava: só duas respostas, conforme o Pix já saiu ou não.
  if(w.cancelar_em)return `<div class="bh-cofre-bts">${b("Não paguei: cancelar","cancelar","Cancelar o saque",`${nome} pediu para cancelar. ${pedido} voltam para o saldo dele. Só confirme se você NÃO fez o Pix.`,"Confirmar")}
    ${b("Já paguei o Pix","pagar","Já paguei o Pix",`O Pix de ${vai} já saiu. O saque fica como pago e não volta para o saldo.`,"Confirmar: já paguei",{tom:"ghost",mostraCpf:true})}</div>`;
  if(pronto("../../src/mp-saque")&&!w.risk)return `<div class="bh-cofre-bts">${b("Pagar","mercadopago","Pagar o saque",`O Pix de ${vai} sai na hora pelo Mercado Pago, para o CPF ligado à conta de ${nome}.`,"Confirmar")}
    ${w.paying_at?jaPaguei("Paguei na mão").replace('data-size="sm"','data-size="sm" data-variant="ghost"'):""}${recusar}</div>`;
  // Estorno recente ou saldo negativo: o cofre não deixa pagar (payoutRisk), então nem oferece.
  if(!w.paying_at&&w.risk)return `<div class="bh-cofre-bts">${recusar}</div>`;
  const comAsaas=pronto("../../src/asaas");
  if(!w.paying_at)return `<div class="bh-cofre-bts">${b("Pagar","iniciar","Pagar o saque",`Ao confirmar, o saque trava (${nome} não consegue mais cancelar)${comAsaas?`. Depois você manda o Pix de ${vai} pelo Asaas ou paga na mão.`:` e o CPF aparece para você fazer o Pix de ${vai}.`}`,"Confirmar")}${recusar}</div>`;
  // Com o Asaas ligado (29 Dez 2026) o 2º passo abre nele: o Pix sai de verdade. "Já paguei na mão" só marca como pago.
  if(comAsaas)return `<div class="bh-cofre-bts">${b("Pagar pelo Asaas","asaas","Pagar pelo Asaas",`O Asaas manda o Pix de ${vai} para o CPF ligado à conta de ${nome}. Se ele pedir, aprove no app dele.`,"Confirmar",{mostraCpf:true})}
    ${b("Já paguei na mão","pagar","Já paguei na mão",`Só confirme se você JÁ fez o Pix de ${vai} no app do banco. Isto não manda dinheiro: só marca o saque como pago.`,"Confirmar: já paguei",{tom:"ghost",mostraCpf:true})}${recusar}</div>`;
  return `<div class="bh-cofre-bts">${jaPaguei()}${recusar}</div>`;
}
/** A janela única de senha. volta/p: para onde a página volta depois; pagar: reabre a de um saque (2º passo ou senha errada). */
function janelaSaque(session,{volta="",p="",pagar=0}={}){
  return `<dialog class="bh-cofre-dlg" id="cofre-saque" aria-labelledby="cofre-saque-t"${pagar?` data-cofre-abre="${Number(pagar)}"`:""}>
    <form method="post" action="${cofre.base()}/saque">${csrf(session)}<input type="hidden" name="id"><input type="hidden" name="acao">${volta?`<input type="hidden" name="volta" value="${h(volta)}">`:""}${p?`<input type="hidden" name="p" value="${h(p)}">`:""}
      <h2 id="cofre-saque-t" data-cd="titulo"></h2><dl data-cd="linhas"></dl>
      <div class="bh-cofre-cpf" data-cd="cpf" hidden><span>CPF (chave Pix)</span><code></code><button type="button" class="bh-btn" data-size="sm" data-variant="ghost" data-cofre-copiar>Copiar</button></div>
      <p data-cd="texto"></p>
      <label class="bh-field" data-cd="motivo" hidden><span>Motivo (opcional)</span><input class="bh-input" name="motivo" type="text" maxlength="200" autocomplete="off"></label>
      <label class="bh-field"><span>Senha do cofre</span><input class="bh-input" name="senha" type="password" autocomplete="current-password" required maxlength="128"></label>
      <div class="bh-cofre-dlg-acts"><button type="button" class="bh-btn" data-variant="ghost" data-cofre-fecha>Cancelar</button><button type="submit" class="bh-btn" data-cd="confirma">Confirmar</button></div></form></dialog>`;
}
function decision(session,path,id,yes,no,yesLabel,noLabel,{noVariant="danger"}={}){
  return `<form method="post" action="${cofre.base()}${path}" class="bh-cofre-decide">${csrf(session)}<input type="hidden" name="id" value="${Number(id)}">
    <input class="bh-input" name="senha" type="password" autocomplete="current-password" required maxlength="128" placeholder="Senha do cofre" aria-label="Senha do cofre">
    <input class="bh-input" name="motivo" type="text" maxlength="200" placeholder="Motivo (opcional)" aria-label="Motivo">
    <div class="bh-adm-inline">${yes?btn(yesLabel,` name="acao" value="${yes}"`):""}${btn(noLabel,` name="acao" value="${no}"`,noVariant)}</div></form>`;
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
/** Saque na hora (22 Dez 2026): por que esse saque não saiu sozinho e espera você confirmar. */
function revisaoHtml(w){
  if(w.na_hora_em)return `<div class="bh-hint" data-na-hora>Saque na hora: o site mandou o Pix sozinho.</div>`;
  let motivos=[];try{motivos=JSON.parse(w.revisao||"[]");}catch{motivos=[];}
  if(!Array.isArray(motivos)||!motivos.length||w.status!=="requested")return "";
  return `<div class="bh-cofre-warn" data-revisao role="alert"><b>Esperando a sua confirmação:</b><ul class="bh-cofre-motivos">${motivos.slice(0,8).map(m=>`<li>${h(String(m))}</li>`).join("")}</ul></div>`;
}
function dashboard(session,data,state={}){
  const wRows=data.withdrawals.map(w=>`<tr${w.status==="requested"?' data-open="1"':""}><td>${who(w)}</td>
    <td class="is-num"><b>${h(money(require("../../src/referrals").payoutCents(w)))}</b>${Number(w.fee_cents)>0?`<div class="bh-hint">Pix a pagar. Pedido ${h(money(w.amount_cents))} · taxa ${h(money(w.fee_cents))}</div>`:""}</td>
    <td><code>${h(pixShown(w))}</code>${w.status==="requested"&&!w.paying_at?`<div class="bh-hint">O CPF inteiro aparece depois de Pagar.</div>`:""}${Number(w.recent_deposits)>0&&w.status==="requested"?`<div class="bh-cofre-warn">Depositou ${h(money(w.recent_deposits))} nos últimos 7 dias. Confira antes de pagar.</div>`:""}${w.cancelar_em&&w.status==="requested"?`<div class="bh-cofre-warn" data-cancelar role="alert"><b>O jogador pediu para cancelar</b> (${when(w.cancelar_em)}). Se você ainda não fez o Pix, não faça: aperte "Não paguei: cancelar" e o valor volta para o saldo dele. Se já fez, aperte "Já paguei o Pix".</div>`:""}${w.risk?`<div class="bh-cofre-warn" role="alert">${h(w.risk)}</div>`:""}${revisaoHtml(w)}</td>
    <td>${when(w.created_at)}</td><td>${h(w.status==="requested"&&w.cancelar_em?"Pediu para cancelar":w.status==="requested"&&w.paying_at?"Em pagamento (travado)":W_LABEL[w.status]||w.status)}${w.status==="requested"&&w.paying_at?`<div class="bh-hint">${when(w.paying_at)}</div>`:w.decided_at?`<div class="bh-hint">${when(w.decided_at)}</div>`:""}</td>
    <td>${acoesSaque(w)}</td></tr>`).join("");
  const dRows=data.deposits.map(d=>`<tr${d.status==="review"?' data-open="1"':""}><td>${who(d)}</td>
    <td class="is-num"><b>${h(money(d.amount_cents))}</b></td><td>${h(D_LABEL[d.status]||d.status)}${depositInfo(d)}</td>
    <td><code>${h(d.payment_id||"—")}</code></td><td>${when(d.created_at)}</td>
    <td>${d.status==="review"?decision(session,"/deposito",d.id,"aceitar","recusar","Aceitar","Recusar")
      :d.status==="pending"?decision(session,"/deposito",d.id,"","recusar","","Cancelar"):""}</td></tr>`).join("");
  const logRows=data.log.map(l=>`<tr><td>${when(l.created_at)}</td><td>${h(l.event.replace(/^cofre\.|^wallet\./,""))}</td><td>${h(l.actor||"")}</td><td><small>${h(String(l.metadata||"").slice(0,140))}</small></td></tr>`).join("");
  const content=`<div class="bh-adm-stats">${stat(data.openCount,"saques esperando você",data.openCount?"warn":"")}${stat(money(data.openTotal),"a pagar")}${stat(money(data.feesTotal||0),"taxas da BLACK HOLE")}
      ${stat(data.reviewCount,"depósitos em análise",data.reviewCount?"warn":"")}${stat(money(data.depositedToday),"depositado nas últimas 24 h")}</div>
    ${panel("Saques",table("Saques",'<th>Jogador</th><th>Valor</th><th>Pix (CPF)</th><th>Pedido em</th><th>Situação</th><th>Decisão</th>',wRows,"Nenhum saque pedido ainda.",6),
      {hint:mpHint()+"Na mão: Pagar pede a senha, trava o saque (o jogador não cancela mais) e mostra o CPF. Faça o Pix no app do banco e confirme. Recusar devolve o valor ao saldo da pessoa.",flush:true})}
    ${panel("Depósitos",table("Depósitos",'<th>Jogador</th><th>Valor</th><th>Situação</th><th>Pagamento (Mercado Pago)</th><th>Criado em</th><th>Decisão</th>',dRows,"Nenhum depósito ainda.",6),
      {hint:"O Mercado Pago confirma os depósitos sozinho. Só o que não bateu (valor, moeda ou recebedor) fica Em análise. Aceitar confere o Pix no Mercado Pago na hora e põe no saldo o menor valor entre o pago e o pedido.",flush:true})}
    ${hhPanel(session,data.commissions)}
    ${panel("Histórico do cofre",table("Histórico",'<th>Quando</th><th>O quê</th><th>Quem</th><th>Detalhe</th>',logRows,"Nada registrado ainda.",4),{flush:true})}`;
  const limpar=`<form method="post" action="${cofre.base()}/limpar" class="bh-cofre-clear">${csrf(session)}<input class="bh-input" name="senha" type="password" autocomplete="current-password" required maxlength="128" placeholder="Senha do cofre" aria-label="Senha do cofre para limpar">${btn("Limpar registros","","danger")}</form>`;
  return moldura(session,"cofre",{title:"Cofre",lead:"Pague ou recuse saques e confira os depósitos.",
    flash:flash(state),content:(state.ok==="aberto"?`<div class="bh-cofre-intro">${vault(" is-open")}</div>`:"")+content+janelaSaque(session,{pagar:state.pagar}),actions:limpar});
}

/**
 * As 3 abas do Cofre (dono, 27 Dez 2026: "esse painel quero que entre dentro do Cofre junto com Jogadores, vai ficar as
 * 3 abas lá"). Financeiro e Jogadores (financeiro.js e jogador-adm.js) usam esta mesma moldura.
 */
const ABAS=[["cofre","Cofre",""],["financeiro","Financeiro","/financeiro"],["jogadores","Jogadores","/jogadores"]];
function moldura(session,ativa,{title,lead="",content,actions="",flash:aviso="",styles=[],scripts=[],crumbs=[]}){
  let esperando=0;try{esperando=Number(require("../../src/store").row("SELECT COUNT(*) n FROM referral_withdrawals WHERE status='requested'").n)||0;}catch{/* sem contador */}
  const tabs=`<nav class="bh-adm-tabs bh-cofre-abas" aria-label="Abas do cofre">${ABAS.map(([k,l,u])=>`<a href="${cofre.base()}${u}"${k===ativa?' aria-current="page"':""}>${l}${k==="cofre"&&esperando?`<span>${esperando}</span>`:""}</a>`).join("")}</nav>`;
  return shell(session,"",{side:false,title,pageTitle:"BLACK HOLE",eyebrow:"Cofre",lead,crumbs,tabs,flash:aviso,content,styles,scripts:["ui/cofre.js",...scripts],
    actions:actions+`<span class="bh-cofre-sair">${backLink}<form method="post" action="${cofre.base()}/sair">${csrf(session)}${btn("Fechar cofre","","ghost")}</form></span>`});
}

module.exports={setupPage,unlockPage,dashboard,moldura,acoesSaque,janelaSaque,flash};

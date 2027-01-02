"use strict";
/*
 * Meu perfil › Boxes (dono, 2 Jan 2027): as Box que a pessoa ganhou jogando, o que vem em cada uma e os prêmios
 * guardados (vales e cupons). A tela de abrir é uma caixa no estilo do CS: a tampa abre, a fita de
 * prêmios corre e para no que saiu (fita e estouro vêm do shop.css). Quem decide o prêmio é o servidor (src/boxes.js); ui/box.js só anima até ele.
 * Sem JavaScript, "Abrir" é um formulário comum e o prêmio aparece no topo da página.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const boxes=require("../../src/boxes");
// Caixa fechada de cada raridade (modelo próprio, feito no Meshy + Blender; a fita da tampa abrindo fica no box.css).
const caixa=(r,preguica)=>`<img class="bh-box-cxf" src="${assetUrl(`images/caixa-${r.id}.webp`)}" alt="" width="560" height="400" decoding="async"${preguica?' loading="lazy"':""}>`;

const URL_BOX="/minha-conta/boxes";
const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const reais=cents=>"R$ "+(Number(cents)/100).toLocaleString("pt-BR",{minimumFractionDigits:Number(cents)%100?2:0});
const dia=ms=>{
  const [d,m]=new Date(Number(ms)).toLocaleDateString("pt-BR",{day:"numeric",month:"short",timeZone:"America/Sao_Paulo"}).replace(/\./g,"").split(" de ");
  return m?`${d} ${m[0].toUpperCase()}${m.slice(1)}`:d;
};

/** Identidade do prêmio: a tela acha o desenho por aqui, sem o servidor mandar HTML. */
const chave=p=>p.sempre?"sempre":p.tipo==="look"?`${p.campo}-${p.item}`:`${p.tipo}-${p.valor}`;
/** Cor do prêmio na fita, do mais comum ao mais raro. */
const NIVEL={fundo:{cristais:"c",meteoros:"c",chuva:"c",orbita:"r",aurora:"e",hiperespaco:"e",ouro:"x"},
  moldura:{gelo:"r",fogo:"r",glitch:"r",anel:"e",coroa:"x"},efeito:{roxo:"c",gelo:"c",fogo:"r",neon:"r",arcoiris:"e"}};
function nivel(p){
  if(p.sempre)return "x";
  if(p.tipo==="look")return (NIVEL[p.campo]||{})[p.item]||"r";
  if(p.tipo==="hidra")return p.valor>=365?"x":p.valor>=15?"l":p.valor>=7?"e":p.valor>=3?"r":"c";
  if(p.tipo==="vale")return p.valor>=2000?"x":p.valor>=500?"l":"e";
  if(p.tipo==="anticheat")return "l";
  if(p.tipo==="cupom")return p.valor>=10?"r":"c";
  return "c";
}
function arte(p){
  if(p.campo==="fundo")return `<span class="bh-look-fundo" data-bh-vista data-fundo="${h(p.item)}"><i></i><i></i><i></i></span>`;
  if(p.campo==="moldura")return `<span class="bh-it-av bh-look-ava" data-moldura="${h(p.item)}"><img src="${assetUrl("images/icone-blackhole-64.png")}" alt="" width="48" height="48"></span>`;
  if(p.campo==="efeito")return `<span class="bh-it-nome bh-look-nome" data-efeito="${h(p.item)}">VOID</span>`;
  if(p.tipo==="vale")return `<span class="bh-it-vale"><small>Vale-inscrição</small><b>${h(reais(p.valor))}</b></span>`;
  if(p.tipo==="cupom")return `<span class="bh-it-vale is-cupom"><small>Cupom da loja</small><b>${p.valor}%</b></span>`;
  if(p.tipo==="xp")return `<span class="bh-it-xp"><b>+${p.valor}</b><small>XP</small></span>`;
  return `<span class="bh-it-hm"><img src="${assetUrl("images/hermes-logo.webp")}" alt="" width="64" height="64"><em>${h(p.tipo==="anticheat"?`${p.valor} dias`:p.n)}</em></span>`;
}
const tile=p=>`<div class="bh-it bh-it-r-${nivel(p)}" data-it="${h(chave(p))}"><div class="bh-it-art">${arte(p)}</div><b>${h(p.t)}</b><small>${h(p.n)}</small></div>`;

/** O que aconteceu com o prêmio e onde ele está. */
function destino(p,{codigo=""}={}){
  if(p.tipo==="look")return {texto:`${p.t} ${p.n} já é seu.`,href:"/minha-conta/aparencia",botao:"Usar em Aparência"};
  if(p.tipo==="vale")return {texto:"Paga a sua parte na fila da Partida Valendo ou num campeonato da BLACK HOLE. Vale por 30 dias.",href:"/jogar",botao:""};
  if(p.tipo==="cupom")return {texto:codigo?`Seu código é ${codigo}. Só a sua conta usa, uma vez, em até 30 dias.`:"O código está nesta página.",href:"/loja",botao:"Ir para a loja"};
  if(p.tipo==="xp")return {texto:"O XP já entrou no seu passe.",href:"/minha-conta/missoes",botao:"Ver o passe"};
  if(p.tipo==="anticheat")return {texto:"O teste já está ligado na sua conta para usar nos seus campeonatos.",href:"/security",botao:"Abrir o HIDRA Security"};
  return {texto:p.sempre?"O HIDRA Optimizer é seu para sempre, nesta conta.":"Os dias já entraram na sua licença do HIDRA Optimizer.",href:"/otimizador",botao:"Ver o HIDRA Optimizer"};
}
/** Resposta de "abrir" para a tela animar. */
function resposta(box,discordId){
  const cup=box.premio.tipo==="cupom"?require("../../src/store").row("SELECT codigo FROM cupons_conta WHERE box_id=? AND discord_id=?",box.id,String(discordId)):null;
  return {ok:true,id:box.id,raridade:box.raridade,chave:chave(box.premio),nivel:nivel(box.premio),...destino(box.premio,{codigo:cup?cup.codigo:""})};
}

const plural=(n,um,muitos)=>`${n} ${n===1?um:muitos}`;
function heroi(session,r,{fechadas,ativa,prog}){
  const pct=prog?Math.round(prog[0]/prog[1]*100):0;
  const un=r.id==="comum"?"missões hoje":r.id==="rara"?"dias seguidos":"dias neste mês";
  const abrir=fechadas.length
    ?`<form method="post" action="${URL_BOX}" data-box-abrir data-ids="${fechadas.map(b=>b.id).join(",")}">${csrf(session)}<input type="hidden" name="box" value="${fechadas[0].id}"><button class="bh-bx-btn bh-adh-go" type="submit">Abrir Box ${h(r.nome)}</button></form>
      <p class="bh-box-tem">${plural(fechadas.length,"Box esperando","Boxes esperando")} você</p>`
    :r.manual?`<p class="bh-box-falta">A organização entrega no fim da temporada.</p>`
    :`<a class="bh-box-ir" href="/minha-conta/missoes">${r.id==="comum"?"Fazer as missões de hoje":"Ver minhas missões"}</a>`;
  return `<section class="bh-adh bh-bx--${r.id}" id="box-${r.id}" data-ad-hero="${r.id}"${ativa?"":" hidden"} aria-label="Box ${h(r.nome)}">
    <div class="bh-adh-art">${caixa(r,!ativa)}</div>
    <div class="bh-adh-info">
      <h2>Box ${h(r.nome)}</h2>
      <p class="bh-box-como">${h(r.como)}.</p>
      ${prog?`<div class="bh-box-prog"><span class="bh-box-barra" aria-hidden="true"><i data-p="${pct}"></i></span><b>${prog[0]} de ${prog[1]} ${un}</b></div>`:""}
      <div class="bh-adh-items">${r.premios.map(p=>`<div class="bh-adh-it">${tile(p)}</div>`).join("")}</div>
      <div class="bh-box-acao">${abrir}</div>
    </div>
  </section>`;
}
const cartao=(r,n,ativa)=>`<li><button type="button" class="bh-adt bh-bx--${r.id}" data-ad-pick="${r.id}" aria-pressed="${ativa}">${caixa(r)}<b>${h(r.nome)}</b>${n?`<span class="bh-box-n" aria-label="${n} para abrir">${n}</span>`:""}</button></li>`;

function guardados(p){
  const vales=p.vales.map(v=>`<li class="bh-box-tk"><span class="bh-it-vale"><small>Vale-inscrição</small><b>${h(reais(v.valor_cents))}</b></span><small>Até ${h(dia(v.expira_em))}</small></li>`);
  const cupons=p.cupons.map(k=>`<li class="bh-box-tk"><span class="bh-it-vale is-cupom"><small>Cupom da loja</small><b>${k.pct}%</b></span><code>${h(k.codigo)}</code><small>Até ${h(dia(k.expira_em))}</small></li>`);
  const abertas=p.abertas.map(b=>`<li class="bh-bx--${b.raridade}">${tile(b.premio)}<small class="bh-box-de">Box ${h(b.nome)}, ${h(dia(b.abertaEm))}</small></li>`);
  return `<div class="bh-box-baixo">
    <section aria-labelledby="box-g"><h2 id="box-g">Para usar</h2>
      ${vales.length||cupons.length?`<ul class="bh-box-tks">${vales.concat(cupons).join("")}</ul>`:`<p class="bh-box-vazio">Os vales e cupons que saírem das Box ficam aqui.</p>`}
      <p class="bh-box-regra">O vale-inscrição paga a parte inteira, sem troco. Não vira saldo nem passa para outra conta, e não vale em sala ou campeonato criado por jogador.</p></section>
    <section aria-labelledby="box-a"><h2 id="box-a">Últimas abertas</h2>
      ${abertas.length?`<ul class="bh-box-ult">${abertas.join("")}</ul>`:`<p class="bh-box-vazio">Você ainda não abriu nenhuma Box.</p>`}</section>
  </div>`;
}
/** Entrega da Lendária e da Singularidade: só aparece para a organização. */
const entrega=session=>`<section class="bh-box-org" aria-labelledby="box-o"><h2 id="box-o">Entregar Box da temporada</h2>
  <p>Só a organização vê esta parte. Cada conta recebe uma Lendária por temporada, e a Singularidade é uma só. A Singularidade dá o HIDRA Optimizer permanente.</p>
  <form method="post" action="${URL_BOX}">${csrf(session)}<input type="hidden" name="acao" value="entregar">
    <label>ID do Discord<input name="para" inputmode="numeric" pattern="[0-9]{16,22}" maxlength="22" required autocomplete="off"></label>
    <label>Box<select name="raridade"><option value="lendaria">Lendária</option><option value="singularidade">Singularidade</option></select></label>
    <button type="submit">Entregar Box</button></form></section>`;

function palco(){
  const R=boxes.RARIDADES,vistos=new Set(),tiles=[];
  for(const r of R)for(const p of [...r.premios,{tipo:"xp",valor:r.xp,t:"XP do passe",n:`+${r.xp} XP`}]){const k=chave(p);if(!vistos.has(k)){vistos.add(k);tiles.push(tile(p));}}
  const dados=JSON.stringify(Object.fromEntries(R.map(r=>[r.id,{nome:r.nome,fita:r.premios.map(chave)}])));
  return `<dialog class="bh-cs bh-box-cs" data-bx-modal aria-labelledby="bh-cs-t"><div class="bh-cs-scene" data-bx-scene data-state="suck">
      <div class="bh-fx" data-bx-fx aria-hidden="true"></div><i class="bh-cs-rays" aria-hidden="true"></i>
      <header class="bh-cs-head"><h2 id="bh-cs-t" data-bx-title aria-live="polite">Abrindo</h2><p data-bx-sub></p><button type="button" class="bh-cs-snd" data-bx-sound aria-pressed="true">Som ligado</button></header>
      <div class="bh-cs-stage"><div class="bh-box-cx" data-bx-cx aria-hidden="true"><i class="bh-box-feixe"></i><i class="bh-box-cxa" data-bx-tampa></i></div></div>
      <div class="bh-cs-body">
        <div class="bh-cs-reel" data-bx-reel hidden aria-hidden="true"><div class="bh-cs-track" data-bx-track></div><i class="bh-cs-mark"></i></div>
        <div class="bh-cs-win" data-bx-win hidden><div class="bh-cs-win-tile" data-bx-wintile></div><p class="bh-box-onde" data-bx-onde></p></div>
      </div>
      <footer class="bh-cs-foot"><button type="button" class="bh-cs-open" data-bx-mais hidden>Abrir outra</button><a class="bh-box-ir" data-bx-link hidden></a><button type="button" class="bh-cs-close" data-bx-pular>Pular animação</button><button type="button" class="bh-cs-close" data-bx-close hidden>Fechar</button></footer>
      <div class="bh-cs-fx" aria-hidden="true"><i class="bh-cs-flash"></i><i class="bh-cs-wave"></i><i class="bh-cs-wave bh-cs-wave--2"></i><div class="bh-cs-parts" data-bx-parts></div></div>
      <template data-bx-tiles>${tiles.join("")}</template>
    </div></dialog><script type="application/json" data-bx-data>${dados.replace(/</g,"\\u003c")}</script>`;
}
const painelErro=(msg="")=>`<dialog class="bh-box-erro" data-bx-erro${msg?" data-abrir open":""} aria-labelledby="box-e"><h2 id="box-e">Não deu certo</h2><p data-bx-erromsg>${h(msg)}</p><form method="dialog"><button type="submit">Fechar</button></form></dialog>`;

function boxesPage(session,{error="",aberta=0,entregue=false}={}){
  const p=boxes.painel(session.userId),R=boxes.RARIDADES;
  const por=id=>p.fechadas.filter(b=>b.raridade===id);
  const ativa=([...R].reverse().find(r=>por(r.id).length)||R[0]).id;
  const nova=aberta?p.abertas.find(b=>b.id===Number(aberta)):null;
  const ganho=nova?`<div class="bh-box-ganho bh-bx--${nova.raridade}" role="status">${tile(nova.premio)}<p><b>Saiu da Box ${h(nova.nome)}</b>${h(destino(nova.premio).texto)}</p></div>`:"";
  const body=`<div class="bh-box" data-box-root><div class="bh-wrap bh-box-wrap">
    <a class="bh-set-back" href="/minha-conta">Voltar ao meu perfil</a>
    <header class="bh-box-topo"><h1>Boxes</h1><p>Você ganha jogando, nunca paga. Os prêmios saem na ordem da lista, sem sorteio, e pulam o que você já tem ou o que esgotou no mês.</p></header>
    ${entregue?`<p class="bh-set-flash" role="status">Box entregue. Ela já aparece para a pessoa.</p>`:""}${ganho}
    <div class="bh-adh-wrap">${R.map(r=>heroi(session,r,{fechadas:por(r.id),ativa:r.id===ativa,prog:p.progresso[r.id]})).join("")}</div>
    <ul class="bh-adts" role="list" aria-label="Escolha a Box">${R.map(r=>cartao(r,por(r.id).length,r.id===ativa)).join("")}</ul>
    ${guardados(p)}${session.isAdmin?entrega(session):""}
  </div>${palco()}${painelErro(error)}</div>`;
  return c.page({title:"Boxes",body,styles:["account.css","identity.css","player-hub.css","shop.css","box.css"],scripts:["ui/box.js"]});
}
module.exports={boxesPage,resposta,URL_BOX};

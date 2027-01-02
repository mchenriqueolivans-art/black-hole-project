"use strict";
/*
 * Boxes (dono, 2 Jan 2027): a pessoa abre as Box que ganhou, pega a grátis do dia ou abre uma com o saldo da carteira.
 * No topo, o palco: a caixa no pedestal, entre placas de vidro (arte e recortes: ferramentas-locais/caixa-box/arte2.py),
 * e ao lado os prêmios e os botões. ui/box.js dá a vida: poeira de luz e o cenário que acompanha o mouse. Embaixo, as cinco caixas para trocar, como ganhar, o que dá para usar e as últimas abertas.
 * A tela de abrir é uma caixa no estilo do CS: a tampa abre, a fita de prêmios corre e para no que saiu (fita e estouro vêm
 * do shop.css). Quem decide o prêmio é o servidor (src/boxes.js); ui/box.js só anima até ele.
 * Com o saldo, o prêmio aparece ANTES de pagar e a fita não gira. Sem JavaScript, tudo é formulário comum.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const boxes=require("../../src/boxes");
const miniatura=r=>`<img class="bh-box-cxp" src="${assetUrl(`images/caixa-${r.id}-p.webp`)}" alt="" width="360" height="260" decoding="async">`;
/** Caixa do palco: a foto, por cima só o que acende nela (respira) e o reflexo que passa. A aberta fica no box.css. */
const caixa=(r,preguica)=>{const lz=preguica?' loading="lazy"':"";
  return `<i class="bh-box-sombra"></i><div class="bh-box-flutua"><img class="bh-box-cxf" src="${assetUrl(`images/caixa-${r.id}.webp`)}" alt="" width="1200" height="672" decoding="async"${lz}>
      <img class="bh-box-luz" src="${assetUrl(`images/caixa-${r.id}-luz.webp`)}" alt="" width="600" height="336" decoding="async"${lz}><i class="bh-box-lustro"></i></div>`;};

const URL_BOX="/minha-conta/boxes",URL_PASSE="/minha-conta/missoes";
const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const reais=cents=>"R$ "+(Number(cents)/100).toLocaleString("pt-BR",{minimumFractionDigits:Number(cents)%100?2:0,maximumFractionDigits:2});
const dia=ms=>{
  const [d,m]=new Date(Number(ms)).toLocaleDateString("pt-BR",{day:"numeric",month:"short",timeZone:"America/Sao_Paulo"}).replace(/\./g,"").split(" de ");
  return m?`${d} ${m[0].toUpperCase()}${m.slice(1)}`:d;
};
const plural=(n,um,muitos)=>`${n} ${n===1?um:muitos}`;

/* ---------------- prêmios ---------------- */
/** Identidade do prêmio: a tela acha o desenho por aqui, sem o servidor mandar HTML. */
const chave=p=>p.tipo==="kit"?"kit-"+chave(p.itens[0]):p.sempre?"sempre":p.campo?`${p.campo}-${p.item}`:`${p.tipo}-${p.valor}`;
/** Cor do prêmio na fita, do mais comum ao mais raro. */
const NIVEL={fundo:{cristais:"c",meteoros:"c",chuva:"c",orbita:"r",aurora:"e",hiperespaco:"e",ouro:"l"},
  moldura:{gelo:"r",fogo:"r",glitch:"r",anel:"e",coroa:"l",dragao:"l",cristal:"l",estilhaco:"l",horizonte:"x"},
  efeito:{roxo:"c",gelo:"c",fogo:"r",neon:"r",arcoiris:"e"},titulo:{vazio:"l",antimateria:"x"}};
function nivel(p){
  if(p.tipo==="kit")return nivel(p.itens[0]);
  if(p.sempre)return "x";
  if(p.tipo==="look")return (NIVEL[p.campo]||{})[p.item]||"r";
  if(p.tipo==="selo")return p.item==="sempre"?"x":"l";
  if(p.tipo==="hidra")return p.valor>=365?"x":p.valor>=15?"l":p.valor>=7?"e":p.valor>=3?"r":"c";
  if(p.tipo==="vale")return p.valor>=2000?"l":p.valor>=500?"e":"r";
  if(p.tipo==="anticheat")return "l";
  if(p.tipo==="cupom")return p.valor>=10?"r":"c";
  return "c";
}
function arte(p){
  if(p.tipo==="kit")return arte(p.itens[0]);
  if(p.campo==="fundo")return `<span class="bh-look-fundo" data-bh-vista data-fundo="${h(p.item)}"><i></i><i></i><i></i></span>`;
  if(p.campo==="moldura")return `<span class="bh-it-av bh-look-ava" data-moldura="${h(p.item)}"><img src="${assetUrl("images/icone-blackhole-64.png")}" alt="" width="48" height="48"></span>`;
  if(p.campo==="efeito")return `<span class="bh-it-nome bh-look-nome" data-efeito="${h(p.item)}">VOID</span>`;
  if(p.campo==="titulo")return `<span class="bh-look-titulo" data-titulo="${h(p.item)}">${h(p.n)}</span>`;
  if(p.tipo==="selo")return `<span class="bh-it-selo">${require("./identity").sealSvg(56)}</span>`;
  if(p.tipo==="vale")return `<span class="bh-it-vale"><small>Vale-inscrição</small><b>${h(reais(p.valor))}</b></span>`;
  if(p.tipo==="cupom")return `<span class="bh-it-vale is-cupom"><small>Cupom da loja</small><b>${p.valor}%</b></span>`;
  if(p.tipo==="xp")return `<span class="bh-it-xp"><b>+${p.valor}</b><small>XP</small></span>`;
  return `<span class="bh-it-hm"><img src="${assetUrl("images/hermes-logo.webp")}" alt="" width="64" height="64"><em>${h(p.tipo==="anticheat"?`${p.valor} dias`:p.n)}</em></span>`;
}
const tile=p=>`<div class="bh-it bh-it-r-${nivel(p)}" data-it="${h(chave(p))}"><div class="bh-it-art">${arte(p)}</div><b>${h(p.t)}</b><small>${h(p.n)}</small></div>`;
/** Conjunto na lista de prêmios: a peça principal grande e tudo o que vem junto. */
const conjunto=p=>`<article class="bh-kit bh-it-r-${nivel(p)}"><div class="bh-it-art">${arte(p)}</div>
    <div><h3>${h(p.itens[0].n)}</h3><ul>${p.itens.map(i=>`<li>${h(i.t)}: <b>${h(i.n)}</b></li>`).join("")}</ul></div></article>`;

/** O que aconteceu com o prêmio e onde ele está. */
function destino(p,{codigo=""}={}){
  if(p.tipo==="kit")return {texto:"Tudo isto já está na sua conta. Os visuais você liga em Aparência.",href:"/minha-conta/aparencia",botao:"Usar em Aparência"};
  if(p.tipo==="look")return {texto:`${p.t} ${p.n} já é seu.`,href:"/minha-conta/aparencia",botao:"Usar em Aparência"};
  if(p.tipo==="vale")return {texto:"Paga a sua parte na fila da Partida Valendo ou num campeonato da BLACK HOLE. Vale por 30 dias.",href:"/jogar",botao:""};
  if(p.tipo==="cupom")return {texto:codigo?`Seu código é ${codigo}. Só a sua conta usa, uma vez, em até 30 dias.`:"O código está nesta página.",href:"/loja",botao:"Ir para a loja"};
  if(p.tipo==="xp")return {texto:"O XP já entrou no seu passe.",href:URL_PASSE,botao:"Ver o passe"};
  if(p.tipo==="anticheat")return {texto:"O teste já está ligado na sua conta para usar nos seus campeonatos.",href:"/security",botao:"Abrir o HIDRA Security"};
  return {texto:p.sempre?"O HIDRA Optimizer é seu para sempre, nesta conta.":"Os dias já entraram na sua licença do HIDRA Optimizer.",href:"/otimizador",botao:"Ver o HIDRA Optimizer"};
}
/** Resposta de "abrir" para a tela animar. */
function resposta(box,discordId){
  const p=box.premio,cup=p.tipo==="cupom"?require("../../src/store").row("SELECT codigo FROM cupons_conta WHERE box_id=? AND discord_id=?",box.id,String(discordId)):null;
  return {ok:true,id:box.id,raridade:box.raridade,chave:chave(p),nivel:nivel(p),itens:p.tipo==="kit"?p.itens.map(chave):[],gratis:boxes.gratis(discordId).pode,...destino(p,{codigo:cup?cup.codigo:""})};
}

/* ---------------- palco ---------------- */
/** Botões da raridade: grátis do dia, guardadas e com o saldo. Só aparece o que a pessoa pode fazer agora. */
function acoes(session,r,{p,fechadas}){
  const g=r.id==="comum"?p.gratis:null,loja=p.loja.find(x=>x.raridade===r.id),out=[],nota=[];
  if(g&&g.pode)out.push(`<form method="post" action="${URL_BOX}" data-box-gratis data-pode="${g.pode}">${csrf(session)}<input type="hidden" name="acao" value="gratis"><button class="bh-box-go" type="submit">Abrir grátis</button></form>`);
  if(g&&g.pode)nota.push(`${g.pode} grátis ainda hoje`);
  if(fechadas.length)out.push(`<form method="post" action="${URL_BOX}" data-box-abrir data-ids="${fechadas.map(b=>b.id).join(",")}">${csrf(session)}<input type="hidden" name="box" value="${fechadas[0].id}"><button class="${g&&g.pode?"bh-box-sec":"bh-box-go"}" type="submit">${g&&g.pode?"Abrir guardada":`Abrir Box ${h(r.nome)}`}</button></form>`);
  if(fechadas.length)nota.push(`${plural(fechadas.length,"guardada","guardadas")}, ${h(origem(fechadas))}`);
  const livre=out.length>0;
  if(livre)out.push(`<p class="bh-box-nota is-linha">${nota.join(" e ")}</p>`);
  let saldo="";
  if(loja&&p.elite){
    if(!loja.premio)saldo=`<p class="bh-box-nota is-so">Você já tem tudo o que a Box ${h(r.nome)} vende.</p>`;
    else{
      const falta=loja.preco-p.saldo;
      saldo=`<div class="bh-box-compra">${tile(loja.premio)}<div><p>${loja.premio.tipo==="kit"?`Com o saldo, vem ${h(loja.premio.itens.map(i=>`${i.t} ${i.n}`).join(", "))}`:"Com o saldo, vem este prêmio:"}</p>
        ${falta>0?`<button type="button" class="bh-box-sec" data-wallet-open data-wallet-tab="dep" aria-haspopup="dialog">Depositar ${h(reais(falta))}</button><small>A Box custa ${h(reais(loja.preco))}. Faltam ${h(reais(falta))} no seu saldo.</small>`
        :`<form method="post" action="${URL_BOX}" data-box-pagar data-nome="${h(r.nome)}" data-preco="${h(reais(loja.preco))}" data-resto="${h(reais(p.saldo-loja.preco))}">${csrf(session)}<input type="hidden" name="acao" value="comprar"><input type="hidden" name="raridade" value="${r.id}">
          <input type="hidden" name="pedido" value="${require("node:crypto").randomBytes(12).toString("hex")}"><input type="hidden" name="visto" value="${h(loja.chave)}"><button class="bh-box-sec" type="submit">Abrir por ${h(reais(loja.preco))}</button></form>`}</div></div>`;
    }
  }else if(loja)saldo=`<p class="bh-box-nota is-so">Com o <a href="${URL_PASSE}">Passe Elite</a> você também abre esta Box com o saldo, por ${h(reais(loja.preco))}.</p>`;
  if(!livre&&g)out.push(`<p class="bh-box-nota is-so">${g.total>1?"Você já abriu as 2 grátis de hoje":"Você já abriu a grátis de hoje"}. A próxima sai à meia-noite.</p>`);
  else if(!livre&&r.manual)out.push(`<p class="bh-box-nota is-so">${loja?"Nenhuma guardada agora. Quem fica no topo ganha um dos conjuntos no fim da temporada.":"A organização entrega no fim da temporada."}</p>`);
  else if(!livre)out.push(`<p class="bh-box-nota is-so">${p.elite?"Nenhuma guardada agora. Jogue na fila ou suba o passe para ganhar.":"Nenhuma guardada agora."}</p>`);
  return `<div class="bh-box-pagar"><div class="bh-box-acao">${out.join("")}</div>${saldo}</div>`;
}
const origem=l=>{const m=[...new Set(l.map(b=>b.motivo))];return `de ${m.slice(0,3).join(", ")}${m.length>3?" e mais":""}`;};

function heroi(session,r,{p,fechadas,ativa}){
  const kits=r.proprios.some(x=>x.tipo==="kit");
  return `<section class="bh-box-h bh-bx--${r.id}" id="box-${r.id}" data-ad-hero="${r.id}"${ativa?"":" hidden"} aria-label="Box ${h(r.nome)}">
    <div class="bh-box-pe" aria-hidden="true">${caixa(r,!ativa)}</div>
    <div class="bh-box-info">
      <h2>Box ${h(r.nome)}</h2>
      <p class="bh-box-como">${h(r.como)}.</p>
      ${kits?`<div class="bh-kits ${r.proprios.length===1?"is-so":"is-lado"}">${r.proprios.map(conjunto).join("")}</div>`:`<div class="bh-box-lista">${r.proprios.map(tile).join("")}</div>`}
      ${herdados(r)}
      ${acoes(session,r,{p,fechadas})}
    </div>
  </section>`;
}
/** O que a Box soma da anterior, em peças menores. */
function herdados(r){
  if(!r.herdados.length)return "";
  const nomes=r.de.map(id=>h(boxes.RARIDADES.find(x=>x.id===id).nome));
  return `<h3 class="bh-box-mais">Também vem ${nomes.length>1?`das Boxes ${nomes.slice(0,-1).join(", ")} e ${nomes.at(-1)}`:`da Box ${nomes[0]}`}</h3><div class="bh-box-lista is-menor${r.herdados.length>7?" is-muitos":""}">${r.herdados.map(tile).join("")}</div>`;
}
const cartao=(r,n,ativa)=>`<li><button type="button" class="bh-adt bh-bx--${r.id}" data-ad-pick="${r.id}" aria-pressed="${ativa}">${miniatura(r)}<b>${h(r.nome)}</b>${n?`<span class="bh-box-n" aria-label="${n} para abrir">${n}</span>`:""}</button></li>`;

/* ---------------- embaixo do palco ---------------- */
function ganhar(p){
  const M=require("../../src/missions"),ch=Object.fromEntries(boxes.CHANCE),nome=id=>boxes.RARIDADES.find(r=>r.id===id).nome;
  const tag='<em>Passe Elite</em>';
  return `<section class="bh-box-ganhar" aria-labelledby="box-c"><h2 id="box-c">Como ganhar</h2><dl>
      <div><dt>Todo dia</dt><dd>1 Box Básica grátis. Com o Passe Elite são 2.</dd></div>
      <div><dt>A cada partida na fila ${tag}</dt><dd>Perdeu, ganha 1 Básica. Ganhou, sai 1 Box sorteada: ${boxes.CHANCE.slice().reverse().map(([id])=>`${ch[id]}% ${h(nome(id))}`).join(", ")}. Até ${boxes.PARTIDAS_DIA} por dia.</dd></div>
      <div><dt>Subindo o passe</dt><dd>As duas trilhas dão Box em vários níveis.</dd></div>
      <div><dt>Com o saldo ${tag}</dt><dd>${boxes.RARIDADES.filter(r=>r.preco).map(r=>`${h(r.nome)} ${h(reais(r.preco))}`).join(", ")}. Você vê o prêmio antes de pagar.</dd></div></dl>
    ${p.elite?"":`<a class="bh-box-ir" href="${URL_PASSE}">Ver o Passe Elite, ${h(reais(M.ELITE_PRECO))} por mês</a>`}</section>`;
}
function guardados(p){
  const vales=p.vales.map(v=>`<li class="bh-box-tk"><span class="bh-it-vale"><small>Vale-inscrição</small><b>${h(reais(v.valor_cents))}</b></span><small>Até ${h(dia(v.expira_em))}</small></li>`);
  const cupons=p.cupons.map(k=>`<li class="bh-box-tk"><span class="bh-it-vale is-cupom"><small>Cupom da loja</small><b>${k.pct}%</b></span><code>${h(k.codigo)}</code><small>Até ${h(dia(k.expira_em))}</small></li>`);
  const sem=p.semTaxa?[`<li class="bh-box-tk"><span class="bh-it-vale is-sem"><small>Sem Taxa</small><b>${p.semTaxa}</b></span><small>Ligue na fila da Partida Valendo</small></li>`]:[];
  const tudo=[...sem,...vales,...cupons];
  const abertas=p.abertas.map(b=>`<li class="bh-bx--${b.raridade}">${tile(b.premio)}<small class="bh-box-de">Box ${h(b.nome)}, ${h(dia(b.abertaEm))}</small></li>`);
  return `<div class="bh-box-baixo">
    <section aria-labelledby="box-g"><h2 id="box-g">Para usar</h2>
      ${tudo.length?`<ul class="bh-box-tks">${tudo.join("")}</ul>`:`<p class="bh-box-vazio">Os vales e cupons que saírem das Box ficam aqui.</p>`}
      <p class="bh-box-regra">O vale-inscrição paga a parte inteira, sem troco. Não vira saldo nem passa para outra conta, e não vale em sala ou campeonato criado por jogador.</p></section>
    <section aria-labelledby="box-a"><h2 id="box-a">Últimas abertas</h2>
      ${abertas.length?`<ul class="bh-box-ult">${abertas.join("")}</ul>`:`<p class="bh-box-vazio">Você ainda não abriu nenhuma Box. A Básica de hoje é grátis.</p>`}</section>
  </div>`;
}

/* ---------------- abertura ---------------- */
function palco(p){
  const R=boxes.RARIDADES,vistos=new Set(),tiles=[];
  const por=x=>{const k=chave(x);if(!vistos.has(k)){vistos.add(k);tiles.push(tile(x));}if(x.tipo==="kit")x.itens.forEach(por);};
  for(const r of R){r.premios.forEach(por);por({tipo:"xp",valor:r.xp,t:"XP do passe",n:`+${r.xp} XP`});}
  p.loja.forEach(l=>l.premio&&por(l.premio));
  const dados=JSON.stringify(Object.fromEntries(R.map(r=>[r.id,{nome:r.nome,fita:(r.manual?r.proprios:r.premios).map(chave)}])));
  return `<dialog class="bh-cs bh-box-cs" data-bx-modal aria-labelledby="bh-cs-t"><div class="bh-cs-scene" data-bx-scene data-state="suck">
      <div class="bh-fx" data-bx-fx aria-hidden="true"></div><i class="bh-cs-rays" aria-hidden="true"></i>
      <header class="bh-cs-head"><h2 id="bh-cs-t" data-bx-title aria-live="polite">Abrindo</h2><p data-bx-sub></p><button type="button" class="bh-cs-snd" data-bx-sound aria-pressed="true">Som ligado</button></header>
      <div class="bh-cs-stage"><div class="bh-box-cx" data-bx-cx aria-hidden="true"><i class="bh-box-feixe"></i><i class="bh-box-cxa" data-bx-tampa></i><i class="bh-box-fresta"></i><i class="bh-box-cxb" data-bx-aberta></i><i class="bh-box-clarao"></i><video class="bh-box-filme" data-bx-filme muted playsinline preload="none" width="600" height="640" src="${assetUrl("media/box-singularidade.mp4")}"></video></div><canvas class="bh-box-jorro" data-bx-jorro aria-hidden="true"></canvas></div>
      <div class="bh-cs-body">
        <div class="bh-cs-reel" data-bx-reel hidden aria-hidden="true"><div class="bh-cs-track" data-bx-track></div><i class="bh-cs-mark"></i></div>
        <div class="bh-cs-win" data-bx-win hidden><div class="bh-cs-win-tile" data-bx-wintile></div><div class="bh-box-junto" data-bx-junto hidden></div><p class="bh-box-onde" data-bx-onde></p></div>
      </div>
      <footer class="bh-cs-foot"><button type="button" class="bh-cs-open" data-bx-mais hidden>Abrir outra</button><a class="bh-box-ir" data-bx-link hidden></a><button type="button" class="bh-cs-close" data-bx-pular>Pular animação</button><button type="button" class="bh-cs-close" data-bx-close hidden>Fechar</button></footer>
      <div class="bh-cs-fx" aria-hidden="true"><i class="bh-cs-flash"></i><i class="bh-cs-wave"></i><i class="bh-cs-wave bh-cs-wave--2"></i><div class="bh-cs-parts" data-bx-parts></div></div>
      <template data-bx-tiles>${tiles.join("")}</template>
    </div></dialog>
    <dialog class="bh-box-erro bh-box-conf" data-bx-conf aria-labelledby="box-p"><h2 id="box-p" data-bx-conft></h2><div data-bx-conftile></div><p>Seu saldo fica em <b data-bx-confresto></b>.</p>
      <div class="bh-box-conf-b"><button type="button" data-bx-confsim></button><button type="button" class="is-nao" data-bx-confnao>Cancelar</button></div></dialog>
    <script type="application/json" data-bx-data>${dados.replace(/</g,"\\u003c")}</script>`;
}
const painelErro=(msg="")=>`<dialog class="bh-box-erro" data-bx-erro${msg?" data-abrir open":""} aria-labelledby="box-e"><h2 id="box-e">Não deu certo</h2><p data-bx-erromsg>${h(msg)}</p><form method="dialog"><button type="submit">Fechar</button></form></dialog>`;

function boxesPage(session,{error="",aberta=0}={}){
  const p=boxes.painel(session.userId),R=boxes.RARIDADES;
  const por=id=>p.fechadas.filter(b=>b.raridade===id);
  const conta=r=>por(r.id).length+(r.id==="comum"?p.gratis.pode:0);
  const ativa=([...R].reverse().find(r=>conta(r))||R[0]).id;
  const nova=aberta?p.abertas.find(b=>b.id===Number(aberta)):null;
  const ganho=nova?`<div class="bh-box-ganho bh-bx--${nova.raridade}" role="status">${tile(nova.premio)}<p><b>Saiu da Box ${h(nova.nome)}</b>${h(destino(nova.premio).texto)}</p></div>`:"";
  const body=`<div class="bh-box" data-box-root>
    <div class="bh-box-palco" data-luz="${ativa}">
      <div class="bh-box-fundo" aria-hidden="true"></div><i class="bh-box-vidro" aria-hidden="true"></i><canvas class="bh-box-poeira" data-bx-poeira aria-hidden="true"></canvas>
      <div class="bh-box-topo"><h1>Boxes</h1>
        <p class="bh-box-saldo"><span>Saldo <b>${h(reais(p.saldo))}</b></span><button type="button" data-wallet-open data-wallet-tab="dep" aria-haspopup="dialog">Depositar</button></p></div>
      ${R.map(r=>heroi(session,r,{p,fechadas:por(r.id),ativa:r.id===ativa})).join("")}
    </div>
    <div class="bh-wrap bh-box-wrap">
    <ul class="bh-adts" role="list" aria-label="Escolha a Box">${R.map(r=>cartao(r,conta(r),r.id===ativa)).join("")}</ul>${ganho}
    ${ganhar(p)}${guardados(p)}
    <p class="bh-box-regra is-fim">Os prêmios saem na ordem da lista de cada Box e pulam o que você já tem ou o que esgotou no mês. Acabou a lista, vem XP do passe. Aberta com o saldo, a Box não dá vale-inscrição, teste do HIDRA Security nem XP.</p>
  </div>${palco(p)}${painelErro(error)}</div>`;
  return c.page({title:"Boxes",body,styles:["account.css","identity.css","player-hub.css","shop.css","box.css"],scripts:["ui/box.js"]});
}
module.exports={boxesPage,resposta,tile,URL_BOX};

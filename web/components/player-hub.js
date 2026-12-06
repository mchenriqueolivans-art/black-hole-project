"use strict";
/*
 * Perfil de jogador v2 (dono, 2026-12-05): peças usadas pelo perfil remasterizado (hole-profile.js):
 * medalhas com raridade, números da carreira, cartão em imagem, funções/horários e o editor da
 * página de links /@nick. Dados em src/player-hub.js; visual em web/player-hub.css; interação
 * (limite da vitrine, copiar link, cartão em canvas) em web/ui/player-hub.js.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const hubData=require("../../src/player-hub");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const n=v=>Number(v||0).toLocaleString("pt-BR");
const label=(list,id)=>(list.find(([k])=>k===id)||[])[1]||id;

/** Medalha (ícone em traço dentro de um anel com a cor da raridade). */
function medal(a,size=56){
  return `<span class="bh-ph-medal is-${h(a.tier)}${a.unlocked?"":" is-locked"}" data-size="${size>60?"lg":"md"}" aria-hidden="true"><svg viewBox="0 0 24 24" width="${Math.round(size*.46)}" height="${Math.round(size*.46)}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="${h(a.icon)}"/></svg></span>`;
}
const pctText=a=>!a.pct?"ninguém tem ainda":a.pct<1?"menos de 1% dos jogadores":`${String(a.pct).replace(".",",")}% dos jogadores`;

/**
 * Nome para o cartão: junta espaços repetidos e caracteres "invisíveis" (o "!  ...  DEFEAT" do Discord
 * virava um buraco enorme na imagem; o HTML já juntava sozinho).
 */
const cardName=v=>String(v||"").normalize("NFC").replace(/[\sᅟᅠ⠀ㅤﾠ​-‍⁠﻿]+/g," ").trim()||"Jogador";
/** Dados do cartão de jogador. Um desenho só: src/player-card.js faz o PNG (site e bot usam o mesmo). */
function cardInfo({account,guild,hub,career,showcase}){
  const roles=Array.isArray(account.profile&&account.profile.roles)?account.profile.roles:[];
  return {
    name:cardName(account.display_name),
    handle:hub.handle?"@"+hub.handle:"",
    guild:guild?`[${guild.tag}] ${guild.name}`:"",
    lfg:roles.includes("lfg")&&!guild,
    roles:hub.funcoes.map(id=>label(hubData.FUNCOES,id)),
    stats:[[career.played,"campeonatos"],[career.titles,"títulos"],[career.podiums,"pódios"],[career.kills,"abates"]],
    medals:showcase.filter(a=>a.unlocked).map(a=>({name:a.name,tier:a.tier,tierName:a.tierName,icon:a.icon})),
    url:hub.handle?"blackholecup.com.br/@"+hub.handle:"blackholecup.com.br",
  };
}
/** Janela do cartão: a imagem vem pronta do servidor (/perfil/ID/cartao.png). */
function cardModal({own=true,profileId=""}={}){
  const id=h(profileId),src=`/perfil/${id}/cartao.png`;
  return `<dialog class="bh-modal bh-ph-card-modal" id="cartao-jogador" aria-labelledby="cartao-jogador-t">${c.glassCard(
    `<button type="button" class="bh-id-x" data-bh-close aria-label="Fechar">×</button>
     <div class="bh-stack"><h3 id="cartao-jogador-t">${own?"Seu cartão de jogador":"Cartão de jogador"}</h3>
     <p class="bh-muted">Imagem pronta para o story do Instagram e do WhatsApp. Só números reais do site.</p>
     <div class="bh-ph-card-stage"><img src="${src}" width="1080" height="1350" alt="Cartão de jogador" loading="lazy" decoding="async"></div>
     <div class="bh-modal-actions"><a class="bh-btn" href="${src}?baixar=1" download>Baixar imagem</a>
       ${own?`<a class="bh-btn" data-variant="ghost" href="/minha-conta/configuracoes#links">Abrir Links</a>`
         :profileId?`<button class="bh-btn" data-variant="ghost" type="button" data-bh-copy="/perfil/${id}" data-bh-copy-ok="Link do perfil copiado!">Copiar link do perfil</button>`:""}</div></div>`)}</dialog>`;
}

/** Formulário das funções e horários (aba Ficha pro, só o dono). */
function hubForm(session,hub){
  const box=(name,list,on,max)=>list.map(([id,text])=>`<label class="bh-ph-tog"><input type="checkbox" name="${name}" value="${id}"${on.includes(id)?" checked":""}${max?` data-ph-max="${max}"`:""}><span>${h(text)}</span></label>`).join("");
  return `<form class="bh-ph-hubform" method="post" action="/perfil/hub">${csrf(session)}
    <fieldset><legend>Funções no time <small>até 3</small></legend><div class="bh-ph-togs">${box("funcao",hubData.FUNCOES,hub.funcoes,3)}</div></fieldset>
    <fieldset><legend>Horários que você joga</legend><div class="bh-ph-togs">${box("horario",hubData.HORARIOS,hub.horarios,0)}</div></fieldset>
    <p class="bh-hint">“Procurando time” liga e desliga em Atuação (Busco guilda).</p>
    <div>${c.button({label:"Salvar funções e horários",type:"submit"})}</div></form>`;
}

/**
 * Overlay Live (dono, 2026-12-06): o mesmo cartão de QR das lives (/overlay/divulgacao), já com a
 * página /@nick do jogador e as frases dele. É só copiar o link e pôr no OBS.
 */
function overlayLive(handle){
  const path=`/overlay/divulgacao?u=${encodeURIComponent(handle)}`;
  const base=String(require("../../src/config").config.publicBaseUrl||"https://blackholecup.com.br").replace(/\/+$/,"");
  // Botão fica na linha de Copiar link / Baixar QR; o painel abre logo abaixo (web/ui/player-hub.js).
  const btn=`<button class="bh-btn bh-ph-ovbtn" type="button" aria-expanded="false" aria-controls="ph-ov-panel" data-ph-ov-toggle>Overlay Live</button>`;
  // Duas telas, dois tamanhos (dono, 2026-12-06): deitada (Twitch/YouTube) e em pé (TikTok).
  const opcao=(fmt,titulo,onde,w,hgt,extra)=>{
    const p=`${path}&fmt=${fmt}`;
    return `<div class="bh-ph-ov-opt">
      <p class="bh-ph-ov-t"><b>${titulo}</b> <span>${w} × ${hgt}</span></p>
      <p class="bh-hint">${onde}</p>
      <input class="bh-input" id="ph-ov-link-${fmt}" readonly value="${h(base+p)}" aria-label="Link do OBS para ${h(titulo)}">
      <div class="bh-ph-live-btns"><button class="bh-btn" type="button" data-ph-copy="${h(p)}">Copiar link</button>
        <a class="bh-btn" data-variant="ghost" href="${h(p)}&amp;teste=1" target="_blank" rel="noopener">Ver prévia</a></div>
      <ol class="bh-ph-ov-steps"><li>No ${extra}, em <b>Fontes</b>, clique em <b>+</b> e escolha <b>Navegador</b>.</li><li>Cole o link no campo <b>URL</b>, com largura <b>${w}</b> e altura <b>${hgt}</b>.</li><li>Confirme. O cartão aparece sozinho durante a live.</li></ol>
    </div>`;
  };
  const panel=`<div class="bh-ph-ov-body" id="ph-ov-panel" hidden>
      <p class="bh-muted">Um cartão com o seu QR aparece por cima do jogo de 5 em 5 minutos e some sozinho. Ele alterna: Me ajude como criador · Acesse meu Perfil Profissional · Campeonatos valendo prêmios · Acesse meu perfil e todas minhas redes.</p>
      ${opcao("h","Twitch e YouTube","Tela deitada. O cartão fica no canto de baixo, à direita.",1920,1080,"OBS")}
      ${opcao("v","TikTok","Tela em pé. O cartão fica em cima, no centro, longe dos comentários, com o QR grande para escanearem pelo celular.",1080,1920,"OBS ou TikTok LIVE Studio")}
      <p class="bh-hint">Live pelo app do TikTok no celular não aceita overlay: para usar, faça a live pelo PC.</p>
    </div>`;
  return {btn,panel};
}

const ACCENT_NAME={roxo:"Roxo",azul:"Azul",rosa:"Rosa",verde:"Verde",laranja:"Laranja",branco:"Branco"};
/** Aba Links (só o dono): @nick, QR, números de 30 dias e os links extras. */
function linksPanel(session,account,hub){
  const links=hubData.linksOf(account,hub);
  const st=hub.handle?hubData.stats(account.discord_id,30):{clicks:{},total:0,views:0};
  const handleForm=`<form class="bh-ph-handle" method="post" action="/perfil/handle">${csrf(session)}
      <label for="ph-handle">Seu endereço</label>
      <div class="bh-ph-handle-row"><span>blackholecup.com.br/@</span><input class="bh-input" id="ph-handle" name="handle" value="${h(hub.handle)}" minlength="3" maxlength="20" pattern="[A-Za-z0-9_.]{3,20}" autocomplete="off" spellcheck="false" placeholder="seunick"></div>
      <span class="bh-hint">Criado sozinho com o seu nome do Discord. Se quiser, troque: 3 a 20 letras, números, ponto ou _.</span>
      <div>${c.button({label:"Trocar endereço",type:"submit"})}</div></form>`;
  const ov=hub.handle?overlayLive(hub.handle):{btn:"",panel:""};
  const page=hub.handle?`<div class="bh-ph-live">
      <img class="bh-ph-qr" src="/@${h(hub.handle)}/qr.svg" width="120" height="120" alt="QR Code da sua página de links" loading="lazy">
      <div><p class="bh-ph-k">No ar</p><a class="bh-ph-url" href="/@${h(hub.handle)}">blackholecup.com.br/@${h(hub.handle)}</a>
        <div class="bh-ph-live-btns"><button class="bh-btn" type="button" data-ph-copy="/@${h(hub.handle)}">Copiar link</button>
        <a class="bh-btn" href="/@${h(hub.handle)}/qr.png" download>Baixar QR</a>${ov.btn}</div>
        <p class="bh-hint">Coloque na bio do Instagram, TikTok e Twitch. O QR serve para mostrar na live.</p>
        ${ov.panel}</div></div>`:"";
  const max=Math.max(1,...links.map(l=>st.clicks[l.key]||0));
  const stats=hub.handle?`<div class="bh-ph-box">
      <div class="bh-ph-box-head"><p class="bh-ph-k">Últimos 30 dias <small>só você vê</small></p></div>
      <div class="bh-ph-stats is-two"><div class="bh-ph-stat"><b>${n(st.views)}</b><span>visitas na página</span></div><div class="bh-ph-stat"><b>${n(st.total)}</b><span>cliques nos links</span></div></div>
      ${links.length?`<ul class="bh-ph-clicks">${links.map(l=>{const v=st.clicks[l.key]||0;return `<li><span>${h(l.label)}</span><i aria-hidden="true"><em data-ph-w="${Math.round(v/max*100)}"></em></i><b>${n(v)}</b></li>`;}).join("")}</ul>`:""}
    </div>`:"";
  const rows=Array.from({length:hubData.MAX_LINKS},(_,i)=>{const l=hub.links[i]||{t:"",u:""};const k=i+1;
    return `<div class="bh-ph-linkrow"><input class="bh-input" name="link_t_${k}" maxlength="32" value="${h(l.t)}" placeholder="Nome (ex.: Meu canal na Kick)" aria-label="Nome do link ${k}"><input class="bh-input" name="link_u_${k}" type="url" inputmode="url" maxlength="300" value="${h(l.u)}" placeholder="https://..." aria-label="Endereço do link ${k}"></div>`;}).join("");
  const swatches=hubData.ACCENTS.map(a=>`<label class="bh-ph-swatch" data-accent="${a}"><input type="radio" name="accent" value="${a}"${hub.accent===a?" checked":""}><span>${ACCENT_NAME[a]}</span></label>`).join("");
  const nets=links.filter(l=>!/^l\d$/.test(l.key));
  const editor=`<form class="bh-ph-box bh-ph-linkform" method="post" action="/perfil/links">${csrf(session)}
      <div class="bh-ph-box-head"><p class="bh-ph-k">Botões da página</p></div>
      <p class="bh-muted">${nets.length?`Já entram sozinhas: ${nets.map(l=>h(l.label)).join(", ")}.`:"Suas redes (YouTube, Twitch, LivePix…) entram sozinhas quando você preenche em Redes sociais."} O LivePix fica em destaque no topo.</p>
      <fieldset><legend>Links extras <small>até ${hubData.MAX_LINKS}</small></legend>${rows}</fieldset>
      <fieldset><legend>Cor da página</legend><div class="bh-ph-swatches">${swatches}</div></fieldset>
      <div>${c.button({label:"Salvar links",type:"submit"})}</div></form>`;
  return `
    <div class="bh-ph-links-intro"><p class="bh-ph-k">Página de links</p><h3>Todos os seus links num endereço só</h3>
      <p class="bh-muted">Uma página sua na BLACK HOLE, no estilo Linktree: redes, LivePix e o que você quiser divulgar. Você vê quantas pessoas visitaram e clicaram.</p></div>
    <div class="bh-ph-links-grid"><div class="bh-ph-box">${handleForm}${page}</div>${stats}${editor}</div>`;
}

const TIER_ORDER=["lendaria","epica","rara","comum"];
module.exports={medal,cardInfo,cardName,cardModal,hubForm,linksPanel,pctText,TIER_ORDER};

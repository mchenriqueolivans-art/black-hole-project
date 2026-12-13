"use strict";
/*
 * Perfil remasterizado (dono, 2026-12-05): uma página só, sem abas.
 * De cima para baixo, separados por linhas: perfil (foto, nome, verificado, guilda, selos Criador/Pro), HOLE LIST SYSTEM (ficha + perfil competitivo + conquistas
 * oficiais + as 3 medalhas), Redes sociais (com "Adicionar site ou link" e a página @) e Carreira
 * (números, Highlights e o histórico de campeonatos). Serve Minha conta (editable) e o perfil público.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const hubData=require("../../src/player-hub");
const identity=require("./identity");
const ph=require("./player-hub");
const {competitiveBlock}=require("./player-competitive");

const ICON={livepix:"broadcast.svg",twitch:"twitch-logo.svg",youtube:"youtube-logo.svg",tiktok:"tiktok-logo.svg",instagram:"instagram-logo.svg",discord:"discord-logo.svg",link:"link.svg"};
const SVG=(d,s=20)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
const I={
  gear:"M9.6 2.4h4.8l.6 2.4 2.1 1.2 2.4-.6 2.4 4.2-1.8 1.8v2.4l1.8 1.8-2.4 4.2-2.4-.6-2.1 1.2-.6 2.4H9.6L9 20.4l-2.1-1.2-2.4.6-2.4-4.2 1.8-1.8v-2.4L2.1 9.6l2.4-4.2 2.4.6L9 4.8ZM12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4",
  share:"M15 5.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0M4 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0M15 18.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0M8.7 10.7l6.6-3.9M8.7 13.3l6.6 3.9",
  eye:"M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  edit:"M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4",
  career:"M5 5.5h14v13H5zM8 5.5V3.5h8v2M8.5 10h7M8.5 14h4",
  card:"M3 5h18v14H3zM7 15h4M7 11h10",
  plus:"M12 5v14M5 12h14",
  arrow:"M7 17 17 7M8 7h9v9",
  list:"M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  link:"M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1",
  chart:"M4 20V10M10 20V4M16 20v-7M22 20H2",
  brush:"M14.5 4.5l5 5L11 18H6v-5l8.5-8.5ZM12 7l5 5M4 21h16",
};
const label=(list,id)=>(list.find(([k])=>k===id)||[])[1]||id;
const hostOf=u=>{try{return new URL(u).hostname.replace(/^www\./,"");}catch(_){return "";}};

/** Selos "Criador de conteúdo" e "Jogador profissional" (saíram da ficha para o cartão). */
function roleBadges(account){
  const roles=Array.isArray(account.profile&&account.profile.roles)?account.profile.roles:[];
  return [roles.includes("creator")?'<span class="bh-fp-badge" data-role="creator">Criador de conteúdo</span>':"",
    roles.includes("pro")?'<span class="bh-fp-badge" data-role="pro">Jogador profissional</span>':""].join("");
}

/** Perfil no topo: faixa curta só com identidade (foto, nome, verificado, guilda, selos). */
function profileCard({account,avatar,guild,hub,editable,ownPublic,donateBtn}){
  const since=identity.memberSince(account.created_at);
  const roles=Array.isArray(account.profile&&account.profile.roles)?account.profile.roles:[];
  const guildRow=guild
    ?`<a class="bh-hx-guild" href="/guilda/${Number(guild.id)}"><span class="bh-pg-tag">${h(guild.tag)}</span><span>${h(guild.name)}</span></a>`
    :`<p class="bh-id-guild bh-id-guild--empty bh-hx-noguild" data-id-noguild data-lfg="${roles.includes("lfg")?"1":"0"}"><span class="bh-id-lfg">Busco guilda</span><span class="bh-muted bh-id-noguild">Sem guilda no momento</span></p>`;
  // Dono, 2026-12-06: no lugar dos 4 ícones, um botão branco de Configurações (página própria)
  // ao lado do Compartilhar cartão. No perfil público, o próprio dono vê "Editar perfil".
  const side=editable
    ?`<a class="bh-hx-setbtn" href="/minha-conta/configuracoes">${SVG(I.gear,18)}<span>Configurações</span></a><a class="bh-hx-setbtn bh-hx-setbtn--look" href="/minha-conta/aparencia">${SVG(I.brush,18)}<span>Aparência</span></a>`
    :ownPublic?`<a class="bh-hx-setbtn" href="/minha-conta" title="Editar perfil">${SVG(I.edit,18)}<span>Editar perfil</span></a>`:"";
  // Aparência (Meu perfil › Aparência): fundo do cartão, moldura da foto e efeito do nome.
  const look=hub.look||{fundo:"padrao",moldura:"nenhuma",efeito:"padrao"};
  // Dono, 2026-12-08 (layout 1): botões saem da frente do fundo e vão para uma barra logo abaixo do banner.
  return `<div class="bh-hx-top"><div class="bh-hx-card bh-ph-glass">
    <div class="bh-look-fundo" data-bh-vista data-fundo="${h(look.fundo)}" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="bh-hx-ava bh-look-ava" data-moldura="${h(look.moldura)}">${identity.singularityEmblem(account.discord_id)}<img src="${h(avatar)}" alt="Foto de ${h(account.display_name)}" width="96" height="96" referrerpolicy="no-referrer"></div>
    <div class="bh-hx-who">
      <h1 class="bh-hx-name"><span class="bh-look-nome" data-efeito="${h(look.efeito)}">${h(account.display_name)}</span>${identity.verifiedBadge(account)}</h1>
      <p class="bh-hx-meta">${hub.handle?`<a href="/@${h(hub.handle)}">@${h(hub.handle)}</a>`:""}${hub.handle&&since?" · ":""}${since?`desde ${h(since)}`:""}</p>
      <div class="bh-hx-tags">${guildRow}<div class="bh-hx-roles bh-fp-roles" data-fp-roles>${roleBadges(account)}</div></div>
    </div>
  </div>
  <div class="bh-hx-cta">
    ${side}${donateBtn||""}<button class="bh-hx-cardbtn" type="button" data-bh-open="cartao-jogador" data-ph-card-open>${SVG(I.card,18)}<span>Compartilhar cartão</span></button>
  </div></div>`;
}

/** Ficha: idade, aparelho, país e estado (data-fp: Configurações atualiza sem recarregar). */
function fichaGrid(account,extras){
  const p=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  const vazio=t=>`<span class="bh-id-empty">${h(t)}</span>`;
  const txt=v=>(typeof v==="string"&&v.trim())?`<b class="bh-num">${h(v.trim())}</b>`:vazio("Não informado");
  const idade=extras.age===null?vazio("Não informada"):`<b class="bh-num">${extras.age}</b> anos`;
  return `<dl class="bh-hx-ficha">
    <div><dt>Idade</dt><dd data-fp="idade">${idade}</dd></div>
    <div><dt>Aparelho</dt><dd data-fp="device">${txt(p.device)}</dd></div>
    <div><dt>País</dt><dd data-fp="country">${txt(p.country)}</dd></div>
    <div><dt>Estado</dt><dd data-fp="state">${txt(p.state)}</dd></div></dl>`;
}

const head=(kicker,title,right="")=>`<header class="bh-hx-head"><div><p class="bh-hx-k">${kicker}</p><h2>${title}</h2></div>${right}</header>`;

/** HOLE LIST SYSTEM: ficha + time + setup + perfil competitivo + conquistas oficiais + medalhas. */
function holeList({account,extras,hub,achievements,showcase,gameProfiles,records,editable,session}){
  const bio=editable
    ?`<div class="bh-hx-line" aria-hidden="true"></div><p class="bh-hx-bio${account.bio?"":" bh-muted"}" data-fp-bio data-bio-prompt="Sua bio aparece aqui — edite em Configurações.">${account.bio?h(account.bio):"Sua bio aparece aqui — edite em Configurações."}</p>`
    :account.bio?`<div class="bh-hx-line" aria-hidden="true"></div><p class="bh-hx-bio">${h(account.bio)}</p>`:"";
  const chips=(list,ids,soft)=>`<ul class="bh-ph-chips${soft?" is-soft":""}">${ids.map(id=>`<li>${h(label(list,id))}</li>`).join("")}</ul>`;
  const team=hub.funcoes.length||hub.horarios.length
    ?`${hub.funcoes.length?`<div class="bh-ph-chipset"><span>Funções</span>${chips(hubData.FUNCOES,hub.funcoes)}</div>`:""}${hub.horarios.length?`<div class="bh-ph-chipset"><span>Joga de</span>${chips(hubData.HORARIOS,hub.horarios,true)}</div>`:""}`
    :`<p class="bh-muted">${editable?"Diga suas funções e horários: os times procuram por isso.":"Funções e horários não informados."}</p>`;
  return `<section class="bh-hx-sec bh-ph-glass" id="hole-list" aria-labelledby="hole-list-t">
    ${head("Ficha do jogador",`<span id="hole-list-t">HOLE LIST</span> <em>SYSTEM</em>`,"")}
    <div class="bh-hx-row" id="ficha">
      <div class="bh-hx-block">${fichaGrid(account,extras)}</div>
      <div class="bh-hx-block bh-hx-team"><div class="bh-hx-subhead"><p class="bh-ph-k">Time</p></div>${team}</div>
    </div>
    ${identity.setupBlock(account,{keepEmpty:editable})}
    ${bio}
    <div class="bh-hx-line" aria-hidden="true"></div>
    <div class="bh-hx-comp">${competitiveBlock({gameProfiles,extras,records,bare:true})}</div>
    <div class="bh-hx-line" aria-hidden="true"></div>
    <div class="bh-hx-medals" id="conquistas">
      <span class="bh-hx-medals-t"><p class="bh-ph-k">Medalhas BLACK HOLE</p><b>${showcase.filter(a=>a.unlocked).length} <small>de ${showcase.length}</small></b></span>
      <ul class="bh-hx-vitrine">${showcase.map(a=>`<li class="${a.unlocked?"":"is-locked"}" title="${h(a.desc)}">${ph.medal(a,56)}<span><b>${h(a.name)}</b>${a.unlocked?`<span class="bh-ph-tier is-${h(a.tier)}">${h(a.tierName)}</span>`:`<small>${h(a.desc)}</small>`}</span></li>`).join("")}</ul>
    </div>
  </section>`;
}

/** Vidro das redes: as redes informadas com ícone, links extras, "Adicionar" (dono) e a página @. */
function socials({account,hub,editable,ownPublic}){
  const links=hubData.linksOf(account,hub);
  const href=l=>hub.handle?`/@${h(hub.handle)}/ir/${h(l.key)}`:h(l.url);
  const tiles=links.map(l=>`<li><a class="bh-hx-net${l.featured?" is-featured":""}" data-net="${h(l.net)}" href="${href(l)}" target="_blank" rel="noopener noreferrer">
      <span class="bh-hx-net-ico"><img src="${h(assetUrl("vendor/phosphor/"+(ICON[l.net]||ICON.link)))}" width="22" height="22" alt="" aria-hidden="true"></span>
      <span class="bh-hx-net-t"><b>${h(l.label)}</b><small>${h(hostOf(l.url))}</small></span>
      <span class="bh-hx-net-go" aria-hidden="true">${SVG(I.arrow,16)}</span><span class="bh-visually-hidden">(abre em nova aba)</span></a></li>`).join("");
  const add=editable?`<li><a class="bh-hx-net is-add" href="/minha-conta/configuracoes#links"><span class="bh-hx-net-ico">${SVG(I.plus,22)}</span><span class="bh-hx-net-t"><b>Adicionar site ou link</b><small>Kick, loja, grupo, o que quiser</small></span></a></li>`:"";
  const page=hub.handle
    ?`<a class="bh-hx-page" href="/@${h(hub.handle)}"><span class="bh-hx-page-ico">${SVG(I.link,22)}</span><span><b>Abrir página de links</b><small>blackholecup.com.br/@${h(hub.handle)}</small></span><span class="bh-hx-page-go" aria-hidden="true">${SVG(I.arrow,18)}</span></a>`
    :editable?`<a class="bh-hx-page is-new" href="/minha-conta/configuracoes#links"><span class="bh-hx-page-ico">${SVG(I.link,22)}</span><span><b>Criar minha página de links</b><small>Um endereço só com todas as suas redes, estilo Linktree</small></span></a>`:"";
  return `<section class="bh-hx-sec bh-ph-glass" id="redes" aria-labelledby="redes-t">
    ${head("Conecte-se",`<span id="redes-t">Redes sociais</span>`,"")}
    ${tiles||add?`<ul class="bh-hx-nets">${tiles}${add}</ul>`:`<p class="bh-muted">${ownPublic?"Você ainda não informou redes.":"Nenhuma rede informada ainda."}</p>`}
    ${page}
  </section>`;
}

/** Highlights em seção própria, abaixo das Redes (dono, 2026-12-06). */
function highlightsSec({highlights,editable}){
  if(!editable&&!highlights.length)return "";
  return `<section class="bh-hx-sec bh-ph-glass" id="highlights" data-hl-section aria-labelledby="highlights-t">
    ${head("Melhores jogadas",`<span id="highlights-t">Highlights</span>`,`<span class="bh-dash-count">${String(highlights.length).padStart(2,"0")}</span>`)}
    ${identity.highlightsGrid(highlights,editable?{emptyText:"Adicione vídeos das suas melhores jogadas em Configurações. Eles aparecem aqui e no seu perfil público."}:{})}
  </section>`;
}

const CI={
  flag:"M5 21V4M5 4h11l-2 4 2 4H5",
  trophy:"M8 4h8v5a4 4 0 0 1-8 0V4ZM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4",
  podium:"M3 20h18M4 20v-6h5v6M9 20V9h6v11M15 20v-8h5v8",
  aim:"M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
};
/** Placar da carreira: um painel só, 4 números com ícone e divisórias, e os destaques em selos. */
function careerScore(cr){
  const fmt=v=>Number(v||0).toLocaleString("pt-BR");
  const cell=(icon,v,t,cls="")=>`<div class="bh-hx-score-c${cls}"><span class="bh-hx-score-i">${SVG(icon,18)}</span><b>${fmt(v)}</b><span>${h(t)}</span></div>`;
  const pills=[cr.best?`<span class="bh-hx-pill is-gold">Melhor colocação <b>${cr.best}º lugar</b></span>`:`<span class="bh-hx-pill">Ainda sem campeonato oficial encerrado</span>`,
    cr.finished?`<span class="bh-hx-pill">Aproveitamento <b>${cr.winRate}%</b> em ${cr.finished} ${cr.finished===1?"oficial":"oficiais"}</span>`:""].join("");
  return `<div class="bh-hx-score">
      ${cell(CI.flag,cr.played,cr.played===1?"campeonato":"campeonatos")}
      ${cell(CI.trophy,cr.titles,cr.titles===1?"título":"títulos",cr.titles?" is-gold":"")}
      ${cell(CI.podium,cr.podiums,cr.podiums===1?"pódio":"pódios")}
      ${cell(CI.aim,cr.kills,"abates")}
    </div>
    <div class="bh-hx-pills">${pills}</div>`;
}

/** Carreira: placar e o histórico de campeonatos. */
function career({career,historyHtml,historyCount}){
  return `<section class="bh-hx-sec bh-ph-glass" id="carreira" aria-labelledby="carreira-t">
    ${head("Trajetória",`<span id="carreira-t">Carreira</span>`)}
    ${careerScore(career)}
    <div class="bh-hx-subsec bh-player-history" id="historico">
      <div class="bh-hx-subhead"><h3>Histórico de campeonatos</h3>${historyCount!=null?`<span class="bh-dash-count">${String(historyCount).padStart(2,"0")}</span>`:""}</div>
      ${historyHtml}
    </div>
  </section>`;
}

/** Janelas do dono: funções/horários e a página de links (com o @, QR, números e os links extras). */
function ownerDialogs(session,account,hub){
  const dlg=(id,title,inner)=>`<dialog class="bh-modal bh-hx-dlg" id="${id}" aria-labelledby="${id}-t">${c.glassCard(
    `<button type="button" class="bh-id-x" data-bh-close aria-label="Fechar">×</button><h3 id="${id}-t" class="bh-hx-dlg-t">${h(title)}</h3>${inner}`)}</dialog>`;
  return dlg("hl-funcoes","Funções e horários",ph.hubForm(session,hub))+dlg("hl-links","Página de links e sites",ph.linksPanel(session,account,hub));
}

/** Página inteira, uma coisa embaixo da outra: perfil, HOLE LIST, Redes, Highlights e Carreira, com linhas entre elas. */
function layout(o){
  const line='<div class="bh-hx-div" aria-hidden="true"></div>';
  return `<div class="bh-ph-aura" aria-hidden="true"><i></i><i></i><i></i></div>
  <div class="bh-hx">
    ${profileCard(o)}
    ${line}
    ${o.flash||""}
    ${holeList(o)}
    ${line}
    ${socials(o)}
    ${highlightsSec(o)?line+highlightsSec(o):""}
    ${line}
    ${career(o)}
  </div>`;
}

module.exports={layout,ownerDialogs,roleBadges,SVG,I};

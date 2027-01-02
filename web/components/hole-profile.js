"use strict";
/*
 * Meu perfil e perfil público (dono, 2 Jan 2027, modelo "Abas": "sem ter que dar muito scroll, mantendo todas as
 * funcionalidades"). Em cima: foto, nome, guilda, elo, nível, botões e 4 números. Embaixo, uma parte de cada vez:
 * Resumo (ficha, jogos, redes, últimos campeonatos, conquistas e vídeos), Carreira, Conquistas, Vídeos e Redes.
 * As abas são links (#carreira…): ui/player-hub.js troca na hora; sem JavaScript o :target mostra a parte escolhida.
 * Serve Minha conta (editable) e o perfil público. Visual em web/perfil.css.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const hubData=require("../../src/player-hub");
const identity=require("./identity");
const ph=require("./player-hub");
const {jogos,conquistas,selosCurtos}=require("./player-competitive");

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

/** Elo e nível do jogador (src/rank.js e src/missions.js). Falhou a leitura: o selo só não aparece. */
function eloDe(id){try{return require("../../src/rank").de(id);}catch{return null;}}
function nivelDe(id){try{const r=require("../../src/missions").resumo(id);return r&&r.nivel||0;}catch{return 0;}}

/** Topo: identidade à esquerda, botões e números à direita. O fundo animado de Aparência fica atrás. */
function profileCard({account,avatar,guild,hub,editable,ownPublic,donateBtn,career:cr}){
  const d=new Date(String(account.created_at||"").replace(" ","T")+"Z");
  const since=Number.isNaN(d.getTime())?"":`${d.toLocaleDateString("pt-BR",{month:"short",timeZone:"UTC"}).replace(".","")} ${d.getUTCFullYear()}`; // "out 2026": cabe em uma linha no celular
  const roles=Array.isArray(account.profile&&account.profile.roles)?account.profile.roles:[];
  const guildRow=guild
    ?`<a class="bh-pf-tag is-guilda" href="/guilda/${Number(guild.id)}" title="Guilda ${h(guild.name)}">${h(guild.name)}</a>`
    :`<p class="bh-id-guild bh-id-guild--empty bh-pf-semguilda" data-id-noguild data-lfg="${roles.includes("lfg")?"1":"0"}"><span class="bh-id-lfg">Busco guilda</span><span class="bh-id-noguild">Sem guilda</span></p>`;
  const elo=eloDe(account.discord_id),nivel=nivelDe(account.discord_id);
  const side=editable
    ?`<a class="bh-hx-setbtn" href="/minha-conta/configuracoes">${SVG(I.gear,18)}<span>Configurações</span></a><a class="bh-hx-setbtn bh-hx-setbtn--look" href="/minha-conta/aparencia">${SVG(I.brush,18)}<span>Aparência</span></a>`
    :ownPublic?`<a class="bh-hx-setbtn" href="/minha-conta" title="Editar perfil">${SVG(I.edit,18)}<span>Editar perfil</span></a>`:"";
  const olho=editable?`<a class="bh-hx-setbtn bh-hx-setbtn--look is-olho" href="/perfil/${h(account.discord_id)}" title="Ver como público">${SVG(I.eye,18)}<span class="bh-visually-hidden">Ver como público</span></a>`:"";
  // Aparência (Meu perfil › Aparência): fundo do topo, moldura da foto e efeito do nome.
  const look=hub.look||{fundo:"padrao",moldura:"nenhuma",efeito:"padrao"};
  const n=Array.from(String(account.display_name||"")).length,tam=n>18?"p":n>13?"m":n>9?"g":"gg";
  const num=(v,um,varios,cls="")=>`<div${cls}><b>${Number(v||0).toLocaleString("pt-BR")}</b><span>${Number(v)===1?um:varios}</span></div>`;
  return `<section class="bh-hx-card bh-pf-topo" data-tem-fundo="${look.fundo==="padrao"?0:1}">
    <div class="bh-look-fundo" data-bh-vista data-fundo="${h(look.fundo)}" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="bh-hx-ava bh-look-ava" data-moldura="${h(look.moldura)}">${identity.singularityEmblem(account.discord_id)}<img src="${h(avatar)}" alt="Foto de ${h(account.display_name)}" width="128" height="128" referrerpolicy="no-referrer"></div>
    <div class="bh-hx-who">
      <h1 class="bh-hx-name" data-tam="${tam}"><span class="bh-look-nome" data-efeito="${h(look.efeito)}">${h(account.display_name)}</span>${identity.verifiedBadge(account)}</h1>
      ${look.titulo&&look.titulo!=="nenhum"?`<p class="bh-hx-titulo"><span class="bh-look-titulo" data-titulo="${h(look.titulo)}">${h((require("../../src/player-hub").LOOK.titulo.find(([k])=>k===look.titulo)||[])[1]||"")}</span></p>`:""}
      <p class="bh-hx-meta">${hub.handle?`<a href="/@${h(hub.handle)}">@${h(hub.handle)}</a>`:""}${hub.handle&&since?" · ":""}${since?`desde ${h(since)}`:""}</p>
      <div class="bh-hx-tags">${guildRow}${elo?`<span class="bh-pf-tag"><img src="${assetUrl(elo.icone)}" alt="" width="28" height="28">${h(elo.name)}</span>`:""}${nivel?`<span class="bh-pf-tag">Nível ${Number(nivel)}</span>`:""}<span class="bh-hx-roles bh-fp-roles" data-fp-roles>${roleBadges(account)}</span></div>
    </div>
    <div class="bh-pf-lado">
      <div class="bh-hx-cta">${side}${donateBtn||""}<button class="bh-hx-cardbtn" type="button" data-bh-open="cartao-jogador" data-ph-card-open title="Compartilhar cartão">${SVG(I.card,18)}<span>Cartão</span></button>${olho}</div>
      <div class="bh-pf-nums">${num(cr.played,"campeonato","campeonatos")}${num(cr.titles,"título","títulos",cr.titles?' class="is-ouro"':"")}${num(cr.podiums,"pódio","pódios")}${num(cr.kills,"abate","abates")}</div>
    </div>
  </section>`;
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

const caixa=(titulo,corpo,{id="",nota="",cls="",tag="h2",idt=""}={})=>`<section class="bh-pf-cx${cls?" "+cls:""}"${id?` id="${id}"`:""}><header class="bh-pf-h"><${tag}${idt?` id="${idt}"`:""}>${titulo}</${tag}>${nota}</header>${corpo}</section>`;
const ir=(aba,texto)=>`<a class="bh-pf-mais" href="#${aba}" data-ph-go="${aba}">${texto}</a>`;

/** Ficha: bio, dados, funções e horários. Dono com algo faltando vê o atalho para completar. */
function ficha({account,extras,hub,editable}){
  const p=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  const falta=extras.age===null||![p.device,p.country,p.state].every(v=>typeof v==="string"&&v.trim());
  const bio=editable
    ?`<p class="bh-hx-bio${account.bio?"":" bh-muted"}" data-fp-bio data-bio-prompt="Conte quem você é.">${account.bio?h(account.bio):"Conte quem você é."}</p>`
    :account.bio?`<p class="bh-hx-bio">${h(account.bio)}</p>`:"";
  const ids=[...hub.funcoes.map(x=>label(hubData.FUNCOES,x)),...hub.horarios.map(x=>label(hubData.HORARIOS,x))];
  return `<div class="bh-pf-ficha" id="hole-list">${caixa("Ficha",`${bio}${fichaGrid(account,extras)}
      ${ids.length?`<ul class="bh-pf-chips" aria-label="Funções e horários">${ids.map(x=>`<li>${h(x)}</li>`).join("")}</ul>`:""}`,
    {id:"ficha",nota:editable&&(falta||!account.bio||!ids.length)?'<a class="bh-pf-mais" href="/minha-conta/configuracoes">Completar</a>':'<small>HOLE LIST</small>'})}</div>`;
}

/* Redes: cada rede com a cor dela. Com @, o clique passa pelo contador da página de links. */
function redesDe({account,hub}){
  return hubData.linksOf(account,hub).map(l=>({...l,href:hub.handle?`/@${h(hub.handle)}/ir/${h(l.key)}`:h(l.url)}));
}
const redeHtml=(l,grande)=>`<li><a class="bh-hx-net${l.featured?" is-featured":""}" data-net="${h(l.net)}" href="${l.href}" target="_blank" rel="noopener noreferrer">
    <span class="bh-hx-net-ico"><img src="${h(assetUrl("vendor/phosphor/"+(ICON[l.net]||ICON.link)))}" width="24" height="24" alt="" aria-hidden="true"></span>
    <span class="bh-hx-net-t"><b>${h(grande||l.net!=="livepix"?l.label:"LivePix")}</b>${grande?`<small>${h(hostOf(l.url))}</small>`:""}</span><span class="bh-visually-hidden">(abre em nova aba)</span></a></li>`;
function paginaLinks({hub,editable}){
  return hub.handle
    ?`<a class="bh-hx-page" href="/@${h(hub.handle)}"><b>Página de links</b><small>/@${h(hub.handle)}</small></a>`
    :editable?'<a class="bh-hx-page is-new" href="/minha-conta/configuracoes#links"><b>Criar página de links</b><small>um endereço só</small></a>':"";
}
const CASAS=6,PRINCIPAIS=[["twitch","Twitch"],["youtube","YouTube"],["instagram","Instagram"],["tiktok","TikTok"],["discord","Discord"]];
const faltam=(l,n)=>PRINCIPAIS.filter(([k])=>!l.some(x=>x.net===k)).slice(0,n).map(([k,t])=>`<li><a class="bh-hx-net is-falta" data-net="${k}" href="/minha-conta/configuracoes#redes" title="Adicionar ${t}"><span class="bh-hx-net-ico"><img src="${h(assetUrl("vendor/phosphor/"+ICON[k]))}" width="24" height="24" alt="" aria-hidden="true"></span><span class="bh-hx-net-t"><b>${t}</b></span><span class="bh-visually-hidden">(adicionar)</span></a></li>`);
/** Redes no Resumo (dono, 2 Jan 2027): 6 casas. As que o dono ainda não colocou aparecem apagadas, como atalho para colocar. */
function redesCurtas(o){
  const l=redesDe(o),cheias=l.slice(0,CASAS).map(x=>redeHtml(x));
  if(o.editable){
    cheias.push(...faltam(l,Math.max(0,CASAS-1-cheias.length)));
    if(cheias.length<CASAS)cheias.push(`<li><a class="bh-hx-net is-add" href="/minha-conta/configuracoes#links"><span class="bh-hx-net-ico">${SVG(I.plus,22)}</span><span class="bh-hx-net-t"><b>Outro link</b></span></a></li>`);
  }
  return caixa("Redes sociais",`${cheias.length?`<ul class="bh-hx-nets">${cheias.join("")}</ul>`:'<p class="bh-pf-vazio">Nenhuma rede informada ainda.</p>'}${paginaLinks(o)}`,
    {cls:"bh-pf-redes",nota:l.length>CASAS?ir("redes",`Ver as ${l.length}`):""});
}
/** Aba Redes: todas, com o endereço de cada uma. */
function socials(o){
  const l=redesDe(o);
  const add=`<li><a class="bh-hx-net is-add" href="/minha-conta/configuracoes#links"><span class="bh-hx-net-ico">${SVG(I.plus,22)}</span><span class="bh-hx-net-t"><b>Adicionar site ou link</b><small>Kick, loja ou grupo</small></span></a></li>`;
  return caixa("Redes sociais",`${l.length||o.editable?`<ul class="bh-hx-nets is-grande">${l.map(x=>redeHtml(x,true)).join("")}${o.editable?faltam(l,5).join("")+add:""}</ul>`:`<p class="bh-pf-vazio">${o.ownPublic?"Você ainda não informou redes.":"Nenhuma rede informada ainda."}</p>`}${paginaLinks(o)}`,{cls:"bh-pf-redes"});
}

/** Vídeos das melhores jogadas (até 4). */
function videos({highlights,editable}){
  return `<div data-hl-section>${caixa("Melhores jogadas",identity.highlightsGrid(highlights,editable?{emptyText:"Adicione os vídeos das suas melhores jogadas em Configurações."}:{}),
    {nota:editable?'<a class="bh-pf-mais" href="/minha-conta/configuracoes#highlights">Editar vídeos</a>':""})}</div>`;
}

/** As 3 medalhas BLACK HOLE escolhidas em Aparência. */
function medalhas(showcase,curta){
  return `<ul class="bh-hx-vitrine${curta?" is-curta":""}" aria-label="Medalhas BLACK HOLE">${showcase.map(a=>`<li class="${a.unlocked?"":"is-locked"}" title="${h(a.desc)}">${ph.medal(a,curta?40:56)}<span><b>${h(a.name)}</b>${curta?"":a.unlocked?`<small class="bh-ph-tier is-${h(a.tier)}">${h(a.tierName)}</small>`:`<small>${h(a.desc)}</small>`}</span></li>`).join("")}</ul>`;
}

/** Aba Carreira: elo, melhor colocação e aproveitamento ao lado do histórico inteiro. */
function career({account,career:cr,historyHtml,historyCount}){
  const elo=eloDe(account.discord_id);
  const card=elo?`<section class="bh-pf-cx bh-pf-elo"><img src="${assetUrl(elo.icone)}" alt="" width="120" height="120"><div><b>${h(elo.name)}</b><progress max="100" value="${elo.pct}" aria-label="Progresso do elo ${h(elo.name)}">${elo.pct}%</progress><span>${h(elo.texto)}${elo.next?` · próximo: ${h(elo.next)}`:""}</span></div></section>`:"";
  const dado=(v,t,cls="")=>`<div${cls}><b>${v}</b><span>${h(t)}</span></div>`;
  return `<div class="bh-pf-carreira"><div>${card}
      <div class="bh-pf-nums is-duas">${dado(cr.best?`${Number(cr.best)}º`:"—","melhor colocação",cr.best===1?' class="is-ouro"':"")}${dado(cr.finished?`${Number(cr.winRate)}%`:"—",cr.finished?`aproveitamento em ${cr.finished} ${cr.finished===1?"oficial":"oficiais"}`:"aproveitamento")}</div></div>
    <div class="bh-player-history" id="historico">${caixa("Histórico de campeonatos",historyHtml,{nota:historyCount?`<small>${Number(historyCount)} no total</small>`:""})}</div></div>`;
}

/** Janelas do dono: funções/horários e a página de links (com o @, QR, números e os links extras). */
function ownerDialogs(session,account,hub){
  const dlg=(id,title,inner)=>`<dialog class="bh-modal bh-hx-dlg" id="${id}" aria-labelledby="${id}-t">${c.glassCard(
    `<button type="button" class="bh-id-x" data-bh-close aria-label="Fechar">×</button><h3 id="${id}-t" class="bh-hx-dlg-t">${h(title)}</h3>${inner}`)}</dialog>`;
  return dlg("hl-funcoes","Funções e horários",ph.hubForm(session,hub))+dlg("hl-links","Página de links e sites",ph.linksPanel(session,account,hub));
}

/** Topo + abas. ultimosHtml: as linhas dos últimos campeonatos para o Resumo (quem chama monta). */
function layout(o){
  const temVideo=o.highlights.length>0,ABAS=[["resumo","Resumo"],["carreira","Carreira"],["conquistas","Conquistas"],...(o.editable||temVideo?[["highlights","Vídeos"]]:[]),["redes","Redes"]];
  const painel=(id,html)=>`<div class="bh-pf-painel" id="${id}" data-ph-panel${id==="resumo"?"":" hidden"}>${html}</div>`;
  const ganhas=o.showcase.filter(a=>a.unlocked).length;
  const resumo=`<div class="bh-pf-l1">${ficha(o)}${jogos(o)}${redesCurtas(o)}</div>
    ${identity.setupBlock(o.account,{keepEmpty:o.editable})}
    <div class="bh-pf-l2${temVideo?" tem-video":""}">${caixa("Últimos campeonatos",o.ultimosHtml,{nota:o.historyCount>4?ir("carreira","Ver todos"):""})}
      ${caixa("Conquistas",selosCurtos(o)+medalhas(o.showcase,true),{nota:ir("conquistas","Ver todas")})}
      ${temVideo?caixa("Vídeos",identity.highlightsGrid(o.highlights.slice(0,2)),{cls:"bh-pf-vid",nota:o.highlights.length>1?ir("highlights","Ver"):""}):""}</div>`;
  return `<div class="bh-pf-ceu" aria-hidden="true"></div>
  <div class="bh-pf">
    ${profileCard(o)}
    ${o.flash||""}
    <nav class="bh-pf-abas" data-ph-tabs aria-label="Partes do perfil">${ABAS.map(([id,t],i)=>`<a href="#${id}" data-ph-tab="${id}"${i===0?' aria-current="true"':""}>${t}</a>`).join("")}</nav>
    ${painel("resumo",resumo)}
    ${painel("conquistas",`${conquistas(o)}${caixa("Medalhas BLACK HOLE",medalhas(o.showcase),{nota:`<small>${ganhas} de ${o.showcase.length}</small>`})}`)}
    ${painel("carreira",career(o))}
    ${o.editable||temVideo?painel("highlights",videos(o)):""}
    ${painel("redes",socials(o))}
  </div>`;
}

/** Miniatura de um campeonato: o banner dele ou, sem banner, a arte do jogo. */
function fotoCamp(ch){
  if(ch.banner_url)return `<img class="bh-hist-photo" src="${h(ch.banner_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
  const a=c.GAME_ART[ch.game_id],t=a&&(a.thumb||a);
  return t?`<img class="bh-hist-photo" src="${h(assetUrl(t.src))}" alt="" width="${t.w}" height="${t.h}" loading="lazy" decoding="async">`:'<span class="bh-hist-photo bh-hist-photo--empty" aria-hidden="true"></span>';
}
module.exports={layout,fotoCamp,ownerDialogs,roleBadges,SVG,I};

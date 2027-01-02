"use strict";
/*
 * Página de um jogo (/jogo/:id) — recriada em 19/11/2026, tema preto puro e roxo.
 *
 * Ordem definida pelo dono:
 *   1. Abertura: personagem do jogo à esquerda, nome e frase à direita. Sem contadores.
 *   2. Painel de vidro: anúncio do campeonato daquele jogo (dados reais). No GTA 6
 *      o painel é outro: troca, leilão e mercado de itens (por enquanto só anúncio;
 *      não há sistema de troca nem de pagamento por trás).
 *   3. Guildas criadas para aquele jogo. A aba "Guildas" saiu do menu: é aqui que a
 *      pessoa encontra, cria ou entra em uma guilda.
 * Sem lista de jogadores: a página tem só campeonato (ou mercado) e guildas (decisão do
 * dono, 19/11/2026). Os perfis continuam em /perfil/:id e em Meu perfil.
 * Dados reais; rascunhos e cancelados nunca aparecem. Estilo em web/game.css.
 * As artes de personagem são material oficial das desenvolvedoras e entram só para
 * identificar o jogo.
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const store=require("../../src/store");
const community=require("../../src/community");
const requestContext=require("../../src/request-context");
const {guildDialogs}=require("./guilds");
const {html:h,fmtDay,fmtDayTime}=require("../../src/security");
const {typesFor,findType,typeOf,iconOf,familiasFor,vitrineOf}=require("../../src/tournament-types");
const {assetUrl}=require("../../src/static-assets");

// cut:true = imagem recortada, sem fundo (não recebe a máscara que funde no preto).
const HERO_ART={
  "fate-trigger":{src:"images/heroi-fate-trigger.webp",w:1234,h:2000,cut:true,m:{src:"images/heroi-fate-trigger-m.webp",w:740,h:1200,mq:"(max-width:899px)"}}, // Xiva, do kit de artes que o dono enviou (19/11/2026)
  valorant:{src:"images/heroi-valorant.webp",w:1472,h:2800,cut:true,m:{src:"images/heroi-valorant-m.webp",w:578,h:1100,mq:"(max-width:899px)"}}, // Hush, retrato oficial da Riot (pedido do dono, 19/11/2026)
  superhero:{src:"images/heroi-superhero.webp",w:1816,h:2000,cut:true,m:{src:"images/heroi-superhero-m.webp",w:999,h:1100,mq:"(max-width:899px)"}}, // dupla do dono, recriada em alta resolução a pedido dele (19/11/2026)
  "free-fire":{src:"images/heroi-free-fire.webp",w:1500,h:1020}, // arte oficial da Garena (página de personagens), com cenário
  fortnite:{src:"images/heroi-fortnite.webp",w:1200,h:1600}, // arte oficial vertical da temporada (Epic Games), com o logo inteiro
  "gta-vi":{src:"images/heroi-gta-vi.webp",w:1960,h:1440,m:{src:"images/heroi-gta-vi-m.webp",w:1497,h:1100,mq:"(max-width:599px)"}}, // arte oficial "Jason and Lucia Rooftop" (Rockstar), com o cenário à esquerda para cobrir o lado todo
  "el-rush":{src:"images/heroi-el-rush.webp",w:1195,h:1600}, // arte oficial do topo de elrush.com.br (paraquedas), 2026-12-19
  "capa-hero":{src:"images/heroi-capa-hero.webp",w:1200,h:1607} // herói techwear roxo (splash estilo select), gerado a pedido do dono (2026-11-23)
};
// Pano de fundo da abertura: arte oficial do jogo, bem escura e tingida pela cor do
// jogo, atrás do texto. Só entra onde há uma arte que funcione como cenário.
// (Fate Trigger já teve; saiu quando o dono pediu preto puro e branco.)
const HERO_BACKDROP={};
// Chamada de cada jogo no painel de campeonato.
const PITCH={
  "fate-trigger":"Squads, zona fechando e uma vaga na final. Reúna sua equipe para a próxima queda.",
  valorant:"Cinco por time, mapa por mapa. Treine a execução e garanta a sua vaga.",
  superhero:"Paraquedas, carros e a ilha inteira em disputa. Entre com a sua equipe.",
  "free-fire":"Squad fechado, queda rápida e zona apertando. Garanta a vaga da sua guilda.",
  fortnite:"Construção, rotação e mira no fim de jogo. Entre com a sua equipe.",
  "el-rush":"Terceira pessoa, queda rápida e a ilha inteira em disputa. Entre com a sua equipe.",
  "capa-hero":"Capas, poderes e a ilha inteira em disputa. Entre com a sua equipe de heróis."
};
// Jogos em que o painel é o mercado de itens, não o campeonato.
const MARKET=new Set(["gta-vi"]);
// Jogo cujo botão principal abre o site oficial do jogo em vez da seção de campeonato (dono, 2026-11-23).
const EXTERNAL_GAME={"capa-hero":{label:"Abrir jogo",href:"https://capaherooficial.com.br/loja#comunidade"},
  // El Rush (dono, 2026-12-19): o botão baixa o launcher oficial do jogo.
  "el-rush":{label:"Baixar o jogo",href:"https://cdn-elrush.ingame.com.br/launcher/EL-RUSH-Launcher.exe"}};
// Cada cartão tem uma mini cena animada só em CSS (formas abstratas, sem preços nem
// itens inventados: o mercado ainda é anúncio, não há sistema por trás).
const MARKET_TILES=[
  {kind:"troca",title:"Troca",text:"Ofereça um item e receba outro, direto com outro jogador.",art:"<i></i><b></b><i></i>"},
  {kind:"leilao",title:"Leilão",text:"Itens raros vão para quem der o maior lance até o fim do prazo.",art:"<i></i><i></i><i></i><i></i><b></b>"},
  {kind:"mercado",title:"Mercado",text:"Compre e venda com preço fixo, sem esperar.",art:"<i></i><i></i><i></i><i></i><i></i><i></i>"}
];

const SETA_VOLTA='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12H5M11 5.5 4.5 12l6.5 6.5"/></svg>';
const fmtDate=iso=>{
  const d=new Date(iso);
  return Number.isNaN(d.getTime())?"":d.toLocaleDateString("pt-BR",{day:"2-digit",month:"long",year:"numeric",timeZone:"America/Sao_Paulo"});
};
const money=cents=>(Number(cents)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
// "TACTICAL FPS" -> "Tactical FPS": frase normal, mantendo as siglas.
const sentence=text=>{const s=String(text||"").toLowerCase().replace(/fps/g,"FPS");return s.charAt(0).toUpperCase()+s.slice(1);};

function hero(game,{market,guildActions=""}){
  const art=HERO_ART[game.id];
  // Celular recebe uma versão menor da mesma arte (só redimensionada, sem recorte).
  const img=art?`<img src="${assetUrl(art.src)}" alt="" width="${art.w}" height="${art.h}" fetchpriority="high">`:"";
  const media=art&&art.m?`<picture><source media="${art.m.mq}" srcset="${assetUrl(art.m.src)}" width="${art.m.w}" height="${art.m.h}">${img}</picture>`:img;
  const figure=art
    ?`<div class="bh-ga-figure${art.cut?" is-cut":""}" aria-hidden="true">${media}</div>`
    :`<div class="bh-ga-figure is-empty" aria-hidden="true"><span>${h(game.tag)}</span></div>`;
  const backdrop=HERO_BACKDROP[game.id];
  const tabs=[[market?"Mercado":"Campeonato","#destaque"],["Guildas","/jogo/"+game.id+"/guildas"]];
  return `<section class="bh-ga-hero">
    ${backdrop?`<img class="bh-ga-backdrop" src="${assetUrl(backdrop)}" alt="" aria-hidden="true">`:""}
    <div class="bh-ga-fx" aria-hidden="true">${"<i></i>".repeat(12)}</div>
    <div class="bh-wrap bh-ga-hero-inner">
    ${figure}
    <div class="bh-ga-copy">
      <nav class="bh-ga-crumb" aria-label="Você está em"><a href="/">BLACK HOLE</a> <span aria-hidden="true">/</span> <a href="/campeonatos">Campeonatos</a> <span aria-hidden="true">/</span> ${h(game.name)}</nav>
      <p class="bh-ga-type">${h(sentence(game.type))}</p>
      <h1>${h(game.name)}</h1>
      <p class="bh-ga-lead">${h(game.intro)}</p>
      <div class="bh-row">${EXTERNAL_GAME[game.id]
        ?`<a class="bh-btn" data-size="lg" href="${EXTERNAL_GAME[game.id].href}" target="_blank" rel="noopener">${h(EXTERNAL_GAME[game.id].label)} <i aria-hidden="true">↗</i></a>`
        :c.button({label:market?"Ver o mercado":"Ver o campeonato",size:"lg",href:"#destaque"})}${guildActions||c.button({label:"Guildas do jogo",variant:"ghost",size:"lg",href:"/jogo/"+game.id+"/guildas"})}</div>
    </div>
  </div>
  <nav class="bh-ga-tabs" aria-label="Nesta página"><div class="bh-wrap">${tabs.map(([label,href])=>`<a href="${href}">${h(label)}</a>`).join("")}</div></nav>
  </section>`;
}

// Troféu oficial com as luzes (mesmo bloco do painel do campeonato).
const trophyArt=()=>`<div class="bh-ga-trophy" aria-hidden="true"><span class="bh-ga-trophy-rays"></span><span class="bh-ga-trophy-glow"></span><img class="bh-ga-trophy-img" src="${h(assetUrl("media/trofeu-blackhole.webp"))}" alt="" width="512" height="640"><span class="bh-ga-trophy-core"></span><svg class="bh-ga-sparks" viewBox="0 0 200 250" focusable="false"><path d="M22 28l2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2z"/><path d="M182 116l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6z"/><path d="M170 22l1.3 3.5 3.5 1.3-3.5 1.3-1.3 3.5-1.3-3.5-3.5-1.3 3.5-1.3z"/><path d="M26 150l1.3 3.5 3.5 1.3-3.5 1.3-1.3 3.5-1.3-3.5-3.5-1.3 3.5-1.3z"/></svg></div>`;
// Sala do time (2026-12-01): o botão leva para a sala da pessoa, ou para escolher como entrar.
function myRoom(t){
  const session=requestContext.current()?.session||null;
  if(!session)return null;
  try{return require("../../src/squads").activeRoomFor(session.userId,t.id);}catch{return null;}
}
const mineHref=t=>{const r=myRoom(t);return r?"/sala/"+Number(r.id):"/sala/nova/"+Number(t.id);};
const mineLabel=t=>myRoom(t)?"Abrir minha sala":"Inscrever minha equipe";
function tournamentPanel(game,tournaments){
  // Sem campeonato com inscrição aberta e com uma final homologada: mostra o fim do campeonato.
  const stillOpen=tournaments.some(t=>t.status==="open");
  const ended=stillOpen?null:tournaments.filter(t=>store.officialState(t.id).published).sort((a,b)=>String(b.starts_at).localeCompare(String(a.starts_at)))[0];
  if(ended){
    const archive=store.archiveFor(ended.id);
    const deadline=store.retentionDeadline(ended.id);
    const vice=archive&&archive.teams[1]?archive.teams[1].team_name:"";
    const facts=[["Campeão",archive?archive.champion_team:""],["Vice-campeão",vice],["MVP",archive?archive.mvp_name:""],["No ar até",deadline?fmtDay(deadline):""]].filter(([,v])=>v);
    return `<div class="bh-ga-glass bh-ga-glass--cup bh-ga-glass--ended">
    <div class="bh-ga-cup-row"><div class="bh-ga-cup-text">
    <div class="bh-ga-cup-top"><p class="bh-ga-kicker">Fim do campeonato</p><span class="bh-status" data-state="done">Encerrado</span></div>
    <h2>${h(ended.title)}</h2>
    <p class="bh-ga-text">${archive&&archive.champion_team?`${h(archive.champion_team)} levou o troféu. Veja o campeão, os jogadores e o histórico de cada queda.`:"Campeonato encerrado. Veja como terminou."}</p>
    <dl class="bh-ga-facts">${facts.map(([k,v])=>`<div><dt>${h(k)}</dt><dd>${h(v)}</dd></div>`).join("")}</dl>
    <div class="bh-row">${c.button({label:"Ver histórico",size:"lg",href:"/torneio/"+Number(ended.id)})}</div></div>${trophyArt()}</div>
  </div>`;
  }
  // Em destaque: o que está com inscrições abertas e começa antes; senão o próximo publicado.
  const byDate=(a,b)=>String(a.starts_at).localeCompare(String(b.starts_at));
  const featured=tournaments.filter(t=>t.status==="open").sort(byDate)[0]||[...tournaments].sort(byDate)[0];
  if(!featured){
    return `<div class="bh-ga-glass">
      <p class="bh-ga-kicker">Campeonato</p>
      <h2>Nenhum campeonato publicado</h2>
      <p class="bh-ga-text">${h(PITCH[game.id]||"O próximo campeonato será anunciado aqui.")} Assim que a organização publicar o próximo campeonato de ${h(game.name)}, ele aparece neste painel.</p>
      <div class="bh-row">${c.button({label:"Montar minha guilda",href:"/jogo/"+game.id+"/guildas"})}</div>
    </div>`;
  }
  // A inscrição vale enquanto a organização mantiver o campeonato aberto (não fecha sozinha pela data).
  const accepting=featured.status==="open";
  const counts=store.counts(featured.id);
  const taken=Number(counts.confirmed||0)+Number(counts.pending||0);
  const capacity=Math.max(1,Number(featured.capacity)||1);
  const fee=Number(featured.fee_cents)>0?money(featured.fee_cents):"Gratuita";
  const facts=[["Data",fmtDay(featured.starts_at)],["Formato",String(featured.mode||"").toUpperCase()+(featured.team_size?" · "+Number(featured.team_size)+" por time":"")],
    ["Vagas",taken+" de "+capacity],["Inscrição",fee]].filter(([,v])=>v);
  const others=tournaments.filter(t=>t.id!==featured.id);
  return `<div class="bh-ga-glass bh-ga-glass--cup">
    <div class="bh-ga-cup-row"><div class="bh-ga-cup-text">
    <div class="bh-ga-cup-top"><p class="bh-ga-kicker">Campeonato</p>${accepting||featured.status!=="open"?c.status(featured.status):`<span class="bh-status" data-state="live">Em andamento</span>`}</div>
    <h2>${h(featured.title)}</h2>
    <p class="bh-ga-text">${h(PITCH[game.id]||"")}</p>
    <dl class="bh-ga-facts">${facts.map(([k,v])=>`<div><dt>${h(k)}</dt><dd>${h(v)}</dd></div>`).join("")}</dl>
    <div class="bh-row">${accepting?c.button({label:mineLabel(featured),size:"lg",href:mineHref(featured)})+c.button({label:"Ver o campeonato",variant:"ghost",size:"lg",href:"/torneio/"+Number(featured.id)}):c.button({label:"Ver o campeonato",size:"lg",href:"/torneio/"+Number(featured.id)})}</div></div><div class="bh-ga-trophy" aria-hidden="true"><span class="bh-ga-trophy-rays"></span><span class="bh-ga-trophy-glow"></span><img class="bh-ga-trophy-img" src="${h(assetUrl("media/trofeu-blackhole.webp"))}" alt="" width="512" height="640"><span class="bh-ga-trophy-core"></span><svg class="bh-ga-sparks" viewBox="0 0 200 250" focusable="false"><path d="M22 28l2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2z"/><path d="M182 116l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6z"/><path d="M170 22l1.3 3.5 3.5 1.3-3.5 1.3-1.3 3.5-1.3-3.5-3.5-1.3 3.5-1.3z"/><path d="M26 150l1.3 3.5 3.5 1.3-3.5 1.3-1.3 3.5-1.3-3.5-3.5-1.3 3.5-1.3z"/></svg></div></div>
    ${others.length?`<ul class="bh-ga-more">${others.map(t=>`<li><a href="/torneio/${Number(t.id)}"><strong>${h(t.title)}</strong><span>${h(fmtDay(t.starts_at))}</span></a></li>`).join("")}</ul>`:""}
  </div>`;
}

function marketPanel(game){
  return `<div class="bh-ga-glass bh-ga-mk">
    <div class="bh-ga-glass-head"><p class="bh-ga-kicker">Mercado</p><span class="bh-ga-soon"><i aria-hidden="true"></i>Em breve</span></div>
    <h2>Troca, leilão e mercado de itens</h2>
    <p class="bh-ga-text">Um lugar para os jogadores de ${h(game.name)} negociarem entre si. Estamos montando; quando abrir, é aqui.</p>
    <ul class="bh-ga-mk-grid">${MARKET_TILES.map(t=>`<li class="bh-ga-mk-card" data-kind="${t.kind}">
      <div class="bh-ga-mk-art" aria-hidden="true">${t.art}</div>
      <strong>${h(t.title)}</strong><span>${h(t.text)}</span></li>`).join("")}</ul>
  </div>`;
}

// Cartão de vidro de uma guilda: logo, TAG, nome, descrição e líder. Sem contagem de
// membros. A TAG fica por baixo da logo: se a imagem não carregar, é a TAG que aparece.
function guildCard(g,rank=0){
  const logo=community.guildLogo(g);
  const tag=String(g.tag||"").slice(0,5);
  const wins=Number(g.wins||0);
  return `<li><a class="bh-ga-org${rank?" bh-ga-org--top":""}" href="/guilda/${Number(g.id)}"${rank?` data-rank="${rank}"`:""}>
    ${rank?`<span class="bh-ga-org-rank" aria-label="Top ${rank}">${rank}º</span>`:""}
    <span class="bh-ga-org-top">
      <span class="bh-ga-org-logo"><span aria-hidden="true">${h(tag.slice(0,3))}</span>${logo?`<img src="${h(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-bh-img-fallback>`:""}</span>
      <span class="bh-ga-org-id"><strong class="bh-ga-org-name">${h(g.name)}</strong>
        <span class="bh-ga-org-tag">${h(tag)}</span><span class="bh-ga-org-num" title="ID da guilda">#${Number(g.id)}</span></span>
    </span>
    ${g.description?`<span class="bh-ga-org-text">${h(g.description)}</span>`:""}
    <span class="bh-ga-org-wins"><b>${wins.toLocaleString("pt-BR")}</b> ${wins===1?"vitória":"vitórias"}</span>
    <span class="bh-ga-org-foot"><span class="bh-ga-org-lead"><span>Líder</span><b>${h(g.owner_name||"A definir")}</b></span>
      <span class="bh-ga-org-go">Conhecer <i aria-hidden="true">↗</i></span></span>
  </a></li>`;
}

// ---- Layout aprovado no quadro (dono, 2026-12-01): faixa do jogo + tipos de campeonato na
// lateral + cartões do tipo escolhido + caixa "Recebeu um convite?". Liga na sala do time.
/** Quanto falta para começar, em texto curto ("2d 04h 12m"); vazio se já começou. */
const CM=Object.fromEntries(Object.entries({volta:"M15 5l-7 7 7 7",chave:"M10.8 12.2l8.7-8.7M17 6l3 3M14.5 8.5l2 2M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",escudo:"M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3Z",baixar:"M12 4v11M7 11l5 5 5-5M5 20h14"})
  .map(([k,d])=>[k,`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`]));
const isLive=t=>t.status==="closed"&&!store.officialState(t.id).published;
/** Destaque do jogo: primeiro o campeonato em andamento; senão, a aberta que começa primeiro. */
/** "2d 05:41:12" até o início (a página atualiza a cada segundo). */
function clockLeft(iso){
  const ms=Math.max(0,Date.parse(iso)-Date.now());const s=Math.floor(ms/1000);
  const d=Math.floor(s/86400),hh=Math.floor(s%86400/3600),mm=Math.floor(s%3600/60),ss=s%60,p=n=>String(n).padStart(2,"0");
  return `${d?d+"d ":""}${p(hh)}:${p(mm)}:${p(ss)}`;
}
function cupSlots(t){
  const counts=store.counts(t.id);
  const taken=Number(counts.confirmed||0)+Number(counts.pending||0);
  const capacity=Math.max(1,Number(t.capacity)||1);
  return {taken,capacity,full:taken>=capacity,pct:Math.min(100,Math.round(taken*100/capacity))};
}
/** Para onde o nome do campeonato leva: ao vivo vai para a chave; o resto, para a página. */
function cupHref(t){return isLive(t)?`/torneio/${Number(t.id)}/chave`:`/torneio/${Number(t.id)}`;}
function cupFee(t){return Number(t.fee_cents)>0?money(t.fee_cents).replace(",00","")+" por time":"Grátis";}
// Ver chave ao lado do botão de se inscrever (dono, 17 Dez 2026): a chave é pública, qualquer um vê.
const withChave=(t,btn)=>`<span class="bh-gt-ctas">${btn}<a class="bh-btn bh-gt-cta" data-variant="ghost" href="/torneio/${Number(t.id)}/chave">Ver chave</a></span>`;
function cupAction(t,o){
  const t2=t,btn=cupActionBtn(t,o);
  return t2.status==="open"?withChave(t2,btn):btn;
}
function cupActionBtn(t,{session,loginHref,full}){
  const room=myRoom(t);
  // "closed" = iniciado pelo ADM (em andamento): quem tem sala vai para ela; os outros acompanham.
  if(t.status==="closed"&&room)return `<a class="bh-btn bh-gt-cta" href="/sala/${Number(room.id)}">Abrir minha sala</a>`;
  // Ao vivo abre a chave espelhada / pontos por queda (dono, 2026-12-02), não a página antiga.
  if(t.status!=="open")return `<a class="bh-btn bh-gt-cta" data-variant="ghost" href="${cupHref(t)}">${t.status==="finished"?"Ver resultado":"Acompanhar ao vivo"}</a>`;
  if(!session)return `<a class="bh-btn bh-gt-cta" href="${h(loginHref)}">Entrar para inscrever</a>`;
  if(room)return `<a class="bh-btn bh-gt-cta" href="/sala/${Number(room.id)}">Abrir minha sala</a>`;
  if(full)return `<a class="bh-btn bh-gt-cta" data-variant="ghost" href="/torneio/${Number(t.id)}">Vagas esgotadas</a>`;
  return `<a class="bh-btn bh-gt-cta" href="/sala/nova/${Number(t.id)}">Inscrever meu time</a>`;
}
/** Imagem do tipo de campeonato no jogo (dono, 2026-12-01: "todo Contra Squad tem a mesma imagem,
 *  toda Eliminatória outra", geradas no ChatGPT). Sem imagem própria, usa a arte do jogo. */
function typeArt(gameId,typeId,format){
  // Tipo sem arte própria (ex.: Convite) usa a arte do formato do campeonato, não o banner do jogo
  // com o logo cortado (dono, 2026-12-03: "imagem errada" no card de convite).
  const tries=[typeId,format==="mata-mata"?"eliminatoria":"quedas"];
  for(const id of tries){const own=`images/tipo-${gameId}-${id}.webp`;try{assetUrl(own);return own;}catch{}}
  return `images/jogo-${gameId}.webp`;
}
/** URL versionada de uma versão reduzida (mesma arte, só redimensionada); null se ela não estiver
 *  registrada em PUBLIC_FILES, para a página nunca quebrar e cair na imagem original. */
function tryAsset(file){try{return assetUrl(file);}catch{return null;}}
/** <img> da arte do cartão de campeonato. Arte tipo-* local ganha a versão de 800 px no srcset
 *  (a área com object-fit:cover pede ~515 px em tela 1x); tela 2x continua com a de 1200. */
function cupArtImg(src,banner){
  const lazy=`alt="" loading="lazy" referrerpolicy="no-referrer"`;
  const small=!banner&&/^images\/tipo-[a-z0-9-]+\.webp$/.test(src)?tryAsset(src.replace(/\.webp$/,"-800.webp")):null;
  // Sem arte do tipo, a arte do jogo: na linha do celular basta a miniatura de 400 px.
  const capa=!banner&&/^images\/jogo-[a-z0-9-]+\.webp$/.test(src)?tryAsset(src.replace(/\.webp$/,"-thumb.webp")):null;
  if(!small)return `<img src="${h(banner||assetUrl(src))}"${capa?` srcset="${h(capa)} 400w, ${h(assetUrl(src))} 900w" sizes="(max-width:899px) 110px, 520px"`:""} ${lazy}>`;
  const big=assetUrl(src),mini=tryAsset(src.replace(/\.webp$/,"-320.webp"));   // celular: miniatura da linha
  return `<img src="${h(small)}" srcset="${mini?`${h(mini)} 320w, `:""}${h(small)} 800w, ${h(big)} 1200w" sizes="(max-width:899px) 110px, 520px" ${lazy} decoding="async">`;
}
/** Arte da caixa "Próxima copa" (~240 px): a mesma versão de 800 px que o cartão usa em tela 1x,
 *  para a arte vir uma vez só do cache; sem ela registrada, a original. */
function nextArtSrc(src){return (/^images\/tipo-[a-z0-9-]+\.webp$/.test(src)&&tryAsset(src.replace(/\.webp$/,"-800.webp")))||assetUrl(src);}
// Celular (dono, 30 Dez 2026, layout 2 "Próximo em destaque"): textos curtos das linhas e do destaque.
const DIA=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bahia",year:"numeric",month:"2-digit",day:"2-digit"});
const SEMANA=["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
/** "Hoje, 21h", "Amanhã, 19h30", "Sáb, 20h" (até 6 dias) ou "12 Jan, 20h". */
function quandoCurto(iso){
  const d=new Date(iso),full=fmtDayTime(iso);if(!full)return "";
  const [dataLonga,hora]=full.split(" · "),dia=dataLonga.replace(/ \d{4}$/,""),[hh,mm]=hora.split(":"),as=Number(hh)+"h"+(mm==="00"?"":mm);
  const alvo=Date.parse(DIA.format(d)),faltam=Math.round((alvo-Date.parse(DIA.format(new Date())))/86400000);
  return (faltam===0?"Hoje":faltam===1?"Amanhã":faltam>1&&faltam<7?SEMANA[new Date(alvo).getUTCDay()]:dia)+", "+as;
}
const timeCurto=t=>{const n=Math.max(1,Number(t.players_per_team)||1);return n===1?"Solo":n===2?"Dupla":n===3?"Trio":"Time de "+n;};
const taxaCurta=t=>Number(t.fee_cents)>0?money(t.fee_cents).replace(",00",""):"Grátis";
const premioCurto=t=>t.prize_first&&t.prize_first!=="A definir"?String(t.prize_first).replace(/,00$/,""):"";
const situacao=t=>isLive(t)?"Ao vivo agora":t.status==="open"?quandoCurto(t.starts_at):t.status==="finished"||store.officialState(t.id).published?"Encerrado":quandoCurto(t.starts_at);
function vagasCurtas(t,{taken,capacity,full}){
  if(t.status!=="open")return Number(t.players_per_team)>1?`${taken} ${taken===1?"time":"times"}`:`${taken} ${taken===1?"jogador":"jogadores"}`;
  return full?"Lotado":`${taken}/${capacity} vagas`;
}
const minhaSala=t=>{const r=t.status==="open"||t.status==="closed"?myRoom(t):null;return r?"/sala/"+Number(r.id):"";};
/** Para onde o nome (e a linha inteira, no celular) leva: a sala de quem já entrou, a inscrição, ou a chave. */
const abreCopa=(t,sala,full)=>sala||(t.status!=="open"?cupHref(t):full?`/torneio/${Number(t.id)}/chave`:`/sala/nova/${Number(t.id)}`);
/** O destaque do celular: arte grande, contagem, prêmio e um botão só. */
function destaque(t){
  const s=cupSlots(t),sala=minhaSala(t),live=isLive(t),premio=premioCurto(t);
  const banner=typeof t.banner_url==="string"&&/^https:\/\//i.test(t.banner_url.trim())?t.banner_url.trim():null;
  const src=typeArt(t.game_id,typeOf(t).id,t.format),p=tryAsset(src.replace(/\.webp$/,src.includes("/jogo-")?"-destaque.webp":"-800.webp"));
  const [rotulo,url]=sala?["Minha sala",sala]:live?["Assistir",cupHref(t)]:t.status!=="open"?["Ver",cupHref(t)]:s.full?["Ver",`/torneio/${Number(t.id)}/chave`]:["Inscrever",`/sala/nova/${Number(t.id)}`];
  return `<article class="bh-cm-dest"><img src="${h(banner||p||assetUrl(src))}" alt="" loading="lazy" fetchpriority="high" decoding="async" referrerpolicy="no-referrer">
    ${live?'<span class="bh-cm-rel is-live">Ao vivo agora</span>':`<span class="bh-cm-rel"><small>Começa em</small><b data-gn-clock="${h(t.starts_at)}">${h(clockLeft(t.starts_at))}</b></span>`}
    <div class="bh-cm-tx"><h2><a href="${t.status==="open"?`/torneio/${Number(t.id)}/chave`:cupHref(t)}">${h(t.title)}</a></h2><p>${h([taxaCurta(t),timeCurto(t),vagasCurtas(t,s)].join(" · "))}</p></div>
    <div class="bh-cm-pe">${premio?`<p class="bh-cm-pr"><small>1º lugar</small><b>${h(premio)}</b></p>`:`<p class="bh-cm-pr"><small>Quando</small><b>${h(situacao(t))}</b></p>`}<a class="bh-cm-bt${sala?" is-sala":""}" href="${h(url)}">${rotulo}</a></div></article>`;
}
function cupCard(t,{session,hot,loginHref,dest}){
  const type=typeOf(t);
  // No cartão: o modo grande na etiqueta e o tipo embaixo (dono, 20 Dez 2026).
  const vt=vitrineOf(t);
  // A arte enviada para esta edição fica hospedada no próprio site: o link antigo do Discord expira.
  // Em webp (mesmo tamanho, 1194x670); sem ela registrada, continua o jpg.
  const banner=Number(t.id)===45&&t.game_id==="valorant"?(tryAsset("images/vct-champions-istanbul.webp")||assetUrl("images/vct-champions-istanbul.jpg")):
    typeof t.banner_url==="string"&&/^https:\/\//i.test(t.banner_url.trim())?t.banner_url.trim():null;
  const artImg=cupArtImg(typeArt(t.game_id,type.id,t.format),banner);
  const {taken,capacity,full,pct}=cupSlots(t);
  const n=Math.max(1,Number(t.players_per_team)||1);
  const fee=cupFee(t);
  const action=cupAction(t,{session,loginHref,full});
  const sala=minhaSala(t),premio=premioCurto(t);
  return `<li${dest?' class="is-dest"':""}><article class="bh-gt-card${hot?" is-hot":""}" data-type="${h(type.id)}">
    <div class="bh-gt-card-art">${artImg}<span class="bh-gt-tag"><i aria-hidden="true"></i>${h(vt.familia.name)}</span>${t.exclusive_tier?`<span class="bh-gt-excl" title="Só guildas com plano Pro">Pro</span>`:""}</div>
    <div class="bh-gt-card-body">
      <p class="bh-gt-card-kind">${h(vt.tipo.name)}</p>
      <h3><a href="${h(abreCopa(t,sala,full))}">${h(t.title)}</a></h3>
      <p class="bh-gt-when">${isLive(t)?`<b class="bh-gt-live">● Em andamento</b>`:h(fmtDayTime(t.starts_at))}</p>
      <p class="bh-gt-info">${n>1?`Time de ${n} + 1 reserva`:"Solo"} · ${h(fee)}${t.prize_first&&t.prize_first!=="A definir"?` · 1º ${h(t.prize_first)}`:""}</p>
      <p class="bh-gt-slots${full?" is-full":""}">${full?"Vagas esgotadas":`${taken} de ${capacity} vagas`}</p>
      <span class="bh-gt-bar"><i data-pct="${pct}"></i></span>
      ${action}
      <p class="bh-gt-curto"><b${isLive(t)?' class="is-live"':""}>${h(situacao(t))}</b>${h(taxaCurta(t)+" · "+timeCurto(t))}</p>
    </div><div class="bh-gt-lado">${premio?`<b><small>1º</small> ${h(premio)}</b>`:""}${sala?`<a href="${sala}">Minha sala</a>`:`<span>${h(vagasCurtas(t,{taken,capacity,full}))}</span>`}</div></article></li>`;
}
// Vitrine de jogo (dono, 19 Dez 2026, só El Rush): no lugar da caixa vazia, faixa de números, Top 4 guildas
// e a chamada "A glória não se ganha" com o botão Crie Seu Campeonato (a criação pelo site é só do El Rush).
const SHOWCASE=new Set(["el-rush"]); // só vale na gameShell, guardada sem uso desde 20 Dez 2026
// Botão "Crie seu campeonato": pelo site nos jogos com criarSite ligado; nos outros, o launcher (lá todos criam).
const crieHref=id=>require("../../src/jogo-recursos").tem(id,"criarSite")?"/crie-seu-campeonato?jogo="+encodeURIComponent(id):"/launcher";
function showcase(game,tournaments,cardsHtml){
  const open=tournaments.filter(t=>t.status==="open").length;
  let guildTotal=0;try{guildTotal=community.guildCountByGame(game.id);}catch{guildTotal=0;}
  let top=[];try{top=community.guildsByGame(game.id,{search:"",limit:4});}catch{top=[];}
  const two=n=>String(n).padStart(2,"0");
  const ico={
    trophy:'<path d="M7 3h10v6a5 5 0 0 1-10 0V3ZM7 5H4v2a4 4 0 0 0 3 4m10-6h3v2a4 4 0 0 1-3 4m-5 3v4m-4 2h8"/>',
    people:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m0-15a3 3 0 0 1 0 6m2 4a5 5 0 0 1 4 5"/>'};
  const svg=p=>`<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${p}</svg>`;
  // Só números de verdade (dono, 19 Dez 2026: zeros não dizem nada); sem nenhum, a faixa some.
  const cells=[tournaments.length?`<div class="bh-sc-stat">${svg(ico.trophy)}<b>${two(tournaments.length)}</b><span>Campeonatos<br>publicados</span></div>`:"",
    open?`<div class="bh-sc-stat"><i class="bh-sc-dot" aria-hidden="true"></i><b>${two(open)}</b><span>Com inscrições<br>abertas</span></div>`:"",
    guildTotal?`<div class="bh-sc-stat">${svg(ico.people)}<b>${two(guildTotal)}</b><span>Guildas no<br>${h(game.name)}</span></div>`:""].filter(Boolean);
  const stats=cells.length?`<div class="bh-sc-stats"><div class="bh-sc-in" data-n="${cells.length}">${cells.join("")}</div></div>`:"";
  const slots=top.map((g,i)=>{
    const logo=community.guildLogo(g),tag=String(g.tag||g.name||"").slice(0,4).toUpperCase(),wins=Number(g.wins||0);
    return `<li><a class="bh-sc-guild" href="/guilda/${Number(g.id)}"><small>${two(i+1)} / Top ${i+1}</small>
      ${logo?`<img class="bh-sc-logo" src="${h(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:`<strong class="bh-sc-mark">${h(tag)}</strong>`}
      <span class="bh-sc-sub">${wins.toLocaleString("pt-BR")} ${wins===1?"vitória":"vitórias"}</span><span class="bh-sc-name">${h(g.name)} <i aria-hidden="true">↗</i></span></a></li>`;
  }).join("");
  const guilds=`<section class="bh-sc-sec"><div class="bh-sc-in">
    <div class="bh-sc-head"><div><p class="bh-sc-k">Top 4 guildas</p><h2>As melhores de ${h(game.name)}</h2></div>
      ${top.length?`<a class="bh-sc-all" href="/jogo/${h(game.id)}/guildas">Ver todas <i aria-hidden="true">↗</i></a>`:""}</div>
    ${top.length?`<ol class="bh-sc-guilds">${slots}</ol>`
      :`<div class="bh-sc-none"><p>Nenhuma guilda de ${h(game.name)} ainda. Crie a primeira e apareça aqui.</p><a class="bh-sc-all" href="/jogo/${h(game.id)}/guildas">Criar guilda <i aria-hidden="true">↗</i></a></div>`}
  </div></section>`;
  const glory=`<section class="bh-sc-glory"><div class="bh-sc-in">
    <div class="bh-sc-copy"><p class="bh-sc-k">01 / Onde as lendas nascem</p>
      <h2>A glória não se ganha.<br><em>Se conquista.</em></h2>
      <p>Monte o seu campeonato de ${h(game.name)}, chame as guildas e entre na disputa. Cada queda é uma chance de escrever o seu nome na história.</p>
      <a class="bh-sc-btn" href="${h(crieHref(game.id))}">Crie seu campeonato <i aria-hidden="true">↗</i></a>
      <ul class="bh-sc-checks"><li>Regulamento claro</li><li>Resultados oficiais</li></ul></div>
  </div>
  <div class="bh-sc-art" aria-hidden="true"><img src="${h(assetUrl("images/gloria-trofeu-900.webp"))}" srcset="${h(assetUrl("images/gloria-trofeu-900.webp"))} 900w, ${h(assetUrl("images/gloria-trofeu.webp"))} 1600w" sizes="(max-width:999px) 100vw, 60vw" alt="" loading="lazy" decoding="async"><small>Forjado para os melhores.</small></div>
  </section>`;
  return `${stats}${guilds}${glory}${palco(game,tournaments)}`;
}
// "O palco é seu" (dono, 19 Dez 2026): embaixo da glória, os 3 campeonatos-modelo ficam como Em breve
// e os campeonatos criados de verdade entram numa fileira logo abaixo. Filtro só com CSS (rádio + :has).
const MODO_NOME={1:"Solo",2:"Duo",3:"Trio",4:"Squad",5:"Equipes de 5"};
function palco(game,tournaments){
  const gname=h(game.name);
  const breve=[
    {t:"Black Hole Championship",sub:"Battle Royale • Squad",art:`<img src="${h(assetUrl("images/gloria-trofeu-900.webp"))}" alt="" loading="lazy" decoding="async">`,cls:"is-trofeu"},
    {t:"Gold Battle Cup",sub:"Battle Royale • Squad",art:"",cls:"is-gold"},
    {t:"Hidra Championship",sub:"Battle Royale • Squad",art:`<img src="${h(assetUrl("images/crie-hero-1100.webp"))}" alt="" loading="lazy" decoding="async">`,cls:"is-hidra"}];
  const card=({t,sub,art,cls,href,status})=>`<li><article class="bh-pl-card ${cls||""}">
    <div class="bh-pl-art">${art}<span class="bh-pl-tag">${gname}</span>${status?`<span class="bh-pl-st">${h(status)}</span>`:""}<strong>${h(t)}</strong></div>
    <div class="bh-pl-body"><h3>${h(t)}</h3><p>${h(sub)}</p>
      ${href?`<a class="bh-pl-btn" href="${href}">Ver campeonato</a>`:`<span class="bh-pl-btn is-off" aria-disabled="true">Em breve</span>`}</div></article></li>`;
  const reais=tournaments.map(t=>{
    const n=Math.max(1,Number(t.players_per_team)||1);
    const banner=typeof t.banner_url==="string"&&/^https:\/\//i.test(t.banner_url.trim())?t.banner_url.trim():(tryAsset(`images/jogo-${game.id}-banner-800.webp`)||tryAsset(`images/jogo-${game.id}-cover.webp`)||assetUrl("images/jogo-el-rush-banner-800.webp"));
    return card({t:t.title,sub:`${typeOf(t).name} • ${MODO_NOME[n]||"Equipes de "+n}`,href:cupHref(t),cls:"is-real",
      status:isLive(t)?"Em andamento":t.status==="open"?"Inscrições abertas":"",
      art:`<img src="${h(banner)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`});
  }).join("");
  return `<section class="bh-pl" aria-labelledby="bh-pl-h"><div class="bh-sc-in">
    <input type="radio" name="bh-pl-f" id="bh-pl-todos" checked><input type="radio" name="bh-pl-f" id="bh-pl-breve"><input type="radio" name="bh-pl-f" id="bh-pl-criados">
    <div class="bh-pl-head"><div><p class="bh-pl-k">Campeonatos</p><h2 id="bh-pl-h">O palco é seu.</h2></div>
      <div class="bh-pl-chips"><label for="bh-pl-todos">Todos</label><label for="bh-pl-breve">Em breve</label><label for="bh-pl-criados">Criados</label></div></div>
    <div class="bh-pl-breve"><ul class="bh-pl-grid">${breve.map(card).join("")}</ul></div>
    <div class="bh-pl-criados"><p class="bh-pl-sub">Criados pela comunidade</p>
      ${reais?`<ul class="bh-pl-grid">${reais}</ul>`
        :`<div class="bh-sc-none"><p>Nenhum campeonato de ${gname} criado ainda. Crie o primeiro e ele aparece aqui.</p><a class="bh-sc-all" href="${h(crieHref(game.id))}">Crie seu campeonato <i aria-hidden="true">↗</i></a></div>`}</div>
  </div></section>`;
}

// Página antiga de campeonatos: continua em todos os jogos menos o El Rush (dono, 19 Dez 2026:
// "falei pra mudar aquela aba apenas no el rush").
function gameShellAntigo(game,tournaments,{session,requestedType,filtros={},loginHref,guildActions,market=false}){
  // Capa da lateral (a imagem principal): aparece com ~220 px no PC e 180 px no celular, então basta a
  // miniatura de 400 px (tela 1x) ou a versão de 600 px (tela 2x/3x); mesma arte, só redimensionada.
  const art=h(assetUrl(`images/jogo-${game.id}.webp`));
  const art600=tryAsset(`images/jogo-${game.id}-600.webp`),sideThumb=c.GAME_ART[game.id]&&c.GAME_ART[game.id].thumb;
  const sideImg=art600
    ?`<img src="${h(art600)}"${sideThumb?` srcset="${h(assetUrl(sideThumb.src))} 400w, ${h(art600)} 600w" sizes="(min-width:900px) 220px, 180px"`:""} alt="" fetchpriority="high">`
    :`<img src="${art}" alt="" fetchpriority="high">`;
  const ext=EXTERNAL_GAME[game.id];
  const extBtn=ext?`<a class="bh-btn" data-variant="ghost" href="${h(ext.href)}" target="_blank" rel="noopener">${h(ext.label)} <i aria-hidden="true">↗</i></a>`:"";
  // Filtros da página (dono, 20 Dez 2026, lateral do layout 3 + filtros do layout 6 do quadro):
  // modo grande na lateral (Contra Squad / Battle Royale), e "Modo ▾" abre os tipos daquele modo.
  const FAMS=market?[]:familiasFor(game.id);
  const pick=(v,ok)=>ok.includes(v)?v:"";
  let modo=String(filtros.modo||""),tipo=String(filtros.tipo||requestedType||""),quando=String(filtros.quando||""),preco=String(filtros.preco||"");
  // Links antigos (?tipo=ao-vivo, ?tipo=quedas...) continuam funcionando.
  if(!filtros.modo&&tipo){
    if(tipo==="ao-vivo"){quando="ao-vivo";tipo="";}
    else if(tipo==="todos"){tipo="";}
    else if(FAMS.some(f=>f.id===tipo)){modo=tipo;tipo="";}
    else{const v=vitrineOf({game_id:game.id,category:tipo,format:(findType(tipo,game.id)||{}).format||null});modo=v.familia.id;tipo=v.tipo.id;}
  }
  const fam=FAMS.find(f=>f.id===modo)||null;
  if(!fam){modo="";tipo="";}
  if(fam&&!fam.tipos.some(x=>x.id===tipo))tipo="";
  quando=pick(quando,["ao-vivo","hoje","semana"]);preco=pick(preco,["gratis","pago"]);
  const sub=fam&&tipo?fam.tipos.find(x=>x.id===tipo):null;
  const now=Date.now(),dayKey=ms=>new Date(ms-3*3600000).toISOString().slice(0,10);
  const okQuando=(t,q)=>!q||(q==="ao-vivo"?isLive(t):q==="hoje"?(isLive(t)||dayKey(Date.parse(t.starts_at))===dayKey(now)):
    (isLive(t)||(Date.parse(t.starts_at)>=now-3600000&&Date.parse(t.starts_at)<=now+7*86400000)));
  const okPreco=(t,p)=>!p||(p==="gratis"?!(Number(t.fee_cents)>0):Number(t.fee_cents)>0);
  const vit=new Map(tournaments.map(t=>[t,vitrineOf(t)]));
  const match=(t,o)=>(!o.modo||vit.get(t).familia.id===o.modo)&&(!o.tipo||vit.get(t).tipo.id===o.tipo)&&okQuando(t,o.quando)&&okPreco(t,o.preco);
  const cur={modo,tipo,quando,preco};
  const rank=t=>isLive(t)?0:t.status==="open"?1:t.status==="closed"?2:3;
  const byDate=(a,b)=>rank(a)-rank(b)||(rank(a)===3?String(b.starts_at).localeCompare(String(a.starts_at)):String(a.starts_at).localeCompare(String(b.starts_at)));
  const list=market?[]:tournaments.filter(t=>match(t,cur)).sort(byDate);
  const count=o=>tournaments.filter(t=>match(t,{modo:"",tipo:"",quando:"",preco:"",...o})).length;
  const base="/jogo/"+h(game.id)+"/campeonatos";
  const url=o=>{const q=new URLSearchParams();for(const k of ["modo","tipo","quando","preco"]){const v=o[k];if(v)q.set(k,v);}const x=q.toString();return base+(x?"?"+h(x):"");};
  const with_=o=>url({...cur,...o});
  const ICON={todos:"M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    "ao-vivo":"M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 19.1a10 10 0 0 1 0-14.2M19.1 4.9a10 10 0 0 1 0 14.2",
    gratis:"M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"};
  const item=(href,on,icon,name,n,live,id)=>`<li><a class="bh-gt-type${live?" is-live":""}${on?" is-on":""}${n?"":" is-empty"}" data-type="${h(id)}" href="${href}"${on?' aria-current="true"':""}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${icon}"/></svg><b>${h(name)}</b><em${n?"":' class="is-zero"'}>${n}</em></a></li>`;
  const nada=!modo&&!quando&&!preco;
  // Lateral (dono, 20 Dez 2026): cada item é uma aba só; apertar um mostra aquilo e desmarca os outros.
  const groups=market?"":`<p class="bh-gx-label">Quando</p><ul class="bh-gt-types">${
      item(base,nada,ICON.todos,"Todos",tournaments.length,false,"todos")+item(url({quando:"ao-vivo"}),quando==="ao-vivo"&&!modo&&!preco,ICON["ao-vivo"],"Ao vivo agora",count({quando:"ao-vivo"}),true,"ao-vivo")}</ul>
    <p class="bh-gx-label">Modo</p><ul class="bh-gt-types">${FAMS.map(f=>item(url({modo:f.id}),modo===f.id&&!quando&&!preco,iconOf(f.icon),f.name,count({modo:f.id}),false,f.id)).join("")}</ul>
    <p class="bh-gx-label">Preço</p><ul class="bh-gt-types">${item(url({preco:"gratis"}),preco==="gratis"&&!modo&&!quando,ICON.gratis,"Grátis",count({preco:"gratis"}),false,"gratis")}</ul>`;
  // Banner do próximo campeonato logo abaixo da lateral (dono, 20 Dez 2026), com a arte da copa e a contagem.
  const upcoming=market?null:tournaments.filter(t=>t.status==="open"&&Date.parse(t.starts_at)>Date.now()).sort((a,b)=>String(a.starts_at).localeCompare(String(b.starts_at)))[0]||null;
  // Próximo campeonato no modelo 3 do quadro (dono, 20 Dez 2026): miniatura pequena da arte à esquerda,
  // nome e o tempo; sem foto de fundo.
  const nextBox=upcoming?`<a class="bh-gx-nx" href="${cupHref(upcoming)}" title="${h(upcoming.title)}"><img src="${h(nextArtSrc(typeArt(upcoming.game_id,typeOf(upcoming).id,upcoming.format)))}" alt="" loading="lazy" decoding="async"><span class="bh-gx-nx-tx"><span class="bh-gx-nx-k"><i aria-hidden="true"></i>Próximo</span><b>${h(upcoming.title)}</b><span class="bh-gx-nx-c">em <span data-gn-clock="${h(upcoming.starts_at)}">${h(clockLeft(upcoming.starts_at))}</span></span></span><svg class="bh-gx-nx-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg></a>`:"";

  // Nome comprido não quebra no meio da palavra ("SUPERH/ERO"): a letra diminui pela maior palavra.
  // No celular a lateral some: a fonte de lá é um borrão de 1 KB, para a capa grande não ser baixada à toa.
  const nadaCel=tryAsset(`images/inicio-f-${game.id}.webp`);
  const lateralTop=`<div class="bh-lv" data-lv><div class="bh-lv-unit" role="button" tabindex="0" aria-pressed="false" aria-label="Deixar a capa em pé ou inclinada">${nadaCel?`<picture><source media="(max-width:899px)" srcset="${h(nadaCel)}">${sideImg}</picture>`:sideImg}<div class="bh-lv-tag"><h1>${h(game.name)}</h1><span>${h(String(game.type).split(" ")[0])}</span></div><i class="bh-lv-shine" aria-hidden="true"></i></div></div>`;
  const side=`<aside class="bh-gx-side">
<a class="bh-gx-back" href="/jogo/${h(game.id)}">${SETA_VOLTA}<span>Voltar para ${h(game.name)}</span></a>
${lateralTop}
    ${market?`<p class="bh-gx-note">${h(game.name)} ainda não tem campeonatos. Aqui vai ficar o mercado de itens entre jogadores.</p>`:groups}
    ${nextBox}
    ${guildActions||extBtn?`<div class="bh-gx-actions">${extBtn}${guildActions}</div>`:""}
  </aside>`;
  let main,dest=null;
  if(market){
    main=`<div class="bh-gx-head"><p class="bh-gt-kicker">Mercado · Em breve</p><h2>Troca, leilão e mercado de itens</h2></div>${marketPanel(game)}`;
  }else{
    const hot=list.find(t=>t.status==="open");
    dest=list.find(t=>t.status==="open"&&Date.parse(t.starts_at)>now)||list.find(isLive)||null;
    // Menus "Modo ▾", "Quando ▾" e "Preço ▾" (layout 6): abrem com <details>, sem JS; ui/jogo-tipos.js fecha ao clicar fora.
    const opt=(href,on,name,n)=>`<a class="bh-gf-opt${on?" is-on":""}" href="${href}"${on?' aria-current="true"':""}><span>${h(name)}</span>${n==null?"":`<em>${n}</em>`}</a>`;
    const dd=(id,label,value,opts)=>`<details class="bh-gf-dd" data-gf-dd><summary><span>${h(label)}:</span> <b>${h(value)}</b><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg></summary><div class="bh-gf-menu" role="list">${opts}</div></details>`;
    const modoOpts=fam
      ?opt(with_({tipo:""}),!tipo,"Todos de "+fam.name,count({modo:fam.id}))+fam.tipos.map(x=>opt(with_({tipo:x.id}),tipo===x.id,x.name,count({modo:fam.id,tipo:x.id}))).join("")
      :opt(with_({modo:"",tipo:""}),!modo,"Todos os modos",tournaments.length)+FAMS.map(f=>opt(with_({modo:f.id,tipo:""}),false,f.name,count({modo:f.id}))).join("");
    // Código da sala na primeira tela, ao lado dos filtros (dono, 20 Dez 2026).
    const CODEBOX=`<form class="bh-gt-code is-bar" data-gt-code>
      <span class="bh-gt-code-text"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M17 6l3 3M14.5 8.5l2 2"/></svg><strong>Código da sala</strong></span>
      <div><label class="bh-visually-hidden" for="gt-code">Código da sala do seu time (o seu capitão manda)</label><input id="gt-code" name="codigo" maxlength="11" placeholder="BH-7K2Q9XMA" autocomplete="off" spellcheck="false"${session?"":" disabled"}>
      ${session?'<button class="bh-btn" type="submit">Entrar</button>':`<a class="bh-btn" href="${h(loginHref)}">Entrar</a>`}</div>
      <p class="bh-gt-code-error" role="alert" hidden></p></form>`;
    const QD=[["","Qualquer dia"],["ao-vivo","Ao vivo agora"],["hoje","Hoje"],["semana","Próximos 7 dias"]];
    const PR=[["","Todos"],["gratis","Grátis"],["pago","Pagos"]];
    const bar=`<div class="bh-gf-bar">${dd("modo","Modo",sub?sub.name:"Todos",modoOpts)}${
      dd("quando","Quando",QD.find(x=>x[0]===quando)[1],QD.map(([v,n])=>opt(with_({quando:v}),quando===v,n,null)).join(""))}${
      dd("preco","Preço",PR.find(x=>x[0]===preco)[1],PR.map(([v,n])=>opt(with_({preco:v}),preco===v,n,null)).join(""))}
      <span class="bh-gf-total">${list.length} ${list.length===1?"campeonato":"campeonatos"}${nada?"":` · <a href="${base}">Limpar filtros</a>`}</span>${CODEBOX}</div>`;
    // Mensagem curta (dono, 30 Dez 2026: "muito longa e feia no celular").
    const vazio=tryAsset(`images/jogo-${game.id}-destaque.webp`);
    const empty=!tournaments.length
      ?`<div class="bh-gt-empty is-nada">${vazio?`<img src="${h(vazio)}" alt="" loading="lazy" decoding="async">`:""}<strong>Nenhum campeonato agora</strong><p>O próximo aparece aqui.</p><a class="bh-cm-bt" href="/campeonatos">Ver outros jogos</a></div>`
      :`<div class="bh-gt-empty is-filtro"><strong>Nada com esse filtro</strong><p><a href="${base}">Ver todos os campeonatos</a></p></div>`;
    const kick=quando==="ao-vivo"?"Ao vivo":fam?fam.name+(sub?" · "+sub.name:""):preco==="gratis"?"Grátis":"Todos";
    const title=fam?`${fam.name} · ${game.name}`:preco==="gratis"?`Campeonatos grátis de ${game.name}`:`Campeonatos de ${game.name}`;
    const lead=fam?fam.lead:preco==="gratis"?"Sem custo de inscrição: é só montar o time e entrar":"Ao vivo, inscrições abertas e os próximos, tudo num lugar só";
    main=`<div class="bh-gx-head"><p class="bh-gt-kicker${quando==="ao-vivo"?" is-live":""}">${h(kick)}</p><h2>${h(title)}</h2><p class="bh-gt-lead">${h(lead)}</p></div>
      ${bar}
      ${list.length?`<ul class="bh-gt-cards" data-gx-cards>${list.map(t=>cupCard(t,{session,hot:t===hot,loginHref,dest:t===dest})).join("")}</ul>
      <button class="bh-gx-more" type="button" data-gx-more hidden aria-label="Ver mais campeonatos"><span>Ver mais campeonatos</span><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg></button>`:empty}
      <div class="bh-cm-mais">${ext?`<a href="${h(ext.href)}" target="_blank" rel="noopener">${CM.baixar}${h(ext.label)}</a>`:""}<button type="button" data-cm-codigo aria-expanded="false" aria-controls="gt-code">${CM.chave}Código da sala</button>${
        community.GUILDS_SOON.has(game.id)?"":session?`<button type="button" data-bh-open="guild-join">${CM.escudo}Convite de guilda</button>`:`<a href="${h(loginHref)}">${CM.escudo}Convite de guilda</a>`}</div>
`;
  }
  // Celular: título numa linha, o próximo campeonato em destaque e os filtros numa fila só; a lateral some (só CSS).
  const placa=(href,on,name,n,cls="")=>`<a${on||cls?` class="${[on?"is-on":"",cls].filter(Boolean).join(" ")}"`:""} href="${href}"${on?' aria-current="true"':""}>${h(name)} <em>${n}</em></a>`;
  const nHoje=market?0:count({quando:"hoje"}),nVivo=market?0:count({quando:"ao-vivo"}),nGratis=market?0:count({preco:"gratis"});
  const fila=market||!tournaments.length?"":`<nav class="bh-cm-fila" aria-label="Filtrar campeonatos" data-cm-fila>${placa(base,nada,"Todos",tournaments.length)}${
    nVivo||quando==="ao-vivo"?placa(url({quando:"ao-vivo"}),quando==="ao-vivo","Ao vivo",nVivo,"is-live"):""}${
    nHoje||quando==="hoje"?placa(url({quando:"hoje"}),quando==="hoje","Hoje",nHoje):""}${
    FAMS.map(f=>[f,count({modo:f.id})]).filter(([f,n])=>n||modo===f.id).map(([f,n])=>placa(url({modo:f.id}),modo===f.id,f.name,n)).join("")}${
    nGratis||preco==="gratis"?placa(url({preco:"gratis"}),preco==="gratis","Grátis",nGratis):""}</nav>${
    fam?`<nav class="bh-cm-fila is-tipos" aria-label="Tipo de ${h(fam.name)}" data-cm-fila>${[["","Todos",count({modo})],...fam.tipos.map(x=>[x.id,x.name,count({modo,tipo:x.id})])].filter(x=>x[2]||x[0]===tipo).map(([id,name,n])=>placa(url({modo,tipo:id}),tipo===id,name,n)).join("")}</nav>`:""}`;
  const celular=`<div class="bh-cm"><div class="bh-cm-top"><a href="/jogo/${h(game.id)}" aria-label="Voltar para ${h(game.name)}">${CM.volta}</a><p role="heading" aria-level="1"><span>${market?"Mercado":"Campeonatos"}</span> <b>${h(game.name)}</b></p></div>${dest?destaque(dest):""}${fila}</div>`;
  return `<section class="bh-gx" id="campeonatos">${celular}${side}
    <div class="bh-gx-main"${fam?` data-type="${h(fam.id)}"`:""}><div class="bh-gx-fx" aria-hidden="true"><span></span><span></span><span></span></div><div class="bh-gx-in">${main}</div></div></section>`;
}


/** Página de campeonatos do jogo, refeita do zero (dono, 19 Dez 2026: "refazendo do zero limpo").
 *  Faixa larga no topo com a arte do jogo e as ações principais (baixar o jogo, código da sala),
 *  filtros em fileira só com os tipos que têm campeonato, cartões grandes e uma tela vazia útil.
 *  Sem lateral fixa, sem grade no chão: fundo preto e a cor do jogo só nos detalhes. */
function gameShell(game,tournaments,{session,requestedType,loginHref,market=false}){
  const banner=tryAsset(`images/jogo-${game.id}-banner.webp`),banner800=tryAsset(`images/jogo-${game.id}-banner-800.webp`);
  const heroArt=HERO_ART[game.id];
  const art=banner
    ?`<img class="bh-gn-bg" src="${h(banner800||banner)}"${banner800?` srcset="${h(banner800)} 800w, ${h(banner)} 1600w" sizes="100vw"`:""} alt="" fetchpriority="high" decoding="async">`
    :heroArt?`<img class="bh-gn-side${heroArt.cut?" is-cut":""}" src="${h(assetUrl(heroArt.src))}" alt="" fetchpriority="high" decoding="async">`
    :`<img class="bh-gn-bg" src="${h(assetUrl(`images/jogo-${game.id}.webp`))}" alt="" fetchpriority="high" decoding="async">`;
  const ext=EXTERNAL_GAME[game.id];
  const TYPES=market?[]:typesFor(game.id);
  const LIVE={id:"ao-vivo",name:"Ao vivo"};
  const ALL={id:"todos",name:"Todos"};
  const byType=new Map([[ALL.id,[]],[LIVE.id,[]],...TYPES.map(x=>[x.id,[]])]);
  if(!market)for(const t of tournaments){byType.get(isLive(t)?LIVE.id:typeOf(t).id).push(t);byType.get(ALL.id).push(t);}
  const rank=t=>isLive(t)?0:t.status==="open"?1:t.status==="closed"?2:3;
  const byDate=(a,b)=>rank(a)-rank(b)||(rank(a)===3?String(b.starts_at).localeCompare(String(a.starts_at)):String(a.starts_at).localeCompare(String(b.starts_at)));
  for(const list of byType.values())list.sort(byDate);
  const asked=requestedType===LIVE.id?LIVE:requestedType===ALL.id?ALL:findType(requestedType,game.id);
  const sel=market?null:(asked&&byType.get(asked.id).length?asked:ALL);
  const upcoming=market?null:tournaments.filter(t=>t.status==="open"&&Date.parse(t.starts_at)>Date.now()).sort((a,b)=>String(a.starts_at).localeCompare(String(b.starts_at)))[0]||null;
  const live=market?0:byType.get(LIVE.id).length,open=market?0:tournaments.filter(t=>t.status==="open").length;
  // Ações do topo: baixar o jogo (quando há link oficial) e o código da sala, que abre ali mesmo.
  const codeForm=`<details class="bh-gn-code"><summary class="bh-btn" data-variant="ghost">Tenho um código</summary>
    <form class="bh-gn-code-form" data-gt-code><label class="bh-visually-hidden" for="gt-code">Código da sala do seu time (o seu capitão manda)</label>
    <input id="gt-code" name="codigo" maxlength="11" placeholder="BH-7K2Q9XMA" autocomplete="off" spellcheck="false"${session?"":" disabled"}>
    ${session?'<button class="bh-btn" type="submit">Entrar</button>':`<a class="bh-btn" href="${h(loginHref)}">Entrar</a>`}
    <p class="bh-gt-code-error" role="alert" hidden></p></form></details>`;
  const actions=`${ext?`<a class="bh-btn bh-gn-main-btn" href="${h(ext.href)}" target="_blank" rel="noopener">${h(ext.label)}</a>`:""}${market?"":codeForm}`;
  const stats=market?"":[live?`<li class="is-live"><b>${live}</b> ao vivo</li>`:"",open?`<li><b>${open}</b> com inscrição aberta</li>`:""].join("");
  const next=upcoming?`<a class="bh-gn-next" href="${cupHref(upcoming)}"><span>Próxima copa</span><b>${h(upcoming.title)}</b><em data-gn-clock="${h(upcoming.starts_at)}">${h(clockLeft(upcoming.starts_at))}</em></a>`:"";
  const hero=`<header class="bh-gn-hero">${art}<span class="bh-gn-shade" aria-hidden="true"></span>
    <div class="bh-gn-hero-in">
      <a class="bh-gn-back" href="/jogo/${h(game.id)}">Voltar para ${h(game.name)}</a>
      <p class="bh-gn-kicker">${h(sentence(game.type))}</p>
      <h1>${market?h(game.name):`Campeonatos de ${h(game.name)}`}</h1>
      <p class="bh-gn-lead">${h(PITCH[game.id]||game.intro)}</p>
      ${stats?`<ul class="bh-gn-stats">${stats}</ul>`:""}
      <div class="bh-gn-actions">${actions}</div>
    </div>${next}</header>`;
  let main;
  if(market){
    main=`<div class="bh-gn-body"><h2 class="bh-gn-h2">Troca, leilão e mercado de itens</h2>${marketPanel(game)}</div>`;
  }else if(SHOWCASE.has(game.id)){
    const chips=[ALL,LIVE,...TYPES].filter(x=>byType.get(x.id).length).map(x=>`<a class="bh-gn-chip${x===LIVE?" is-live":""}${x.id===sel.id?" is-on":""}" href="/jogo/${h(game.id)}/campeonatos?tipo=${h(x.id)}"${x.id===sel.id?' aria-current="true"':""}>${h(x.name)} <em>${byType.get(x.id).length}</em></a>`).join("");
    const list=byType.get(sel.id),hot=list.find(t=>t.status==="open");
    const cardsHtml=tournaments.length?`<nav class="bh-gn-chips" aria-label="Tipo de campeonato">${chips}</nav><ul class="bh-gt-cards bh-gn-cards">${list.map(t=>cupCard(t,{session,hot:t===hot,loginHref})).join("")}</ul>`:"";
    main=showcase(game,tournaments,cardsHtml);
  }else if(!tournaments.length){
    // Tela vazia útil: diz o que acontece e dá o próximo passo, sem contadores zerados.
    main=`<div class="bh-gn-body"><div class="bh-gn-empty">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 3h10v6a5 5 0 0 1-10 0V3ZM7 5H4v2a4 4 0 0 0 3 4m10-6h3v2a4 4 0 0 1-3 4m-5 3v4m-4 2h8"/></svg>
      <h2>Ainda não tem campeonato de ${h(game.name)}</h2>
      <p>Quando a organização publicar o primeiro, ele aparece aqui com data, vagas e prêmio. Enquanto isso, monte a sua equipe.</p>
      <div class="bh-gn-empty-actions"><a class="bh-btn" href="/jogo/${h(game.id)}/guildas">Ver guildas de ${h(game.name)}</a>${ext?`<a class="bh-btn" data-variant="ghost" href="${h(ext.href)}" target="_blank" rel="noopener">${h(ext.label)}</a>`:""}</div>
    </div></div>`;
  }else{
    // Filtros só com os tipos que têm campeonato; um tipo vazio não aparece.
    const chips=[ALL,LIVE,...TYPES].filter(x=>byType.get(x.id).length).map(x=>`<a class="bh-gn-chip${x===LIVE?" is-live":""}${x.id===sel.id?" is-on":""}" href="/jogo/${h(game.id)}/campeonatos?tipo=${h(x.id)}"${x.id===sel.id?' aria-current="true"':""}>${h(x.name)} <em>${byType.get(x.id).length}</em></a>`).join("");
    const list=byType.get(sel.id),hot=list.find(t=>t.status==="open");
    main=`<div class="bh-gn-body"><nav class="bh-gn-chips" aria-label="Tipo de campeonato">${chips}</nav>
      <ul class="bh-gt-cards bh-gn-cards">${list.map(t=>cupCard(t,{session,hot:t===hot,loginHref})).join("")}</ul></div>`;
  }
  return `<section class="bh-gn" id="campeonatos">${hero}${main}</section>`;
}

function gameChooser(game){
  const base="/jogo/"+h(game.id);
  // Layout 9 "Placas cortadas" (dono, 27 Dez 2026): arte própria de cada módulo, igual em todos os jogos
  // (geradas no ElevenLabs, personagens originais). São a imagem principal da página: prioridade alta.
  const seta='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const item=(label,description,go,href,img)=>`<${href?"a":"span"} class="bh-game-module${href?"":" is-breve"}"${href?` href="${href}"`:` aria-disabled="true"`}>
    <span class="bh-game-module-face"><img class="bh-game-module-art" src="${h(assetUrl(img+".webp"))}" srcset="${h(assetUrl(img+"-p.webp"))} 480w, ${h(assetUrl(img+".webp"))} 1024w" sizes="(max-width:719px) 68vw, 470px" alt="" width="1024" height="1536" loading="eager" fetchpriority="high" decoding="async"><span class="bh-game-module-shade" aria-hidden="true"></span></span><i class="bh-game-module-luz" aria-hidden="true"></i>
    <span class="bh-game-module-copy"><strong>${label}</strong><small>${description}</small><span class="bh-game-module-go">${go}${href?" "+seta:""}</span></span></${href?"a":"span"}>`;
  // Partida Valendo (dono, 20 Dez 2026): terceira placa. Padrão do projeto (2 Jan 2027): aparece em todos os jogos;
  // onde ainda não foi ligada no /admin/jogos ela fica "Em breve", no mesmo lugar.
  const valendo=require("../../src/jogo-recursos").tem(game.id,"valendo");
  const body=`<div class="bh-game-choose"><div class="bh-wrap"><a class="bh-game-choose-back" href="/campeonatos">${SETA_VOLTA}<span>Todos os jogos</span></a>
    <h1 class="bh-visually-hidden">${h(game.name)}: escolha um módulo</h1>
    <nav class="bh-game-modules is-3" data-som-lobby aria-label="Módulos de ${h(game.name)}">
    ${item("CAMPEONATOS","Inscreva o seu time, veja a chave e os resultados.","Ver campeonatos",base+"/campeonatos","images/modulo-campeonatos")}
    ${item("GUILDAS","Encontre a sua equipe ou monte a sua.","Ver guildas",base+"/guildas","images/modulo-guildas")}
    ${valendo?item("PARTIDA VALENDO","Crie a sua sala ou procure uma partida.","Jogar valendo",base+"/valendo",game.id!=="el-rush"&&tryAsset(`images/pv-${game.id}-modulo.webp`)?`images/pv-${game.id}-modulo`:"images/modulo-valendo"):item("PARTIDA VALENDO",`Partidas valendo em ${h(game.name)} chegam em breve.`,"Em breve","",tryAsset(`images/pv-${game.id}-modulo.webp`)?`images/pv-${game.id}-modulo`:"images/modulo-valendo")}
    </nav></div></div>`;
  return c.page({title:game.name+" · módulos",description:`Escolha campeonatos ou guildas de ${game.name}.`,body,styles:["game-choose.css"]});
}

function gameArea(gameId,{preview=false,guildSearch="",type="",view="",filtros={}}={}){
  const game=findGame(gameId);
  if(!game)return c.page({title:"Jogo",body:`<section class="bh-section"><div class="bh-wrap">${
    c.emptyState({title:"Jogo não encontrado",text:"Escolha um dos jogos da BLACK HOLE.",action:c.button({label:"Ver jogos",variant:"gold",href:"/campeonatos"})})}</div></section>`});
  if(view==="chooser")return gameChooser(game);

  const market=MARKET.has(game.id);
  const tournaments=store.tournamentsByGame(game.id).filter(t=>t.status!=="draft"&&t.status!=="cancelled");
  // Criar/entrar abrem as janelas aqui mesmo (sem passar pela tela antiga /guildas).
  const session=preview?null:(requestContext.current()?.session||null);
  const soon=community.GUILDS_SOON.has(game.id);
  const guildsPage=view==="guildas";
  const guildsUrl="/jogo/"+game.id+"/guildas";
  const loginHref="/entrar?next="+encodeURIComponent(guildsPage?guildsUrl:"/jogo/"+game.id+"/campeonatos");
  const dialogs=session&&!soon?guildDialogs(session,game.id):"";
  // Criar guilda / Entrar com convite ficam no topo da página, no lugar do antigo "Guildas do jogo" (dono, 2026-11-20).
  // "Ver guilda" no lugar de "Criar guilda" (dono, 2026-12-02): vai para a guilda do jogador neste
  // jogo; sem guilda (ou sem login), para a lista de guildas do jogo, onde dá para criar uma.
  const myGuild=session&&!soon?require("../../src/social").guildOf(session.userId,game.id):null;
  const inviteBtn=soon?"":session?c.button({label:"Entrar com convite",variant:"ghost",size:"lg",data:{"bh-open":"guild-join"}}):c.button({label:"Entrar com convite",variant:"ghost",size:"lg",href:loginHref});
  const guildActions=soon?"":c.button({label:"Ver guilda",variant:"ghost",size:"lg",href:myGuild?"/guilda/"+Number(myGuild.id):guildsUrl})+inviteBtn;
  // Jogos com campeonato usam o layout novo (tipos na lateral); mercado e jogo externo seguem como antes.
  // Todos os jogos no mesmo layout (dono, 2026-12-02): GTA 6 mostra o mercado embaixo; Capa Hero
  // ganha o botão "Abrir jogo" no topo e os campeonatos como os outros.
  const cups=!market;
  // Lateral dos campeonatos (dono, 2026-12-11): sem "Ver guilda"; só "Entrar com convite".
  // El Rush volta à página de campeonatos igual à dos outros jogos, só com Contra Squad e Battle Royale
  // (dono, 20 Dez 2026). A página nova (gameShell) fica guardada, sem uso por enquanto.
  const top=gameShellAntigo(game,tournaments,{session,requestedType:type,filtros,loginHref,guildActions:inviteBtn,market});
  // Guildas em página própria, selecionada como segundo módulo do jogo.
  if(guildsPage){
    // A lista de guildas só é montada aqui: a página de campeonatos não usa (auditoria, 14 Dez 2026).
    // Diretório do jogo: as guildas com mais vitórias vêm primeiro; a busca cobre o mesmo jogo.
    const query=String(guildSearch||"").replace(/\s+/g," ").trim().slice(0,40);
    const guilds=community.guildsByGame(game.id,{search:query,limit:48});
    // Só o cabeçalho fica no vidro; os cartões das guildas ficam fora, logo abaixo.
    const guildas=`<section class="bh-ga-section" id="guildas"><div class="bh-wrap">
    <div class="bh-ga-orgs-head"><h2>Guildas de ${h(game.name)}</h2>
      ${soon?'<span class="bh-ga-soon">Em breve</span>':`<form class="bh-ga-search" method="get" action="/jogo/${h(game.id)}/guildas" role="search">
        <label class="bh-visually-hidden" for="guild-search">Procurar guilda de ${h(game.name)}</label>
        <svg class="bh-ga-search-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
        <input class="bh-ga-search-input" id="guild-search" name="guilda" type="search" maxlength="40" autocomplete="off" placeholder="Nome ou TAG" value="${h(query)}">
        <button class="bh-ga-search-btn" type="submit">Buscar</button></form>`}</div>
    ${query?`<p class="bh-ga-search-info">${guilds.length?`${guilds.length} ${guilds.length===1?"guilda encontrada":"guildas encontradas"} para “${h(query)}”.`:`Nenhuma guilda encontrada para “${h(query)}”.`} <a href="/jogo/${h(game.id)}/guildas">Ver todas</a></p>`:""}
    ${guilds.length?`<ul class="bh-ga-org-grid">${guilds.map((g,i)=>guildCard(g,query?0:i<3?i+1:0)).join("")}</ul>`
      :query?""
      :soon?`<p class="bh-ga-empty">As guildas de ${h(game.name)} chegam em breve.</p>`
      :`<p class="bh-ga-empty">Nenhuma guilda ainda. Crie a primeira guilda de ${h(game.name)} e convide a sua equipe.</p>`}
  </div></section>`;
    // Cabeçalho compacto (dono, 2026-12-01: "letras grandes, mal feito"): capa pequena do
    // jogo, título em tamanho normal, contagem e os botões à direita.
    const art=c.GAME_ART[game.id];
    // A capa aparece com 56–74 px de largura: a versão de 224 px (mesma arte, só reduzida) cobre tela 3x.
    const thumb=art?(art.thumb||art):null,small=art&&tryAsset(`images/jogo-${game.id}-cover.webp`);
    const cover=small?{src:small,w:224,h:Math.round(224*art.h/art.w)}:thumb&&{src:assetUrl(thumb.src),w:thumb.w,h:thumb.h};
    let total=0;try{total=community.guildCountByGame(game.id);}catch{total=guilds.length;}
    const btn=(label,attrs)=>session
      ?c.button({label,variant:label==="Criar guilda"?undefined:"ghost",data:attrs})
      :c.button({label,variant:label==="Criar guilda"?undefined:"ghost",href:loginHref});
    const actions=soon?"":btn("Criar guilda",{"bh-open":"guild-create"})+btn("Entrar com convite",{"bh-open":"guild-join"});
    const head=`<section class="bh-gg-top"><div class="bh-wrap">
      <nav class="bh-ga-crumb" aria-label="Você está em"><a href="/campeonatos">Jogos</a> <span aria-hidden="true">/</span> <a href="/jogo/${h(game.id)}">${h(game.name)}</a> <span aria-hidden="true">/</span> Guildas</nav>
      <header class="bh-gg-head">
        ${cover?`<img class="bh-gg-cover" src="${h(cover.src)}" alt="" width="${cover.w}" height="${cover.h}">`:""}
        <div class="bh-gg-title"><p class="bh-gg-kicker">Comunidade de ${h(game.name)}</p>
          <h1>Guildas de ${h(game.name)}</h1>
          <p class="bh-gg-sub">${soon?`As guildas de ${h(game.name)} chegam em breve.`:total?`${total} ${total===1?"guilda":"guildas"} neste jogo. Encontre sua equipe ou explore as organizações da comunidade.`:`Nenhuma guilda ainda. Crie a primeira e chame a sua equipe.`}</p></div>
        ${actions?`<div class="bh-gg-actions">${actions}</div>`:""}
      </header>
      ${myGuild?`<a class="bh-gg-mine" href="/guilda/${Number(myGuild.id)}"><span>Sua guilda em ${h(game.name)}</span><strong>${h(myGuild.name)}</strong><span aria-hidden="true">Abrir ↗</span></a>`:""}
      ${!query&&total>48?`<p class="bh-gg-limit">Mostrando as primeiras 48 guildas. Use a busca para encontrar outra pelo nome ou TAG.</p>`:""}
    </div></section>`;
    return c.page({title:"Guildas · "+game.name,description:`Guildas de ${game.name} na BLACK HOLE.`,
      body:`<div class="bh-ga bh-ga-guild-view" data-game="${h(game.id)}">${head}${guildas}${dialogs}</div>`,
      styles:dialogs?["game.css","guildas.css"]:["game.css"],
      scripts:dialogs?["ui/guildas.js"]:[]});
  }
  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização da área de jogo — ainda não publicada</div>':""}
    <div class="bh-ga" data-game="${h(game.id)}">${top}${dialogs}</div>`;
  return c.page({title:game.name,description:`${game.name} na BLACK HOLE: campeonato e guildas.`,
    body,
    // Bolha do chat (amigos e guilda deste jogo): só na página do jogo e só com login.
    styles:[...(dialogs?["game.css","guildas.css"]:["game.css"])],
    scripts:[...(dialogs?["ui/guildas.js"]:[]),...(cups?["ui/jogo-tipos.js"]:[])]});
}
module.exports={gameArea,typeArt};

"use strict";
/*
 * Home pública (/). Usa o design system e dados REAIS do banco.
 *
 * Uma cena só: o buraco negro VOID (motion/void-hole.js) fica FIXO atrás da
 * página inteira e é conduzido pela rolagem (ui/home-scroll.js). Cada seção
 * marcada com data-scene diz onde ele deve estar:
 *   hero      cena presa em três tempos: à direita com o título; a câmera se
 *             aproxima até ele tomar o centro (frase dentro da sombra); depois
 *             ele encolhe e sobe para o topo e surge "O que você encontra aqui"
 *   story     encosta à esquerda enquanto os três perfis se alternam (cena presa)
 *   manifesto recua, pequeno, e o texto acende palavra por palavra
 *   calm      distante e apagado atrás da comunidade
 *   finale    sobe por baixo como um horizonte, atrás da chamada final
 * Sem JavaScript, tudo aparece empilhado e legível (o CSS só prende as cenas
 * quando o script marca .is-live). Tema roxo e preto; textos contidos.
 */
const c=require("./index");
const {GAMES}=require("../../src/games");
const store=require("../../src/store");
const community=require("../../src/community");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");

function membersBanner(){
  const members=community.featuredBhlMembers();
  if(!members.length){
    return `<p class="bh-home-empty">Em breve, os integrantes da guilda BLACK HOLE aparecem aqui. Por enquanto, <a href="/campeonatos">conheça as guildas de cada jogo</a>.</p>`;
  }
  // Foto do Discord em 128 px: aparece com 40 px (3,2x). O avatarUrl devolve 256.
  return `<div class="bh-home-members">${members.map(u=>`<a class="bh-home-member" href="/perfil/${h(u.discord_id)}">
    <img loading="lazy" src="${h(community.avatarUrl(u).replace(/\?size=256$/,"?size=128"))}" alt="Foto de ${h(u.display_name)}" referrerpolicy="no-referrer">
    <span class="bh-home-member-body"><span class="bh-home-member-name">${h(u.game_name||u.display_name)}</span>
      <span class="bh-home-member-role">${u.role==="owner"?"Liderança":"Integrante"}</span></span></a>`).join("")}</div>`;
}

const STEPS=[
  {title:"Para quem compete",text:"Campeonatos oficiais, regulamento claro e resultado homologado. Você evolui queda após queda.",label:"Ver os jogos",href:"/campeonatos"},
  {title:"Para quem joga junto",text:"Monte sua equipe ou entre em uma guilda com convite. Um jogo, um time, um propósito.",label:"Escolher o jogo",href:"/campeonatos"},
  {title:"Para quem cria",text:"Seu perfil reúne conquistas, redes e história. Dê voz à comunidade com o seu conteúdo.",label:"Abrir meu perfil",href:"/minha-conta"}
];
const FIND=[
  {title:"Campeonatos",text:"Inscrição, regulamento e resultado oficial.",href:"/campeonatos"},
  {title:"Guildas",text:"Em cada jogo, monte sua equipe ou entre em uma.",href:"/campeonatos"},
  {title:"Loja",text:"Otimizador e itens oficiais da BLACK HOLE.",href:"/loja"},
  {title:"Seu perfil",text:"Conquistas, redes e histórico.",href:"/minha-conta"}
];
function step(s){
  return `<article class="bh-home-step" data-step><h3>${h(s.title)}</h3><p>${h(s.text)}</p>
    <a class="bh-home-link" href="${h(s.href)}">${h(s.label)}</a></article>`;
}

function marquee(){
  const games=Object.values(GAMES).filter(g=>g.id!=="legacy");
  const group=(hidden)=>`<span class="bh-home-marquee-group"${hidden?' aria-hidden="true"':""}>${games.map(g=>
    `<a href="/jogo/${h(g.id)}"${hidden?' tabindex="-1"':""}>${h(g.name)}</a>`).join("")}</span>`;
  return `<nav class="bh-home-marquee" aria-label="Jogos da BLACK HOLE" data-marquee>
    <div class="bh-home-marquee-track">${group(false)}${group(true)}${group(true)}${group(true)}</div></nav>`;
}

function stat(value,label){
  return `<div class="bh-home-stat"><b data-count="${Number(value)}">${Number(value)}</b><span>${h(label)}</span></div>`;
}

/*
 * Destaque do Hermes Optimizer (dono, 2026-12-04): banner com a arte do soldado, título grande e três
 * promessas que o app cumpre de verdade (sem número inventado). Leva aos planos na loja.
 */
const HERMES_POINTS=[
  ["+FPS estável","Menos quedas de FPS: o Windows ajustado para jogo.","M3 17l5-5 4 4 8-8M15 8h5v5"],
  ["Menos travadas","Fecha o que pesa enquanto você joga.","M13 2L4 14h7l-1 8 9-12h-7z"],
  ["Foco total no jogo","Nunca mexe no jogo, no navegador principal nem na call.","M6 11h4M8 9v4M15 12h.01M18 10h.01M7 6h10a5 5 0 0 1 5 5v2a4 4 0 0 1-7 2.6L14 14h-4l-1 1.6A4 4 0 0 1 2 13v-2a5 5 0 0 1 5-5z"],
  ["Ajustes reversíveis","O Desfazer volta as configurações do Windows como estavam.","M3 12a9 9 0 1 0 3-6.7M3 4v5h5"]
];
const HERMES_STEPS=["Prioridade alta para o jogo","Timer do Windows em 0,5 ms","Programas pesados fechados","Desfazer pronto"];
function hermesHud(){
  return `<div class="bh-hx-hud" aria-hidden="true">
        <div class="bh-hx-hud-top"><b>HIDRA</b><span class="bh-hx-live"><i></i>Modo jogo</span></div>
        <ol class="bh-hx-steps">${HERMES_STEPS.map((t,i)=>`<li class="s${i+1}"><span class="bh-hx-st"></span>${h(t)}</li>`).join("")}</ol>
        <div class="bh-hx-bar"><span></span></div>
        <p class="bh-hx-ready">Pronto para jogar</p>
      </div>`;
}
// Também abre a página /hermes (2026-12-06): lá o título é o h1 da página, a arte carrega primeiro e os botões mudam.
function hermesBanner({heading="h2",lazy=true,actions=null}={}){
  const ic=d=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  return `<section class="bh-home-hermes" id="hermes-optimizer" data-scene="calm"><div class="bh-wrap">
    <div class="bh-hx">
      <img class="bh-hx-art" src="${assetUrl("images/home-hermes.webp")}" alt="" width="1600" height="731" ${lazy?'loading="lazy" decoding="async"':'fetchpriority="high"'}>
      <span class="bh-hx-visor" aria-hidden="true"></span><span class="bh-hx-shade" aria-hidden="true"></span>
      <div class="bh-hx-copy">
        <span class="bh-hx-badge"><i aria-hidden="true"></i>Lançamento</span>
        <${heading} class="bh-hx-title"><span>HIDRA</span> <span>Optimizer</span></${heading}>
        <p class="bh-hx-tag"><strong class="bh-hx-fps">+FPS</strong> estável, menos travadas e <em>ajustes reversíveis</em>.</p>
        <p class="bh-hx-lead">Movimentos mais leves e fluidos, com foco em reduzir o atraso entre o seu comando e a imagem. O HIDRA ajusta o Windows para jogo e busca deixar a mira e os disparos mais responsivos, e desfaz os ajustes com um clique.</p>
        <div class="bh-row">${actions??`${c.button({label:"Conhecer o HIDRA",size:"lg",href:"/otimizador"})}${c.button({label:"Ver a loja",variant:"ghost",size:"lg",href:"/loja"})}`}</div>
      </div>
      ${hermesHud()}
      <ul class="bh-hx-points">${HERMES_POINTS.map(([t,d,p],i)=>`<li class="bh-hx-point p${i+1}"><em class="bh-hx-n">0${i+1}</em><span class="bh-hx-ic">${ic(p)}</span><span><b>${h(t)}</b><small>${h(d)}</small></span><i class="bh-hx-ok" aria-hidden="true">${ic("M5 12.5l4.5 4.5L19 7.5")}</i></li>`).join("")}</ul>
    </div>
  </div></section>`;
}

// Luas em órbita, layout 9 "Capítulos" (dono, 2026-12-05): troca a carta. Uma cena presa em que o
// buraco negro desliza para a esquerda e cada produto vira uma lua que ocupa o centro com o seu card.
// O movimento é do ui/home-luas.js; sem JavaScript as duas fichas aparecem empilhadas e legíveis.
const LUAS=[
  {id:"hermes",n:"Capítulo 01",name:"HIDRA Optimizer",title:'HIDRA <span>Optimizer</span>',img:"images/hermes-logo.webp",
    tag:"Lançamento",text:"<strong>+FPS estável</strong>, menos travadas e ajustes reversíveis.",cta:"Conhecer o HIDRA",href:"/otimizador"},
  // Dono, 14 Dez 2026: Anti Cheater com a logo nova (drag\u00e3o roxo); entram o HIDRA CORE e o Clipador (logo do HIDRA de cabe\u00e7a para baixo, azul, at\u00e9 ter a pr\u00f3pria).
  {id:"hidra",n:"Cap\u00edtulo 02",name:"HIDRA Ant Cheater",title:'HIDRA <span>Ant Cheater</span>',img:"images/hidra-ac-dragao.webp",free:true,
    tag:"Gr\u00e1tis nos campeonatos",text:"Jogue contra quem joga limpo.",cta:"Baixar pelo launcher",href:"/launcher"},
  {id:"core",n:"Cap\u00edtulo 03",name:"HIDRA CORE",title:'HIDRA <span>CORE</span>',img:"images/painel-core-simbolo.webp",free:true,
    tag:"Transmiss\u00e3o de tela",text:"<strong>Sua tela ao vivo</strong> para a organiza\u00e7\u00e3o, leve e sem travar o jogo.",cta:"Baixar pelo launcher",href:"/launcher"},
  {id:"clip",n:"Cap\u00edtulo 04",name:"HIDRA Clipador",title:'HIDRA <span>Clipador</span>',img:"images/hermes-logo.webp",free:true,
    tag:"Em breve",text:"<strong>Clipes da live</strong>: v\u00eddeos e momentos salvos na hora.",cta:"Em breve no launcher",href:"/launcher"}
];
function luas(){
  return `<section class="bh-home-luas" id="produtos" data-scene="luas" data-luas aria-label="Produtos BLACK HOLE"><div class="bh-luas-pin">
    ${LUAS.map((l,i)=>`<span class="bh-luas-link" data-luas-link="${i}" aria-hidden="true"></span>`).join("")}
    <div class="bh-luas-list">${LUAS.map((l,i)=>`<div class="bh-luas-item bh-luas-item--${l.id}">
      <a class="bh-luas-moon" href="${l.href}" data-luas-moon="${i}" tabindex="-1" aria-hidden="true"><img src="${assetUrl(l.img)}" alt="" width="440" height="440" loading="lazy" decoding="async"></a>
      <article class="bh-luas-card${l.free?" is-free":""}" data-luas-card="${i}">
        <span class="bh-luas-tags"><span class="bh-luas-tag"><i aria-hidden="true"></i>${h(l.tag)}</span>${l.free?'<span class="bh-luas-free">GR\u00c1TIS</span>':""}</span>
        <h3 class="bh-luas-title">${l.title}</h3>
        <p>${l.text}</p>
        <a class="bh-luas-btn" href="${l.href}">${h(l.cta)}</a>
      </article>
      <p class="bh-luas-cap" data-luas-cap="${i}" aria-hidden="true"><small>${h(l.n)}</small><b>${h(l.name)}</b></p>
    </div>`).join("")}</div>
    <span class="bh-luas-rail" aria-hidden="true"><i data-luas-bar></i></span>
  </div></section>`;
}

function home({preview=false}={}){
  const published=store.tournaments().filter(t=>t.status!=="draft"&&t.status!=="cancelled");
  const openNow=published.filter(t=>t.status==="open").length;
  const games=Object.values(GAMES).filter(g=>g.id!=="legacy").length;

  const hero=`<section class="bh-home-hero" data-scene="hero"><div class="bh-home-pin">
    <div class="bh-wrap"><div class="bh-home-hero-copy" data-hero-copy>
      <h1>Boas-Vindas ao VOID</h1>
      <p class="bh-home-lead">Comunidade, guildas e campeonatos de esports sob uma só identidade.</p>
      <div class="bh-row">${c.button({label:"Conheça a BLACK HOLE",size:"lg",href:"#sobre",data:{"hero-dive":""}})}${c.button({label:"Explorar os jogos",variant:"ghost",size:"lg",href:"/campeonatos"})}</div>
    </div></div>
    <p class="bh-home-inside" data-hero-inside aria-hidden="true"><span>Bem-vindo à</span><strong>BLACK HOLE</strong></p>
    <div class="bh-home-welcome" data-hero-welcome><div class="bh-wrap">
      <h2>O que você encontra aqui</h2>
      <ul class="bh-home-find">${FIND.map(f=>`<li data-find><a href="${h(f.href)}"><strong>${h(f.title)}</strong><span>${h(f.text)}</span></a></li>`).join("")}</ul>
    </div></div>
    <span class="bh-home-cue" data-hero-cue aria-hidden="true">Role para entrar</span>
  </div></section>`;

  const story=`<section class="bh-home-story" id="sobre" data-scene="story"><div class="bh-home-pin">
    <div class="bh-wrap"><div class="bh-home-story-inner">
      <h2>Três jeitos de fazer parte</h2>
      <div class="bh-home-steps"><div class="bh-home-rail" aria-hidden="true"><i data-rail></i></div>
        ${STEPS.map(step).join("")}</div>
    </div></div>
  </div></section>`;

  const manifesto=`<section class="bh-home-manifesto" data-scene="manifesto"><div class="bh-wrap">
    <p class="bh-home-fill" data-fill>Não é apenas um jogo. A BLACK HOLE ESPORTS reúne jogadores competitivos, casuais e criadores de conteúdo sob uma só identidade. Cada pessoa constrói seu perfil, encontra uma guilda e vive campeonatos com sua comunidade.</p>
  </div></section>`;

  const comunidade=`<section class="bh-home-community" id="comunidade" data-scene="calm"><div class="bh-wrap">
    <h2 data-chars>Pessoas reais. Uma identidade.</h2>
    ${membersBanner()}
    <div class="bh-home-stats" data-stats>
      ${stat(published.length,"campeonatos publicados")}
      ${stat(openNow,"com inscrições abertas")}
      ${stat(games,"jogos disponíveis")}
    </div>
  </div></section>`;

  // Perguntas frequentes: respostas curtas, iguais às regras que o site aplica.
  const FAQ=[
    ["O que é a BLACK HOLE ESPORTS?","Uma comunidade de esports: cada jogador tem o seu perfil, entra em uma guilda e disputa campeonatos organizados pela BLACK HOLE."],
    ["Preciso de conta para conhecer o site?","Não. Você navega pelos jogos, guildas, perfis, loja e campeonatos sem entrar. A conta só é pedida na hora de participar: entrar em guilda, inscrever equipe ou editar o perfil."],
    ["Como eu crio a minha conta?","Clique em Entrar e use o seu Discord. Não existe senha nova para decorar: o seu perfil nasce com o nome e a foto do Discord e você completa o resto depois."],
    ["Como entro em uma guilda?","Abra a página do seu jogo, escolha uma guilda e clique em Desejo entrar para mandar o pedido ao líder. Se você recebeu um convite, use Entrar com convite. Você pode ter uma guilda em cada jogo; dentro do mesmo jogo é uma por vez: para trocar, saia da atual."],
    ["Como crio a minha própria guilda?","Na página do jogo, clique em Criar guilda, escolha nome, TAG e logo e convide os seus jogadores. Quem cria vira o líder."],
    ["Quem pode inscrever a equipe em um campeonato?","Só o líder da guilda. Ele abre o campeonato, clica em Inscrever minha equipe e escolhe na lista os membros que vão jogar."],
    ["Por que não consigo ver o campeonato por dentro?","As guildas inscritas, a classificação de jogadores e o resultado de cada queda aparecem só para quem faz parte de uma guilda inscrita. Antes disso você vê data, formato, vagas e premiação."],
    ["Quanto custa participar?","O valor fica na página de cada campeonato, no campo Inscrição. Quando não há taxa, aparece Gratuita."],
    ["O que acontece quando o campeonato termina?","O resultado final fica no ar por 7 dias, com campeão e MVP. Depois ele vai para o histórico da guilda e de cada jogador."],
    ["Como divulgo o meu perfil?","No seu perfil, use o botão de compartilhar: você copia o link ou gera um QR Code para colocar na live."],
    ["Como consigo o selo de verificado?","O selo é concedido só pela organização da BLACK HOLE. Não é vendido nem pode ser ativado pelo jogador."]
  ];
  const faq=`<section class="bh-home-faq" id="faq" data-scene="calm"><div class="bh-wrap">
    <h2 data-chars>Perguntas frequentes</h2>
    <p class="bh-home-faq-lead">O essencial para começar. Não achou a sua dúvida? Fale com a organização no Discord.</p>
    <div class="bh-home-faq-list">${FAQ.map(([q,a])=>`<details class="bh-home-faq-item"><summary>${h(q)}</summary><p>${h(a)}</p></details>`).join("")}</div>
  </div></section>`;

  // A home termina no FAQ: a seção final "Sua guilda está te esperando" e o botão saíram (dono, 2026-11-20).

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização da nova home — ainda não publicada</div>':""}
    <div class="bh-home" data-home>
      <div class="bh-home-scene" aria-hidden="true"><div class="bh-home-hole" data-void-hole data-home-hole></div><canvas class="bh-home-dust" data-home-dust></canvas></div>
      ${hero}${story}${luas()}${manifesto}${marquee()}${comunidade}${faq}<section class="bh-home-end" data-scene="end" aria-hidden="true"></section>
      <a class="bh-home-hole-cta" href="/campeonatos" data-hole-cta><small>Próxima parada</small><b><span>Continue</span><span>explorando</span></b><i aria-hidden="true">→</i></a>
    </div>`;
  return c.page({title:"Boas-Vindas ao VOID",description:"BLACK HOLE ESPORTS — comunidade, guildas e campeonatos de esports.",
    body,styles:["home.css","home-luas.css"],scripts:["ui/home-scroll.js","ui/home-luas.js"],modules:["motion/void-hole.js"]});
}
/**
 * Tela de início (dono, 30 Dez 2026: layout 6 "Baralho" do quadro). De um lado a frase do site e "Conhecer o site", que abre
 * a página completa do buraco negro (/inicio) na mesma guia; do outro, os jogos da pessoa como cartas na mão, com o último
 * jogado na frente. Jogar e Campeonatos valem para a carta da frente (Campeonatos abre a aba daquele jogo). No celular é uma
 * coluna só, com o Jogar na primeira tela e o "Conhecer o site" por último. Leve em qualquer computador: sem cena 3D e sem
 * bibliotecas; o fundo de cada jogo é uma imagem de menos de 1 KB já desfocada. Sem JavaScript, as cartas são links.
 */
const INI_ORDEM=["el-rush","free-fire","valorant","fortnite","gta-vi","fate-trigger","superhero"];
const INI_TIPO={"BATTLE ROYALE":"Battle royale","BATTLE ROYALE MOBILE":"Battle royale no celular","TACTICAL BATTLE ROYALE":"Battle royale tático","TACTICAL FPS":"FPS tático","OPEN WORLD":"Mundo aberto"};
function jogosDoInicio(viewer){
  const {recentes,quando}=require("../../src/jogos-recentes"),pv=require("../../src/partida-valendo");
  const eu=viewer&&viewer.userId||"",rec=new Map(recentes(eu).map(r=>[r.id,r.em]));
  const guildas=new Map(eu?community.guildsFor(eu).map(g=>[g.game_id,g.name]):[]);
  const peso=g=>rec.has(g.id)?[0,-rec.get(g.id)]:guildas.has(g.id)?[1,INI_ORDEM.indexOf(g.id)]:[2,(INI_ORDEM.indexOf(g.id)+99)%99];
  return {jogou:rec.size>0,jogos:[...GAMES].sort((a,b)=>peso(a)[0]-peso(b)[0]||peso(a)[1]-peso(b)[1]).map(g=>{
    return {id:g.id,nome:g.name,quando:rec.has(g.id)?"Jogado "+quando(rec.get(g.id)):guildas.has(g.id)?"Sua guilda: "+guildas.get(g.id):INI_TIPO[g.type]||"",
      href:"/jogo/"+g.id,jogar:pv.JOGOS.has(g.id)?`/jogo/${g.id}/valendo`:"/jogo/"+g.id,camp:`/jogo/${g.id}/campeonatos`};
  })};
}
function homeEstatica(viewer=require("../../src/request-context").current()?.session||null){
  const {jogou,jogos}=jogosDoInicio(viewer),n=jogos.length,j=jogos[0];
  const img=(g,i)=>`<img src="${assetUrl(`images/jogo-${g.id}-600.webp`)}" srcset="${assetUrl(`images/jogo-${g.id}-thumb.webp`)} 400w, ${assetUrl(`images/jogo-${g.id}-600.webp`)} 600w"
      sizes="(max-width:900px) 58vw, 400px" width="600" height="801" alt="" draggable="false" decoding="async"${i?"":' fetchpriority="high"'}>`;
  // Carta k do baralho: 0 na frente, 1, 2 e 3 atrás; a última espera do outro lado para voltar com a seta.
  const lugar=i=>i<4?"is-c"+i:i===n-1?"is-fim":"is-fora";
  const capas=jogos.map((g,i)=>`<a class="bh-car-capa ${lugar(i)}" href="${h(g.href)}" draggable="false" aria-label="${h(g.nome)}" data-car-capa="${h(g.id)}" data-nome="${h(g.nome)}" data-quando="${h(g.quando)}" data-jogar="${h(g.jogar)}" data-camp="${h(g.camp)}">${img(g,i)}</a>`).join("");
  const seta=(lado,rotulo,d)=>`<button type="button" class="bh-car-seta is-${lado}" data-car-${lado} aria-label="${rotulo}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></button>`;
  const seguir='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';
  const body=`<section class="bh-car" data-car data-jogo="${h(j.id)}">
    <div class="bh-car-fundo" aria-hidden="true">${jogos.map(g=>`<i class="f-${h(g.id)}"></i>`).join("")}</div>
    <div class="bh-car-site">
      <h1><span>Um jogo, </span><span>um time, </span><span>um propósito<i>.</i></span></h1>
      <p class="bh-car-frase">Monte sua equipe ou entre em uma guilda com convite.</p>
      <a class="bh-placa is-conhecer" href="/inicio"><b>Conhecer o site</b><i>${seguir}</i></a>
    </div>
    <div class="bh-car-jogos">
      <h2 class="bh-visually-hidden">${jogou?"Jogados recentes":"Escolha o seu jogo"}</h2>
      <div class="bh-car-pista" data-car-pista role="group" aria-label="Jogos">${capas}${seta("volta","Jogo anterior","M15 5l-7 7 7 7")}${seta("vai","Próximo jogo","M9 5l7 7-7 7")}</div>
      <p class="bh-car-nome" aria-live="polite"><b data-car-nome>${h(j.nome)}</b> <span data-car-quando>${h(j.quando)}</span></p>
      <a class="bh-placa is-jogar" href="${h(j.jogar)}" data-car-jogar aria-label="Jogar ${h(j.nome)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5v17L21 12z"/></svg><b>Jogar</b></a>
      <a class="bh-placa is-camp" href="${h(j.camp)}" data-car-camp><i aria-hidden="true"></i><span><b>Campeonatos</b><small>de <span data-car-de>${h(j.nome)}</span></small></span></a>
    </div>
  </section>`;
  return c.page({title:"BLACK HOLE ESPORTS",description:"BLACK HOLE ESPORTS — comunidade, guildas e campeonatos de esports.",
    body,styles:["inicio.css"],scripts:["ui/inicio.js"],motion:false,reveal:false,rodape:false});
}
module.exports={home,homeEstatica,hermesBanner};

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

function membersBanner(){
  const members=community.featuredBhlMembers();
  if(!members.length){
    return `<p class="bh-home-empty">Em breve, os integrantes da guilda BLACK HOLE aparecem aqui. Por enquanto, <a href="/jogos">conheça as guildas de cada jogo</a>.</p>`;
  }
  return `<div class="bh-home-members">${members.map(u=>`<a class="bh-home-member" href="/perfil/${h(u.discord_id)}">
    <img loading="lazy" src="${h(community.avatarUrl(u))}" alt="Foto de ${h(u.display_name)}" referrerpolicy="no-referrer">
    <span class="bh-home-member-body"><span class="bh-home-member-name">${h(u.game_name||u.display_name)}</span>
      <span class="bh-home-member-role">${u.role==="owner"?"Liderança":"Integrante"}</span></span></a>`).join("")}</div>`;
}

const STEPS=[
  {title:"Para quem compete",text:"Campeonatos oficiais, regulamento claro e resultado homologado. Você evolui queda após queda.",label:"Ver os jogos",href:"/jogos"},
  {title:"Para quem joga junto",text:"Monte sua equipe ou entre em uma guilda com convite. Um jogo, um time, um propósito.",label:"Escolher o jogo",href:"/jogos"},
  {title:"Para quem cria",text:"Seu perfil reúne conquistas, redes e história. Dê voz à comunidade com o seu conteúdo.",label:"Abrir meu perfil",href:"/minha-conta"}
];
const FIND=[
  {title:"Campeonatos",text:"Inscrição, regulamento e resultado oficial.",href:"/jogos"},
  {title:"Guildas",text:"Em cada jogo, monte sua equipe ou entre em uma.",href:"/jogos"},
  {title:"Loja",text:"Otimizador e itens entregues por código.",href:"/loja"},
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

function home({preview=false}={}){
  const published=store.tournaments().filter(t=>t.status!=="draft"&&t.status!=="cancelled");
  const openNow=published.filter(t=>t.status==="open").length;
  const games=Object.values(GAMES).filter(g=>g.id!=="legacy").length;

  const hero=`<section class="bh-home-hero" data-scene="hero"><div class="bh-home-pin">
    <div class="bh-wrap"><div class="bh-home-hero-copy" data-hero-copy>
      <h1>Boas-Vindas ao VOID</h1>
      <p class="bh-home-lead">Comunidade, guildas e campeonatos de esports sob uma só identidade.</p>
      <div class="bh-row">${c.button({label:"Conheça a BLACK HOLE",size:"lg",href:"#sobre",data:{"hero-dive":""}})}${c.button({label:"Explorar os jogos",variant:"ghost",size:"lg",href:"/jogos"})}</div>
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

  const finale=`<section class="bh-home-finale" data-scene="finale"><div class="bh-wrap">
    <h2 data-chars>Sua guilda está te esperando.</h2>
    <p class="bh-home-lead">Entre em uma equipe ou crie a sua e dispute o próximo campeonato.</p>
    <div class="bh-row">${c.button({label:"Escolher meu jogo",size:"lg",href:"/jogos"})}</div>
  </div></section>`;

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização da nova home — ainda não publicada</div>':""}
    <div class="bh-home" data-home>
      <div class="bh-home-scene" aria-hidden="true"><div class="bh-home-hole" data-void-hole data-home-hole></div><canvas class="bh-home-dust" data-home-dust></canvas></div>
      ${hero}${story}${manifesto}${marquee()}${comunidade}${faq}${finale}
    </div>`;
  return c.page({title:"Boas-Vindas ao VOID",description:"BLACK HOLE ESPORTS — comunidade, guildas e campeonatos de esports.",
    body,styles:["home.css"],scripts:["ui/home-scroll.js"],modules:["motion/void-hole.js"]});
}
module.exports={home,previewHome:()=>home({preview:true})};

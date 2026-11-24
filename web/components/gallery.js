"use strict";
/*
 * Galeria dos componentes (Plano Mestre, Fase 4). Serve em /admin/ui (só
 * organização) para conferir o design system num lugar só. É referência
 * interna — não faz parte das páginas públicas.
 */
const c=require("./index");

const COLORS=["void","surface-1","surface-2","surface-3","line","steel","silver","white","gold","ok","danger"];
const game={id:"valorant",name:"VALORANT",tag:"VLR",intro:"Precisão, comunicação e decisões que fazem a diferença."};
const guild={id:1,name:"Black Hole",tag:"BHL",game_id:"valorant",description:"A guilda principal da organização.",member_count:12};
const tourney={id:1,title:"VOID CUP · Abertura",game_id:"valorant",starts_at:"2027-02-01T23:00:00.000Z",mode:"squad",capacity:16,fee_cents:500,status:"open"};
const ranking=[
  {team_name:"Nebulosa",rounds_played:3,wins:2,kills:41,deaths:22,points:38},
  {team_name:"Pulsar",rounds_played:3,wins:1,kills:35,deaths:28,points:30},
  {team_name:"Quasar",rounds_played:3,wins:0,kills:29,deaths:31,points:22}
];

function section(title,note,body){
  return `<section class="bh-spec"><header><h3>${title}</h3><p>${note}</p></header><div class="bh-stack" data-gap="lg">${body}</div></section>`;
}

function uiGallery(){
  const swatches=COLORS.map(name=>`<div class="bh-swatch"><i data-c="${name}"></i><b>${name}</b><span>--bh-${name}</span></div>`).join("");
  const body=`<div class="bh-wrap bh-section">
    <div class="bh-stack" data-reveal><span class="bh-label">Design system</span><h1>Componentes BLACK HOLE</h1>
      <p class="bh-lead">Referência viva da Fase 4. Toda página nova é montada com estas peças, sobre os tokens de cor, tipografia e movimento.</p></div>

    ${section("Cor","Preto como horizonte de eventos; prata é a luz; o dourado é o disco de acreção — um destaque por tela.",`<div class="bh-swatches">${swatches}</div>`)}

    ${section("Tipografia","Archivo variável. A largura separa as vozes: títulos expandidos, leitura em largura normal.",
      `<div class="bh-stack"><h1>Boas-Vindas ao VOID</h1><h2>Campeonatos VOID CUP</h2><h3>Guildas e equipes</h3>
      <p class="bh-lead">Uma linha de apoio, em prata, para introduzir uma seção sem competir com o título.</p>
      <p>Texto de leitura com medida controlada para não passar de 66 caracteres por linha, mantendo o ritmo confortável mesmo em telas largas.</p>
      <p class="bh-muted bh-label">Rótulo de apoio · <span class="bh-num">1.234</span> participantes</p></div>`)}

    ${section("Botões","Um destaque dourado por tela; o restante fica neutro.",
      `<div class="bh-row">${c.button({label:"Entrar no VOID",variant:"gold"})}${c.button({label:"Ver campeonatos"})}
      ${c.button({label:"Criar guilda",variant:"ghost"})}${c.button({label:"Excluir",variant:"danger"})}${c.button({label:"Indisponível",disabled:true})}</div>
      <div class="bh-row">${c.button({label:"Ação grande",variant:"gold",size:"lg"})}${c.button({label:"Abrir aviso",variant:"ghost",data:{"bh-toast":"Guilda criada com sucesso.","tone":"ok"}})}
      ${c.button({label:"Abrir modal",data:{"bh-open":"demo-modal"}})}</div>`)}

    ${section("Vidro","A assinatura visual: cantos chanfrados e uma borda fina de luz. Fica sobre o buraco negro ou sobre imagem.",
      `<div class="bh-stage">${c.glassCard(`<div class="bh-stack"><span class="bh-label">VOID CUP</span><h3>Boas-Vindas ao VOID</h3>
        <p class="bh-muted">Card de vidro sobre o disco de acreção. O mesmo componente embala o campo de código e os modais.</p>
        ${c.button({label:"Começar",variant:"gold"})}</div>`)}</div>`)}

    ${section("Campo de código","Resgate do Otimizador e verificações. Sem JavaScript, vira um campo de texto comum. A validação é sempre no servidor.",
      `${c.glassCard(c.codeInput({name:"demo",label:"Digite o código recebido",hint:"Formato VOID-XXXX-XXXX-XXXX",groups:[4,4,4]}))}`)}

    ${section("Jogo","Porta de entrada de cada modalidade; a sigla gigante vive ao fundo.",
      `<div class="bh-grid">${c.gameCard(game,{tournaments:3,guilds:7})}${c.gameCard({id:"fate-trigger",name:"Fate Trigger",tag:"FT",intro:"Entre na arena. Conquiste sua trajetória."},{tournaments:1,guilds:2})}</div>`)}

    ${section("Guilda, campeonato e situação","Cartões de conteúdo e o indicador de estado.",
      `<div class="bh-grid">${c.guildCard(guild)}${c.tournamentCard(tourney,{confirmed:9,pending:2})}</div>
      <div class="bh-row">${c.status("open")}${c.status("live")}${c.status("closed")}${c.status("cancelled")}</div>`)}

    ${section("Classificação","Tabela com a primeira colocação destacada em dourado.",c.rankingTable(ranking,{caption:"VOID CUP · Abertura"}))}

    ${section("Estado vazio","Toda tela sem dados convida a agir, sem inventar conteúdo.",
      c.emptyState({title:"Nenhuma guilda ainda",text:"Crie a primeira guilda do seu jogo e convide sua equipe pelo Discord.",action:c.button({label:"Criar guilda",variant:"gold",href:"/guildas"})}))}

    ${section("Formulário","Campos, dicas e estados de erro.",
      `${c.glassCard(`<form class="bh-stack" onsubmit="return false">
        <div class="bh-field"><label for="g-nome">Nome da guilda</label><input class="bh-input" id="g-nome" placeholder="Ex.: Black Hole"><p class="bh-hint">De 3 a 48 caracteres.</p></div>
        <div class="bh-field is-invalid"><label for="g-tag">TAG</label><input class="bh-input" id="g-tag" value="x" aria-invalid="true"><p class="bh-hint">A TAG precisa de 2 a 6 letras ou números.</p></div>
        <div class="bh-field"><label for="g-jogo">Jogo</label><select id="g-jogo"><option>Valorant</option><option>Fate Trigger</option><option>SuperHero</option></select></div>
        ${c.button({label:"Criar minha guilda",variant:"gold",type:"submit"})}</form>`,{tone:"solid"})}`)}

    ${section("Movimento","Cada bloco sobe ao entrar na tela; respeita quem pediu menos movimento. Veja rolando a página.",
      `<div class="bh-grid" data-reveal-group>
        <div class="bh-card" data-reveal><h4>Revela em sequência</h4><p class="bh-muted">Os filhos de um grupo surgem um após o outro.</p></div>
        <div class="bh-card" data-reveal><h4>data-reveal="mask"</h4><p class="bh-muted">Alternativa: revelar de baixo para cima.</p></div>
        <div class="bh-card" data-reveal><h4>Scroll suave</h4><p class="bh-muted">Lenis move a página; âncoras internas deslizam.</p></div></div>`)}
  </div>
  ${c.modal({id:"demo-modal",title:"Confirmar ação",body:'<p class="bh-muted">Modais nativos usam o mesmo vidro. Fecham no Esc, no fundo ou no botão.</p>',
    actions:c.button({label:"Fechar",variant:"ghost",data:{"bh-close":"true"}})+c.button({label:"Confirmar",variant:"gold",data:{"bh-close":"true"}})})}`;
  return c.page({title:"Componentes",description:"Design system interno BLACK HOLE",body,reveal:true,scripts:["ui/code-input.js","ui/interactions.js"]});
}
module.exports={uiGallery};

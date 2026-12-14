"use strict";
/*
 * Aba Regras da tela padrão do campeonato (dono, 12 Dez 2026).
 * No topo, em vidro, como funciona a pontuação (a tabela real deste campeonato); embaixo,
 * HIDRA Optimizer, HIDRA Anti-Cheat, conduta e regras do campeonato. As regras completas de uso
 * do anti-cheat ficam na página dele; aqui vai só o básico.
 */
const {html:h}=require("../../src/security");
const {scoringRules}=require("../../src/scoring");

const ord=n=>`${n}º`;
const pts=n=>`${n} ${Number(n)===1?"pt":"pts"}`;

function scoring(t,isMM){
  if(isMM)return `<div class="bh-rg-score"><span class="bh-rg-kicker">Como funciona a pontuação</span><h3>Mata-mata</h3>
    <p>Cada jogo tem um vencedor. Quem vence avança na chave; quem perde está fora. A final decide o campeão e o vice.</p></div>`;
  let r;
  try{r=scoringRules(t);}catch{r=null;}
  const places=r?Object.entries(r.placements).map(([p,v])=>[Number(p),Number(v)]).filter(([,v])=>v>0).sort((a,b)=>a[0]-b[0]):[];
  const chips=places.map(([p,v])=>`<li data-p="${p<=3?p:"n"}"><b>${ord(p)}</b><span>${pts(v)}</span></li>`).join("");
  const kill=r?Number(r.killPoints)||0:1,death=r?Number(r.deathPenalty)||0:0;
  return `<div class="bh-rg-score"><span class="bh-rg-kicker">Como funciona a pontuação</span><h3>Colocação + kills, queda a queda</h3>
    <p>Em cada queda o time ganha pontos pela colocação e pelas kills. Somando todas as quedas sai o Resultado Total.</p>
    ${chips?`<ul class="bh-rg-places">${chips}</ul>`:""}
    <div class="bh-rg-extra"><span><b>+${pts(kill)}</b> por kill</span>${death?`<span><b>−${pts(death)}</b> por morte</span>`:""}<span><b>Empate</b> pontos → booyahs → kills → menos mortes</span></div>
    <small>Só conta queda homologada pela organização.</small></div>`;
}

const card=(tag,title,items,extra="")=>`<article class="bh-rg-card" data-k="${tag}"><h3>${title}</h3><ul>${items.map(i=>`<li>${i}</li>`).join("")}</ul>${extra}</article>`;

function regras(t,{isMM=false}={}){
  return `<div class="bh-rg">${scoring(t,isMM)}<div class="bh-rg-grid">
    ${card("otm","HIDRA Optimizer",[
      "<b>Proibido usar no dia do campeonato.</b>",
      "Ele limpa arquivos temporários e registros do Windows, e isso apaga rastros que a telagem e o anti-cheat precisam ver.",
      "Pode usar até a véspera. No dia, o PC fica como está.",
      "Usou no dia? A organização pode tratar como tentativa de esconder cheat."])}
    ${card("ac","HIDRA Anti-Cheat",[
      "Deixe o HIDRA Anti-Cheat aberto e pareado durante todas as quedas.",
      "Percebeu algo de cheater (mira grudando, ver através de parede, movimento impossível, dano estranho)? Mande print ou vídeo para a organização.",
      "Vale tudo o que você notar, mesmo que não tenha certeza. Quem decide é a staff.",
      "Fechar o anti-cheat no meio da queda é registrado."],
      `<a class="bh-rg-link" href="/launcher">Baixar o Anti-Cheat pelo launcher \u2192</a>`)}
    ${card("cond","Regras de conduta",[
      "Respeito com todos: adversários, colegas e staff.",
      "Sem ofensa, preconceito, ameaça ou provocação pesada no chat, na call ou no Discord.",
      "Nada de expor dados de outra pessoa.",
      "Punição vai de advertência a banimento, conforme a gravidade."])}
    ${card("camp","Regras do campeonato",[
      "Só o líder inscreve a guilda, e cada guilda entra uma vez por jogo.",
      "Jogam só os jogadores inscritos. Troca de jogador só com aviso à organização antes da queda.",
      "Esteja na sala no horário do cronograma. Quem não aparecer pode perder a queda.",
      "Contestação de resultado: abra ticket com print logo depois da queda.",
      "Cheat, conta emprestada ou combinar resultado: desclassificação da guilda."])}
  </div></div>`;
}
module.exports={regras};

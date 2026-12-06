"use strict";
/*
 * Hidra AC — Manual da staff (Fase 3, dono 2026-12-05): como usar o painel do começo ao fim, em linguagem simples,
 * e o guia de todos os avisos (o mesmo texto do "Entender este aviso" dos cartões, de web/components/hidra-explica.js).
 * Só leitura: não muda nada no banco.
 */
const {html:h}=require("../../src/security");
const X=require("./hidra-explica");

const kit=()=>require("./admin");
const list=items=>`<ul class="bh-hd-manual-list">${items.map(t=>`<li>${t}</li>`).join("")}</ul>`;
const steps=items=>`<ol class="bh-hd-manual-list">${items.map(t=>`<li>${t}</li>`).join("")}</ol>`;
const ORDER={forte:0,media:1,fraca:2};

function guide(){
  const {table}=kit();
  const labels=require("./hidra").CODE_LABEL;
  const rows=Object.keys(X.EXPLAIN).map(code=>({code,label:labels[code]||code,e:X.explain(code)}))
    .sort((a,b)=>ORDER[a.e.forca]-ORDER[b.e.forca]||a.label.localeCompare(b.label,"pt-BR"))
    .map(r=>`<tr><td><b>${h(r.label)}</b></td><td>${X.forcaBadge(r.code)}</td><td>${h(r.e.oque)}</td><td>${h(r.e.inocente)}</td><td>${h(r.e.fazer)}</td></tr>`).join("");
  return table("Guia dos avisos",'<th>Aviso</th><th>Prova</th><th>O que é</th><th>Pode ser inocente</th><th>O que fazer</th>',rows,"",5);
}

function manualTab(){
  const {panel}=kit();
  const toc=`<nav class="bh-hd-manual-toc" aria-label="Partes do manual">${[
    ["antes","Antes do campeonato"],["partida","Durante a partida"],["decidir","Como decidir um alerta"],["suspeito","Suspeito e análise"],
    ["ban","Banimento"],["discord","Avisos no Discord"],["dono","Ferramentas do dono"],["limites","O que o Hidra não pega"],["guia","Guia dos avisos"]]
    .map(([id,t])=>`<a href="#manual-${id}">${h(t)}</a>`).join("")}</nav>`;
  const sec=(id,title,inner,hint="")=>`<div id="manual-${id}" class="bh-hd-manual-sec">${panel(title,inner,{hint})}</div>`;
  return toc
    +sec("antes","Antes do campeonato",steps([
      "No campeonato, marque <b>Exigir Hidra AC</b>. Só vê a senha da sala quem está com o Hidra ligado.",
      "Peça para cada jogador baixar o Hidra em <b>/hidra</b>, instalar e abrir (o Windows pede administrador: é para clicar Sim).",
      "Na sala do campeonato, o jogador clica em <b>Copiar código</b> e cola no app. Pronto: o PC fica conectado.",
      "Confira em <b>Assinaturas → Executáveis dos jogos</b> se o nome do .exe de cada jogo está certo. Nome errado faz o Hidra achar que o jogo não abriu.",
      "Em <b>Ao vivo</b>, clique em <b>Iniciar Hidra System</b>. Desligado, o Hidra não confere nada e o cofre não pede arquivos."]))
    +sec("partida","Durante a partida",list([
      "<b>Telas</b>: o último print de cada PC, como câmeras. Clique para ver em tela cheia.",
      "<b>Alertas</b>: só médios e graves, um cartão por jogador. Abra o cartão com <b>Avaliar</b>.",
      "Cada alerta mostra a <b>força da prova</b> (forte, média ou fraca), o <b>print do momento</b> e o botão <b>Entender este aviso</b>, que explica o que é, quando pode ser inocente e o que fazer.",
      "<b>Vigia da partida</b>: depois que a senha da sala sai, o jogo tem 5 minutos para abrir no PC do Hidra (senão, alerta médio). Se o Hidra sumir depois da senha, é alerta grave.",
      "Alerta grave na partida: pause, converse com o jogador e use, na página dele, o <b>Teste de menu</b> ou peça um print.",
      "Depois de cada atualização do site há 3 minutos de folga antes de acusar PC sem resposta."]))
    +sec("decidir","Como decidir um alerta",list([
      "<b>Descartar</b>: era coisa normal (falso alarme). O alerta sai da lista.",
      "<b>Não avisar mais</b>: falso alarme que se repete (ex.: overlay do Discord). Vale neste PC ou em todos. Alerta grave só pode ser ensinado no PC.",
      "<b>É cheat</b>: você confirmou. Não bane, mas o alerta continua contando e o jogador fica Suspeito.",
      "<b>Liberar (falso alarme)</b>: no cartão de um Suspeito, descarta tudo dele de uma vez.",
      "<b>Marcar como cheater</b> (topo da página do jogador): é o banimento.",
      "<b>Hacker confirmado</b> (arquivos do PC): quem aparecer depois com esse mesmo arquivo é banido sozinho. Use só com certeza absoluta. É o único jeito de o Hidra banir sem a staff.",
      "Prova forte sozinha já justifica chamar o jogador. Prova média pede outro sinal junto. Prova fraca quase nunca decide nada sozinha."]))
    +sec("suspeito","Suspeito e análise",list([
        "O jogador fica <b>Suspeito</b> com um alerta grave, com alertas marcados É cheat ou quando a staff marca à mão (Controles do Ao vivo).",
        "Ao ficar Suspeito liga sozinha a <b>análise escondida</b>: por 30 minutos o Hidra confere o PC a cada 10 s e tira prints mesmo sem jogo. O jogador não é avisado.",
        "O cartão mostra o selo <b>Em análise até 21:40</b>. Depois desse horário você já tem os prints para chamar o jogador.",
        "Fechar o Hidra, desligar o PC ou apagar rastros durante a análise vira alerta grave."]))
    +sec("ban","Banimento",list([
      "O banimento pega a conta e os PCs dela (bastam 2 das 3 peças do PC baterem). Conta nova no mesmo PC é pega.",
      "Os PCs conectados recebem o aviso do banimento com nome e motivo.",
      "Prints, telagens e alertas de quem está banido não são apagados enquanto o ban estiver ativo: são a prova se ele contestar.",
      "Para desfazer: aba <b>Banidos</b> → <b>Tirar banimento</b>. Libera a conta e os PCs."]))
    +sec("discord","Avisos no Discord",list([
      "<b>Grave</b>: chega na hora e marca o cargo da staff (variável HIDRA_STAFF_ROLE_ID).",
      "<b>Médio durante a partida</b>: chega na hora, sem marcar ninguém.",
      "<b>Os outros médios</b>: chegam num resumo a cada hora.",
      "Leves e informativos nunca vão ao Discord. Se um aviso não sair, a aba Alertas mostra uma faixa e o Hidra tenta de novo."]))
    +sec("dono","Ferramentas do dono",list([
      "<b>PC de teste</b> (página do jogador → Ações): por 7 dias, os alertas desse PC não contam, não vão ao Discord e não banem. Serve para testar sem apagar o histórico de ninguém.",
      "<b>Piloto</b>: com ele ligado, Hacker confirmado não bane (vira o aviso “Teria banido sozinho”). Mostra se o Hidra está pronto para valer.",
      "<b>Cofre de cheats</b>: o próprio arquivo dos cheats, guardado cifrado. Baixar só o dono, num zip com a senha <b>infected</b>. Toda segunda sai um relatório da análise.",
      "<b>Regras</b>: juntam sinais fracos num alerta forte. Valem para todos os PCs na hora."]))
    +sec("limites","O que o Hidra não pega",list([
      "Placa DMA, KMBox ou Cronus que imitam o mouse sem deixar rastro no PC.",
      "Cheat privado, sem nome conhecido e que não deixa rastro.",
      "Cheat que roda no fundo do Windows (kernel): o Hidra não usa driver nem lê a memória do jogo, por regra.",
      "Por isso a staff e o regulamento continuam essenciais: o Hidra assusta e pega a maioria, mas quem decide são vocês."]))
    +`<div id="manual-guia" class="bh-hd-manual-sec">${panel("Guia dos avisos",guide(),{flush:true,hint:"Todos os avisos do Hidra, dos mais fortes para os mais fracos. É o mesmo texto do “Entender este aviso” dos cartões."})}</div>`;
}

module.exports={manualTab};

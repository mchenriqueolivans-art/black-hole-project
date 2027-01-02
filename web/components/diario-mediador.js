"use strict";
/*
 * Painel do mediador do Diário (dono, 30 Dez 2026): "escolhemos os dias, decidimos o vencedor e etc".
 * Página do site (/jogo/:jogo/mediador), fora do launcher. Só o trabalho dele: quem é mediador fica em /admin/mediadores. Regras em src/diario.js (mediar, definirDias, lancarVencedor, corrigir).
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const di=require("../../src/diario");
const {escudo,reais,plural,dataBR,semana,campos,avisos}=require("./diario");

const {PONTOS}=require("../../src/rank");
const PREMIO=reais(di.PREMIO_CENTS);
const base=v=>`/jogo/${h(v.game)}/mediador`;
const ESTADO=(p,agora)=>p.status==="cancelada"?["x","Cancelada"]:p.status==="finalizada"?["ok","Resultado lançado"]
  :!p.n?["x",agora>=p.inicio?"Sem times":"Nenhum time ainda"]:p.pede==="resultado"?["vm","Falta o resultado"]
  :p.pede==="sala"?["vm","Falta a sala"]:p.sala_id?["ok","Sala pronta"]:["","Inscrições abertas"];

function abas(v,qual){
  const a=(href,t,on,n=0)=>`<a href="${href}"${on?' aria-current="page"':""}>${t}${n?`<i>${n}</i>`:""}</a>`;
  // Os nomes dizem o trabalho (dono, 31 Dez 2026: "cadê a parte de administrar sala"): antes a aba era só a data.
  const pede=v.dias.reduce((n,d)=>n+d.ps.filter(p=>p.pede).length,0);
  return `<nav class="abs" aria-label="Painel do mediador">${v.dias.length?a(base(v),"Partidas e salas",qual==="partidas",pede)+a(base(v)+"?ver=placar","Pontuação",qual==="placar"):""}${a(base(v)+"?ver=dias","Escolher dias",qual==="dias")}</nav>`;
}

const AVISO="As partidas que faltam são canceladas e os times saem da inscrição. Resultado já lançado continua valendo.";
/** Dias marcados que ainda têm partida para cancelar. */
const futuros=v=>v.dias.filter(d=>d.dia>=v.hoje&&d.ps.some(p=>p.status==="aberta")).map(d=>d.dia);
/** Calendário: marca os dias; quem já rodou fica preso. */
function dias(session,v){
  const m=v.calendario.filter(d=>d.marcado).length,porDia=di.HORAS.length*di.PREMIO_CENTS;
  const dia=d=>`<label class="dd${d.hoje?" hj":""}"><input type="checkbox" name="dia" value="${d.dia}"${d.marcado?" checked":""}${d.livre?"":" disabled"} data-n="${d.n}"><b class="t nu">${Number(d.dia.slice(8))}</b><span>${d.preso?(d.hoje?"Hoje":"Já rodou"):d.n?plural(d.n,"inscrição","inscrições"):d.hoje?"Hoje":""}</span></label>`;
  const meses=[...new Set(v.calendario.map(d=>d.dia.slice(0,7)))].map(x=>new Date(x+"-15T12:00Z").toLocaleDateString("pt-BR",{month:"long",timeZone:"UTC"})).join(" e ");
  return `<form class="cal" method="post" action="/mediador/dias" data-di-dias="${porDia/100}">${campos(session,v)}
    <div class="ce"><h2 class="t">${h(meses)}</h2><div class="cg">${["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"].map(x=>`<span class="cw">${x}</span>`).join("")}${v.calendario.map(dia).join("")}</div></div>
    <div class="cr"><h2 class="t">${v.ativa?"Dias marcados":"Quando vai ter Diário?"}</h2>
      <p>Marque os dias no calendário. As inscrições abrem na hora, e os dias marcados juntos somam no Resultado Final.</p>
      <dl><div><dt>Dias</dt><dd class="t nu" data-soma="dias">${m}</dd></div><div><dt>Partidas</dt><dd class="t nu" data-soma="partidas">${m*di.HORAS.length}</dd></div><div><dt>Prêmios</dt><dd class="t nu" data-soma="premio">${reais(m*porDia)}</dd></div></dl>
      <p class="hr">Horários de cada dia: ${di.HORAS.map(x=>x.slice(0,2)+"h").join(", ")}.</p>
      <button class="go" type="submit" disabled><b class="t">Salvar dias</b><span>${v.ativa?"Mude a marcação para salvar":"Marque pelo menos um dia"}</span></button>${v.dias.length?`<a class="sec" href="${base(v)}"><b class="t">Cuidar das partidas</b></a>`:""}${futuros(v).length?`<button class="dsl" type="submit" form="di-desliga">${futuros(v).length>1?"Desligar o Diário":"Cancelar o dia"}</button>`:""}</div></form>
    ${futuros(v).length?`<form id="di-desliga" method="post" action="/mediador/cancelar-dia" data-di-confirma="${futuros(v).length>1?`Cancelar os ${futuros(v).length} dias marcados?`:`Cancelar o dia ${dataBR(futuros(v)[0])}?`} ${AVISO}">${campos(session,v)}</form>`:""}`;
}

const nomeJogo=id=>{const g=require("../../src/games").findGame(id);return g?g.name:"jogo";};
const ordem=n=>n+"º";
/** O pódio 3D (web/images/podio-mediador.webp). conteudo(lugar) devolve o que fica em cima de cada bloco. */
const palcoPodio=(n,conteudo,k="")=>`<div class="pdo ${k}"><img src="/images/podio-mediador.webp" alt="" width="1400" height="597" decoding="async">${[2,1,3].map(x=>`<div class="lgr v${x}${x>n?" sem":""}">${x>n?"":conteudo(x)}</div>`).join("")}</div>`;

/**
 * A partida escolhida. Dono, 2 Jan 2027: "imagine alguém de fora, ela quer organizar os campeonatos só clicando em quem ganhou,
 * quem ficou em 1, 2 e 3". Um trabalho por vez: criar a sala, esperar a partida, montar o pódio clicando nos times.
 */
function partida(session,v){
  const p=v.partida,o={id:p.id},aberta=p.status==="aberta",jogando=v.agora>=p.inicio,n=Math.min(3,v.times.length);
  const id=t=>`<span class="tid">${escudo(t.guilda,t.nome)}<span><b>${h(t.nome)}</b><small>${h(t.jogadores.join(", "))}</small></span></span>`;
  const mudar=(rota,texto,aviso)=>`<form method="post" action="/mediador/${rota}" data-di-confirma="${aviso}">${campos(session,v,o)}<button class="lk2" type="submit">${texto}</button></form>`;
  const topo=(t,s)=>`<header><div><h2 class="t">Partida das ${p.hora}</h2><p>${s}</p></div>${t}</header>`;
  if(v.joga)return topo("","Você joga essa partida.")+`<p class="vz0">Quem joga não media: outro mediador abre a sala e lança o resultado.</p>`;
  // A próxima partida que espera alguma coisa do mediador, para ele não precisar procurar.
  const todas=v.dias.flatMap(d=>d.ps),outra=todas.find(x=>x.id!==p.id&&x.pede);
  const segue=outra?`<a class="go" href="${base(v)}?dia=${outra.dia}&p=${outra.id}"><b class="t">Partida das ${outra.hora}</b><span>${outra.pede==="resultado"?"Falta o resultado dela":"Falta a sala dela"}</span></a>`:`<p class="vz0">Nenhuma outra partida precisa de você agora.</p>`;
  if(!aberta){
    const l=v.times.filter(t=>t.lugar),em=x=>l.find(t=>t.lugar===x),cancelada=p.status==="cancelada";
    return topo(mudar("corrigir",cancelada?"Reabrir partida":"Corrigir resultado",cancelada?"Reabrir essa partida?":`Corrigir o resultado? O prêmio de ${PREMIO} sai da carteira do time até você lançar de novo.`),cancelada?"Partida cancelada, ninguém ganha nem perde pontos.":"Resultado lançado e prêmio pago.")
      +(l.length?palcoPodio(n,x=>{const t=em(x);return t?`<span class="no">${escudo(t.guilda,t.nome)}<b>${h(t.nome)}</b>${x===1?`<em>+ ${PREMIO}</em>`:""}</span>`:"";},"fim"):"")
      +(!cancelada&&l.length<n?`<p class="vz0 mei">Faltou marcar ${l.length<2&&n>2?"o 2º e o 3º":`o ${ordem(l.length+1)}`} lugar. Use Corrigir resultado para completar.</p>`:"")+`<div class="seg">${segue}</div>`;
  }
  const atual=p.sala_id?2:1;
  const fluxo=`<ol class="flx" aria-label="Passos da partida">${["Criar a sala","Times jogando","Montar o pódio"].map((t,i)=>`<li class="${i+1<atual?"ok":i+1===atual?"on":""}"${i+1===atual?' aria-current="step"':""}>${t}</li>`).join("")}</ol>`;
  const abre=new Date(p.inicio-di.ABRE_MS-3*3600000).toISOString().slice(11,16);
  const sala=`<form class="fs" method="post" action="/mediador/sala">${campos(session,v,o)}<label><span>ID da sala</span><input name="sala" required maxlength="32" value="${h(p.sala_id||"")}" autocomplete="off" spellcheck="false"></label><label><span>Senha</span><input name="senha" required maxlength="24" value="${h(p.senha||"")}" autocomplete="off" spellcheck="false"></label><button class="go" type="submit"><b class="t">${p.sala_id?"Trocar":"Salvar sala"}</b></button></form>`;
  const cancela=mudar("cancelar","Cancelar partida",`Cancelar a partida das ${p.hora}? Ninguém ganha prêmio nem perde pontos.`);
  const blocoSala=`<section class="qst"><h3>${p.sala_id?"A sala está pronta":"Crie a sala da partida"}</h3><p>${p.sala_id?`Os times recebem o ID e a senha sozinhos às ${abre}. Depois é só esperar: às ${p.hora} você volta aqui e clica em quem ganhou.`:`Abra o ${h(nomeJogo(v.game))}, crie uma sala e escreva aqui o ID e a senha. Os times recebem sozinhos às ${abre}.`}</p>${sala}</section>`;
  if(!v.times.length)return topo(jogando?"":cancela,jogando?"Ninguém se inscreveu.":"Ainda sem times inscritos.")+(jogando?`<div class="seg">${segue}</div>`:fluxo+blocoSala);
  if(!jogando)return topo(cancela,`${plural(v.times.length,"time inscrito","times inscritos")}, ${v.times.filter(t=>t.naSala).length} na sala.`)+fluxo+blocoSala
    +`<ul class="tms">${v.times.map(t=>`<li class="${t.naSala?"on":""}">${id(t)}<em>${t.naSala?"Na sala":"Inscrito"}</em></li>`).join("")}</ul>`;
  return topo(cancela,`${plural(v.times.length,"time jogou","times jogaram")}. O campeão leva ${PREMIO}.`)
    +`<form class="res" method="post" action="/mediador/resultado" data-di-podio="${PREMIO}" data-n="${n}">${campos(session,v,o)}${["campeao","segundo","terceiro"].map(k=>`<input type="hidden" name="${k}">`).join("")}
      <div class="mon"><div class="qst" role="status"><h3 data-pergunta>Quem ganhou?</h3><p data-dica>Clique no time campeão.</p></div>
        ${palcoPodio(n,x=>`<button type="button" data-lugar="${x}" aria-label="${ordem(x)} lugar, vazio"><i aria-hidden="true">?</i></button>`,"esc-p")}
        <div class="fim-p"><button class="lk2" type="button" data-limpa hidden>Começar de novo</button><button class="go" type="submit" disabled><b class="t">Lançar resultado</b><span>Clique em quem ganhou</span></button></div></div>
      <div class="tcs">${v.times.map(t=>`<button type="button" class="tc" data-time="${t.id}" data-nome="${h(t.nome)}" aria-pressed="false">${id(t)}<em data-fica></em></button>`).join("")}</div></form>`
    +`<details class="sla"${p.sala_id?"":" open"}><summary>${p.sala_id?"Ver ou trocar o código da sala":"Essa partida começou sem código de sala. Preencha se os times ainda estão esperando."}</summary>${sala}</details>`;
}

function partidas(session,v){
  const D=v.dias.find(d=>d.dia===v.dia);
  const nav=v.dias.length>1?`<nav class="dsm" aria-label="Dias">${v.dias.map(d=>{const n=d.ps.filter(p=>p.pede).length;return `<a href="${base(v)}?dia=${d.dia}"${d.dia===v.dia?' aria-current="page"':""}>${semana(d.dia)} ${dataBR(d.dia)}${n?`<i>${n}</i>`:""}</a>`;}).join("")}</nav>`:"";
  // Cancelar o dia fica no fim, longe do trabalho de sempre: é raro e não tem volta.
  const cancelaDia=futuros(v).includes(v.dia)?`<form class="fds" method="post" action="/mediador/cancelar-dia" data-di-confirma="Cancelar o dia ${dataBR(v.dia)} inteiro? ${AVISO}">${campos(session,v)}<input type="hidden" name="dia" value="${v.dia}"><button class="lk2" type="submit">Cancelar o dia ${dataBR(v.dia)}</button></form>`:"";
  return `<div class="mdw">${nav}<nav class="mps" aria-label="Partidas de ${semana(v.dia)} ${dataBR(v.dia)}">${D.ps.map(p=>{const [k,t]=ESTADO(p,v.agora);return `<a href="${base(v)}?dia=${v.dia}&p=${p.id}"${p.id===v.partida.id?' aria-current="page"':""}><b class="t nu">${p.hora}</b><span><em class="${k}">${t}</em><small>${p.n} de ${di.VAGAS} times</small></span></a>`;}).join("")}</nav>
    <section class="mpt">${partida(session,v)}</section>${cancelaDia}</div>`;
}

/** Pontuação dos dias marcados juntos: a mesma conta do Resultado Final que os jogadores veem. */
function pontuacao(v){
  const quando=v.dias.map(d=>`${semana(d.dia)} ${dataBR(d.dia)}`).join(", ");
  return `<section class="mpt cls"><header><div><h2 class="t">Pontuação</h2><p>${quando}. Vale mais vitórias; empatou, mais 2º e depois mais 3º lugares.</p></div></header>${v.placar.length?`<table><thead><tr><th>Lugar</th><th>Time</th><th>Vitórias</th><th>2º</th><th>3º</th><th>Jogos</th><th>Prêmio</th></tr></thead><tbody>${v.placar.map(t=>`<tr${t.pos===1&&t.v?' class="c1"':""}><td class="nu">${t.pos}º</td><td><span class="tid">${escudo(t.guilda,t.nome)}<span><b>${h(t.nome)}</b></span></span></td>${[t.v,t.s,t.t,t.jogos].map(n=>`<td class="nu">${n}</td>`).join("")}<td class="nu">${reais(t.premio)}</td></tr>`).join("")}</tbody></table>`:`<p class="vz0">Ainda não tem resultado lançado. Assim que você lançar o primeiro, os times aparecem aqui.</p>`}</section>`;
}

function mediadorPage(session,v,{ver="",ok="",erro=""}={}){
  const qual=ver==="dias"||!v.dias.length?"dias":ver==="placar"?"placar":"partidas";
  const corpo=qual==="dias"?dias(session,v):qual==="placar"?pontuacao(v):partidas(session,v);
  return c.page({title:"Mediador do Diário",description:"Painel do mediador do Diário",motion:false,styles:["diario.css"],scripts:["ui/diario.js"],
    body:`<section class="di di-med" data-di data-di-med data-di-estado="${base(v)}/estado?dia=${h(v.dia||"")}&p=${v.partida?v.partida.id:""}" data-di-v="${di.versao(v)}" data-di-tela="" data-di-agora="${v.agora}">
      <div class="bg b-m"><img src="/images/jogo-el-rush-banner.webp" alt=""></div><canvas data-di-brasas aria-hidden="true"></canvas>
      <div class="palco"><header class="di-topo"><div><a class="back" href="/jogo/${h(v.game)}/diario?ver=modos">Ver o Diário ›</a><h1 class="t">Painel do mediador</h1></div>${abas(v,qual)}</header>${corpo}</div>${avisos(ok,erro)}</section>`});
}
module.exports={mediadorPage};

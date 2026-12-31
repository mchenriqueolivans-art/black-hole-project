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

/** A partida escolhida, em dois passos sempre à vista: 1 a sala, 2 o resultado com os pontos. Depois, o resumo. */
function partida(session,v){
  const p=v.partida,o={id:p.id},aberta=p.status==="aberta",jogando=v.agora>=p.inicio;
  const id=t=>`<span class="tid">${escudo(t.guilda,t.nome)}<span><b>${h(t.nome)}</b><small>${h(t.jogadores.join(", "))}</small></span></span>`;
  const mudar=(rota,texto,aviso)=>`<form method="post" action="/mediador/${rota}" data-di-confirma="${aviso}">${campos(session,v,o)}<button class="lk2" type="submit">${texto}</button></form>`;
  const topo=(t,s)=>`<header><div><h2 class="t">Partida ${p.numero}, às ${p.hora}</h2><p>${s}</p></div>${t}</header>`;
  if(v.joga)return topo("","Você joga essa partida.")+`<p class="vz0">Quem joga não media: outro mediador abre a sala e lança o resultado.</p>`;
  if(!aberta){
    const l=v.times.filter(t=>t.lugar).sort((a,b)=>a.lugar-b.lugar);
    return topo(mudar("corrigir",p.status==="cancelada"?"Reabrir partida":"Corrigir resultado",p.status==="cancelada"?"Reabrir essa partida?":`Corrigir o resultado? O prêmio de ${PREMIO} sai da carteira do time até você lançar de novo.`),p.status==="cancelada"?"Partida cancelada, ninguém ganha nem perde pontos.":"Resultado lançado e prêmio pago.")
      +(l.length?`<ol class="pod">${l.map(t=>`<li class="c${t.lugar}"><i>${t.lugar}º</i>${id(t)}<em>${t.lugar===1?"+ "+PREMIO:"Não perde pontos"}</em></li>`).join("")}</ol>`:"")
      +(p.status==="finalizada"&&l.length<Math.min(3,v.times.length)?`<p class="vz0">Faltou marcar ${l.length<2?"o 2º e o 3º":"o 3º"} lugar. Use Corrigir resultado para completar.</p>`:"");
  }
  const sala=`<form class="fs" method="post" action="/mediador/sala">${campos(session,v,o)}<label><span>ID da sala</span><input name="sala" required maxlength="32" value="${h(p.sala_id||"")}" autocomplete="off" spellcheck="false"></label><label><span>Senha</span><input name="senha" required maxlength="24" value="${h(p.senha||"")}" autocomplete="off" spellcheck="false"></label><button class="go" type="submit"><b class="t">${p.sala_id?"Trocar":"Abrir sala"}</b></button></form>`;
  const passo=(n,t,s,corpo)=>`<section class="pas-m"><h3><i>${n}</i>${t}</h3><p>${s}</p>${corpo}</section>`;
  const abre=new Date(p.inicio-di.ABRE_MS-3*3600000).toISOString().slice(11,16);
  const passoSala=passo(1,"Código e senha da sala",p.sala_id?(jogando?"Os times já estão vendo.":`Salvos. Os times veem às ${abre}.`):jogando?"Falta preencher: os times estão esperando.":`Crie a sala no El Rush e cole aqui. Os times veem às ${abre}.`,sala);
  const cancela=mudar("cancelar","Cancelar partida",`Cancelar a partida das ${p.hora}? Ninguém ganha prêmio nem perde pontos.`);
  if(!v.times.length)return topo(jogando?"":cancela,jogando?"Ninguém se inscreveu.":"Ainda sem times inscritos.")+(jogando?"":passoSala);
  if(!jogando)return topo(cancela,`${plural(v.times.length,"time inscrito","times inscritos")}, ${v.times.filter(t=>t.naSala).length} na sala.`)+passoSala
    +passo(2,"Resultado e pontuação",`Libera às ${p.hora}, quando a partida começa. Aqui você marca o campeão, o 2º e o 3º.`,"")+`<ul class="tms">${v.times.map(t=>`<li class="${t.naSala?"on":""}">${id(t)}<em>${t.naSala?"Na sala":"Inscrito"}</em></li>`).join("")}</ul>`;
  const cel=(t,k,n)=>`<label class="rd r${n}"><input type="radio" name="${k}" value="${t.id}"><span aria-hidden="true">${n}º</span><span class="so">${h(t.nome)} em ${n}º lugar</span></label>`;
  return topo(cancela,p.sala_id?"Partida rolando ou esperando o resultado.":"A partida começou sem código de sala.")+passoSala
    +passo(2,"Resultado e pontuação",`O campeão leva ${PREMIO} e +${PONTOS} no rank. 2º e 3º não perdem. O resto perde ${PONTOS}, a partir do Prata.`,`<form class="res" method="post" action="/mediador/resultado" data-di-podio="${PREMIO}">${campos(session,v,o)}<ul class="tms">${v.times.map(t=>`<li data-nome="${h(t.nome)}">${id(t)}<em class="pts" data-pts data-pts-de="-${PONTOS}" title="Pontos no rank">-${PONTOS}</em><div class="rds">${cel(t,"campeao",1)}${cel(t,"segundo",2)}${cel(t,"terceiro",3)}</div></li>`).join("")}</ul>
      <button class="go" type="submit" disabled><b class="t">Lançar resultado</b><span>Escolha o campeão</span></button></form>`);
}

function partidas(session,v){
  const D=v.dias.find(d=>d.dia===v.dia);
  const nav=v.dias.length>1?`<nav class="dsm" aria-label="Dias">${v.dias.map(d=>{const n=d.ps.filter(p=>p.pede).length;return `<a href="${base(v)}?dia=${d.dia}"${d.dia===v.dia?' aria-current="page"':""}>${semana(d.dia)} ${dataBR(d.dia)}${n?`<i>${n}</i>`:""}</a>`;}).join("")}</nav>`:"<span></span>";
  const dias=`<div class="dst">${nav}${futuros(v).includes(v.dia)?`<form method="post" action="/mediador/cancelar-dia" data-di-confirma="Cancelar o dia ${dataBR(v.dia)} inteiro? ${AVISO}">${campos(session,v)}<input type="hidden" name="dia" value="${v.dia}"><button class="dsl" type="submit">Cancelar o dia ${dataBR(v.dia)}</button></form>`:""}</div>`;
  return `<div class="mdw">${dias}<div class="md2"><nav class="mps" aria-label="Partidas de ${semana(v.dia)} ${dataBR(v.dia)}">${D.ps.map(p=>{const [k,t]=ESTADO(p,v.agora);return `<a href="${base(v)}?dia=${v.dia}&p=${p.id}"${p.id===v.partida.id?' aria-current="page"':""}><b class="t nu">${p.hora}</b><span><em class="${k}">${t}</em><small>${p.n} de ${di.VAGAS} times</small></span></a>`;}).join("")}</nav>
    <section class="mpt">${partida(session,v)}</section></div></div>`;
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

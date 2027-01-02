"use strict";
/* Telas do Diário (dono, 30 Dez 2026). Regras e prêmio em src/diario.js. Uma tela por vez, sem faixa de horários embaixo
 * (dono: "muita poluição"): modos, tela de espera do time, inscrição, sala aberta, valendo e resultado. */
const c=require("./index");
const {html:h,money}=require("../../src/security");
const di=require("../../src/diario");

const reais=v=>money(v).replace(",00","");
const PREMIO=reais(di.PREMIO_CENTS),PARTE=money(Math.floor(di.PREMIO_CENTS/di.POR_SQUAD));
const ARTE=[1,4,5,3];
const plural=(n,um,varios)=>`${n} ${n===1?um:varios}`;
const {assetUrl}=require("../../src/static-assets");
const img=n=>`<img src="/images/diario-p${n}.webp" alt="" decoding="sync" fetchpriority="high">`;
const cadeado=`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="4" y="10" width="16" height="11"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>`;
const certo=`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" aria-hidden="true"><path d="m4 12 6 6L20 6"/></svg>`;
const campos=(session,v,o={})=>[["csrf",session.csrf],["jogo",v.game],...Object.entries(o)].map(([k,x])=>`<input type="hidden" name="${k}" value="${h(x)}">`).join("");
const contagem=ate=>`<span class="t nu" data-di-ate="${Number(ate)}">--:--</span>`;
const botao=(t,s,extra="")=>`<button class="go" type="submit"${extra}><b class="t">${t}</b><span>${s}</span></button>`;

/** Os quatro jogadores. f(jogador) devolve [classe, texto]; `tira` põe o X vermelho pequeno do líder. */
function lugares(js,f,tira=false){
  return `<div class="sq">${js.map((j,i)=>{const [k,t]=f(j);return `<div class="pl${j.capitao?" cap":""} ${k}">${img(ARTE[i%4])}${tira&&!j.eu?xis(j):""}<div><b class="t">${h(j.name||"Jogador")}</b><small>${t}</small></div></div>`;}).join("")}</div>`;
}
const xis=j=>`<button class="xis" type="submit" form="di-tira" name="alvo" value="${h(j.id)}" title="Remover ${h(j.name)}" aria-label="Remover ${h(j.name)} do time">×</button>`;
const formTira=(session,v)=>`<form method="post" action="/diario/squad/remover" id="di-tira"${v.marcado?` data-di-confirma="Tirar esse jogador? O time sai dos horários que ainda não abriram."`:""}>${campos(session,v)}</form>`;
const topo=(esq,dir="")=>`<header class="di-topo">${esq}${dir}</header>`;
const horarios=v=>`<a class="back" href="/jogo/${h(v.game)}/diario?ver=horarios">‹ Horários</a>`;
const dataBR=d=>d.slice(8,10)+"/"+d.slice(5,7);
const semana=d=>["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"][new Date(d+"T00:00Z").getUTCDay()];
const lista=l=>l.length>1?l.slice(0,-1).join(", ")+" e "+l.at(-1):l.join("");
const avisos=(ok,erro)=>erro?`<p class="aviso err" role="alert" data-di-aviso>${h(ok?ok+" "+erro:erro)}</p>`:ok?`<p class="aviso" role="status" data-di-aviso>${h(ok)}</p>`:"";
const proxima=v=>`<div class="nx">${v.proxima?"Próxima partida em"+contagem(v.proxima):`Próxima partida<span class="t">Em breve</span>`}</div>`;
/**
 * Entrada do Diário (dono, 31 Dez 2026: refeita do zero, vidro e premium). A arte do squad ocupa a tela inteira e um
 * painel de vidro só diz o que é e quando joga. Sem dia marcado pelo mediador não há como entrar.
 */
function modos(v,media=false){
  const jogo=`/jogo/${h(v.game)}/diario`,aberto=Boolean(v.dia);
  const quando=v.dias.length?`${v.dias.length>1?"Dias":"Dia"} ${lista(v.dias.map(d=>`${semana(d)} ${dataBR(d)}`))}, a partir das 16h.`:"Os próximos dias ainda vão ser marcados.";
  const fato=(n,t)=>`<div><b>${n}</b><span>${t}</span></div>`;
  const breve=n=>`<li>${n}<span>${cadeado}Em breve</span></li>`;
  return `<header class="ent-topo"><h1>Diário</h1><ul class="vid ent-modos" aria-label="Modos"><li class="on" aria-current="true">Squad</li>${breve("Duo")}${breve("Solo")}</ul>${media?`<a class="ent-med" href="/jogo/${h(v.game)}/mediador">Painel do mediador</a>`:""}<button class="ent-ver" type="button" data-di-rever hidden>Ver abertura</button></header>
    <section class="vid ent" aria-label="Diário Squad">
      <div class="ent-q"><h2>Squad</h2><p>${quando}</p>${v.temFinal?`<a class="vf" href="${jogo}?ver=final">Ver o resultado final ›</a>`:""}</div>
      <div class="ent-f">${fato(PREMIO,"por vitória")}${fato(di.HORAS.length,"partidas por dia")}${fato("Grátis","a inscrição")}</div>
      <div class="ent-a">${aberto?`${v.proxima?`<p>Próxima partida em <b class="nu" data-di-ate="${Number(v.proxima)}">--:--</b></p>`:""}<a class="ent-b" href="${jogo}?ver=horarios">Entrar</a>`:`<span class="ent-l">${cadeado}Em breve</span>`}</div>
    </section>`;
}

/**
 * Tela de espera: a sala do time do campeonato no launcher (web/sala-lobby.css), com o nome do time e os quatro jogadores.
 * O líder puxa a guilda no "+"; ninguém precisa aceitar.
 */
function espera(session,v,{puxar=false}={}){
  const s=v.squad,cap=!s||s.capitao,ms=s?s.membros:[{id:session.userId,name:session.username||"Você",eu:true,capitao:true}];
  const falta=di.POR_SQUAD-ms.length,g=cap&&s?di.daGuilda(session.userId):null;
  const nome=!cap?`<h1 class="t">Time <i>·</i> ${h(s.nome)}</h1>`:`<form class="nome" id="di-nf" method="post" action="/diario/squad">${campos(session,v)}<h1 class="t"><label for="di-nome">Time <i>·</i></label></h1><input class="t" id="di-nome" name="nome" value="${h(s?s.nome:"")}" required minlength="2" maxlength="20" size="${s?Math.max(4,s.nome.length):12}" autocomplete="off" spellcheck="false" placeholder="Nome do time"${s?"":" autofocus"}>${s?`<button class="salva" type="submit" hidden>Salvar</button>`:""}</form>`;
  const cards=ms.map((j,i)=>`<div class="vg${j.capitao?" lid":""}">${img(ARTE[i])}${cap&&!j.eu?xis(j):""}<div><small>${j.capitao?"Líder":"Titular "+(i+1)}</small><b class="t">${h(j.name||"Jogador")}</b><span class="pr">Pronto</span></div></div>`);
  for(let i=ms.length;i<di.POR_SQUAD;i++)cards.push(cap?`<button class="vg vz${i===ms.length?" px":""}" ${s?`type="button" data-di-abre`:`type="submit" form="di-nf"`}><i>+</i><b class="t">Puxar jogador</b></button>`:`<div class="vg vz"><i></i><b class="t">Vaga livre</b></div>`);
  const pe=!s?`<button class="conf" type="submit" form="di-nf"><b class="t">Criar time</b><span>Escreva o nome lá em cima e puxe a guilda</span></button>`
    :!cap?`<button class="conf" type="button" disabled><b class="t">Esperando o líder</b><span>É ele quem escolhe os horários</span></button>`
    :falta?`<button class="conf" type="button" data-di-abre><b class="t">Puxar jogador</b><span>Falta${falta>1?"m":""} ${falta} para completar o time</span></button>`
    :`<a class="conf" href="/jogo/${h(v.game)}/diario?ver=horarios"><b class="t">Confirmar time</b><span>Escolher os horários</span></a>`;
  const E={time:"No time",ocupado:"Em outro time"};
  const lista=g?`<dialog class="dlg" data-di-dlg${puxar&&falta?" data-di-ja":""} aria-labelledby="di-dt"><form method="dialog"><button class="fecha" aria-label="Fechar">×</button></form>
    <h2 class="t" id="di-dt">${g.guilda?"Puxar da "+h(g.guilda):"Você ainda não tem guilda"}</h2>
    ${!g.guilda?`<p>O time é montado com jogadores da sua guilda. Crie uma guilda ou entre em uma na aba Guilda.</p>`:`<p>${falta?`Falta${falta>1?"m":""} ${falta}. Quem você escolher entra na hora, sem precisar aceitar.`:"O time está completo."}</p>
    ${g.pessoas.length>6?`<input type="search" data-di-busca placeholder="Procurar jogador" aria-label="Procurar jogador" autocomplete="off">`:""}
    ${g.pessoas.length?`<form method="post" action="/diario/squad/puxar"><ul>${g.pessoas.map(p=>`<li data-n="${h(String(p.name).toLowerCase())}">${p.avatar?`<img src="${h(p.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:`<span class="av" aria-hidden="true">${h(String(p.name).slice(0,1).toUpperCase())}</span>`}<b>${h(p.name)}</b>${E[p.estado]?`<small>${E[p.estado]}</small>`:falta?`<button name="alvo" value="${h(p.id)}" type="submit">Puxar</button>`:""}</li>`).join("")}</ul>${campos(session,v)}</form>`:`<p>Só você está na guilda. Chame a galera pela aba Guilda.</p>`}`}</dialog>`:"";
  return `<header class="et"><a class="back" href="/jogo/${h(v.game)}/diario?ver=modos">‹ Voltar aos modos</a>${nome}${s?`<button class="deixa" type="submit" form="di-deixa">${cap?"Desfazer time":"Sair do time"}</button>`:""}</header>
    <div class="vgs">${cards.join("")}</div><div class="pe">${pe}</div>${lista}
    ${s?formTira(session,v)+`<form method="post" action="/diario/squad/sair" id="di-deixa" data-di-confirma="${cap?"Desfazer o time? Ele sai dos horários que ainda não abriram.":"Sair do time? Ele sai dos horários que ainda não abriram."}">${campos(session,v)}</form>`:""}`;
}

function inscricao(session,v,dia){
  // Dá para se inscrever em qualquer dia marcado; a tela mostra um por vez.
  if(v.dias.includes(dia)&&dia!==v.dia)v={...v,dia,horarios:di.horariosDe(session.userId,v.game,dia)};
  const s=v.squad,cap=s.capitao;
  const jogo=`/jogo/${h(v.game)}/diario`;
  const pode=x=>!x.inscrito&&!x.lotado&&(x.fase==="aberta"||x.fase==="sala");
  const livres=v.horarios.filter(pode).length,ja=v.horarios.filter(x=>x.inscrito&&(x.fase==="aberta"||x.fase==="sala")).length;
  const libera=cap;
  const cartao=x=>{
    const topoH=t=>`<span class="r"><span>Partida ${x.numero}</span>${t}</span><b class="t hr nu">${x.hora}</b>`;
    const cheios=`<span>${x.n} de ${di.VAGAS} squads</span>`,barra=`<progress max="${di.VAGAS}" value="${x.n}" aria-hidden="true"></progress>`;
    if(x.fase==="encerrada"||(x.fase==="valendo"))return `<div class="h ${x.fase==="valendo"?"ago":"pas"}">${topoH(`<span class="tag">${x.status==="cancelada"?"Cancelada":x.fase==="valendo"?"Agora":"Encerrada"}</span>`)}<span class="r">${cheios}</span></div>`;
    if(x.inscrito)return `<div class="h ja">${topoH(`<span class="tag">Inscrito</span>`)}<span class="r">${cheios}${cap&&x.fase==="aberta"?`<button class="sair" type="submit" form="di-sair-${x.id}">Sair</button>`:""}</span>${barra}</div>`;
    if(x.lotado)return `<div class="h pas">${topoH(`<span class="tag">Lotada</span>`)}<span class="r">${cheios}</span></div>`;
    return `<label class="h"><input type="checkbox" name="id" value="${x.id}"${libera?"":" disabled"}>${topoH(`<span class="bx">${certo}</span>`)}<span class="r">${cheios}</span>${barra}</label>`;
  };
  const time=lugares(s.membros,j=>["",j.capitao?"Líder":"Pronto"],cap);
  const [t,sub]=!livres?(ja?["Time inscrito","Nos vemos na partida"]:["Sem horário livre",v.dias.length>1?"Veja o outro dia":"Os próximos dias ainda vão ser marcados"])
    :!cap?[ja?"Time inscrito":"Esperando o líder","Só o líder marca os horários"]:["Inscrever time",ja?"Marque outro horário para jogar mais":"Marque um ou mais horários"];
  const volta=v.partida?`<a class="go volta" href="${jogo}"><b class="t">${v.tela==="resultado"?"Ver o resultado":"Voltar para a partida"}</b><span>Partida ${v.partida.numero}, às ${v.partida.hora}</span></a>`:proxima(v);
  return topo(`<div><a class="back" href="${jogo}?ver=time">‹ Voltar ao time</a><h1 class="t">Diário Squad</h1></div>`,volta)+`<form class="insc" method="post" action="/diario/inscrever" id="di-insc">${campos(session,v,{dia:v.dia})}</form><div class="insc" data-di-livres="${libera?livres:0}">
    <div class="col"><h2 class="t">${h(s.nome)}</h2>${time}</div>
    <div class="col"><div class="hh">${v.dias.length>1?`<nav class="abs" aria-label="Escolher o dia">${v.dias.map(d=>`<a href="${jogo}?ver=horarios&dia=${d}"${d===v.dia?' aria-current="page"':""}>${semana(d)} ${dataBR(d)}</a>`).join("")}</nav>`:`<h2 class="t">Horários de ${semana(v.dia)} ${dataBR(v.dia)}</h2>`}${libera&&livres>1?`<button class="all" type="button" data-di-todos>Marcar todos</button>`:""}</div><div class="hs">${v.horarios.map(cartao).join("").replace(/<input type="checkbox"/g,'<input type="checkbox" form="di-insc"')}</div></div>
    <div class="bar"><div class="pz"><b class="t">${PREMIO}</b><div><b>para o squad em cada vitória</b><span>${ja?`Inscrito em ${plural(ja,"partida","partidas")}. A sala abre aqui 10 minutos antes.`:`Cai na carteira, ${reais(di.PREMIO_CENTS/di.POR_SQUAD)} para cada jogador.`}</span></div></div>
      ${botao(t,sub,` form="di-insc" data-di-go${libera&&livres?"":" disabled"}`)}</div></div>
    ${v.horarios.filter(x=>x.inscrito&&x.fase==="aberta").map(x=>`<form method="post" action="/diario/sair" id="di-sair-${x.id}">${campos(session,v,{id:x.id,dia:v.dia})}</form>`).join("")}
    ${cap?formTira(session,v):""}`;
}

function sala(session,v){
  const p=v.partida,n=p.squads.filter(s=>s.naSala).length;
  const copia=(rot,val)=>`<button class="cd" type="button" data-di-copia="${h(val)}"><span><small>${rot}</small><b class="t nu">${h(val)}</b></span><u>Copiar</u></button>`;
  const pronta=p.salaId&&p.senha,ab=p.aberta;
  return topo(`<div>${horarios(v)}<h1 class="t">${ab?"A sala abriu":"Próxima sala"}</h1><p>Diário Squad, partida ${p.numero}, às ${p.hora}</p></div>`)+`<div class="pt"><div class="col">
    <div><b class="t rel nu" data-di-ate="${p.inicio}">--:--</b><p class="lead"><b>para a partida começar.</b> ${!ab?`Fique por aqui: a sala abre às ${abre(p.hora)} e o líder confirma o time.`:`Mande o ID e a senha para o seu time e entrem no El Rush. Quem não entrar a tempo perde a partida.`}</p></div>
    ${pronta?`<div class="cod">${copia("ID da sala",p.salaId)}${copia("Senha",p.senha)}<button class="cd tudo" type="button" data-di-copia="${h(`Diário ${p.hora}, time ${p.squads.find(x=>x.meu).nome}. ID da sala: ${p.salaId} Senha: ${p.senha}`)}"><b>Mensagem pronta para mandar ao time</b><u>Copiar</u></button></div>`:`<div class="espera"><b>${ab?"O mediador está criando a sala.":`A sala abre às ${abre(p.hora)}.`}</b> O ID e a senha aparecem aqui sozinhos.</div>`}
    <form method="post" action="/diario/na-sala">${campos(session,v,{id:p.id})}${p.naSala?botao("Time na sala","A partida começa às "+p.hora," disabled"):!p.lider?botao("Esperando o líder","Ele confirma quando o time entrar"," disabled"):botao("Entramos na sala",pronta?"Confirme quando os 4 estiverem dentro":ab?"Libera quando o ID e a senha aparecerem":"Libera às "+abre(p.hora),pronta?"":" disabled")}</form></div>
    <div class="col"><h2 class="t">Seu time</h2>${lugares(p.jogadores,j=>ab&&p.naSala?["dentro","Na sala"]:["",j.capitao?"Líder":"Titular"])}
    <h2 class="t">${ab?`${n} de ${plural(p.squads.length,"squad","squads")} na sala`:plural(p.squads.length,"squad inscrito","squads inscritos")}</h2><div class="bd">${p.squads.map(s=>`<div class="${s.meu?"eu":ab&&s.naSala?"":"no"}">${h(s.nome)}</div>`).join("")}</div></div></div>`;
}

/** Partida iniciada no estilo de lobby (print do dono): foto do perfil, nick e rank de cada um, você em destaque, e o tempo até a próxima. */
const abre=hora=>`${Number(hora.slice(0,2))-1}:50`;
const pontaCard=`<svg class="pt-l" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M.4 0V84L50 99.6 99.6 84V0"/><path d="M7 48V80L50 93.6 93 80V48"/></svg>`;
/** Os quatro cards do lobby, você em destaque. */
function cartas(p,status){
  const eu=p.jogadores.find(j=>j.eu),outros=p.jogadores.filter(j=>!j.eu),ordem=[outros[0],eu,...outros.slice(1)].filter(Boolean);
  const card=j=>`<div class="lb${j.eu?" eu":""}"><div class="ft">${j.foto?`<img src="${h(j.foto)}" alt="" decoding="sync">`:img(ARTE[p.jogadores.indexOf(j)%4])}</div>${j.eu?"":pontaCard}
    <div class="qm"><span class="ep">${status}</span><b>${h(j.nick||j.name||"Jogador")}</b><small>${j.capitao?"Líder":"Titular"}${j.idJogo?` · ID ${h(j.idJogo)}`:""}</small>${j.pro?`<span class="pro">Jogador profissional</span>`:""}</div>
    <div class="rk e-${j.elo.key}"><img src="${assetUrl(j.elo.icone)}" alt="" decoding="sync"><p><b>${h(j.elo.name)}</b><small>${h(j.elo.texto)}</small><progress max="100" value="${j.elo.pct}" aria-hidden="true"></progress></p></div></div>`;
  return `<div class="lbs">${ordem.map(card).join("")}</div>`;
}
function valendo(v){
  const p=v.partida,prox=v.horarios.find(x=>x.hoje&&x.inscrito&&(x.fase==="aberta"||x.fase==="sala")),livre=v.horarios.some(x=>x.hoje&&!x.inscrito&&!x.lotado&&x.fase==="aberta");
  return `<header class="lt"><div>${horarios(v)}<span class="vivo"><i></i>Ao vivo</span></div>
    <div class="lm"><p><b class="nu" data-di-desde="${p.inicio}">00:00</b>de partida</p><h1 class="t" aria-label="Partida ${p.numero}"><span>${p.numero}</span></h1><p><b>${plural(p.squads.length,"squad","squads")}</b>valendo ${PREMIO}</p></div></header>
    ${cartas(p,"Em partida")}
    <div class="lp">${prox?`<div class="rel2"><span>Próxima partida em</span><b class="t nu" data-di-ate="${prox.inicio}">--:--</b></div><p>A sala abre às ${abre(prox.hora)}. Quando esta partida acabar, você volta para ela.</p>`
      :livre?`<a class="rel2" href="/jogo/${h(v.game)}/diario?ver=horarios"><b class="t">Jogar mais uma</b></a><p>Seu time não está em outra partida hoje.</p>`:`<p>Esta é a última partida do seu time hoje.</p>`}</div>`;
}

/** Escudo da guilda (sem logo: a tag; sem guilda: as iniciais do time). */
const escudo=(g,time,k="")=>`<span class="esc ${k}"><span class="t" aria-hidden="true">${h(g?String(g.tag||g.nome).slice(0,4):String(time).slice(0,2))}</span>${g&&g.logo?`<img src="${h(g.logo)}" alt="Logo da guilda ${h(g.nome)}" decoding="sync">`:""}</span>`;
const daGuilda=g=>/^guilda\b/i.test(g.nome)?h(g.nome):"Guilda "+h(g.nome);
const letras=t=>`<h1 class="t gl" aria-label="${t}">${[...t].map(x=>`<span aria-hidden="true">${x}</span>`).join("")}</h1>`;
const foto=(j,i)=>j.foto?`<img src="${h(j.foto)}" alt="" decoding="sync">`:img(ARTE[i%4]);
/** Vitória (dono, 30 Dez 2026): o troféu e o dourado ficam; entram a logo e o nome da guilda e o nome do time, com animação. */
function vitoria(p,seguir){
  const g=p.guilda;
  return `<div class="vit">${escudo(g,p.time,"gr")}
    <div class="tm"><b class="t">${h(p.time)}</b>${g?`<span>${daGuilda(g)}</span>`:""}</div>
    ${letras("Vitória")}
    <p class="pg"><b class="t">+ <span class="nu" data-di-soma="${di.PREMIO_CENTS/100}">${PREMIO}</span></b><span>${reais(di.PREMIO_CENTS/di.POR_SQUAD)} na carteira de cada jogador</span></p>
    <div class="vcs">${p.jogadores.map((j,i)=>`<div class="vc${j.eu?" eu":""}">${foto(j,i)}<div><b class="t">${h(j.nick||j.name||"Jogador")}</b><small class="e-${j.elo.key}"><img src="${assetUrl(j.elo.icone)}" alt="">${h(j.elo.name)}</small><em>+ ${PARTE}</em></div></div>`).join("")}</div>
    <div class="ac">${seguir}</div></div>`;
}

const CASA={1:["c1","1º","Venceu"],2:["c2","2º","2º lugar"],3:["c3","3º","3º lugar"],j:["cj","","Jogou"],f:["cf","–","Faltou"],"":["cn","","Não estava inscrito"]};
/** Resultado Final: campeão à esquerda, no troféu; à direita todos os times, partida por partida. */
function final(v,f,dia){
  const base=`/jogo/${h(v.game)}/diario`,n=Number(dia),um=f.dias[n-1],q=um||(f.total?null:f.dias[0]),r=q||f.total,num=q?f.dias.indexOf(q)+1:0;
  const abas=f.total?`<nav class="abs" aria-label="Escolher o dia">${f.dias.map((d,i)=>`<a href="${base}?ver=final&dia=${i+1}"${num===i+1?' aria-current="page"':""}>Dia ${d.n}</a>`).join("")}<a href="${base}?ver=final"${num?"":' aria-current="page"'}>Total</a></nav>`:"";
  const sub=q?(f.de>1?`Dia ${q.n} de ${f.de}, `:"")+`${semana(q.dia)} ${dataBR(q.dia)}`:`Os ${f.dias.length} dias somados`,lid=r.times.filter(t=>t.pos===1&&t.v),c1=lid[0];
  const vit=n=>plural(n,"vitória","vitórias"),tot=r.partidas.length>di.HORAS.length;
  const camp=!c1?`<p class="pg"><b class="t">Sem campeão</b></p>`:lid.length>1
    ?`<div class="ems">${lid.slice(0,3).map(t=>escudo(t.guilda,t.nome,"gr")).join("")}</div><p class="cz">Empate na liderança</p><div class="tm"><b class="t">${lid.slice(0,3).map(t=>h(t.nome)).join(" <i>e</i> ")}${lid.length>3?` <i>e mais ${lid.length-3}</i>`:""}</b></div><p class="pg"><b class="t">${vit(c1.v)}</b><span>${reais(c1.premio)} para cada time</span></p>`
    :`${escudo(c1.guilda,c1.nome,"gr")}<p class="cz">${q?"Campeão do dia":"Campeão do Diário"}</p><div class="tm"><b class="t">${h(c1.nome)}</b>${c1.guilda?`<span>${daGuilda(c1.guilda)}</span>`:""}</div>
      <p class="pg"><b class="t">${vit(c1.v)}</b><span>${reais(c1.premio)} em prêmios</span></p><div class="crs">${r.craques.map((j,i)=>`<div>${foto(j,i)}<b>${h(j.nick||j.name||"Jogador")}</b></div>`).join("")}</div>`;
  const casa=(x,i)=>{const [k,t,d]=CASA[x];return `<td class="cs ${k}${tot&&i===di.HORAS.length?" dv":""}" title="${d}"><i>${t}</i><span class="so">${d}</span></td>`;};
  const linha=t=>`<tr class="${t.pos===1&&t.v?"p1":""}${t.meu?" meu":""}"><td class="t ps">${t.pos}º</td><th scope="row"><span>${escudo(t.guilda,t.nome)}<span><b>${h(t.nome)}</b><small>${t.meu?"Seu time":t.guilda?h(t.guilda.nome):"Sem guilda"}</small></span></span></th>${t.casas.map(casa).join("")}<td class="t vt nu">${t.v}</td><td class="pm nu">${t.premio?reais(t.premio):"–"}</td></tr>`;
  const cab=tot?f.dias.map((d,i)=>`<th scope="colgroup" colspan="${di.HORAS.length}"${i?' class="dv"':""}>Dia ${d.n}</th>`).join(""):r.partidas.map(p=>`<th scope="col">${h(p.hora.slice(0,2))}h</th>`).join("");
  return `<div class="cmp">${camp}</div><div class="tab"><header><div><h1 class="t">Resultado final</h1><p>${sub}. ${plural(r.times.length,"time","times")}, <b>${reais(r.pago)}</b> em prêmios.</p></div>${abas}</header>
    <div class="rol" tabindex="0" role="region" aria-label="Classificação dos times"><table class="${tot?"doze":""}"><thead><tr><th scope="col"><span class="so">Posição</span></th><th scope="col">Time</th>${cab}<th scope="col">Vitórias</th><th scope="col">Prêmio</th></tr></thead><tbody>${r.times.map(linha).join("")}</tbody></table></div>
    <footer><p>${q&&q.n<f.de?"O próximo dia de Diário soma com este.":"Empatou em vitórias? Vale quem teve mais 2º lugar, depois mais 3º."}</p><a class="go" href="${base}?ver=modos"><b class="t">Voltar ao Diário</b></a></footer></div>`;
}

function resultado(session,v){
  const p=v.partida,s=v.squad;
  const ins=v.horarios.find(x=>x.hoje&&x.inscrito&&(x.fase==="aberta"||x.fase==="sala"));
  const livre=s&&s.capitao&&s.membros.length===di.POR_SQUAD&&v.horarios.find(x=>x.hoje&&!x.inscrito&&!x.lotado&&(x.fase==="aberta"||x.fase==="sala"));
  const seguir=ins?`<form method="post" action="/diario/visto" data-di-auto="15">${campos(session,v,{id:p.id})}${botao("Ir para a próxima sala",`Partida ${ins.numero}, às ${ins.hora}`)}</form>`
    :v.terminou?`<form method="post" action="/diario/visto" data-di-auto="15">${campos(session,v,{id:p.id})}${botao("Resultado final","Todas as partidas de hoje acabaram")}</form>`
    :livre?`<form method="post" action="/diario/inscrever">${campos(session,v,{id:livre.id,visto:p.id})}${botao("Jogar mais uma",`Inscrever o time às ${livre.hora}, grátis`)}</form>`
    :`<form method="post" action="/diario/visto">${campos(session,v,{id:p.id})}${v.dia?botao("Continuar","Ver os horários"):botao("Continuar","Voltar ao Diário")}</form>`;
  return p.venceu?vitoria(p,seguir)
    :`<header class="der"><h1 class="t">Não foi dessa vez</h1><p>Campeão da partida ${p.numero}: <b>${h(p.campeao)}</b></p></header>${cartas(p,"Eliminado")}<div class="lp">${seguir}</div>`;
}

function diarioPage(session,v,{ver="",dia="",ok="",erro="",puxar=false}={}){
  const cheio=v.squad&&v.squad.membros.length===di.POR_SQUAD;
  // Sem o time completo não há o que inscrever: a tela de espera vem antes dos horários.
  const f=ver==="final"||(!ver&&v.tela==="final")?v.final||di.resultadoFinal(session.userId,v.game):null;
  // Sem dia marcado pelo mediador, montar time e inscrição ficam fechados: só os modos, bloqueados.
  if(!v.dia&&(ver==="time"||ver==="horarios"))ver="modos";
  const qual=f?"final":ver==="final"?v.tela||"modos":ver==="horarios"?(cheio?"horarios":"time"):ver==="modos"||ver==="time"?ver:v.tela||"modos";
  const venceu=qual==="resultado"&&v.partida.venceu;
  const [fundo,corpo]=qual==="final"?["w",final(v,f,dia)]:qual==="modos"?["v",modos(v,di.podeMediar(session.userId))]:qual==="time"?["t",espera(session,v,{puxar})]:qual==="horarios"?["m",inscricao(session,v,dia)]:qual==="sala"?["s",sala(session,v)]
    :qual==="valendo"?["t",valendo(v)]:[v.partida.venceu?"w":"t",resultado(session,v)];
  const arte={v:"diario-tiroteio",t:"heroi-el-rush",m:"jogo-el-rush-banner",s:"jogo-el-rush-banner",w:"gloria-trofeu"}[fundo];
  const derrota=qual==="resultado"&&!v.partida.venceu;
  return c.page({title:"Diário",description:"Diário do El Rush: partidas de squad todo dia",bare:true,motion:false,styles:["diario.css"],scripts:[...(qual==="modos"?["ui/diario-abertura.js"]:[]),"ui/diario.js"],
    body:`<section class="di di-${qual}${qual==="valendo"||derrota?" di-lobby":""}${derrota?" di-derrota":""}${venceu||qual==="final"?" di-ouro":""}${venceu?" di-vitoria":""}" data-di${qual==="modos"?` data-di-abertura="${assetUrl("media/diario-abertura.mp4")}"`:""} data-di-estado="/jogo/${h(v.game)}/diario/estado" data-di-v="${di.versao(v)}" data-di-tela="${h(v.tela)}" data-di-agora="${v.agora}">
      <div class="bg b-${fundo}"><img src="/images/${arte}.webp" alt="">${fundo==="w"?`<img class="luz" src="/images/${arte}.webp" alt="">`:""}${fundo==="v"?`<video data-di-filme="/media/diario-tiroteio.mp4" muted loop playsinline disablepictureinpicture tabindex="-1" aria-hidden="true"></video>`:""}</div><canvas data-di-brasas aria-hidden="true"></canvas><div class="palco">${corpo}</div>${avisos(ok,erro)}</section>`});
}
module.exports={diarioPage,escudo,reais,plural,dataBR,semana,campos,avisos};

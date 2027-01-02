"use strict";
/*
 * Jogadores no painel (dono, 27 Dez 2026): lista com busca e filtros e o perfil completo de cada jogador (dinheiro,
 * win rate, convites, alertas de fraude e o que dá para fazer com ele). Mesmo visual do Financeiro (financeiro.css e
 * ui/financeiro.js: balões na hora e fundo Preto ou Branco). As contas vêm prontas de src/jogador-adm.js.
 * Fica dentro do Cofre (dono, 27 Dez 2026), como a aba Jogadores. Só mostra: não mexe em dinheiro.
 */
const C=require("./cofre");
const cofre=require("../../src/cofre");
const {html:h}=require("../../src/security");
const {tip,barras,hbars,card,money}=require("./financeiro");

const BASE=()=>cofre.base()+"/jogadores";
const p2=n=>String(n).padStart(2,"0");
const br=sql=>{const t=Date.parse(String(sql||"").replace(" ","T")+(/[zZ]$/.test(String(sql||""))?"":"Z"));return Number.isFinite(t)?new Date(t-3*3600e3):null;};
const dia=sql=>{const d=br(sql);return d?`${p2(d.getUTCDate())}/${p2(d.getUTCMonth()+1)}/${d.getUTCFullYear()}`:"—";};
const hora=sql=>{const d=br(sql);return d?`${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`:"";};
const data=sql=>br(sql)?`<time>${dia(sql)} <small>${hora(sql)}</small></time>`:'<span class="is-mut">—</span>';
const vezes=(n,um,muitos)=>`${n} ${n===1?um:muitos}`;
const ha=d=>d==null?"nunca":d===0?"hoje":d===1?"ontem":`há ${d} dias`;
const sinal=c=>`<span class="${c>0?"is-pos":c<0?"is-neg":"is-mut"}">${c>0?"+ ":c<0?"− ":""}${h(money(Math.abs(c)))}</span>`;
const foto=(u,cls="")=>`<img class="bh-jg-av ${cls}" src="${h(u.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
const quem=(u,extra="")=>`<a class="bh-jg-quem" href="${BASE()}/${h(u.id)}">${u.avatar?foto(u):""}<span><b>${h(u.name)}</b>${extra?`<small>${extra}</small>`:""}</span></a>`;
const temaSel=branco=>`<div class="bh-fin-tema" role="group" aria-label="Fundo da página">${[["preto","Preto"],["branco","Branco"]].map(([v,l])=>`<button type="button" data-fin-tema="${v}" aria-pressed="${(v==="branco")===branco}"><i class="is-${v}" aria-hidden="true"></i>${l}</button>`).join("")}</div>`;
const tabela=(label,cab,linhas,vazio,cls="")=>linhas.length?`<div class="bh-table-scroll bh-jg-scroll ${cls}" tabindex="0" role="region" aria-label="${h(label)}"><table class="bh-fin-tb"><thead><tr>${cab.map(c=>`<th>${h(c)}</th>`).join("")}</tr></thead><tbody>${linhas.join("")}</tbody></table></div>`:`<p class="bh-fin-empty">${h(vazio)}</p>`;
const NIVEL={baixo:["Risco baixo","g"],medio:["Risco médio","y"],alto:["Risco alto","r"]};
const DEP_ST={approved:["Confirmado","g"],review:["Em análise","y"],refused:["Recusado","m"],reversed:["Estornado","r"]};
const SAQ_ST={requested:["Esperando","y"],paid:["Pago","g"],rejected:["Recusado","r"],cancelled:["Cancelado","m"]};
const selo=([txt,tom])=>`<em class="bh-jg-selo is-${tom}">${h(txt)}</em>`;
const winRate=(v,n)=>n?`${Math.round(v*100/n)}%`:"—";

/* ---------- lista ---------- */
function adminJogadores(session,d,{tema="preto"}={}){
  const F=require("../../src/jogador-adm").FILTROS,branco=tema==="branco";
  const url=(o={})=>{const q=new URLSearchParams();const f=o.f??d.filtro,b=o.q??d.q,p=o.p||1;if(b)q.set("q",b);if(f&&f!=="todos")q.set("f",f);if(p>1)q.set("pag",String(p));const s=q.toString();return BASE()+(s?"?"+s:"");};
  const DICA={todos:"Quem mexeu no site por último aparece primeiro.",lucro:"Quem mais deu lucro ao site, do maior para o menor.",prejuizo:"Quem custou mais do que deixou no site.",
    suspeitos:"Banido, depósito estornado, mesmo navegador de outra conta ou saque com aviso.",sumidos:"Já depositou e está há 14 dias ou mais sem jogar nem depositar.",parado:"Tem R$ 10 ou mais na carteira e não joga há 7 dias ou mais.",novos:"Criou a conta nos últimos 7 dias."};
  const chips=`<nav class="bh-fin-per bh-jg-filtros" aria-label="Filtrar jogadores">${F.map(([k,l])=>`<a href="${h(url({f:k}))}"${k===d.filtro?' aria-current="page"':""}${tip(l,[],DICA[k])}>${h(l)}${d.contagem[k]&&k!=="todos"?` <b>${d.contagem[k]}</b>`:""}</a>`).join("")}</nav>`;
  const busca=`<form class="bh-jg-busca" method="get" action="${BASE()}" role="search"><label class="bh-visually-hidden" for="jg-q">Procurar jogador</label>
      <input class="bh-input" id="jg-q" name="q" type="search" minlength="2" maxlength="80" value="${h(d.q)}" placeholder="Nome, @usuário ou ID do Discord" autocomplete="off"><button class="bh-btn" type="submit">Buscar</button>${d.q?`<a class="bh-jg-limpa" href="${h(url({q:""}))}">Limpar</a>`:""}</form>`;
  const linhas=d.rows.map(r=>`<tr${r.suspeita.length?' class="is-risk"':""}><td>${quem(r,`@${h(r.username)}`)}</td>
      <td>${sinal(r.lucro)}</td><td>${h(money(r.depositado))}${r.depositos?`<small>${vezes(r.depositos,"depósito","depósitos")}</small>`:""}</td><td>${h(money(r.sacado))}</td><td${r.saldo<0?' class="is-neg"':""}>${h(money(r.saldo))}</td>
      <td>${r.pvN?`<b>${winRate(r.pvV,r.pvN)}</b><small>${r.pvV} de ${r.pvN}</small>`:'<span class="is-mut">—</span>'}</td><td>${r.convidados||'<span class="is-mut">0</span>'}</td>
      <td>${r.ultima?`${dia(r.ultima)}<small>${ha(r.parado)}</small>`:'<span class="is-mut">nunca</span>'}</td>
      <td>${r.suspeita.length?`<span class="bh-fin-warn">${h(r.suspeita[0])}${r.suspeita.length>1?` (+${r.suspeita.length-1})`:""}</span>`:'<span class="bh-fin-ok">Sem aviso</span>'}</td></tr>`);
  const pag=d.paginas>1?`<nav class="bh-jg-pag" aria-label="Páginas">${d.pagina>1?`<a href="${h(url({p:d.pagina-1}))}">← Anterior</a>`:"<span></span>"}<span>Página ${d.pagina} de ${d.paginas}</span>${d.pagina<d.paginas?`<a href="${h(url({p:d.pagina+1}))}">Próxima →</a>`:"<span></span>"}</nav>`:"";
  const corpo=card(d.q?`Resultado para “${d.q}”`:F.find(f=>f[0]===d.filtro)[1],tabela("Jogadores",["Jogador","Lucro do site","Depositou","Sacou","Saldo","Win rate (valendo)","Convidou","Última atividade","Avisos"],linhas,d.q?"Ninguém encontrado com esse nome.":"Nenhum jogador neste filtro.","is-lista")+pag,
    {cls:"is-cheio",sub:`${vezes(d.total,"jogador","jogadores")}. ${d.q?"Procura pelo nome, @usuário ou ID.":DICA[d.filtro]}`});
  return C.moldura(session,"jogadores",{title:"Jogadores",lead:"Clique num jogador para ver o dinheiro, as partidas, os convites e os alertas dele.",
    actions:`<div class="bh-fin-acts">${temaSel(branco)}</div>`,content:`<div class="bh-fin bh-jg${branco?" is-branco":""}">${busca}${chips}<div class="bh-fin-grid">${corpo}</div></div>`,
    styles:["financeiro.css","jogador-adm.css"],scripts:["ui/financeiro.js"]});
}

/* ---------- perfil ---------- */
function kpi(label,valor,tom,sub,dica){return `<article class="bh-fin-kpi bh-jg-kpi is-${tom}"${tip(label,[],dica)}><span>${h(label)}</span><b class="bh-num">${valor}</b><small>${sub}</small></article>`;}
/** Medidor de risco (0 a 100) em SVG: a barra é a largura do retângulo, sem estilo inline. */
function medidor(r){
  const [txt,tom]=NIVEL[r.nivel];
  return `<div class="bh-jg-risco is-${tom}"${tip(txt,[["","Pontos",r.pontos+" de 100"]],"Soma dos alertas. 20 ou mais é médio, 50 ou mais é alto. Não bloqueia nada sozinho.")}><b>${h(txt)}</b><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="f" width="100" height="8" rx="4"/><rect class="v" width="${Math.max(2,r.pontos)}" height="8" rx="4"/></svg><small>${r.pontos} de 100</small></div>`;
}
function adminJogador(session,d,{tema="preto",ok="",err=""}={}){
  const ss=d.senhaSaque||{},temSenha=ss.cadastrada?(ss.travadaAte?"travada (5 erros)":ss.liberaEm?"criada, saca a partir de "+require("../../src/senha-saque").quando(ss.liberaEm):"criada"):"ainda não criou";
  const zerar=ss.cadastrada||d.cpf?`<details class="bh-jg-zera"><summary>Zerar senha de saque</summary>
    <form method="post" action="${BASE().replace(/\/jogadores$/,"")}/senha-saque"><input type="hidden" name="csrf" value="${h(session.csrf)}"><input type="hidden" name="id" value="${h(d.id)}">
      <p>Use quando o jogador esqueceu a senha ou a conta foi invadida. Saque aberto que ainda não saiu volta para o saldo.</p>
      <label><input type="checkbox" name="tirar_cpf" value="1"> Desligar também o CPF (conta invadida)</label>
      <input class="bh-input" name="senha" type="password" autocomplete="current-password" required maxlength="128" placeholder="Senha do cofre" aria-label="Senha do cofre">
      <button class="bh-btn" data-size="sm" data-variant="danger" type="submit">Zerar</button></form></details>`:"";
  const branco=tema==="branco",dep=d.depositos,saq=d.saques,w=d.winRate,cv=d.convites;
  const tags=d.tags.map(([k,t])=>`<em class="bh-jg-tag is-${k}">${h(t)}</em>`).join("");
  const cab=`<header class="bh-jg-head">${foto(d,"is-g")}<div class="bh-jg-id"><h2>@${h(d.username)} ${tags}</h2>
      <p>ID do Discord <code>${h(d.id)}</code></p>
      <ul><li>Conta desde <b>${dia(d.desde)}</b></li><li>Último acesso <b>${d.login?dia(d.login):"—"}</b></li><li>Última atividade <b>${ha(d.semAtividade)}</b></li><li>CPF do saque <b>${d.cpf?h(d.cpf):"ainda não usou"}</b></li><li>Senha de saque <b>${h(temSenha)}</b></li>
        <li>Convidado por <b>${d.convidadoPor?`<a href="${BASE()}/${h(d.convidadoPor.id)}">${h(d.convidadoPor.name)}</a>`:"ninguém"}</b></li></ul>${zerar}</div>
    ${medidor(d.risco)}</header>`;
  const kpis=`<div class="bh-fin-kpis bh-jg-kpis">
    ${kpi("Lucro do site com ele",sinal(d.lucro),d.lucro<0?"red":"luc",d.posicao?`${d.posicao}º que mais dá lucro`:"sem lucro ainda","O que ele deixou no site, menos os prêmios oficiais que levou, o bônus de elo e a taxa do Mercado Pago. Os convites ficam à parte.")}
    ${kpi("Já contribuiu",h(money(d.contribuiu)),"ink","loja, passe, copas e taxas","Tudo que ele pagou e ficou com o site. Da Partida Valendo entra só a taxa.")}
    ${kpi("Gastou em Box",h(money(d.box.cents)),"dif",d.box.n?vezes(d.box.n,"Box comprada","Boxes compradas"):"nenhuma comprada","Box abertas com o saldo da carteira. Esse dinheiro não fica com o site e não entra no lucro.")}
    ${kpi("Depositou",h(money(dep.cents)),"dep",dep.count?`${vezes(dep.count,"vez","vezes")} · último ${dia(dep.ultimo)}`:"nunca","Depósitos confirmados na carteira.")}
    ${kpi("Sacou",h(money(saq.cents)),"saq",saq.count?`${vezes(saq.count,"vez","vezes")} · último ${dia(saq.ultimo)}`:"nunca","Saques pagos, valor pedido (com a taxa).")}
    ${kpi("Saldo agora",`<span${d.saldo.available<0?' class="is-neg"':""}>${h(money(d.saldo.available))}</span>`,"dif",d.saqueAberto?`saque de ${h(money(d.saqueAberto.cents))} esperando`:"nenhum saque aberto","O que está na carteira dele neste momento.")}
    ${kpi("Já ganhou jogando",h(money(d.ganhou)),"luc","partidas e copas no lucro","Soma do que sobrou (prêmio menos o que pagou) em cada partida valendo ou campeonato em que ele saiu no lucro.")}
    ${kpi("Já perdeu jogando",h(money(d.perdeu)),"red",`resultado: ${sinal(d.resultado)}`,"Soma do que ele pagou e não voltou em cada partida valendo ou campeonato encerrado.")}
    ${kpi("Win rate",w.geral==null?"—":w.geral+"%","ink",w.n?`${w.v} de ${w.n} encerradas`:"ainda não terminou nada","Partidas valendo ganhas mais campeonatos vencidos, sobre tudo que já terminou.")}
  </div>`;
  const ideias=d.ideias.length?`<section class="bh-jg-ideias" aria-label="O que fazer com esse jogador">${d.ideias.map(i=>`<div><b>${h(i.titulo)}</b><span>${h(i.texto)}</span></div>`).join("")}</section>`:"";
  const G={...d.grafico,periodo:d.grafico.periodo};
  const per=`<nav class="bh-fin-per" aria-label="Período do gráfico">${G.opcoes.map(o=>`<a href="${BASE()}/${h(d.id)}${o.key==="mes"?"":"?p="+o.key}"${o.key===G.periodo.key?' aria-current="page"':""}>${h(o.label)}</a>`).join("")}</nav>`;
  const temMov=[...G.mensal.depositado,...G.mensal.sacado,...G.mensal.lucro].some(v=>v!==0);
  const grafico=card("Depósitos, saques e lucro do site",(temMov?`<div class="bh-fin-scroll" tabindex="0" role="region" aria-label="Gráfico do jogador">${barras(G)}</div>`:`<p class="bh-fin-empty">Nenhum movimento ${G.periodo.bucket==="semana"?"nas":"nos"} ${h(G.periodo.sub)}.</p>`)
    +`<p class="bh-fin-lgd bh-jg-lgd"><span><i class="dep"></i>Depositou</span><span><i class="saq"></i>Sacou</span><span><i class="luc"></i>Lucro do site</span></p>`,{cls:"is-chart",sub:`${G.periodo.label}, ${G.periodo.sub}`,extra:per});
  const alertas=card("Alertas de fraude",`<ul class="bh-fin-al">${d.risco.lista.length?d.risco.lista.map(a=>`<li class="is-${a.tom}"${tip(a.titulo,[["","Peso no risco",String(a.peso)]])}><b>${h(a.titulo)}</b><span>${h(a.texto)}</span></li>`).join(""):'<li class="is-g"><b>Nada suspeito</b><span>Sem estorno, sem conta no mesmo aparelho e sem jogo combinado.</span></li>'}</ul>
      <p class="bh-fin-note">São sinais para você conferir. Nada aqui bane ou segura saque sozinho.</p>`,{cls:"is-lucro"});
  const comp=[...d.receita.filter(r=>r.cents).map(r=>({label:r.label,v:r.cents,cls:"c3"})),...d.custo.filter(r=>r.cents).map(r=>({label:r.label,v:-r.cents,cls:"c2"}))];
  const conta=card("De onde vem o lucro com ele",(comp.length?hbars(comp,{nome:"No total"}):'<p class="bh-fin-empty">Ele ainda não gastou nada que fique com o site.</p>')
    +`<dl class="bh-jg-soma"><div><dt>Contribuiu</dt><dd>${h(money(d.contribuiu))}</dd></div><div><dt>Custou</dt><dd>${sinal(-d.custos)}</dd></div><div class="is-tot"><dt>Lucro do site</dt><dd>${sinal(d.lucro)}</dd></div></dl>`,{cls:"is-4"});
  const convLinhas=cv.lista.map(x=>`<tr><td>${quem(x)}</td><td>${dia(x.em)}</td><td>${h(money(x.deposito))}</td><td>${sinal(x.lucroSite)}</td><td>${h(money(x.ele))}</td></tr>`);
  const convites=card(`Convites · ${vezes(cv.total,"pessoa","pessoas")}`,`<div class="bh-jg-duelo"${tip("Convites: site × ele",[["luc","O site lucrou",money(cv.lucroSite)],["saq","Ele lucrou",money(cv.eleLucrou)],["","Resultado",money(cv.resultado)]])}>
        <div><span>O site lucrou com eles</span><b>${sinal(cv.lucroSite)}</b></div><i aria-hidden="true">×</i><div><span>Ele lucrou convidando</span><b class="is-saq">${h(money(cv.eleLucrou))}</b></div><div class="is-res"><span>Sobrou para o site</span><b>${sinal(cv.resultado)}</b></div></div>
      <p class="bh-fin-note">${vezes(cv.depositaram,"convidado depositou","convidados depositaram")} · ${vezes(cv.ativos,"já jogou","já jogaram")} campeonato oficial${cv.porCodigo?` · ${h(money(cv.porCodigo))} em compras com o código dele de quem não é convidado`:""}${cv.aLiberar?` · ${h(money(cv.aLiberar))} de comissão ainda a liberar`:""}.</p>
      ${tabela("Convidados",["Convidado","Entrou em","Depositou","O site lucrou","Ele ganhou"],convLinhas,"Ele ainda não convidou ninguém.")}`,{cls:"is-8"});
  const depLinhas=d.listaDepositos.map(x=>`<tr${x.status==="reversed"?' class="is-risk"':""}><td>${data(x.em)}</td><td><b>${h(money(x.cents))}</b></td><td>${h(x.para)}</td><td>${selo(DEP_ST[x.status]||[x.status,"m"])}</td></tr>`);
  const deps=card("Depósitos",tabela("Depósitos",["Data","Valor","Para","Situação"],depLinhas,"Nunca depositou."),{cls:"is-6",sub:dep.count?`Primeiro em ${dia(dep.primeiro)} · maior ${money(dep.maior)} · em média ${money(dep.medio)}`:""});
  const saqLinhas=d.listaSaques.map(x=>`<tr><td>${data(x.pedido)}</td><td>${x.status==="paid"?data(x.em):'<span class="is-mut">—</span>'}</td><td><b>${h(money(x.cents))}</b>${x.taxa?`<small>taxa ${h(money(x.taxa))}</small>`:""}</td><td>${selo(x.cancelar_em&&x.status==="requested"?["Pediu para cancelar","y"]:SAQ_ST[x.status]||[x.status,"m"])}</td></tr>`);
  const saqs=card("Saques",tabela("Saques",["Pediu em","Pago em","Valor","Situação"],saqLinhas,"Nunca pediu saque."),{cls:"is-6",sub:saq.count?`Primeiro em ${dia(saq.primeiro)} · maior ${money(saq.maior)}`:""});
  const forma=d.recentes.length?`<p class="bh-jg-forma" aria-label="Últimos resultados, do mais novo para o mais antigo">${d.recentes.map(x=>`<i class="${x.ganhou?"v":"d"}"${tip(x.ganhou?"Ganhou":"Perdeu",[],dia(x.em))}>${x.ganhou?"V":"D"}</i>`).join("")}</p>`:"";
  const wr=(l,x,extra="")=>`<li><span>${h(l)}</span><b>${x.pct==null?"—":x.pct+"%"}</b><small>${x.n?`${x.v} de ${x.n}${extra}`:"nenhuma"}</small></li>`;
  const joga=card("Como ele joga",`${forma}<ul class="bh-jg-wr">${wr("Partida Valendo",d.valendo)}${wr("Campeonatos",d.camp,d.camp.podios?` · ${vezes(d.camp.podios,"pódio","pódios")}`:"")}${d.modos.map(m=>wr(m.label,{...m,pct:Math.round(m.v*100/m.n)})).join("")}</ul>
      ${d.emJogo?`<p class="bh-fin-note">${h(money(d.emJogo))} em jogo agora (partidas e copas que ainda não terminaram).</p>`:""}
      ${d.adversarios.length?`<h3>Contra quem mais joga valendo</h3><ul class="bh-jg-adv">${d.adversarios.map(a=>`<li><a href="${BASE()}/${h(a.id)}">${h(a.name)}</a><span>${vezes(a.v,"vitória","vitórias")} · ${vezes(a.d,"derrota","derrotas")}</span></li>`).join("")}</ul>`:""}`,{cls:"is-4"});
  const nomeP=p=>p.tipo==="pv"?`<b>${h(p.nome||(p.origem==="fila"?"Partida da fila":"Sala"))}</b><small>Valendo · ${h(p.codigo||"")}</small>`:`<b>${h(p.title)}</b><small>Campeonato${p.placement?` · ${p.placement}º de ${p.totalTeams}`:""}</small>`;
  const parLinhas=d.partidas.map(p=>`<tr><td>${data(p.em)}</td><td>${nomeP(p)}</td><td>${p.tipo==="camp"&&!p.acabou?selo(["Em andamento","y"]):p.ganhou?selo(["Ganhou","g"]):p.recebeu>0?selo(["Premiado","g"]):selo(["Perdeu","r"])}</td><td>${h(money(p.pago))}</td><td>${h(money(p.recebeu))}</td><td>${p.tipo==="camp"&&!p.acabou?'<span class="is-mut">—</span>':sinal(p.saldo)}</td></tr>`);
  const jogos=card("Partidas e campeonatos",tabela("Partidas e campeonatos",["Quando","Onde","Resultado","Pagou","Recebeu","Saldo"],parLinhas,"Ainda não jogou nada."),{cls:"is-8",sub:parLinhas.length>=60?"Os 60 mais recentes.":""});
  const ligLinhas=d.ligadas.map(x=>`<tr${x.banned?' class="is-risk"':""}><td><a class="bh-jg-link" href="${BASE()}/${h(x.discord_id)}">${h(x.name)}</a>${x.banned?selo(["Banida","r"]):""}</td><td>${x.reasons.map(r=>h(r.text)).join(", ")}</td><td>${selo(x.strong?["Forte","r"]:["Fraco","y"])}</td></tr>`);
  const ligadas=ligLinhas.length?card("Contas no mesmo aparelho ou internet",tabela("Contas ligadas",["Conta","Por quê","Sinal"],ligLinhas,"")+'<p class="bh-fin-note">Forte: mesmo navegador ou mesmo PC. Fraco: mesma internet (pode ser família ou lan house).</p>',{cls:"is-cheio"}):"";
  return C.moldura(session,"jogadores",{title:d.name,flash:C.flash({ok,err}),
    actions:`<div class="bh-fin-acts"><a class="bh-btn" data-variant="ghost" data-size="sm" href="/perfil/${h(d.id)}">Ver perfil no site</a>${temaSel(branco)}</div>`,
    content:`<div class="bh-fin bh-jg${branco?" is-branco":""}">${cab}${kpis}${ideias}<div class="bh-fin-grid">${grafico}${alertas}${conta}${convites}${deps}${saqs}${joga}${jogos}${ligadas}</div></div>`,
    styles:["financeiro.css","jogador-adm.css"],scripts:["ui/financeiro.js"],crumbs:[["Jogadores",BASE()],[d.name,null]]});
}
function semConta(session){
  return C.moldura(session,"jogadores",{title:"Jogador não encontrado",content:'<p class="bh-adm-empty">Essa conta não existe no site.</p>',crumbs:[["Jogadores",BASE()],["Não encontrado",null]]});
}
module.exports={adminJogadores,adminJogador,semConta};

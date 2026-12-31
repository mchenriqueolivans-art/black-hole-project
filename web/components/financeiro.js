"use strict";
/*
 * Dashboard financeiro (dono, 21 Dez 2026): junção dos layouts 3 e 5 do quadro. Em cima, 6 números com mini gráfico
 * e o "% vs. período anterior"; depois o gráfico de depósitos, saques e lucro, "De onde vem o lucro" (rosca ou barras),
 * alertas, saques esperando pagamento, jogos mais jogados, horário dos depósitos e quem mais depositou.
 * Gráficos em SVG desenhados aqui no servidor (sem biblioteca, sem estilo inline: as cores vêm de classes).
 * Fica dentro do Cofre (dono, 27 Dez 2026), como a aba Financeiro. Cada número tem "Ver detalhes" (src/fin-detalhe.js),
 * as taxas ficam na engrenagem e aparecem nos gráficos, e os saques são pagos aqui mesmo, com a senha numa janela.
 * Balões (dono, 21 Dez 2026: "demora muito para aparecer as informações, quero que apareça na hora"): cada parte do
 * gráfico leva data-fin-tip (título) e data-fin-rows (linhas em JSON); web/ui/financeiro.js mostra na hora, sem o
 * atraso do title do navegador. Fundo Preto ou Branco: cookie bh_fin_tema, já vem certo do servidor (sem piscar).
 */
const C=require("./cofre");
const cofre=require("../../src/cofre");
const {html:h}=require("../../src/security");

const money=c=>(Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const curto=c=>{const v=Number(c||0)/100;const a=Math.abs(v);return a>=1000?(v/1000).toLocaleString("pt-BR",{maximumFractionDigits:1})+" mil":v.toLocaleString("pt-BR",{maximumFractionDigits:0});};
const f1=n=>Number(n).toFixed(1);
const SEMANA=["dom","seg","ter","qua","qui","sex","sáb"];
const SEMANA_LONGA=["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"];
const POR={dia:"dia",semana:"semana",mes:"mês",ano:"ano"};
/** Atributos do balão: título, linhas [cor,nome,valor] e/ou um texto. */
function tip(title,rows=[],txt=""){
  return ` data-fin-tip="${h(title)}"${rows.length?` data-fin-rows="${h(JSON.stringify(rows))}"`:""}${txt?` data-fin-txt="${h(txt)}"`:""}`;
}

function spark(vals,tone,nomes,label,fmt=money){
  const w=120,hh=36,n=vals.length;if(n<2)return "";
  const mx=Math.max(...vals),mn=Math.min(...vals),r=mx-mn||1,cw=w/n;
  const pts=vals.map((v,i)=>`${f1(i*w/(n-1))},${f1(hh-3-(hh-6)*(v-mn)/r)}`).join(" ");
  // Uma faixa invisível por ponto: passar o mouse mostra o valor daquele dia/semana/mês/ano.
  const hits=vals.map((v,i)=>`<rect class="hit" x="${f1(i*cw)}" y="0" width="${f1(cw)}" height="${hh}"${tip(nomes[i],[[tone,label,fmt(v)]])}/>`).join("");
  return `<svg class="bh-fin-spark is-${tone}" viewBox="0 0 ${w} ${hh}" preserveAspectRatio="none" aria-hidden="true">${hits}<polyline points="${pts}"/></svg>`;
}
function chip(k){
  if(k.count!=null)return `<em class="bh-fin-chip ${k.count?"is-dn":"is-up"}">${k.count} ${k.count===1?"pedido":"pedidos"}</em>`;
  if(k.delta==="zero")return `<em class="bh-fin-chip is-new">sem movimento</em>`;
  if(k.delta==="novo")return `<em class="bh-fin-chip is-new"${tip("Novo",[],"Não teve nada no período anterior do mesmo tamanho.")}>novo</em>`;
  if(k.delta==="neg")return `<em class="bh-fin-chip is-dn"${tip("Ficou negativo",[],"No período anterior do mesmo tamanho estava positivo.")}>ficou negativo</em>`;
  if(k.delta==="na"||k.delta==null)return `<em class="bh-fin-chip is-new"${tip("Sem comparação",[],"O período anterior ficou negativo.")}>—</em>`;
  return `<em class="bh-fin-chip ${k.delta>=0?"is-up":"is-dn"}"${tip(`${k.delta>0?"+":""}${k.delta}% vs. anterior`,[],"Comparado com o período anterior do mesmo tamanho.")}>${k.delta>0?"+":""}${k.delta}% vs. anterior</em>`;
}
function kpi(label,k,tone,hint,nomes,sparkLabel=label,fmt=money,det=""){
  return `<article class="bh-fin-kpi is-${tone}"${tip(label,[[tone,"No período",money(k.cents)]],hint)}><span>${h(label)}</span><b class="bh-num${k.cents<0?" is-neg":""}">${h(money(k.cents))}</b><div class="ft">${chip(k)}${spark(k.serie,tone,nomes,sparkLabel,fmt)}</div>${det?`<button type="button" class="bh-fin-ver" data-fin-detalhe="${det}" data-fin-titulo="${h(label)}" aria-haspopup="dialog">Ver detalhes</button>`:""}</article>`;
}
/** Barras de depositado e sacado por período + linha do lucro. */
function barras(d){
  const L=d.labels,N=d.nomes,A=d.mensal.depositado,B=d.mensal.sacado,C=d.mensal.lucro,X=d.mensal.taxas||null;
  const W=900,H=300,pl=70,pb=28,top=12;
  const mx=Math.max(1,...A,...B,...C)*1.12,n=L.length,gw=(W-pl)/n,bw=X?Math.min(20,gw*.24):Math.min(26,gw*.3),base=H-pb;
  const y=v=>base-(base-top)*Math.max(0,v)/mx;
  let s=`<svg class="bh-fin-bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="Depositado, sacado${X?", taxas":""} e lucro por ${POR[d.periodo.bucket]||"período"}">`;
  // Faixa de cada dia/semana/mês/ano (atrás das barras): passar o mouse em qualquer altura mostra os 4 números na hora.
  L.forEach((lab,i)=>{s+=`<rect class="hit" x="${f1(pl+i*gw)}" y="${top}" width="${f1(gw)}" height="${base-top}"${tip(N[i],[["dep","Depositado",money(A[i])],["saq","Sacado",money(B[i])],["dif","Diferença",money(A[i]-B[i])],...(X?[["tax","Taxas",(X[i]>0?"− ":"")+money(X[i])]]:[]),["luc","Lucro",money(C[i])]])}/>`;});
  for(let k=0;k<=3;k++){const v=mx*k/3,yy=f1(y(v));s+=`<line class="g" x1="${pl}" x2="${W}" y1="${yy}" y2="${yy}"/><text class="ax" x="${pl-8}" y="${f1(y(v)+4)}" text-anchor="end">${k?"R$ "+h(curto(v)):"0"}</text>`;}
  const pts=[];
  const every=n>14?Math.ceil(n/10):1;
  L.forEach((lab,i)=>{
    const cx=pl+i*gw+gw/2;
    // Uma barra por série; valor pequeno perto dos outros ainda aparece (mínimo de 3 px).
    const xs=X?[cx-bw*1.5-3,cx-bw/2,cx+bw/2+3]:[cx-bw-1.5,cx+1.5];
    [["dep",A[i]],["saq",B[i]],...(X?[["tax",X[i]]]:[])].forEach(([cls,v],q)=>{const alt=v>0?Math.max(3,base-y(v)):0;
      s+=`<rect class="${cls}" x="${f1(xs[q])}" y="${f1(base-alt)}" width="${f1(bw)}" height="${f1(alt)}" rx="${alt<6?1:3}"/>`;});
    if(i%every===0||i===n-1)s+=`<text class="ax" x="${f1(cx)}" y="${H-8}" text-anchor="middle">${h(lab)}</text>`;
    pts.push([cx,y(C[i]),C[i],lab]);
  });
  s+=`<polyline class="luc" points="${pts.map(p=>f1(p[0])+","+f1(p[1])).join(" ")}"/>`;
  if(n<=14)s+=pts.map(p=>`<circle class="luc" cx="${f1(p[0])}" cy="${f1(p[1])}" r="4.5"/>`).join("");
  return s+"</svg>";
}
const CORES=["c1","c2","c3","c4","c5","c6","c7"];
/** menos: [{label,cents}] que saem da receita (taxas, afiliados e bônus): viram o anel fino de dentro. */
function rosca(fontes,lucro,menos=[]){
  const pos=fontes.filter(f=>f.cents>0),tot=pos.reduce((s,f)=>s+f.cents,0);
  const R=86,T=30,cx=110,cy=110;
  let s=`<svg class="bh-fin-donut" viewBox="0 0 220 220" role="img" aria-label="De onde vem o lucro">`;
  if(!tot)s+=`<circle class="vazio" cx="${cx}" cy="${cy}" r="${R}"/>`;
  else if(pos.length===1)s+=`<circle class="${CORES[fontes.indexOf(pos[0])]}" cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke-width="${T}"${tip(pos[0].label,[[CORES[fontes.indexOf(pos[0])],"Lucro",money(pos[0].cents)],["","Parte do lucro","100%"]])}/>`;
  else{
    let a=-Math.PI/2;
    for(const f of pos){
      const b=a+2*Math.PI*f.cents/tot,gap=.012;
      const x1=cx+R*Math.cos(a+gap),y1=cy+R*Math.sin(a+gap),x2=cx+R*Math.cos(b-gap),y2=cy+R*Math.sin(b-gap);
      s+=`<path class="${CORES[fontes.indexOf(f)]}" d="M${f1(x1)},${f1(y1)} A${R},${R} 0 ${b-a>Math.PI?1:0} 1 ${f1(x2)},${f1(y2)}" stroke-width="${T}"${tip(f.label,[[CORES[fontes.indexOf(f)],"Lucro",money(f.cents)],["","Parte do lucro",Math.round(f.cents*100/tot)+"%"]])}/>`;
      a=b;
    }
  }
  // Anel de dentro: quanto da receita sobrou (verde) e quanto foi embora em taxas e bônus (vermelho).
  const sai=menos.reduce((x,m)=>x+Math.max(0,m.cents),0);
  if(tot&&sai>0){
    const r2=61,parte=Math.min(.9999,sai/tot),arco=(de,ate,cls,t)=>{const A=-Math.PI/2+2*Math.PI*de,Z=-Math.PI/2+2*Math.PI*ate;
      return `<path class="${cls}" d="M${f1(cx+r2*Math.cos(A))},${f1(cy+r2*Math.sin(A))} A${r2},${r2} 0 ${ate-de>.5?1:0} 1 ${f1(cx+r2*Math.cos(Z))},${f1(cy+r2*Math.sin(Z))}" stroke-width="9"${t}/>`;};
    if(parte<.999)s+=arco(0,1-parte,"luc",tip("Sobrou para o site",[["luc","Lucro",money(lucro)],["","Da receita",Math.round((1-parte)*100)+"%"]]));
    s+=arco(1-parte,.9999,"tax",tip("Saiu da receita",[...menos.filter(m=>m.cents>0).map(m=>["tax",m.label,"− "+money(m.cents)]),["","Da receita",Math.round(parte*100)+"%"]]));
  }
  s+=`<text class="lb" x="${cx}" y="${cy-6}" text-anchor="middle">Lucro</text><text class="vl" x="${cx}" y="${cy+18}" text-anchor="middle">${h(money(lucro))}</text>`;
  return s+"</svg>";
}
function hbars(items,{fmt=money,cls="c1",nome="Valor"}={}){
  const mx=Math.max(1,...items.map(i=>Math.abs(i.v)));
  // Barra em SVG (largura em %, sem estilo inline nem script).
  return `<ul class="bh-fin-hb">${items.map(i=>`<li${tip(i.label,[[i.cls||cls,nome,fmt(i.v)],...(i.extra||[])])}><span class="n">${i.href?`<a href="${h(i.href)}">${h(i.label)}</a>`:h(i.label)}</span><svg class="t" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect class="${i.cls||cls}${i.v<0?" is-neg":""}" width="${Math.max(1,Math.round(Math.abs(i.v)*100/mx))}" height="10"/></svg><b>${h(fmt(i.v))}</b></li>`).join("")}</ul>`;
}
function mapaHoras(hor){
  const mx=Math.max(1,...hor.grade.flat());
  const ordem=[1,2,3,4,5,6,0];
  let s=`<svg class="bh-fin-heat" viewBox="0 0 520 210" role="img" aria-label="Depósitos por dia da semana e hora">`;
  ordem.forEach((d,r)=>{
    s+=`<text class="ax" x="0" y="${r*26+16}">${SEMANA[d]}</text>`;
    for(let c=0;c<24;c++){const v=hor.grade[d][c],lv=v?Math.min(5,1+Math.floor(v*5/mx)):0;
      s+=`<rect class="l${lv}" x="${34+c*20}" y="${r*26}" width="18" height="22" rx="3"${tip(`${SEMANA_LONGA[d]}, ${c}h às ${(c+1)%24}h`,[["c1","Depositado",money(v)]])}/>`;}
  });
  for(let c=0;c<24;c+=3)s+=`<text class="ax" x="${34+c*20+9}" y="200" text-anchor="middle">${c}h</text>`;
  return s+"</svg>";
}
const quando=sql=>{const t=Date.parse(String(sql||"").replace(" ","T")+"Z");if(!t)return "";const m=Math.round((Date.now()-t)/6e4);
  return m<60?`há ${Math.max(1,m)} min`:m<1440?`há ${Math.round(m/60)} h`:`há ${Math.round(m/1440)} ${Math.round(m/1440)===1?"dia":"dias"}`;};

function card(title,inner,{cls="",sub="",extra=""}={}){
  return `<section class="bh-fin-card ${cls}"><header><div><h2>${h(title)}</h2>${sub?`<p>${h(sub)}</p>`:""}</div>${extra}</header>${inner}</section>`;
}

/* Taxas (dono, 22 Dez 2026): a do Mercado Pago já vem; o + adiciona outra (imposto, hospedagem, custo por Pix...). */
const pctTxt=bp=>(Number(bp)/100).toLocaleString("pt-BR",{maximumFractionDigits:2})+"%";
const valorCampo=t=>(Number(t.valor)/100).toLocaleString("pt-BR",{minimumFractionDigits:t.tipo==="fixo_mes"||t.tipo==="por_saque"?2:0,maximumFractionDigits:2,useGrouping:false});
function regraTaxa(t,mpReal){
  if(t.tipo==="mp"){
    const r=mpReal&&mpReal.total?(mpReal.real===mpReal.total?` · taxa real nos ${mpReal.total} pagamentos`:mpReal.real?` · taxa real em ${mpReal.real} de ${mpReal.total} pagamentos, o resto pela %`:" · estimada pela %"):"";
    return `${pctTxt(t.valor)} do que entra pelo Mercado Pago${r}`;
  }
  if(t.tipo==="pct_entrada")return `${pctTxt(t.valor)} de tudo que entra (depósitos e compras)`;
  if(t.tipo==="pct_receita")return `${pctTxt(t.valor)} da receita do site`;
  if(t.tipo==="fixo_mes"){const c=Date.parse(String(t.criado_em||"").replace(" ","T")+"Z"),b=c?new Date(c-3*3600e3):null;
    return `${money(t.valor)} por mês, conta dia a dia${b?` desde 01/${String(b.getUTCMonth()+1).padStart(2,"0")}/${b.getUTCFullYear()}`:""}`;}
  if(t.tipo==="por_saque")return `${money(t.valor)} por saque pago`;
  return "";
}
function taxasCard(session,d,msg){
  const csrf=`<input type="hidden" name="csrf" value="${h(session.csrf)}"><input type="hidden" name="p" value="${h(d.periodo.key)}">`;
  const unid=t=>t.tipo==="fixo_mes"||t.tipo==="por_saque"?"R$":"%";
  const linhas=d.taxas.map(t=>`<li${t.tipo==="mp"?' class="is-mp"':""}>
      <div class="bh-fin-tx-n"><b>${h(t.nome)}</b><small>${h(regraTaxa(t,d.mpReal))}</small></div>
      <b class="bh-fin-tx-v${t.cents>0?" is-neg":""}"${tip(t.nome,[["red","No período",(t.cents>0?"− ":"")+money(t.cents)]],"Sai do lucro do site.")}>${t.cents>0?"− ":""}${h(money(t.cents))}</b>
      <details class="bh-fin-tx-ed"><summary>Mudar</summary>
        <form method="post" action="${cofre.base()}/financeiro/taxa" class="bh-fin-tx-form">${csrf}<input type="hidden" name="acao" value="mudar"><input type="hidden" name="id" value="${Number(t.id)}">
          ${t.fixa?"":`<label class="bh-field"><span>Nome</span><input class="bh-input" name="nome" value="${h(t.nome)}" required minlength="2" maxlength="60"></label>`}
          <label class="bh-field"><span>${unid(t)==="%"?"Porcentagem (%)":"Valor (R$)"}</span><input class="bh-input" name="valor" value="${h(valorCampo(t))}" inputmode="decimal" required maxlength="12"></label>
          <button class="bh-btn" type="submit">Salvar</button>
        </form>
        ${t.fixa?`<p class="bh-hint">Veja a sua taxa de Pix em Mercado Pago › Seu negócio › Custos. Para não contar, ponha 0.</p>`
          :`<form method="post" action="${cofre.base()}/financeiro/taxa" data-bh-confirm="${h("Apagar a taxa "+t.nome+"? O lucro volta a ser calculado sem ela.")}" data-bh-confirm-ok="Apagar">${csrf}<input type="hidden" name="acao" value="apagar"><input type="hidden" name="id" value="${Number(t.id)}"><button class="bh-btn bh-fin-tx-del" data-variant="ghost" data-size="sm" type="submit">Apagar taxa</button></form>`}
      </details>
    </li>`).join("");
  const T=require("../../src/fin-taxas").TIPOS;
  const opcoes=Object.entries(T).filter(([k])=>k!=="mp").map(([k,v])=>`<option value="${k}">${h(v.label)}</option>`).join("");
  const novo=`<details class="bh-fin-tx-add"${msg&&msg.erro?" open":""}><summary><span aria-hidden="true">+</span> Adicionar outra taxa</summary>
      <form method="post" action="${cofre.base()}/financeiro/taxa" class="bh-fin-tx-form">${csrf}<input type="hidden" name="acao" value="adicionar">
        <label class="bh-field"><span>Nome</span><input class="bh-input" name="nome" required minlength="2" maxlength="60" placeholder="Ex.: Imposto, Hospedagem"></label>
        <label class="bh-field"><span>Tipo</span><select class="bh-input" name="tipo" required>${opcoes}</select></label>
        <label class="bh-field"><span>Valor (% ou R$)</span><input class="bh-input" name="valor" inputmode="decimal" required maxlength="12" placeholder="Ex.: 6 ou 49,90"></label>
        <button class="bh-btn" type="submit">Adicionar</button>
      </form></details>`;
  const aviso=msg?`<p class="bh-fin-tx-msg ${msg.ok?"is-ok":"is-erro"}" role="status">${h(msg.ok||msg.erro)}</p>`:"";
  return card("Taxas descontadas do lucro",`${aviso}<ul class="bh-fin-tx">${linhas}</ul>${novo}`,
    {cls:"is-taxas",sub:`No período: − ${money(d.taxasTotal)}. O lucro do site já vem com elas descontadas.`,extra:'<button type="button" class="bh-fin-x" data-fin-fecha aria-label="Fechar">×</button>'});
}

const engrenagem=`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.9 2.9l-.1-.1a1.7 1.7 0 0 0-2.8 1.2v.2a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.9-2.9l.1-.1a1.7 1.7 0 0 0-1.2-2.8H2.8a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.9-2.9l.1.1a1.7 1.7 0 0 0 2.8-1.2v-.2a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.9 2.9l-.1.1a1.7 1.7 0 0 0 1.2 2.8h.2a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>`;
function adminFinanceiro(session,d,{tema="preto",taxaMsg=null,ok="",err="",pagar=0}={}){
  const k=d.kpis,N=d.nomes,branco=tema==="branco";
  const periodos=`<nav class="bh-fin-per" aria-label="Período">${d.opcoes.map(o=>`<a href="${cofre.base()}/financeiro${o.key==="mes"?"":"?p="+o.key}"${o.key===d.periodo.key?' aria-current="page"':""}${tip(o.label,[],`Gráficos ${o.key==="dia"?"dia a dia":o.key==="semana"?"semana a semana":o.key==="mes"?"mês a mês":"ano a ano"}, ${o.sub}.`)}>${h(o.label)}</a>`).join("")}</nav>`;
  const temaSel=`<div class="bh-fin-tema" role="group" aria-label="Fundo da página">${[["preto","Preto"],["branco","Branco"]].map(([v,l])=>`<button type="button" data-fin-tema="${v}" aria-pressed="${(v==="branco")===branco}"><i class="is-${v}" aria-hidden="true"></i>${l}</button>`).join("")}</div>`;
  const kpis=`<div class="bh-fin-kpis">
    ${kpi("Total depositado",k.depositado,"dep","Depósitos aprovados na carteira (Pix e cartão) no período.",N,"Depositado",money,"depositado")}
    ${kpi("Total sacado",k.sacado,"saq","Saques pagos no período (valor pedido, com a taxa).",N,"Sacado",money,"sacado")}
    ${kpi("Diferença",k.diferenca,"dif","Depositado menos sacado no período.",N,"Diferença",money,"diferenca")}
    ${kpi("Lucro do site",k.lucro,"luc","Loja, Passe Elite, planos, taxas e campeonatos oficiais, menos afiliados, bônus, a taxa do Mercado Pago e as outras taxas da engrenagem.",N,"Lucro",money,"lucro")}
    ${kpi("Saques esperando",k.pendentes,"red","Pedidos abertos agora (valor que vai no Pix). Pague ou recuse aqui embaixo.",N,"Pedidos de saque",v=>`${v} ${v===1?"pedido":"pedidos"}`,"pendentes")}
    ${kpi("Na Partida Valendo",k.valendo,"ink","Partes pagas nas partidas do período. O site fica só com a taxa, que já está no Lucro.",N,"Movimentado",money,"valendo")}
  </div>`;
  const grafico=card(`Depósitos, saques, taxas e lucro por ${POR[d.periodo.bucket]||"mês"}`,`<div class="bh-fin-scroll" tabindex="0" role="region" aria-label="Gráfico por ${POR[d.periodo.bucket]||"mês"}">${barras(d)}</div>`,{cls:"is-chart",
    extra:`<span class="bh-fin-lgd"><span><i class="dep"></i>Depositado</span><span><i class="saq"></i>Sacado</span><span><i class="tax"></i>Taxas</span><span><i class="luc"></i>Lucro</span></span>`});
  const comValor=d.fontes.filter(f=>f.cents!==0),positivo=d.fontes.reduce((s,x)=>s+Math.max(0,x.cents),0);
  const menos=[...d.taxas.map(t=>({label:t.nome,cents:t.cents})),{label:"Afiliados e bônus de convite",cents:d.custos}].filter(m=>m.cents>0);
  const itens=comValor.map(f=>({label:f.label,v:f.cents,cls:CORES[d.fontes.indexOf(f)],extra:f.cents>0?[["","Parte do lucro",Math.round(f.cents*100/Math.max(1,positivo))+"%"]]:[]})).concat(menos.map(m=>({label:m.label,v:-m.cents,cls:"tax"})));
  const semValor=d.fontes.filter(f=>f.cents===0).map(f=>f.label.replace(/ \(.*\)$/,""));
  const lucro=card("De onde vem o lucro",`<input type="radio" name="bh-fin-vis" id="bh-fin-rosca" class="bh-fin-tg" checked><input type="radio" name="bh-fin-vis" id="bh-fin-barras" class="bh-fin-tg">
    <div class="bh-fin-vis-sel" role="group" aria-label="Ver como"><label for="bh-fin-rosca">Rosca</label><label for="bh-fin-barras">Barras</label></div>
    <div class="bh-fin-vis is-rosca">${rosca(d.fontes,d.lucro,menos)}<ul class="bh-fin-leg">${comValor.map(f=>`<li${tip(f.label,[[CORES[d.fontes.indexOf(f)],"Lucro",money(f.cents)]])}><i class="${CORES[d.fontes.indexOf(f)]}"></i><span>${h(f.label)}<b>${h(money(f.cents))}${f.cents>0?` · ${Math.round(f.cents*100/Math.max(1,positivo))}%`:""}</b></span></li>`).join("")||'<li><span>Nenhuma receita no período.</span></li>'}${menos.map(m=>`<li class="is-menos"${tip(m.label,[["tax","Sai do lucro","− "+money(m.cents)]])}><i class="tax"></i><span>${h(m.label)}<b>− ${h(money(m.cents))}</b></span></li>`).join("")}</ul></div>
    <div class="bh-fin-vis is-barras">${itens.length?hbars(itens,{nome:"Lucro"}):'<p class="bh-fin-empty">Nenhuma receita no período.</p>'}</div>
    <p class="bh-fin-note">O lucro já vem com as <button type="button" class="bh-fin-lk" data-fin-abre="fin-taxas">taxas</button> e os bônus descontados.${semValor.length?` Sem receita no período: ${h(semValor.join(", "))}.`:""}</p>`,{cls:"is-lucro"});
  const alertas=card("Alertas",`<ul class="bh-fin-al">${d.alertas.map(a=>`<li class="is-${a.tom}"><b>${h(a.titulo)}</b><span>${h(a.texto)}</span></li>`).join("")}</ul>`,{cls:"is-alertas"});
  const pend=d.pendentes;
  const saques=card(`Saques para aprovar${pend.length?` · ${pend.length} ${pend.length===1?"pedido":"pedidos"} · ${money(k.pendentes.cents)}`:""}`,
    pend.length?`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="Saques esperando pagamento"><table class="bh-fin-tb"><thead><tr><th>Jogador</th><th>Pedido</th><th>Valor</th><th>Vai no Pix</th><th>Aviso</th><th>Ação</th></tr></thead><tbody>${pend.map(w=>`<tr${w.risk||w.semJogar?' class="is-risk"':""}>
      <td><a class="bh-fin-quem" href="${cofre.base()}/jogadores/${h(w.discord_id)}"><b>${h(w.name)}</b></a>${w.cancelar_em?'<small class="bh-fin-tag">pediu para cancelar</small>':w.paying_at?'<small class="bh-fin-tag">em pagamento</small>':""}</td><td>${h(quando(w.created_at))}</td><td>${h(money(w.amount_cents))}</td><td>${h(money(w.payout_cents))}</td>
      <td>${w.risk?`<span class="bh-fin-warn">${h(w.risk)}</span>`:w.motivos&&w.motivos.length?`<span class="bh-fin-warn">${h(w.motivos[0])}${w.motivos.length>1?` (+${w.motivos.length-1})`:""}</span>`:w.na_hora_em?'<span class="bh-fin-ok">Saque na hora</span>':w.semJogar?`<span class="bh-fin-warn">Depositou e pediu saque sem jogar</span>`:'<span class="bh-fin-ok">Sem aviso</span>'}</td><td>${C.acoesSaque(w)}</td></tr>`).join("")}</tbody></table></div>
      <p class="bh-fin-note">Cada decisão pede a senha do cofre.</p>`
    :`<p class="bh-fin-empty">Nenhum saque esperando pagamento.</p>`,{cls:"is-saques"});
  const jogosTop=d.jogos.filter(g=>g.players>0);
  const jogos=card("Jogos mais jogados",jogosTop.length?hbars(jogosTop.map(g=>({label:g.name,v:g.players})),{fmt:v=>`${v} ${v===1?"jogador":"jogadores"}`,cls:"c1",nome:"Jogaram"})
    :`<p class="bh-fin-empty">Ninguém jogou campeonato nem Partida Valendo no período.</p>`,{cls:"is-jogos",sub:"Pessoas diferentes em salas de campeonato ou na Partida Valendo"});
  const pico=d.horarios.pico;
  const horas=card("Horário dos depósitos",`<div class="bh-fin-heat-wrap">${mapaHoras(d.horarios)}<p class="bh-fin-pico">${pico?`<b>Pico: ${h(pico.dia)}, ${pico.hora}h–${(pico.hora+1)%24}h</b>Bom horário para abrir copas e lançar promoções.`:"Sem depósitos no período."}</p></div>`,{cls:"is-horas",sub:"Hora de Brasília · quanto mais forte, mais dinheiro entrou"});
  const top=card("Quem mais depositou",d.top.length?hbars(d.top.map(t=>({label:t.name,href:cofre.base()+"/jogadores/"+t.id,v:t.cents,extra:[["","Depósitos",String(t.count)]]})),{nome:"Depositou"}):`<p class="bh-fin-empty">Nenhum depósito no período.</p>`,{cls:"is-top"});
  const at=new Date(d.atualizado.getTime()-3*3600e3);
  const lead=`Atualizado ${String(at.getUTCDate()).padStart(2,"0")}/${String(at.getUTCMonth()+1).padStart(2,"0")}/${at.getUTCFullYear()} · ${String(at.getUTCHours()).padStart(2,"0")}:${String(at.getUTCMinutes()).padStart(2,"0")} · ${d.periodo.label}, ${d.periodo.sub}`;
  const content=`<div class="bh-fin${branco?" is-branco":""}">${kpis}<div class="bh-fin-grid">${grafico}${lucro}${alertas}${saques}${jogos}${horas}${top}</div>
    <dialog class="bh-fin-dlg is-taxas" id="fin-taxas" aria-label="Taxas"${taxaMsg?" data-fin-ja-aberta":""}>${taxasCard(session,d,taxaMsg)}</dialog>
    <dialog class="bh-fin-dlg" id="fin-detalhe" aria-labelledby="fin-detalhe-t" data-fin-url="${cofre.base()}/financeiro/detalhe?p=${h(d.periodo.key)}&amp;t="><header><div><h2 id="fin-detalhe-t"></h2><p data-fd-sub>${h(d.periodo.label)}, ${h(d.periodo.sub)}</p></div><button type="button" class="bh-fin-x" data-fin-fecha aria-label="Fechar">×</button></header><div class="bh-fd-corpo" data-fd-corpo aria-live="polite"></div></dialog></div>
    ${C.janelaSaque(session,{volta:"/financeiro",p:d.periodo.key==="mes"?"":d.periodo.key,pagar})}`;
  const taxasBt=`<button type="button" class="bh-fin-gear" data-fin-abre="fin-taxas" aria-haspopup="dialog" aria-label="Taxas" title="Taxas">${engrenagem}<span>Taxas</span></button>`;
  return C.moldura(session,"financeiro",{title:"Financeiro",lead,flash:C.flash({ok,err}),actions:`<div class="bh-fin-acts">${periodos}${temaSel}${taxasBt}</div>`,content,styles:["financeiro.css"],scripts:["ui/financeiro.js"]});
}

/* ---------- "Ver detalhes" (dono, 27 Dez 2026) ----------
 * Pedaço de página que a janela do cartão recebe. As tabelas saem com o valor puro em data-v: a ordem (maior, menor,
 * mais recente, mais antigo, nome) e a busca acontecem na hora, no navegador. */
const p2=n=>String(n).padStart(2,"0");
const quandoFoi=sql=>{const t=Date.parse(String(sql||"").replace(" ","T")+"Z");if(!Number.isFinite(t))return "—";const b=new Date(t-3*3600e3);return `${p2(b.getUTCDate())}/${p2(b.getUTCMonth()+1)}/${b.getUTCFullYear()} <small>${p2(b.getUTCHours())}:${p2(b.getUTCMinutes())}</small>`;};
const linkJogador=(id,name,user="")=>/^\d{16,22}$/.test(String(id))?`<a class="bh-fin-quem" href="${cofre.base()}/jogadores/${h(id)}"><b>${h(name)}</b></a>${user?`<small>@${h(user)}</small>`:""}`:`<b>${h(name)}</b>`;
const cor=c=>`<span class="${c>0?"is-pos":c<0?"is-neg":"is-mut"}">${c>0?"+ ":c<0?"− ":""}${h(money(Math.abs(c)))}</span>`;
const COL={
  nome:(l="Jogador")=>({l,t:"txt",v:r=>String(r.name||""),c:r=>linkJogador(r.id||r.discord_id,r.name,r.username)}),
  cents:(k,l,o={})=>({l,t:"num",v:r=>r[k],c:r=>o.sinal?cor(r[k]):h(money(r[k])),...o}),
  num:(k,l)=>({l,t:"num",v:r=>r[k],c:r=>String(r[k])}),
  data:(k,l)=>({l,t:"data",v:r=>String(r[k]||""),c:r=>quandoFoi(r[k])}),
  txt:(k,l)=>({l,t:"txt",v:r=>String(r[k]||""),c:r=>h(r[k]||"—")}),
};
// Como cada coluna aparece em "Ordenar por": "Maior depositado", "Menor sacado"...
const ORDEM={"Depositou":"depositado","Sacou":"sacado","Vezes":"número de vezes","Valor":"valor","Taxa":"taxa","Diferença":"diferença","Lucro":"lucro","Deixou no site":"valor deixado no site","Custou":"custo",
  "Pediu":"valor pedido","Vai no Pix":"valor no Pix","Pagou":"valor pago","Partidas":"número de partidas","Vitórias":"número de vitórias","Win rate":"win rate","Movimentou":"valor movimentado","Taxa do site":"taxa do site"};
/** Tabela com busca e ordem. ordem = [coluna, "desc"|"asc"] inicial (as linhas já chegam nessa ordem do servidor). */
function grade(cols,rows,{ordem=[1,"desc"],vazio="Nada no período.",linha=null}={}){
  if(!rows.length)return `<p class="bh-fin-empty">${h(vazio)}</p>`;
  const [oc,od]=ordem,chave=cols[oc].v,sinal=od==="desc"?-1:1;
  rows=[...rows].sort((a,b)=>{const x=chave(a),y=chave(b);return (typeof x==="number"?x-y:String(x).localeCompare(String(y),"pt-BR"))*sinal;});
  const datas=cols.filter(c=>c.t==="data").length;
  const ops=cols.flatMap((c,i)=>c.semOrdem?[]:c.t==="num"?[[i,"desc","Maior "+(ORDEM[c.l]||c.l.toLowerCase())],[i,"asc","Menor "+(ORDEM[c.l]||c.l.toLowerCase())]]
    :c.t==="data"?[[i,"desc","Mais recente"+(datas>1?": "+c.l.toLowerCase():"")],[i,"asc","Mais antigo"+(datas>1?": "+c.l.toLowerCase():"")]]:[[i,"asc",c.l+" de A a Z"],[i,"desc",c.l+" de Z a A"]]);
  return `<div class="bh-fd-bar"><input class="bh-input" type="search" placeholder="Procurar" aria-label="Procurar na lista" data-fd-q autocomplete="off">
      <label><span>Ordenar por</span><select class="bh-input" data-fd-ord>${ops.map(([i,o,l])=>`<option value="${i}:${o}"${i===oc&&o===od?" selected":""}>${h(l)}</option>`).join("")}</select></label><small data-fd-n>${rows.length} ${rows.length===1?"linha":"linhas"}</small></div>
    <div class="bh-table-scroll bh-fd-scroll" tabindex="0" role="region" aria-label="Lista"><table class="bh-fin-tb" data-fd><thead><tr>${cols.map((c,i)=>c.semOrdem?`<th>${h(c.l)}</th>`:`<th${i===oc?` aria-sort="${od==="desc"?"descending":"ascending"}"`:""}><button type="button" data-fd-col="${i}" data-fd-tipo="${c.t}">${h(c.l)}</button></th>`).join("")}</tr></thead>
      <tbody>${rows.map(r=>`<tr${linha?linha(r):""}>${cols.map(c=>`<td data-v="${h(String(c.v(r)??""))}">${c.c(r)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
const resumo=l=>`<dl class="bh-fd-res">${l.map(([k,v])=>`<div><dt>${h(k)}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
const visoes=l=>`<div class="bh-fd-abas" role="tablist">${l.map(([n],i)=>`<button type="button" role="tab" aria-selected="${i===0}" data-fd-aba="${i}">${h(n)}</button>`).join("")}</div>${l.map(([,html],i)=>`<section data-fd-painel="${i}"${i?" hidden":""}>${html}</section>`).join("")}`;
function detalheHtml(d){
  const N=COL.nome(),wrap=x=>`<div class="bh-fd">${x}</div>`;
  if(d.tipo==="depositado")return wrap(resumo([["Total",h(money(d.total.dep))],["Depósitos",d.total.depN],["Jogadores",d.quem.length],["Em média",h(money(d.total.depN?Math.round(d.total.dep/d.total.depN):0))]])
    +visoes([["Por jogador",grade([N,COL.cents("dep","Depositou"),COL.num("depN","Vezes"),COL.cents("saq","Sacou"),COL.data("ultDep","Último depósito")],d.quem,{vazio:"Ninguém depositou no período."})],
      ["Cada depósito",grade([N,COL.cents("v","Valor"),COL.data("em","Quando"),COL.txt("para","Para")],d.lista,{ordem:[2,"desc"],vazio:"Nenhum depósito no período."})]]));
  if(d.tipo==="sacado")return wrap(resumo([["Total pedido",h(money(d.total.saq))],["Foi no Pix",h(money(d.total.saq-d.total.taxa))],["Taxa do site",h(money(d.total.taxa))],["Saques",d.total.saqN]])
    +visoes([["Por jogador",grade([N,COL.cents("saq","Sacou"),COL.num("saqN","Vezes"),COL.cents("dep","Depositou"),COL.data("ultSaq","Último saque")],d.quem,{vazio:"Nenhum saque pago no período."})],
      ["Cada saque",grade([N,COL.cents("v","Valor"),COL.cents("taxa","Taxa"),COL.data("pedido","Pediu"),COL.data("em","Pago")],d.lista,{ordem:[4,"desc"],vazio:"Nenhum saque pago no período."})]]));
  if(d.tipo==="diferenca")return wrap(resumo([["Depositado",h(money(d.total.dep))],["Sacado",h(money(d.total.saq))],["Diferença",cor(d.total.dep-d.total.saq)],["Jogadores",d.quem.length]])
    +grade([N,COL.cents("dep","Depositou"),COL.cents("saq","Sacou"),COL.cents("dif","Diferença",{sinal:true}),COL.data("ultimo","Último movimento")],d.quem,{ordem:[3,"desc"]}));
  if(d.tipo==="lucro"){
    const origem=[...d.fontes.filter(f=>f.cents).map(f=>({o:f.label,g:"Entrou",v:f.cents})),...d.taxas.filter(t=>t.cents).map(t=>({o:t.nome,g:"Taxa",v:-t.cents})),...(d.custos?[{o:"Afiliados e bônus de convite",g:"Bônus",v:-d.custos}]:[])];
    const entrou=origem.reduce((x,r)=>x+Math.max(0,r.v),0),saiu=origem.reduce((x,r)=>x+Math.max(0,-r.v),0);
    return wrap(resumo([["Entrou",h(money(entrou))],["Saiu",cor(-saiu)],["Lucro do site",cor(d.lucro)]])
      +visoes([["Por origem",grade([COL.txt("o","De onde"),COL.cents("v","Valor",{sinal:true}),COL.txt("g","Tipo")],origem,{vazio:"Nenhuma receita no período."})],
        ["Por jogador",grade([N,COL.cents("v","Lucro",{sinal:true}),COL.cents("entrou","Deixou no site"),COL.cents("custou","Custou"),COL.data("ultimo","Última vez")],d.quem)],
        ["Cada lançamento",grade([N,COL.cents("v","Valor",{sinal:true}),COL.txt("label","O quê"),COL.data("em","Quando")],d.lista,{ordem:[3,"desc"]})]])
      +(d.taxas.some(t=>t.tipo!=="mp"&&t.cents)?'<p class="bh-fin-note">As taxas fixas e em % da engrenagem aparecem só em "Por origem": elas não são de um jogador.</p>':""));
  }
  if(d.tipo==="pendentes"){
    const l=d.lista.map(w=>({...w,id:w.discord_id,wid:w.id,aviso:w.risk||(w.motivos||[])[0]||(w.semJogar?"Depositou e pediu saque sem jogar":""),raw:w}));
    return wrap(resumo([["Pedidos",l.length],["Vai no Pix",h(money(l.reduce((x,w)=>x+w.payout_cents,0)))],["Taxa do site",h(money(l.reduce((x,w)=>x+Number(w.fee_cents||0),0)))]])
      +grade([N,COL.cents("amount_cents","Pediu"),COL.cents("payout_cents","Vai no Pix"),COL.data("created_at","Quando"),{l:"Aviso",t:"txt",v:r=>r.aviso,c:r=>r.aviso?`<span class="bh-fin-warn">${h(r.aviso)}</span>`:'<span class="bh-fin-ok">Sem aviso</span>'},
        {l:"Ação",semOrdem:true,v:()=>"",c:r=>C.acoesSaque(r.raw)}],l,{ordem:[3,"asc"],vazio:"Nenhum saque esperando.",linha:r=>r.risk||r.semJogar?' class="is-risk"':""}));
  }
  const nomes=l=>l.map(x=>linkJogador(x.id,x.name)).join(", ")||'<span class="is-mut">vazio</span>';
  const agora=(d.agora.length||d.fila.length?`<ul class="bh-fd-jogos">${d.agora.map(p=>`<li class="is-${h(p.status)}"><header><b>${h(p.nome)}</b><em>${h(p.situacao)}</em></header>
        <p>${h(p.modo)} · ${h(money(p.valor))} por jogador · prêmio ${h(money(p.pote))} · ${p.n} de ${p.vagas} jogadores · ${h(quando(p.em))}</p><p>${p.times.map(nomes).join(' <i>contra</i> ')}</p></li>`).join("")}
      ${d.fila.map(f=>`<li class="is-fila"><header><b>${h(f.modo)} na fila</b><em>${f.procurando?"Procurando adversário":`Montando o time (falta${f.faltam>1?"m":""} ${f.faltam})`}</em></header><p>${h(money(f.valor))} por jogador · ${h(quando(f.em))}</p><p>${nomes(f.jogadores)}</p></li>`).join("")}</ul>`:'<p class="bh-fin-empty">Ninguém jogando valendo agora.</p>');
  const mov=d.quem.reduce((x,r)=>x+r.v,0),taxa=d.jogadas.reduce((x,p)=>x+p.taxa,0);
  return wrap(resumo([["Partidas agora",d.agora.length],["Times na fila",d.fila.length],["Movimentado no período",h(money(mov))],["Taxa do site no período",h(money(taxa))]])
    +visoes([[`Acontecendo agora (${d.agora.length+d.fila.length})`,agora],
      ["Por jogador",grade([N,COL.cents("v","Pagou"),COL.num("n","Partidas"),COL.num("vit","Vitórias"),{l:"Win rate",t:"num",v:r=>r.fim?Math.round(r.vit*100/r.fim):-1,c:r=>r.fim?Math.round(r.vit*100/r.fim)+"%":"—"},COL.data("em","Última")],d.quem,{vazio:"Ninguém jogou valendo no período."})],
      ["Partidas encerradas",grade([{l:"Partida",t:"txt",v:p=>p.nome,c:p=>`<b>${h(p.nome)}</b><small>${h(p.codigo)} · ${p.n} ${p.n===1?"jogador":"jogadores"}</small>`},COL.cents("mov","Movimentou"),COL.cents("taxa","Taxa do site"),{l:"Quem ganhou",t:"txt",v:p=>p.ganhou.map(x=>x.name).join(", "),c:p=>nomes(p.ganhou)},COL.data("em","Quando")],d.jogadas,{ordem:[4,"desc"],vazio:"Nenhuma partida encerrada no período."})]]));
}
module.exports={adminFinanceiro,detalheHtml,tip,barras,hbars,card,money};

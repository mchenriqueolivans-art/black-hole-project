"use strict";
/*
 * Taxas do Financeiro (dono, 22 Dez 2026: "taxa do Mercado Pago no dashboard, para o lucro mostrado ser o real, e um
 * + para adicionar outra taxa caso tenha"). Cada taxa sai do lucro do dashboard.
 *
 * Tipos (valor: % em centésimos de ponto, 99 = 0,99%; R$ em centavos):
 *   mp           Mercado Pago: usa a taxa REAL de cada pagamento (o Mercado Pago informa no aviso de pagamento);
 *                quando ela não veio, estima pela % desta linha sobre o que entrou. Fixa: dá para mudar a %, não apagar.
 *   pct_entrada  % de tudo que entra (depósitos e compras pagas direto). Ex.: outro intermediário, antifraude.
 *   pct_receita  % da receita do site (loja, Passe Elite, planos, taxas, campeonatos). Ex.: imposto.
 *   fixo_mes     R$ por mês (proporcional aos dias do gráfico). Ex.: hospedagem, domínio.
 *   por_saque    R$ por saque pago. Ex.: custo de cada Pix enviado.
 * Mudar ou apagar taxa: só quem abre o Cofre (rota /admin/financeiro/taxa).
 */
const store=require("./store");

const TIPOS={
  mp:{label:"Mercado Pago (% do que entra; usa a taxa real quando o Mercado Pago informa)",unidade:"%"},
  pct_entrada:{label:"% de tudo que entra (depósitos e compras)",unidade:"%"},
  pct_receita:{label:"% da receita do site",unidade:"%"},
  fixo_mes:{label:"Valor fixo por mês",unidade:"R$"},
  por_saque:{label:"Valor por saque pago",unidade:"R$"}
};
// Erros por código: a página mostra o texto daqui (um link com texto inventado não aparece no painel).
const ERROS={
  "pct-invalida":"Porcentagem inválida. Use, por exemplo, 0,99 ou 6.",
  "valor-invalido":"Valor inválido. Use reais, por exemplo 49,90.",
  "pct-alta":"Porcentagem alta demais (máximo 50%).",
  "valor-alto":"Valor alto demais (máximo R$ 100.000).",
  "tipo":"Escolha o tipo da taxa.",
  "nome":"Dê um nome para a taxa (ex.: Imposto, Hospedagem).",
  "limite":"Limite de 30 taxas.",
  "nao-achou":"Taxa não encontrada.",
  "fixa":"A taxa do Mercado Pago não pode ser apagada. Para não contar, ponha 0%.",
  "acao":"Ação inválida.",
};
const erro=codigo=>Object.assign(new Error(ERROS[codigo]),{statusCode:400,expose:true,codigo});

function lista(){return store.all("SELECT * FROM fin_taxas ORDER BY fixa DESC,id ASC");}
/** % da linha do Mercado Pago, em centésimos de ponto (99 = 0,99%). */
function mpBp(){const r=store.row("SELECT valor FROM fin_taxas WHERE tipo='mp' ORDER BY id LIMIT 1");return r?Number(r.valor):99;}

/** Lê "0,99" / "1.5" (%) ou "49,90" (R$) e devolve centésimos. Até 2 casas. */
function lerValor(tipo,texto){
  const raw=String(texto??"").trim().replace(/^R\$\s*/i,"").replace(/%$/,"").trim().replace(/\.(?=\d{3}(\D|$))/g,"").replace(",",".");
  if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw))throw erro(TIPOS[tipo]?.unidade==="%"?"pct-invalida":"valor-invalido");
  const v=Math.round(Number(raw)*100);
  if(TIPOS[tipo].unidade==="%"&&v>5000)throw erro("pct-alta");
  if(TIPOS[tipo].unidade==="R$"&&v>10000000)throw erro("valor-alto");
  return v;
}
function adicionar(actor,{nome,tipo,valor}){
  tipo=String(tipo||"");
  if(!TIPOS[tipo]||tipo==="mp")throw erro("tipo");
  const n=String(nome||"").replace(/\s+/g," ").trim().slice(0,60);
  if(n.length<2)throw erro("nome");
  if(Number(store.row("SELECT COUNT(*) n FROM fin_taxas").n)>=30)throw erro("limite");
  const v=lerValor(tipo,valor);
  const id=Number(store.run("INSERT INTO fin_taxas(nome,tipo,valor,criado_por) VALUES(?,?,?,?)",n,tipo,v,String(actor)).lastInsertRowid);
  store.audit("financeiro.taxa.criada",id,actor,JSON.stringify({nome:n,tipo,valor:v}));
  return id;
}
function editar(actor,id,{valor,nome}){
  const t=store.row("SELECT * FROM fin_taxas WHERE id=?",Number(id));
  if(!t)throw erro("nao-achou");
  const v=lerValor(t.tipo,valor);
  const n=t.fixa?t.nome:(String(nome??t.nome).replace(/\s+/g," ").trim().slice(0,60)||t.nome);
  store.run("UPDATE fin_taxas SET valor=?,nome=?,atualizado_em=CURRENT_TIMESTAMP WHERE id=?",v,n,t.id);
  store.audit("financeiro.taxa.editada",t.id,actor,JSON.stringify({de:t.valor,para:v,nome:n}));
}
function remover(actor,id){
  const t=store.row("SELECT * FROM fin_taxas WHERE id=?",Number(id));
  if(!t)throw erro("nao-achou");
  if(t.fixa)throw erro("fixa");
  store.run("DELETE FROM fin_taxas WHERE id=?",t.id);
  store.audit("financeiro.taxa.apagada",t.id,actor,JSON.stringify({nome:t.nome,tipo:t.tipo,valor:t.valor}));
}
/** Mostra o valor como o dono digita: "0,99%" ou "R$ 49,90". */
function mostrar(t){
  const n=(Number(t.valor)/100).toLocaleString("pt-BR",{minimumFractionDigits:TIPOS[t.tipo].unidade==="%"?0:2,maximumFractionDigits:2});
  return TIPOS[t.tipo].unidade==="%"?n+"%":"R$ "+n;
}
/** Taxa real do Mercado Pago no pagamento (fee_details), em centavos; null se não veio. */
function taxaReal(payment){
  const list=Array.isArray(payment&&payment.fee_details)?payment.fee_details:null;
  if(!list)return null;
  const c=list.reduce((s,f)=>s+Math.round(Number(f&&f.amount||0)*100),0);
  return Number.isSafeInteger(c)&&c>=0?c:null;
}

module.exports={ERROS,TIPOS,lista,mpBp,lerValor,adicionar,editar,remover,mostrar,taxaReal};

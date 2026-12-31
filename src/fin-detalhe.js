"use strict";
/*
 * "Ver detalhes" dos números do Financeiro (dono, 27 Dez 2026): "quem depositou no período, quem sacou, de onde vem o
 * lucro do site, saques esperando, quem está na Partida Valendo e as partidas que estão acontecendo; filtros como maior
 * depositado, maior sacado, do menor e vice-versa". Só leitura; a ordem e a busca acontecem na tela (ui/financeiro.js).
 * As janelas de tempo são as mesmas do dashboard, então o total daqui é o total do cartão.
 */
const store=require("./store");
const fin=require("./financeiro");

const TIPOS=["depositado","sacado","diferenca","lucro","pendentes","valendo"];
const MAX=1000;
const num=v=>Number(v)||0;
const NOME="COALESCE(u.display_name,u.username,x.discord_id) name,u.username";
const D="COALESCE(x.approved_at,x.created_at)";
const PARA=d=>d.valendo_id?"Partida Valendo":d.room_id?"Inscrição de campeonato":d.camp_id?"Prêmio de campeonato":d.plan_guild_id?"Plano Pro":d.donate_to?"Doação":"Carteira";

const depositos=j=>store.all(`SELECT x.id,x.discord_id,${NOME},x.amount_cents v,${D} em,x.room_id,x.donate_to,x.plan_guild_id,x.camp_id,x.valendo_id FROM wallet_deposits x
  LEFT JOIN user_accounts u ON u.discord_id=x.discord_id WHERE x.status='approved' AND ${D}>=? AND ${D}<? ORDER BY em DESC,x.id DESC`,j.from,j.to);
const saques=j=>store.all(`SELECT x.id,x.discord_id,${NOME},x.amount_cents v,COALESCE(x.fee_cents,0) taxa,x.created_at pedido,x.decided_at em FROM referral_withdrawals x
  LEFT JOIN user_accounts u ON u.discord_id=x.discord_id WHERE x.status='paid' AND x.decided_at>=? AND x.decided_at<? ORDER BY em DESC,x.id DESC`,j.from,j.to);

/** Junta por jogador quem depositou e quem sacou no período. */
function porJogador(dep,saq){
  const m=new Map(),pega=r=>{const k=String(r.discord_id);if(!m.has(k))m.set(k,{id:k,name:r.name,username:r.username||"",dep:0,depN:0,saq:0,saqN:0,taxa:0,ultimo:"",ultDep:"",ultSaq:""});return m.get(k);};
  for(const r of dep){const x=pega(r);x.dep+=num(r.v);x.depN++;if(r.em>x.ultDep)x.ultDep=r.em;if(r.em>x.ultimo)x.ultimo=r.em;}
  for(const r of saq){const x=pega(r);x.saq+=num(r.v);x.saqN++;x.taxa+=num(r.taxa);if(r.em>x.ultSaq)x.ultSaq=r.em;if(r.em>x.ultimo)x.ultimo=r.em;}
  return [...m.values()].map(x=>({...x,dif:x.dep-x.saq}));
}
/** Cada entrada e saída do lucro do período, com quem gerou. */
function lancamentos(j){
  const J=require("./jogador-adm"),out=[];
  const le=(fontes,sinal,grupo)=>{for(const f of fontes)for(const r of store.all(`SELECT ${f.id} i,${f.col} em,${f.v} v FROM ${f.de} WHERE ${f.onde} AND ${f.col}>=? AND ${f.col}<?`,j.from,j.to))
    if(num(r.v))out.push({id:String(r.i||""),label:f.label,grupo,em:String(r.em||""),v:sinal*num(r.v)});};
  le(J.RECEITA,1,"entrada");le(J.CUSTO(),-1,"custo");le(J.CONVITE,-1,"custo");
  const nome=new Map();
  for(const x of out){
    if(!nome.has(x.id)){const u=store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",x.id);nome.set(x.id,{name:u&&(u.display_name||u.username)||x.id||"—",username:u&&u.username||""});}
    Object.assign(x,nome.get(x.id));
  }
  return out.sort((a,b)=>b.em.localeCompare(a.em));
}
const ST={aberta:"Esperando jogadores",pagando:"Esperando pagamento",liberada:"Jogando",resultado:"Esperando o outro capitão",disputa:"Com a staff"};
function valendo(j){
  const pv=require("./partida-valendo");pv.expirar();
  const time=l=>l.jogadores.map(x=>({id:x.id,name:x.name}));
  const agora=store.all("SELECT * FROM pv_partidas WHERE status IN ('aberta','pagando','liberada','resultado','disputa') ORDER BY id DESC LIMIT 200").map(p=>{
    const v=pv.ver(p,null);
    const pago=num(store.row("SELECT SUM(pago_cents) v FROM pv_jogadores WHERE partida_id=? AND pago_em IS NOT NULL AND devolvido_em IS NULL AND saiu_em IS NULL",p.id)?.v);
    return {id:v.id,codigo:v.codigo,nome:v.nome,modo:v.modoNome,status:p.status,situacao:ST[p.status]||p.status,valor:v.valor,pote:v.pote,pago,n:v.jogadoresN,vagas:v.vagasTotal,em:p.liberada_em||p.criado_em,times:v.lados.filter(l=>l.jogadores.length).map(time)};
  });
  const fila=store.all("SELECT * FROM pv_fila WHERE status IN ('procurando','montando') ORDER BY status DESC,id DESC LIMIT 100").map(f=>{
    const v=pv.verFila(f,null);
    return {id:f.id,modo:v.nome,valor:v.valor,procurando:f.status==="procurando",em:f.procurando_em||f.criado_em,jogadores:v.membros.map(x=>({id:x.id,name:x.name})),faltam:v.faltam};
  });
  const jogadas=store.all(`SELECT p.id,p.codigo,p.nome,p.origem,p.por_time,p.modo_jogo,p.valor_cents,p.vencedor,p.finalizada_em em,SUM(x.pago_cents) mov,p.taxa_cents taxa,COUNT(*) n
    FROM pv_partidas p JOIN pv_jogadores x ON x.partida_id=p.id AND x.saiu_em IS NULL AND x.devolvido_em IS NULL AND x.pago_em IS NOT NULL
    WHERE p.status='finalizada' AND p.finalizada_em>=? AND p.finalizada_em<? GROUP BY p.id ORDER BY em DESC LIMIT ${MAX}`,j.from,j.to).map(p=>({...p,mov:num(p.mov),taxa:num(p.taxa),n:num(p.n),
      nome:p.nome||(p.origem==="fila"?"Partida da fila":"Sala"),ganhou:store.all("SELECT x.discord_id id,COALESCE(u.display_name,u.username,x.discord_id) name FROM pv_jogadores x LEFT JOIN user_accounts u ON u.discord_id=x.discord_id WHERE x.partida_id=? AND x.lado=? AND x.saiu_em IS NULL ORDER BY x.capitao DESC,x.id",p.id,p.vencedor)}));
  // Mesma conta do cartão "Na Partida Valendo": partes pagas no período e não devolvidas.
  const quem=store.all(`SELECT x.discord_id,${NOME},SUM(x.pago_cents) v,COUNT(*) n,MAX(x.pago_em) em,SUM(CASE WHEN p.status='finalizada' AND x.lado=p.vencedor THEN 1 ELSE 0 END) vit,SUM(CASE WHEN p.status='finalizada' THEN 1 ELSE 0 END) fim
    FROM pv_jogadores x JOIN pv_partidas p ON p.id=x.partida_id LEFT JOIN user_accounts u ON u.discord_id=x.discord_id
    WHERE x.pago_em IS NOT NULL AND x.devolvido_em IS NULL AND x.pago_em>=? AND x.pago_em<? GROUP BY x.discord_id ORDER BY v DESC LIMIT ${MAX}`,j.from,j.to)
    .map(r=>({id:String(r.discord_id),name:r.name,username:r.username||"",v:num(r.v),n:num(r.n),em:r.em,vit:num(r.vit),fim:num(r.fim)}));
  return {agora,fila,jogadas,quem};
}

function detalhe(tipo,periodo,now=new Date()){
  if(!TIPOS.includes(tipo))return null;
  const j=fin.janela(periodo||fin.PADRAO,now),base={tipo,periodo:{key:j.key,label:j.label,sub:j.sub}};
  if(["depositado","sacado","diferenca"].includes(tipo)){
    const dep=depositos(j),saq=saques(j),quem=porJogador(dep,saq);
    const soma=(l,k)=>l.reduce((s,x)=>s+num(x[k]),0);
    return {...base,total:{dep:soma(dep,"v"),saq:soma(saq,"v"),taxa:soma(saq,"taxa"),depN:dep.length,saqN:saq.length},
      quem:tipo==="depositado"?quem.filter(x=>x.depN):tipo==="sacado"?quem.filter(x=>x.saqN):quem,
      lista:(tipo==="depositado"?dep.map(d=>({...d,para:PARA(d)})):tipo==="sacado"?saq:[]).slice(0,MAX)};
  }
  if(tipo==="lucro"){
    const d=fin.painel(j.key,now),lista=lancamentos(j),m=new Map();
    for(const x of lista){const k=x.id;if(!m.has(k))m.set(k,{id:k,name:x.name,username:x.username,entrou:0,custou:0,v:0,ultimo:""});const r=m.get(k);if(x.v>0)r.entrou+=x.v;else r.custou+=-x.v;r.v+=x.v;if(x.em>r.ultimo)r.ultimo=x.em;}
    return {...base,lucro:d.lucro,fontes:d.fontes,custos:d.custos,taxas:d.taxas,quem:[...m.values()],lista:lista.slice(0,MAX)};
  }
  if(tipo==="pendentes")return {...base,lista:fin.pendentes()};
  return {...base,...valendo(j)};
}
module.exports={detalhe,TIPOS};

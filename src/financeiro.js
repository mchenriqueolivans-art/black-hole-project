"use strict";
/*
 * Dashboard financeiro do painel (dono, 21 Dez 2026): "6 números em cima com mini gráfico, o gráfico de depósito e
 * saque, de onde vem o lucro (rosca ou barras), jogos mais jogados, alertas, saques para aprovar, horário dos depósitos
 * e quem mais depositou".
 *
 * Só leitura: nada aqui mexe em dinheiro. Pagar ou recusar saque continua só no Cofre (senha a cada decisão).
 * Horários em Brasília (UTC-3, sem horário de verão desde 2019). O banco guarda UTC (CURRENT_TIMESTAMP).
 *
 * Lucro do site = o que fica com a BLACK HOLE:
 *   loja (pedidos pagos: Optimizer, Hidra, taxa de criar campeonato, menos taxas de criação devolvidas)
 *   + Passe Elite + plano Pro de guilda + taxa de saque + taxa da Partida Valendo + taxa do aluguel de membro (2%)
 *   + campeonatos oficiais (inscrições pagas − prêmios pagos; campeonato criado por jogador é do organizador)
 *   − comissões de afiliados liberadas e bônus de convite.
 * Partida Valendo: a taxa (5%, 29 Dez 2026) entra no lucro quando o prêmio é pago; o movimentado continua à parte.
 */
const store=require("./store");
const {GAMES}=require("./games");

// Períodos (dono, 21 Dez 2026: "quero períodos diário, semanal, mensal, anual"). Cada ponto do gráfico é um dia,
// uma semana (seg–dom), um mês ou um ano, em Brasília; a janela começa no início do primeiro ponto.
const PERIODOS={
  dia:{label:"Diário",sub:"últimos 30 dias",bucket:"dia",n:30},
  semana:{label:"Semanal",sub:"últimas 12 semanas",bucket:"semana",n:12},
  mes:{label:"Mensal",sub:"últimos 12 meses",bucket:"mes",n:12},
  ano:{label:"Anual",sub:"últimos 5 anos",bucket:"ano",n:5},
};
const ANTIGOS={"30d":"dia","6m":"mes","12m":"mes"}; // links velhos continuam abrindo
const PADRAO="mes";
const BR="-3 hours";
const MESES=["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
const MESES_LONGOS=["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
const SEMANA=["dom","seg","ter","qua","qui","sex","sáb"];

const num=v=>Number(v)||0;
const sum=(sql,...a)=>{try{return num(store.row(sql,...a)?.v);}catch{return 0;}};
const all=(sql,...a)=>{try{return store.all(sql,...a);}catch{return [];}};
const iso=d=>d.toISOString().slice(0,19).replace("T"," ");
const money=c=>(num(c)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});

const dd=n=>String(n).padStart(2,"0");
const brData=d=>new Date(d.getTime()-3*3600e3);                     // relógio de Brasília em campos UTC
const deBr=(y,m,d)=>new Date(Date.UTC(y,m,d,3));                    // meia-noite em Brasília → UTC
const ddmm=d=>`${dd(d.getUTCDate())}/${dd(d.getUTCMonth()+1)}`;
/** Pontos do gráfico (do mais antigo ao mais novo): chave igual à do SQL, rótulo curto e nome completo (para o balão). */
function pontos(p,now){
  const b=brData(now),y=b.getUTCFullYear(),m=b.getUTCMonth(),d=b.getUTCDate(),out=[];
  for(let i=p.n-1;i>=0;i--){
    if(p.bucket==="dia"){const x=new Date(Date.UTC(y,m,d-i));const k=x.toISOString().slice(0,10);
      out.push({k,label:ddmm(x),nome:`${SEMANA[x.getUTCDay()]}, ${ddmm(x)}/${x.getUTCFullYear()}`,ini:deBr(y,m,d-i)});}
    else if(p.bucket==="semana"){const seg=d-((b.getUTCDay()+6)%7)-7*i;const x=new Date(Date.UTC(y,m,seg)),fim=new Date(Date.UTC(y,m,seg+6));
      out.push({k:x.toISOString().slice(0,10),label:ddmm(x),nome:`Semana de ${ddmm(x)} a ${ddmm(fim)}`,ini:deBr(y,m,seg)});}
    else if(p.bucket==="mes"){const x=new Date(Date.UTC(y,m-i,1));const mm=x.getUTCMonth(),yy=x.getUTCFullYear();
      out.push({k:`${yy}-${dd(mm+1)}`,label:mm===0&&i!==p.n-1?`${MESES[mm]}/${String(yy).slice(2)}`:MESES[mm],nome:`${MESES_LONGOS[mm]} de ${yy}`,ini:deBr(yy,mm,1)});}
    else{const yy=y-i;out.push({k:String(yy),label:String(yy),nome:String(yy),ini:deBr(yy,0,1)});}
  }
  return out;
}
/** Janela atual (do início do primeiro ponto até agora) e a anterior do mesmo tamanho (para o "% vs. anterior"). */
function janela(key,now=new Date()){
  key=ANTIGOS[key]||key;if(!PERIODOS[key])key=PADRAO;
  const p=PERIODOS[key],pts=pontos(p,now);
  const to=new Date(now.getTime()),from=pts[0].ini,prev=new Date(from.getTime()-(to.getTime()-from.getTime()));
  return {key,...p,to:iso(to),from:iso(from),prev:iso(prev),now:to,pts};
}
const baldes=j=>j.pts.map(({k,label,nome})=>({k,label,nome}));
const bExpr=(j,col)=>{const t=`datetime(${col},'${BR}')`;
  return j.bucket==="dia"?`strftime('%Y-%m-%d',${t})`:j.bucket==="semana"?`date(${t},'-6 days','weekday 1')`:j.bucket==="mes"?`strftime('%Y-%m',${t})`:`strftime('%Y',${t})`;};
/** Soma por balde: o SQL recebe {b} (expressão do balde) e {w} (filtro de data) e devolve linhas b,v. */
function serie(j,col,from,base,extraArgs=[]){
  const sql=base.replace("{b}",bExpr(j,col)).replace("{w}",`${col}>=? AND ${col}<?`);
  const map={};for(const r of all(sql,from,j.to,...extraArgs))map[r.b]=(map[r.b]||0)+num(r.v);
  return map;
}

/* ---------- cada fonte de dinheiro, com filtro de data ---------- */
const DEP_COL="COALESCE(approved_at,created_at)";
const FONTES=[
  {key:"loja",label:"Loja (Optimizer, Hidra e taxas)",col:"o.paid_at",sql:"SELECT {b} b,SUM(o.price_cents) v FROM orders o WHERE o.status='paid' AND {w} GROUP BY b",
   menos:{col:"created_at",sql:"SELECT {b} b,SUM(amount_cents) v FROM camp_dinheiro WHERE kind='taxa' AND reverted_at IS NULL AND {w} GROUP BY b"}},
  {key:"passe",label:"Passe Elite",col:"created_at",sql:"SELECT {b} b,SUM(amount_cents) v FROM passe_elite WHERE reverted_at IS NULL AND {w} GROUP BY b"},
  {key:"camp",label:"Campeonatos (inscrição − prêmio)",col:"p.created_at",
   sql:`SELECT {b} b,SUM(p.amount_cents) v FROM squad_payments p JOIN tournaments t ON t.id=p.tournament_id
     WHERE p.status='approved' AND p.vale_id IS NULL AND COALESCE(t.test_mode,0)=0 AND p.tournament_id NOT IN (SELECT tournament_id FROM campeonato_jogador) AND {w} GROUP BY b`,
   menos:{col:"x.created_at",sql:`SELECT {b} b,SUM(x.amount_cents) v FROM prize_payouts x WHERE x.reverted_at IS NULL
     AND x.tournament_id NOT IN (SELECT tournament_id FROM campeonato_jogador) AND {w} GROUP BY b`}},
  {key:"plano",label:"Plano Pro de guilda",col:"created_at",sql:"SELECT {b} b,SUM(amount_cents) v FROM guild_plan_payments WHERE status='approved' AND {w} GROUP BY b"},
  {key:"saque",label:"Taxa de saque",col:"decided_at",sql:"SELECT {b} b,SUM(fee_cents) v FROM referral_withdrawals WHERE status='paid' AND {w} GROUP BY b"},
  {key:"aluguel",label:"Taxa do aluguel de membro",col:"created_at",sql:"SELECT {b} b,SUM(amount_cents) v FROM guild_rent_payments WHERE role='platform' AND status='approved' AND {w} GROUP BY b"},
  {key:"valendo",label:"Taxa da Partida Valendo",col:"finalizada_em",sql:"SELECT {b} b,SUM(taxa_cents) v FROM pv_partidas WHERE status='finalizada' AND {w} GROUP BY b"},
];
const CUSTOS=[
  {col:"created_at",sql:"SELECT {b} b,SUM(amount_cents) v FROM affiliate_commissions WHERE status='liberada' AND {w} GROUP BY b"},
  {col:"created_at",sql:"SELECT {b} b,SUM(amount_cents) v FROM referral_rewards WHERE {w} GROUP BY b"},
];
const totalDe=map=>Object.values(map).reduce((s,v)=>s+v,0);
function fontes(j,from=j.from){
  return FONTES.map(f=>{
    const mais=serie(j,f.col,from,f.sql),menos=f.menos?serie(j,f.menos.col,from,f.menos.sql):{};
    const porBalde={};for(const k of new Set([...Object.keys(mais),...Object.keys(menos)]))porBalde[k]=(mais[k]||0)-(menos[k]||0);
    return {key:f.key,label:f.label,cents:totalDe(porBalde),porBalde};
  });
}
function custos(j,from=j.from){
  const porBalde={};for(const c of CUSTOS)for(const [k,v] of Object.entries(serie(j,c.col,from,c.sql)))porBalde[k]=(porBalde[k]||0)+v;
  return {cents:totalDe(porBalde),porBalde};
}
/* ---------- taxas (dono, 22 Dez 2026: "taxa do Mercado Pago no dashboard, para o lucro mostrado ser o real,
 * e um + para adicionar outra taxa caso tenha"). Cada linha de fin_taxas sai do lucro, balde a balde. ---------- */
// O que entrou pelo Mercado Pago: depósitos da carteira e compras pagas direto (id numérico do MP).
const MP_ORDEM="o.status='paid' AND COALESCE(o.payment_id,'') NOT LIKE 'carteira-%' AND COALESCE(o.payment_id,'') NOT LIKE 'asaas-%' AND COALESCE(o.payment_id,'') NOT LIKE 'stripe-%'";
const taxaMp=bp=>[
  {col:DEP_COL,sql:`SELECT {b} b,SUM(COALESCE(taxa_cents,ROUND(amount_cents*${bp}/10000.0))) v FROM wallet_deposits WHERE status='approved' AND {w} GROUP BY b`},
  {col:"o.paid_at",sql:`SELECT {b} b,SUM(COALESCE(o.taxa_cents,ROUND(o.price_cents*${bp}/10000.0))) v FROM orders o WHERE ${MP_ORDEM} AND {w} GROUP BY b`},
];
// Tudo que entra de fora (depósitos e compras pagas direto, por qualquer meio).
const ENTRADA=[
  {col:DEP_COL,sql:"SELECT {b} b,SUM(amount_cents) v FROM wallet_deposits WHERE status='approved' AND {w} GROUP BY b"},
  {col:"o.paid_at",sql:"SELECT {b} b,SUM(o.price_cents) v FROM orders o WHERE o.status='paid' AND COALESCE(o.payment_id,'') NOT LIKE 'carteira-%' AND {w} GROUP BY b"},
];
const somaSeries=(j,from,lista)=>{const m={};for(const q of lista)for(const [k,v] of Object.entries(serie(j,q.col,from,q.sql)))m[k]=(m[k]||0)+v;return m;};
/** Fim de cada balde (início do próximo; o último vai até agora). */
function limites(j,from){
  const ini=j.pts.map(p=>p.ini.getTime()),fim=ini.slice(1).concat(Date.parse(j.to.replace(" ","T")+"Z"));
  const f0=Date.parse(from.replace(" ","T")+"Z");
  if(f0>=ini[0])return j.pts.map((p,i)=>({k:p.k,a:ini[i],b:fim[i]}));
  return [{k:"_",a:f0,b:ini[0]}]; // janela anterior inteira num balde só (só o total importa)
}
/** R$ por mês corrido dia a dia (cada dia vale valor/dias do mês), a partir do 1º dia do mês em que a taxa foi criada. */
function fixoNoIntervalo(valor,desde,a,b){
  a=Math.max(a,desde);if(b<=a)return 0;
  let tot=0,t=a;
  while(t<b){
    const br=new Date(t-3*3600e3),y=br.getUTCFullYear(),m=br.getUTCMonth();
    const fimMes=Date.UTC(y,m+1,1,3),diasMes=new Date(Date.UTC(y,m+1,0)).getUTCDate();
    const ate=Math.min(b,fimMes);
    tot+=valor*(ate-t)/(diasMes*864e5);t=ate;
  }
  return tot;
}
function inicioDoMes(sqlTs){
  const t=Date.parse(String(sqlTs||"").replace(" ","T")+"Z");if(!t)return 0;
  const br=new Date(t-3*3600e3);return Date.UTC(br.getUTCFullYear(),br.getUTCMonth(),1,3);
}
function taxas(j,from,fs){
  let lista;try{lista=require("./fin-taxas").lista();}catch{lista=[];}
  const receita={};for(const f of fs)for(const [k,v] of Object.entries(f.porBalde))receita[k]=(receita[k]||0)+v;
  let entrada=null;const ent=()=>entrada||(entrada=somaSeries(j,from,ENTRADA));
  return lista.map(t=>{
    const v=Number(t.valor)||0;let porBalde={};
    if(t.tipo==="mp")porBalde=somaSeries(j,from,taxaMp(Math.max(0,Math.trunc(v))));
    else if(t.tipo==="pct_entrada")for(const [k,x] of Object.entries(ent()))porBalde[k]=Math.round(x*v/10000);
    else if(t.tipo==="pct_receita")for(const [k,x] of Object.entries(receita))porBalde[k]=Math.round(Math.max(0,x)*v/10000);
    else if(t.tipo==="por_saque")for(const [k,x] of Object.entries(serie(j,"decided_at",from,"SELECT {b} b,COUNT(*) v FROM referral_withdrawals WHERE status='paid' AND {w} GROUP BY b")))porBalde[k]=x*v;
    else if(t.tipo==="fixo_mes"){const desde=inicioDoMes(t.criado_em);for(const l of limites(j,from))porBalde[l.k]=Math.round(fixoNoIntervalo(v,desde,l.a,l.b));}
    const cents=totalDe(porBalde);
    return {id:t.id,nome:t.nome,tipo:t.tipo,valor:v,fixa:!!t.fixa,criado_em:t.criado_em,cents,porBalde};
  });
}
/** Quantos pagamentos do MP no período têm a taxa real (o resto é estimado pela %). */
function mpReal(j){
  const q=(tab,col,cond)=>store.row(`SELECT COUNT(*) n,SUM(CASE WHEN ${tab}.taxa_cents IS NOT NULL THEN 1 ELSE 0 END) r FROM ${cond} AND ${col}>=? AND ${col}<?`,j.from,j.to)||{};
  try{
    const a=q("wallet_deposits",DEP_COL,"wallet_deposits WHERE status='approved'"),b=q("o","o.paid_at",`orders o WHERE ${MP_ORDEM}`);
    return {total:num(a.n)+num(b.n),real:num(a.r)+num(b.r)};
  }catch{return {total:0,real:0};}
}
const depSerie=(j,from)=>serie(j,DEP_COL,from,`SELECT {b} b,SUM(amount_cents) v FROM wallet_deposits WHERE status='approved' AND {w} GROUP BY b`);
const saqSerie=(j,from)=>serie(j,"decided_at",from,"SELECT {b} b,SUM(amount_cents) v FROM referral_withdrawals WHERE status='paid' AND {w} GROUP BY b");
const pvSerie=(j,from)=>serie(j,"pago_em",from,"SELECT {b} b,SUM(pago_cents) v FROM pv_jogadores WHERE pago_em IS NOT NULL AND devolvido_em IS NULL AND vale_id IS NULL AND {w} GROUP BY b");
const pedSerie=(j,from)=>serie(j,"created_at",from,"SELECT {b} b,COUNT(*) v FROM referral_withdrawals WHERE {w} GROUP BY b");
/** Total só da janela anterior (from=prev, to=from). */
function anterior(j,fn){const jj={...j,to:j.from};return totalDe(fn(jj,j.prev));}
// % vs. período anterior; "zero" = nada nos dois, "novo" = só agora, "neg" = era positivo e ficou negativo, "na" = anterior negativo (% não faz sentido).
const delta=(agora,antes)=>antes>0?(agora<0?"neg":Math.round((agora-antes)*100/antes)):antes===0?(agora===0?"zero":"novo"):"na";

/* ---------- jogos mais jogados: pessoas diferentes que jogaram (sala de campeonato ou Partida Valendo) ---------- */
function jogos(j){
  return GAMES.map(g=>({id:g.id,name:g.name,players:sum(`SELECT COUNT(*) v FROM (
      SELECT m.discord_id FROM squad_members m JOIN squad_rooms r ON r.id=m.room_id JOIN tournaments t ON t.id=r.tournament_id
        WHERE t.game_id=? AND COALESCE(t.test_mode,0)=0 AND m.joined_at>=? AND m.joined_at<?
      UNION
      SELECT pj.discord_id FROM pv_jogadores pj JOIN pv_partidas pp ON pp.id=pj.partida_id
        WHERE pp.game_id=? AND pj.pago_em IS NOT NULL AND pj.pago_em>=? AND pj.pago_em<?)`,g.id,j.from,j.to,g.id,j.from,j.to)}))
    .sort((a,b)=>b.players-a.players);
}

/* ---------- saques esperando pagamento (o Cofre paga) ---------- */
function pendentes(){
  let risco=()=>null;try{risco=require("./cofre").payoutRisk;}catch{/* sem cofre */}
  return all(`SELECT w.id,w.discord_id,w.amount_cents,COALESCE(w.fee_cents,0) fee_cents,w.created_at,w.paying_at,w.cancelar_em,w.revisao,w.na_hora_em,w.pix_key,w.status,
      COALESCE(u.display_name,u.username,w.discord_id) name
    FROM referral_withdrawals w LEFT JOIN user_accounts u ON u.discord_id=w.discord_id
    WHERE w.status='requested' ORDER BY w.id ASC LIMIT 50`).map(w=>{
      const r=risco(w.discord_id);
      let motivos=[];try{motivos=JSON.parse(w.revisao||"[]");}catch{motivos=[];}
      return {...w,amount_cents:num(w.amount_cents),payout_cents:num(w.amount_cents)-num(w.fee_cents),risk:r?r.message:"",semJogar:sacouSemJogar(w),
        motivos:Array.isArray(motivos)?motivos.map(String):[]};
    });
}
/** Depositou até 3 dias antes de pedir o saque e não gastou nada no site desde esse depósito. Gasto devolvido não conta. */
function sacouSemJogar(w){
  const dep=store.row(`SELECT COALESCE(approved_at,created_at) at,amount_cents FROM wallet_deposits WHERE discord_id=? AND status='approved'
    AND COALESCE(approved_at,created_at)<=? AND COALESCE(approved_at,created_at)>=datetime(?,'-3 days') ORDER BY id DESC LIMIT 1`,w.discord_id,w.created_at,w.created_at);
  if(!dep)return null;
  const gastou=sum(`SELECT
      (SELECT COUNT(*) FROM squad_payments WHERE discord_id=? AND created_at>=? AND status='approved' AND vale_id IS NULL)
     +(SELECT COUNT(*) FROM pv_jogadores WHERE discord_id=? AND pago_em>=? AND pago_cents>0 AND devolvido_em IS NULL AND vale_id IS NULL)
     +(SELECT COUNT(*) FROM wallet_spends WHERE discord_id=? AND created_at>=? AND reverted_at IS NULL)
     +(SELECT COUNT(*) FROM passe_elite WHERE discord_id=? AND created_at>=? AND reverted_at IS NULL)
     +(SELECT COUNT(*) FROM guild_plan_payments WHERE discord_id=? AND created_at>=? AND status='approved') v`,...Array(5).fill([w.discord_id,dep.at]).flat()); // só ?: o Node 22 do servidor erra com ?1 e ?2
  return gastou?null:{deposito_cents:num(dep.amount_cents),em:dep.at};
}

/* ---------- horário dos depósitos (dia da semana × hora, Brasília) ---------- */
function horarios(j){
  const grade=Array.from({length:7},()=>Array(24).fill(0));
  for(const r of all(`SELECT CAST(strftime('%w',datetime(${DEP_COL},'${BR}')) AS INTEGER) d,CAST(strftime('%H',datetime(${DEP_COL},'${BR}')) AS INTEGER) h,SUM(amount_cents) v
      FROM wallet_deposits WHERE status='approved' AND ${DEP_COL}>=? AND ${DEP_COL}<? GROUP BY d,h`,j.from,j.to))grade[num(r.d)][num(r.h)]=num(r.v);
  let pico=null;
  grade.forEach((linha,d)=>linha.forEach((v,h)=>{if(v>0&&(!pico||v>pico.v))pico={d,h,v};}));
  return {grade,pico:pico?{dia:SEMANA[pico.d],hora:pico.h,cents:pico.v}:null};
}
/* ---------- quem mais depositou ---------- */
function topDepositos(j,limit=5){
  return all(`SELECT d.discord_id,COALESCE(u.display_name,u.username,d.discord_id) name,SUM(d.amount_cents) v,COUNT(*) n
    FROM wallet_deposits d LEFT JOIN user_accounts u ON u.discord_id=d.discord_id
    WHERE d.status='approved' AND ${DEP_COL.replace(/approved_at|created_at/g,m=>"d."+m)}>=? AND ${DEP_COL.replace(/approved_at|created_at/g,m=>"d."+m)}<?
    GROUP BY d.discord_id ORDER BY v DESC LIMIT ?`,j.from,j.to,limit).map(r=>({id:r.discord_id,name:r.name,cents:num(r.v),count:num(r.n)}));
}

/* ---------- alertas ---------- */
function alertas(j,pend){
  const out=[];
  // Saque na hora (22 Dez 2026): o que o site segurou para você confirmar, com o motivo.
  const segurados=pend.filter(w=>w.motivos.length&&!w.risk);
  if(segurados.length)out.push({tom:"y",titulo:`${segurados.length} ${segurados.length===1?"saque esperando":"saques esperando"} a sua confirmação`,
    texto:`${segurados[0].name}: ${segurados[0].motivos[0]}${segurados.length>1?` (e mais ${segurados.length-1})`:""}. Confirme ou recuse no Cofre.`});
  for(const w of pend){
    if(w.risk)out.push({tom:"r",titulo:`Não pague o saque de ${w.name}`,texto:w.risk});
    else if(w.semJogar)out.push({tom:"r",titulo:"Saque logo depois do depósito, sem jogar",
      texto:`${w.name} depositou ${money(w.semJogar.deposito_cents)} e pediu saque de ${money(w.amount_cents)} sem gastar nada no site.`});
  }
  const atrasados=pend.filter(w=>Date.parse(w.created_at.replace(" ","T")+"Z")<Date.now()-864e5);
  if(atrasados.length)out.push({tom:"y",titulo:`${atrasados.length} ${atrasados.length===1?"saque esperando":"saques esperando"} há mais de 24 h`,texto:"Pague ou recuse em Saques para aprovar."});
  const revisao=sum("SELECT COUNT(*) v FROM wallet_deposits WHERE status='review'");
  if(revisao)out.push({tom:"y",titulo:`${revisao} ${revisao===1?"depósito":"depósitos"} em revisão`,texto:"O Mercado Pago não confirmou sozinho: confira no Cofre."});
  const estornos=all(`SELECT COUNT(*) n,COALESCE(SUM(amount_cents),0) v FROM wallet_deposits WHERE status='reversed' AND COALESCE(decided_at,approved_at,created_at)>=?`,j.from)[0]||{n:0,v:0};
  if(num(estornos.n))out.push({tom:"y",titulo:`${num(estornos.n)} ${num(estornos.n)===1?"depósito estornado":"depósitos estornados"} no período`,texto:`${money(estornos.v)} voltaram para quem pagou (MED ou contestação).`});
  const dias=all(`SELECT strftime('%Y-%m-%d',datetime(${DEP_COL},'${BR}')) d,SUM(amount_cents) v FROM wallet_deposits WHERE status='approved' AND ${DEP_COL}>=? GROUP BY d ORDER BY v DESC LIMIT 1`,j.from)[0];
  if(dias&&num(dias.v)>0){
    const hoje=new Date(Date.now()-3*3600e3).toISOString().slice(0,10),ontem=new Date(Date.now()-27*3600e3).toISOString().slice(0,10);
    if(dias.d===hoje||dias.d===ontem)out.push({tom:"v",titulo:"Recorde de depósitos num dia",texto:`${money(dias.v)} em ${dias.d.slice(8,10)}/${dias.d.slice(5,7)}, o melhor dia do período.`});
  }
  if(!out.length)out.push({tom:"g",titulo:"Tudo em ordem",texto:"Nenhum saque suspeito, nenhum depósito em revisão e nenhum estorno no período."});
  return out;
}

/** Tudo que o dashboard mostra, para a janela escolhida. */
function painel(key=PADRAO,now=new Date()){
  const j=janela(key,now),B=baldes(j);
  const ponto=map=>B.map(b=>num(map[b.k]));
  const dep=depSerie(j,j.from),saq=saqSerie(j,j.from),pv=pvSerie(j,j.from),ped=pedSerie(j,j.from);
  const fs=fontes(j),cs=custos(j),tx=taxas(j,j.from,fs);
  const lucroPorBalde={};for(const f of fs)for(const [k,v] of Object.entries(f.porBalde))lucroPorBalde[k]=(lucroPorBalde[k]||0)+v;
  for(const [k,v] of Object.entries(cs.porBalde))lucroPorBalde[k]=(lucroPorBalde[k]||0)-v;
  for(const t of tx)for(const [k,v] of Object.entries(t.porBalde))lucroPorBalde[k]=(lucroPorBalde[k]||0)-v;
  const taxaPorBalde={};for(const t of tx)for(const [k,v] of Object.entries(t.porBalde))taxaPorBalde[k]=(taxaPorBalde[k]||0)+v;
  const T={dep:totalDe(dep),saq:totalDe(saq),pv:totalDe(pv)};
  const totTx=tx.reduce((s,t)=>s+t.cents,0);
  const lucro=fs.reduce((s,f)=>s+f.cents,0)-cs.cents-totTx;
  const A={dep:anterior(j,depSerie),saq:anterior(j,saqSerie),pv:anterior(j,pvSerie)};
  const jA={...j,to:j.from},fsA=fontes(jA,j.prev),csA=custos(jA,j.prev),txA=taxas(jA,j.prev,fsA);
  A.lucro=fsA.reduce((s,f)=>s+f.cents,0)-csA.cents-txA.reduce((s,t)=>s+t.cents,0);
  const pend=pendentes();
  const serieDep=ponto(dep),serieSaq=ponto(saq);
  return {
    periodo:{key:j.key,label:j.label,sub:j.sub,bucket:j.bucket},
    opcoes:Object.entries(PERIODOS).map(([k,p])=>({key:k,label:p.label,sub:p.sub})),
    labels:B.map(b=>b.label),
    nomes:B.map(b=>b.nome),
    kpis:{
      depositado:{cents:T.dep,delta:delta(T.dep,A.dep),serie:serieDep},
      sacado:{cents:T.saq,delta:delta(T.saq,A.saq),serie:serieSaq},
      diferenca:{cents:T.dep-T.saq,delta:delta(T.dep-T.saq,A.dep-A.saq),serie:serieDep.map((v,i)=>v-serieSaq[i])},
      lucro:{cents:lucro,delta:delta(lucro,A.lucro),serie:ponto(lucroPorBalde)},
      pendentes:{cents:pend.reduce((s,w)=>s+w.payout_cents,0),count:pend.length,serie:ponto(ped)},
      valendo:{cents:T.pv,delta:delta(T.pv,A.pv),serie:ponto(pv)},
    },
    mensal:{depositado:serieDep,sacado:serieSaq,lucro:ponto(lucroPorBalde),taxas:ponto(taxaPorBalde)},
    fontes:fs.map(({key,label,cents})=>({key,label,cents})).sort((a,b)=>b.cents-a.cents),
    custos:cs.cents,lucro,
    taxas:tx.map(({id,nome,tipo,valor,fixa,cents,criado_em})=>({id,nome,tipo,valor,fixa,cents,criado_em})),taxasTotal:totTx,mpReal:mpReal(j),
    jogos:jogos(j),
    pendentes:pend,
    alertas:alertas(j,pend),
    horarios:horarios(j),
    top:topDepositos(j),
    atualizado:now,
  };
}

module.exports={sacouSemJogar,painel,PERIODOS,PADRAO,janela,baldes,money,serie,MP_ORDEM,DEP_COL,pendentes};

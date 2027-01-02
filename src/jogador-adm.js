"use strict";
/*
 * Perfil do jogador para o painel (dono, 27 Dez 2026): "win rate, quando depositou, quanto sacou, datas de depósitos e
 * saques, quanto já contribuiu, quanto já ganhou e perdeu, quantas pessoas convidou, quanto lucrou convidando, quanto o
 * site lucrou com os convites dele x quanto ele lucrou, alertas de suspeita de fraude".
 *
 * Só leitura: nada aqui mexe em dinheiro nem bloqueia ninguém. Pagar ou recusar saque continua só no Cofre.
 *
 * As contas usam as MESMAS fontes do Financeiro (src/financeiro.js), só que por jogador:
 *   contribuiu      = loja + Passe Elite + plano Pro + inscrição de campeonato oficial + taxa de saque, do aluguel e da
 *                     Partida Valendo (5% da parte de cada um)
 *   lucro com ele   = contribuiu − prêmios oficiais que ele levou − bônus dele de elo − taxa do Mercado Pago
 *   convites        = lucro com os convidados dele + compras feitas com o código dele − o que o site pagou a ele por isso
 */
const store=require("./store");
const community=require("./community");
const referrals=require("./referrals");
const fin=require("./financeiro");

const ID=/^\d{16,22}$/;
const num=v=>Number(v)||0;
const v1=(sql,...a)=>num(store.row(sql,...a)?.v);
const money=fin.money;
const plural=(n,um,muitos)=>`${n} ${n===1?um:muitos}`;
const ms=sql=>{const t=Date.parse(String(sql||"").replace(" ","T")+"Z");return Number.isFinite(t)?t:0;};
const diasDesde=(sql,now)=>{const t=ms(sql);return t?Math.max(0,Math.floor((now-t)/864e5)):null;};

/* ---------- de onde vem e para onde vai o dinheiro do site, por jogador ----------
 * id = coluna de quem gerou · v = valor em centavos · col = data (para o gráfico) */
const OFICIAL="NOT IN (SELECT tournament_id FROM campeonato_jogador)";
// A taxa da Partida Valendo é gravada na partida (pv_partidas.taxa_cents): aqui ela é repartida entre quem pagou, na
// proporção do que cada um pôs, sem perder centavo. Quem teve a parte estornada pelo banco não conta.
const TAXA_PV=`(SELECT t.discord_id,t.em,t.taxa*t.ate/t.tot-t.taxa*(t.ate-t.pago)/t.tot v FROM (
    SELECT j.discord_id,p.finalizada_em em,p.taxa_cents taxa,j.pago_cents pago,SUM(j.pago_cents) OVER (PARTITION BY j.partida_id ORDER BY j.id) ate,SUM(j.pago_cents) OVER (PARTITION BY j.partida_id) tot
    FROM pv_jogadores j JOIN pv_partidas p ON p.id=j.partida_id
    WHERE p.status='finalizada' AND p.taxa_cents>0 AND j.pago_em IS NOT NULL AND j.devolvido_em IS NULL AND j.pago_cents>0
      AND NOT (j.lado!=p.vencedor AND EXISTS(SELECT 1 FROM pv_estornos e WHERE e.partida_id=j.partida_id AND e.de_id=j.discord_id))) t) x`;
const RECEITA=[
  {key:"loja",label:"Compras na loja",id:"o.discord_id",v:"o.price_cents",col:"o.paid_at",de:"orders o",onde:"o.status='paid'"},
  {key:"loja",label:"Compras na loja",id:"x.to_id",v:"-x.amount_cents",col:"x.created_at",de:"camp_dinheiro x",onde:"x.kind='taxa' AND x.reverted_at IS NULL"},
  {key:"passe",label:"Passe Elite",id:"x.discord_id",v:"x.amount_cents",col:"x.created_at",de:"passe_elite x",onde:"x.reverted_at IS NULL"},
  {key:"camp",label:"Inscrições de campeonato",id:"x.discord_id",v:"x.amount_cents",col:"x.created_at",de:"squad_payments x JOIN tournaments t ON t.id=x.tournament_id",
    onde:`x.status='approved' AND COALESCE(t.test_mode,0)=0 AND x.tournament_id ${OFICIAL}`},
  {key:"valendo",label:"Taxa da Partida Valendo",id:"x.discord_id",v:"x.v",col:"x.em",de:TAXA_PV,onde:"x.v>0"},
  {key:"plano",label:"Plano Pro de guilda",id:"x.discord_id",v:"x.amount_cents",col:"x.created_at",de:"guild_plan_payments x",onde:"x.status='approved'"},
  {key:"saque",label:"Taxa dos saques",id:"x.discord_id",v:"COALESCE(x.fee_cents,0)",col:"x.decided_at",de:"referral_withdrawals x",onde:"x.status='paid'"},
  {key:"aluguel",label:"Taxa do aluguel de membro",id:"x.from_id",v:"x.amount_cents",col:"x.created_at",de:"guild_rent_payments x",onde:"x.role='platform' AND x.status='approved'"},
];
const mpBp=()=>{try{return Math.max(0,Math.trunc(num(require("./fin-taxas").mpBp())));}catch{return 99;}};
const CUSTO=()=>{const bp=mpBp();return [
  {key:"premio",label:"Prêmios oficiais que ele levou",id:"x.discord_id",v:"x.amount_cents",col:"x.created_at",de:"prize_payouts x",onde:`x.reverted_at IS NULL AND x.tournament_id ${OFICIAL}`},
  {key:"bonus",label:"Bônus de elo dele",id:"x.discord_id",v:"x.amount_cents",col:"x.created_at",de:"referral_rewards x",onde:"x.kind IN ('player','elo_ele')"},
  {key:"mp",label:"Taxa do Mercado Pago",id:"x.discord_id",v:`COALESCE(x.taxa_cents,ROUND(x.amount_cents*${bp}/10000.0))`,col:"COALESCE(x.approved_at,x.created_at)",de:"wallet_deposits x",onde:"x.status='approved'"},
  {key:"mp",label:"Taxa do Mercado Pago",id:"o.discord_id",v:`COALESCE(o.taxa_cents,ROUND(o.price_cents*${bp}/10000.0))`,col:"o.paid_at",de:"orders o",onde:fin.MP_ORDEM},
];};
// O que o site pagou a ele por trazer gente: bônus dos convidados e comissão das vendas com o código.
const CONVITE=[
  {key:"bonus",label:"Bônus de convite",id:"x.discord_id",v:"x.amount_cents",col:"x.created_at",de:"referral_rewards x",onde:"x.kind NOT IN ('player','elo_ele')"},
  {key:"comissao",label:"Comissão de vendas",id:"x.discord_id",v:"x.amount_cents",col:"x.created_at",de:"affiliate_commissions x",onde:"x.status='liberada'"},
];
/** Soma de cada conta (para a lista). */
function porConta(fontes){
  const m=new Map();
  for(const f of fontes)for(const r of store.all(`SELECT ${f.id} i,SUM(${f.v}) v FROM ${f.de} WHERE ${f.onde} GROUP BY i`))
    if(r.i!=null)m.set(String(r.i),(m.get(String(r.i))||0)+num(r.v));
  return m;
}
/** Itens de uma conta, juntando as fontes da mesma chave: [{key,label,cents}]. */
function itens(fontes,id){
  const out=new Map();
  for(const f of fontes){
    const v=v1(`SELECT SUM(${f.v}) v FROM ${f.de} WHERE ${f.onde} AND ${f.id}=?`,id);
    const x=out.get(f.key)||{key:f.key,label:f.label,cents:0};x.cents+=v;out.set(f.key,x);
  }
  return [...out.values()];
}
const total=l=>l.reduce((s,x)=>s+x.cents,0);
const serieDe=(j,fontes,id)=>{const m={};
  for(const f of fontes)for(const [k,v] of Object.entries(fin.serie(j,f.col,j.from,`SELECT {b} b,SUM(${f.v}) v FROM ${f.de} WHERE ${f.onde} AND {w} AND ${f.id}=? GROUP BY b`,[id])))m[k]=(m[k]||0)+v;
  return m;};

/* ---------- partidas valendo (resultado de cada uma para ele) ---------- */
const PV_SQL=`SELECT p.id,p.codigo,p.nome,p.game_id,p.modo_jogo,p.por_time,p.times,p.origem,p.valor_cents,p.vencedor,p.finalizada_em em,j.lado,j.pago_cents pago,
    COALESCE((SELECT SUM(x.amount_cents) FROM pv_premios x WHERE x.partida_id=p.id AND x.discord_id=j.discord_id AND x.revertido_em IS NULL),0)
    -COALESCE((SELECT SUM(e.amount_cents) FROM pv_estornos e WHERE e.partida_id=p.id AND e.discord_id=j.discord_id),0)
    +COALESCE((SELECT SUM(e.amount_cents) FROM pv_estornos e WHERE e.partida_id=p.id AND e.de_id=j.discord_id),0) recebeu
  FROM pv_partidas p JOIN pv_jogadores j ON j.partida_id=p.id
  WHERE p.status='finalizada' AND p.vencedor IS NOT NULL AND j.saiu_em IS NULL AND j.devolvido_em IS NULL AND j.pago_em IS NOT NULL`;
function partidas(id){
  return store.all(`${PV_SQL} AND j.discord_id=? ORDER BY p.finalizada_em DESC,p.id DESC`,id).map(p=>({...p,tipo:"pv",ganhou:num(p.lado)===num(p.vencedor),pago:num(p.pago),recebeu:num(p.recebeu),saldo:num(p.recebeu)-num(p.pago)}));
}
/** Com quem ele joga: contra quem mais ganhou e para quem mais perdeu (sinal de resultado combinado). */
function adversarios(id){
  const rows=store.all(`SELECT o.discord_id x,COALESCE(u.display_name,u.username,o.discord_id) name,COUNT(DISTINCT p.id) n,
      COUNT(DISTINCT CASE WHEN p.vencedor=me.lado THEN p.id END) v,COUNT(DISTINCT CASE WHEN p.vencedor=o.lado THEN p.id END) d,
      COUNT(DISTINCT CASE WHEN p.vencedor=o.lado AND p.finalizada_em>datetime('now','-30 days') THEN p.id END) d30
    FROM pv_partidas p JOIN pv_jogadores me ON me.partida_id=p.id AND me.discord_id=? AND me.saiu_em IS NULL AND me.devolvido_em IS NULL AND me.pago_em IS NOT NULL
    JOIN pv_jogadores o ON o.partida_id=p.id AND o.lado!=me.lado AND o.saiu_em IS NULL AND o.devolvido_em IS NULL AND o.pago_em IS NOT NULL
    LEFT JOIN user_accounts u ON u.discord_id=o.discord_id
    WHERE p.status='finalizada' AND p.vencedor IS NOT NULL GROUP BY o.discord_id ORDER BY n DESC,x LIMIT 50`,id);
  return rows.map(r=>({id:r.x,name:r.name,n:num(r.n),v:num(r.v),d:num(r.d),d30:num(r.d30)}));
}
/* ---------- campeonatos: inscrição paga × prêmio recebido ---------- */
function campeonatos(id){
  const m=new Map(),pega=t=>{const k=Number(t);if(!m.has(k))m.set(k,{id:k,pago:0,recebeu:0});return m.get(k);};
  for(const r of store.all("SELECT tournament_id t,SUM(amount_cents) v,MAX(created_at) em FROM squad_payments WHERE discord_id=? AND status='approved' GROUP BY t",id)){const c=pega(r.t);c.pago+=num(r.v);c.em=r.em;}
  for(const r of store.all("SELECT tournament_id t,SUM(amount_cents) v,MAX(created_at) em FROM prize_payouts WHERE discord_id=? AND reverted_at IS NULL GROUP BY t",id)){const c=pega(r.t);c.recebeu+=num(r.v);c.em=r.em;}
  for(const r of store.all("SELECT tournament_id t,SUM(amount_cents) v,MAX(created_at) em FROM camp_dinheiro WHERE to_id=? AND kind='premio' AND reverted_at IS NULL GROUP BY t",id)){const c=pega(r.t);c.recebeu+=num(r.v);c.em=r.em;}
  for(const c of (()=>{try{return community.championshipsFor(id);}catch{return [];}})()){
    const x=pega(c.id);x.title=c.title;x.game_id=c.game_id;x.official=c.official;x.placement=c.placement;x.totalTeams=c.totalTeams;x.em=x.em||c.starts_at;
    x.resultado=c.official&&(c.result==="campeao"||c.result==="derrota")?c.result:"";
  }
  return [...m.values()].map(c=>{
    const t=c.title?null:store.row("SELECT title,game_id FROM tournaments WHERE id=?",c.id);
    // Só conta como perda depois que acabou (com colocação ou prêmio pago); antes disso o dinheiro está "em jogo".
    return {...c,tipo:"camp",title:c.title||t?.title||"Campeonato #"+c.id,game_id:c.game_id||t?.game_id||"",acabou:Boolean(c.resultado)||c.recebeu>0,ganhou:c.resultado==="campeao",saldo:c.recebeu-c.pago};
  }).sort((a,b)=>String(b.em||"").localeCompare(String(a.em||"")));
}

/* ---------- quem divide aparelho com quem ---------- */
const ligadas=id=>{try{return require("./contas-ligadas").linkedAccounts(id);}catch{return [];}};

/**
 * Sinais de fraude, com peso. Nenhum bane nem segura nada sozinho: é para a staff olhar antes de pagar.
 * 0–19 baixo · 20–49 médio · 50 ou mais alto.
 */
function sinais(id,{lig,convidados,pvs,adv,saldo},now){
  const out=[],add=(code,peso,titulo,texto)=>out.push({code,peso,tom:peso>=25?"r":"y",titulo,texto});
  const nomes=l=>l.slice(0,3).map(x=>x.name).join(", ")+(l.length>3?` e mais ${l.length-3}`:"");
  const ban=store.row("SELECT reason FROM hidra_bans WHERE discord_id=? AND lifted_at IS NULL LIMIT 1",id);
  if(ban)add("banido",50,"Conta banida no Hidra",ban.reason||"Banimento ativo.");
  const susp=store.row("SELECT reason FROM hidra_suspects WHERE discord_id=? AND lifted_at IS NULL LIMIT 1",id);
  if(susp)add("suspeito",25,"Marcado como suspeito no Hidra",susp.reason||"");
  const est=store.row("SELECT COUNT(*) n,COALESCE(SUM(amount_cents),0) v FROM wallet_deposits WHERE discord_id=? AND status='reversed'",id);
  if(num(est.n))add("estorno",40,`${plural(num(est.n),"depósito estornado","depósitos estornados")}`,`${money(est.v)} voltaram para quem pagou (MED ou contestação).`);
  if(saldo.available<0)add("saldo-negativo",40,"Saldo negativo",`A conta deve ${money(-saldo.available)} ao site.`);
  const fortes=lig.filter(x=>x.strong),banidas=fortes.filter(x=>x.banned),fracas=lig.filter(x=>!x.strong);
  if(banidas.length)add("ligada-banida",40,"Divide aparelho com conta banida",nomes(banidas)+".");
  const conv=new Set(convidados.map(c=>c.id)),dele=fortes.filter(x=>conv.has(x.discord_id));
  if(dele.length)add("auto-convite",40,"Convidou contas do próprio aparelho",`${nomes(dele)}: mesmo navegador ou mesmo PC. Pode ser ele mesmo convidando para ganhar bônus.`);
  const pai=store.row("SELECT referred_by r FROM user_accounts WHERE discord_id=?",id)?.r;
  if(pai&&fortes.some(x=>x.discord_id===String(pai)))add("convidado-por-si",30,"Foi convidado por uma conta do mesmo aparelho","Pode ser a segunda conta de quem convidou.");
  const outras=fortes.filter(x=>!x.banned&&!conv.has(x.discord_id)&&x.discord_id!==String(pai||""));
  if(outras.length)add("mesmo-aparelho",20,`${plural(outras.length,"outra conta","outras contas")} no mesmo aparelho`,nomes(outras)+".");
  // Os mesmos avisos que seguram o saque na hora.
  const PESO={"sem-jogar":30,"conta-nova":10,"mesmo-adversario":35,"de-conta-nova":20,"perdedor-em-serie":30};
  const TIT={"sem-jogar":"Depositou e não jogou","conta-nova":"Conta nova","mesmo-adversario":"Ganha sempre do mesmo jogador","de-conta-nova":"Recebeu de conta nova","perdedor-em-serie":"Adversário perdendo em série"};
  try{
    const sql=new Date(now).toISOString().slice(0,19).replace("T"," ");
    for(const a of require("./saque-na-hora").avisos({discord_id:id,created_at:sql,amount_cents:0})){
      if(a.code==="sem-jogar"){const s=fin.sacouSemJogar({discord_id:id,created_at:sql});if(!s||now-ms(s.em)<6*3600e3)continue;add(a.code,PESO[a.code],TIT[a.code],`Depositou ${money(s.deposito_cents)} há ${Math.max(1,Math.round((now-ms(s.em))/3600e3))} h e não usou no site. Se pedir saque, confira antes.`);continue;}
      add(a.code,PESO[a.code]||15,TIT[a.code]||"Comportamento estranho",a.texto+".");
    }
  }catch{/* sem os avisos do saque */}
  const entrega=adv.find(x=>x.d30>=3&&x.d30>=x.n*.75);
  if(entrega)add("entrega",25,"Perde sempre para o mesmo jogador",`Perdeu ${entrega.d30} de ${entrega.n} partidas valendo para ${entrega.name} (30 dias). Pode ser jeito de passar dinheiro.`);
  const vit=pvs.filter(p=>p.ganhou).length;
  if(pvs.length>=10&&vit/pvs.length>=.8)add("win-rate",20,"Win rate fora do normal",`Ganhou ${vit} de ${pvs.length} partidas valendo. Vale conferir com o Hidra.`);
  const rev=v1("SELECT COUNT(*) v FROM wallet_deposits WHERE discord_id=? AND status='review'",id);
  if(rev)add("revisao",10,`${plural(rev,"depósito","depósitos")} em análise`,"O Mercado Pago não confirmou sozinho: confira no Cofre.");
  const den=v1("SELECT COUNT(DISTINCT reporter_id) v FROM chat_reports WHERE reported_id=? AND status!='dismissed'",id);
  if(den)add("denuncias",Math.min(15,5*den),`Denunciado no chat por ${plural(den,"pessoa","pessoas")}`,"Veja em Denúncias.");
  if(fracas.length)add("mesma-internet",5,`${plural(fracas.length,"conta","contas")} na mesma internet`,`${nomes(fracas)}. Sinal fraco: pode ser família ou lan house.`);
  out.sort((a,b)=>b.peso-a.peso);
  const pontos=Math.min(100,out.reduce((s,x)=>s+x.peso,0));
  return {pontos,nivel:pontos>=50?"alto":pontos>=20?"medio":"baixo",lista:out};
}

/** O que dá para fazer com esse jogador para o site ganhar mais ou perder menos. No máximo 4, a mais útil primeiro. */
function oportunidades(d){
  const out=[],add=(titulo,texto)=>out.push({titulo,texto});
  const dep=d.depositos,parado=d.semAtividade;
  if(d.risco.nivel==="alto")add("Não dê bônus nem pague saque sem conferir","O risco está alto: veja os alertas e confirme no Cofre.");
  if(d.saldo.available>=1000&&parado!=null&&parado>=7)add("Saldo parado",`Tem ${money(d.saldo.available)} na carteira e está há ${plural(parado,"dia","dias")} sem jogar. Chame para uma partida ou copa.`);
  if(dep.count>0&&parado!=null&&parado>=14)add("Jogador sumido",`Já depositou ${money(dep.cents)} e está há ${plural(parado,"dia","dias")} parado. Um cupom ou convite para uma copa pode trazer de volta.`);
  if(dep.count===0&&d.diasDeConta>=2)add("Nunca depositou",`Conta com ${plural(d.diasDeConta,"dia","dias")} e nenhum depósito. Uma copa grátis é um bom começo.`);
  if(d.convites.total>=3&&d.convites.resultado>0)add("Bom divulgador",`Cada convidado dele deixou em média ${money(Math.round(d.convites.lucroSite/d.convites.total))} no site. Vale propor uma parceria.`);
  if(d.convites.total>=3&&d.convites.resultado<0)add("Convites dando prejuízo",`O site pagou ${money(d.convites.eleLucrou)} e os convidados deixaram ${money(d.convites.lucroSite)}. Confira se são contas de verdade.`);
  if(d.valendo.n>=5&&!d.receita.some(r=>["loja","passe","camp"].includes(r.key)&&r.cents>0))add("Só joga Partida Valendo","Ali o site ganha só a taxa. Ofereça o Passe Elite ou uma copa oficial.");
  if(d.posicao&&d.posicao<=10&&d.lucro>=2000&&!(parado>=14))add("Cuide desse jogador",`É o ${d.posicao}º que mais dá lucro ao site. Atenda rápido no suporte e avise primeiro das copas.`);
  return out.slice(0,4);
}

/* ---------- lista de jogadores ---------- */
const FILTROS=[["todos","Todos"],["lucro","Mais lucro"],["prejuizo","Prejuízo"],["suspeitos","Suspeitos"],["sumidos","Sumidos"],["parado","Saldo parado"],["novos","Novos"]];
const POR_PAGINA=40;
/** Contas com algum sinal forte que dá para ver numa consulta só (o perfil mostra todos). */
function suspeitos(){
  const s=new Map(),add=(rows,motivo)=>{for(const r of rows){const k=String(r.i);if(!s.has(k))s.set(k,[]);s.get(k).push(motivo);}};
  add(store.all("SELECT DISTINCT discord_id i FROM hidra_bans WHERE lifted_at IS NULL AND discord_id IS NOT NULL"),"Banido no Hidra");
  add(store.all("SELECT DISTINCT discord_id i FROM wallet_deposits WHERE status='reversed'"),"Depósito estornado");
  add(store.all("SELECT DISTINCT discord_id i FROM hidra_suspects WHERE lifted_at IS NULL"),"Suspeito no Hidra");
  add(store.all("SELECT DISTINCT discord_id i FROM account_marks WHERE kind='browser' AND value_hash IN (SELECT value_hash FROM account_marks WHERE kind='browser' GROUP BY value_hash HAVING COUNT(DISTINCT discord_id)>1)"),"Mesmo navegador de outra conta");
  add(store.all("SELECT DISTINCT discord_id i FROM referral_withdrawals WHERE status='requested' AND revisao IS NOT NULL AND revisao!='[]'"),"Saque com aviso");
  return s;
}
/** Última vez que fez algo que importa: depositou, jogou valendo ou entrou em sala de campeonato. */
function atividade(){
  const m=new Map();
  for(const sql of ["SELECT discord_id i,MAX(COALESCE(approved_at,created_at)) t FROM wallet_deposits WHERE status='approved' GROUP BY i",
    "SELECT discord_id i,MAX(entrou_em) t FROM pv_jogadores GROUP BY i","SELECT discord_id i,MAX(joined_at) t FROM squad_members GROUP BY i"])
    for(const r of store.all(sql))if(r.t&&String(r.t)>(m.get(String(r.i))||""))m.set(String(r.i),String(r.t));
  return m;
}
/** Lucro do site com cada conta (o próprio jogo dela, sem os convites) e a posição no ranking. */
function lucros(){
  const rec=porConta(RECEITA),cus=porConta(CUSTO()),m=new Map(rec);
  for(const [k,v] of cus)m.set(k,(m.get(k)||0)-v);
  return {lucro:m,receita:rec};
}
const posicaoDe=(m,id)=>{const eu=m.get(id)||0;if(eu<=0)return 0;let n=1;for(const v of m.values())if(v>eu)n++;return n;};

function lista({filtro="todos",q="",pagina=1}={},now=Date.now()){
  if(!FILTROS.some(f=>f[0]===filtro))filtro="todos";
  const {lucro}=lucros(),ativ=atividade(),sus=suspeitos();
  const soma=(sql)=>new Map(store.all(sql).map(r=>[String(r.i),r]));
  const dep=soma("SELECT discord_id i,SUM(amount_cents) v,COUNT(*) n,MAX(COALESCE(approved_at,created_at)) t FROM wallet_deposits WHERE status='approved' GROUP BY i");
  const saq=soma("SELECT discord_id i,SUM(amount_cents) v,COUNT(*) n,MAX(decided_at) t FROM referral_withdrawals WHERE status='paid' GROUP BY i");
  const inv=soma("SELECT referred_by i,COUNT(*) n FROM user_accounts WHERE referred_by IS NOT NULL GROUP BY i");
  const pv=soma(`SELECT j.discord_id i,COUNT(*) n,SUM(CASE WHEN j.lado=p.vencedor THEN 1 ELSE 0 END) v FROM pv_partidas p JOIN pv_jogadores j ON j.partida_id=p.id
    WHERE p.status='finalizada' AND p.vencedor IS NOT NULL AND j.saiu_em IS NULL AND j.devolvido_em IS NULL AND j.pago_em IS NOT NULL GROUP BY i`);
  const busca=String(q||"").replace(/\s+/g," ").trim().slice(0,80);
  let contas;
  if(busca.length>=2)contas=community.searchAccounts(busca).map(u=>store.row("SELECT discord_id,username,display_name,avatar_hash,created_at,last_login_at FROM user_accounts WHERE discord_id=?",u.discord_id));
  else contas=store.all("SELECT discord_id,username,display_name,avatar_hash,created_at,last_login_at FROM user_accounts");
  let rows=contas.filter(Boolean).map(u=>{
    const id=String(u.discord_id),d=dep.get(id),s=saq.get(id),p=pv.get(id),ult=ativ.get(id)||"";
    return {id,name:u.display_name||u.username||id,username:u.username||"",avatar:community.avatarUrl(u),desde:u.created_at,login:u.last_login_at,ultima:ult,parado:diasDesde(ult,now),
      depositado:num(d?.v),depositos:num(d?.n),ultimoDeposito:d?.t||"",sacado:num(s?.v),ultimoSaque:s?.t||"",lucro:lucro.get(id)||0,convidados:num(inv.get(id)?.n),
      pvN:num(p?.n),pvV:num(p?.v),suspeita:sus.get(id)||[]};
  });
  const contagem={todos:rows.length,suspeitos:rows.filter(r=>r.suspeita.length).length,prejuizo:rows.filter(r=>r.lucro<0).length};
  const por=(k,s=-1)=>(a,b)=>(a[k]>b[k]?1:a[k]<b[k]?-1:0)*s;
  const recente=(a,b)=>String(b.ultima||b.login||b.desde||"").localeCompare(String(a.ultima||a.login||a.desde||""));
  if(filtro==="lucro")rows=rows.filter(r=>r.lucro>0).sort(por("lucro"));
  else if(filtro==="prejuizo")rows=rows.filter(r=>r.lucro<0).sort(por("lucro",1));
  else if(filtro==="suspeitos")rows=rows.filter(r=>r.suspeita.length).sort((a,b)=>b.suspeita.length-a.suspeita.length||recente(a,b));
  else if(filtro==="sumidos")rows=rows.filter(r=>r.depositos>0&&r.parado!=null&&r.parado>=14).sort(por("depositado"));
  else if(filtro==="novos")rows=rows.filter(r=>now-ms(r.desde)<7*864e5).sort((a,b)=>String(b.desde).localeCompare(String(a.desde)));
  else if(filtro==="parado"){
    // Saldo é a conta mais cara: só para quem já teve dinheiro no site.
    rows=rows.filter(r=>r.depositos>0||r.pvN>0).map(r=>({...r,saldo:referrals.balance(r.id).available})).filter(r=>r.saldo>=1000&&(r.parado==null||r.parado>=7)).sort(por("saldo"));
  }else if(!busca)rows.sort(recente);
  const paginas=Math.max(1,Math.ceil(rows.length/POR_PAGINA)),pg=Math.min(paginas,Math.max(1,Math.trunc(num(pagina))||1));
  return {filtro,q:busca,pagina:pg,paginas,total:rows.length,contagem,
    rows:rows.slice((pg-1)*POR_PAGINA,pg*POR_PAGINA).map(r=>({...r,saldo:r.saldo??referrals.balance(r.id).available}))};
}

/** Tudo do perfil de um jogador. null = conta não existe. */
function perfil(discordId,{periodo="mes"}={},now=Date.now()){
  const id=String(discordId||"");
  if(!ID.test(id))return null;
  const u=store.row("SELECT discord_id,username,display_name,avatar_hash,created_at,last_login_at,referred_by,referred_at,invite_code,affiliate_code FROM user_accounts WHERE discord_id=?",id);
  if(!u)return null;
  const saldo=referrals.balance(id);
  // Dinheiro que entrou e saiu, com as datas.
  const depositos=store.all(`SELECT id,amount_cents cents,status,created_at pedido,COALESCE(approved_at,created_at) em,room_id,donate_to,plan_guild_id,camp_id,valendo_id FROM wallet_deposits
    WHERE discord_id=? AND status!='pending' ORDER BY em DESC,id DESC LIMIT 200`,id).map(d=>({...d,para:d.valendo_id?"Partida Valendo":d.room_id?"Inscrição de campeonato":d.camp_id?"Prêmio do campeonato dele":d.plan_guild_id?"Plano Pro":d.donate_to?"Doação":"Carteira"}));
  const saques=store.all("SELECT id,amount_cents cents,COALESCE(fee_cents,0) taxa,status,created_at pedido,decided_at em,na_hora_em,cancelar_em FROM referral_withdrawals WHERE discord_id=? ORDER BY created_at DESC,id DESC LIMIT 200",id);
  const resumo=(tab,cond,data)=>{const r=store.row(`SELECT COUNT(*) n,COALESCE(SUM(amount_cents),0) v,MIN(${data}) a,MAX(${data}) b,COALESCE(MAX(amount_cents),0) m FROM ${tab} WHERE discord_id=? AND ${cond}`,id);
    return {count:num(r.n),cents:num(r.v),primeiro:r.a||"",ultimo:r.b||"",maior:num(r.m),medio:num(r.n)?Math.round(num(r.v)/num(r.n)):0};};
  const dep=resumo("wallet_deposits","status='approved'","COALESCE(approved_at,created_at)"),saq=resumo("referral_withdrawals","status='paid'","decided_at");
  // O site com ele.
  const receita=itens(RECEITA,id),custo=itens(CUSTO(),id),contribuiu=total(receita),custos=total(custo),lucro=contribuiu-custos;
  const L=lucros().lucro,posicao=posicaoDe(L,id);
  // Jogando: cada partida ou campeonato encerrado vira um saldo; positivo soma em "ganhou", negativo em "perdeu".
  const pvs=partidas(id),camps=campeonatos(id),fechados=[...pvs,...camps.filter(c=>c.acabou)];
  const ganhou=fechados.reduce((s,x)=>s+Math.max(0,x.saldo),0),perdeu=fechados.reduce((s,x)=>s+Math.max(0,-x.saldo),0);
  const emJogo=v1(`SELECT SUM(j.pago_cents) v FROM pv_jogadores j JOIN pv_partidas p ON p.id=j.partida_id WHERE j.discord_id=? AND j.pago_em IS NOT NULL AND j.devolvido_em IS NULL AND j.saiu_em IS NULL AND p.status NOT IN ('finalizada','cancelada')`,id)
    +camps.filter(c=>!c.acabou).reduce((s,c)=>s+c.pago,0);
  const taxa=(v,n)=>n?Math.round(v*100/n):null;
  const vPv=pvs.filter(p=>p.ganhou).length,done=camps.filter(c=>c.resultado),tit=done.filter(c=>c.ganhou).length;
  const modo=new Map();for(const p of pvs){const k=`${p.modo_jogo==="br"?"Battle Royale":p.origem==="fila"?"Fila":"Clash"} · ${{1:"X1",2:"Duo",3:"Trio",4:"Squad"}[p.por_time]||p.por_time+"x"+p.por_time}`;const x=modo.get(k)||{label:k,n:0,v:0};x.n++;if(p.ganhou)x.v++;modo.set(k,x);}
  const recentes=[...pvs.map(p=>({em:p.em,ganhou:p.ganhou})),...done.map(c=>({em:c.em,ganhou:c.ganhou}))].sort((a,b)=>String(b.em).localeCompare(String(a.em))).slice(0,10);
  // Convites: o que os convidados deixaram no site × o que ele ganhou por trazê-los.
  const convidados=store.all("SELECT discord_id,username,display_name,avatar_hash,referred_at FROM user_accounts WHERE referred_by=? ORDER BY referred_at DESC,discord_id",id).map(c=>{
    const cid=String(c.discord_id);
    return {id:cid,name:c.display_name||c.username||cid,avatar:community.avatarUrl(c),em:c.referred_at,lucroSite:L.get(cid)||0,
      deposito:v1("SELECT SUM(amount_cents) v FROM wallet_deposits WHERE discord_id=? AND status='approved'",cid),
      ele:v1("SELECT SUM(amount_cents) v FROM referral_rewards WHERE discord_id=? AND source_discord_id=? AND kind NOT IN ('player','elo_ele')",id,cid)
        +v1("SELECT SUM(amount_cents) v FROM affiliate_commissions WHERE discord_id=? AND buyer_discord_id=? AND status='liberada'",id,cid)};
  });
  const pagos=itens(CONVITE,id),eleLucrou=total(pagos),aLiberar=v1("SELECT SUM(amount_cents) v FROM affiliate_commissions WHERE discord_id=? AND status='a_liberar'",id);
  // Compras com o código dele de quem NÃO é convidado dele (a dos convidados já está no lucro deles).
  const porCodigo=v1(`SELECT SUM(c.paid_cents) v FROM affiliate_commissions c LEFT JOIN user_accounts b ON b.discord_id=c.buyer_discord_id
    WHERE c.discord_id=? AND c.status='liberada' AND COALESCE(b.referred_by,'')!=?`,id,id);
  const lucroSite=convidados.reduce((s,c)=>s+c.lucroSite,0)+porCodigo;
  const convites={total:convidados.length,depositaram:convidados.filter(c=>c.deposito>0).length,ativos:referrals.activeInvitees(id),eleLucrou,aLiberar,pagos,porCodigo,lucroSite,resultado:lucroSite-eleLucrou,lista:convidados};
  const lig=ligadas(id),adv=adversarios(id);
  const ultima=[dep.ultimo,store.row("SELECT MAX(entrou_em) t FROM pv_jogadores WHERE discord_id=?",id)?.t,store.row("SELECT MAX(joined_at) t FROM squad_members WHERE discord_id=?",id)?.t].filter(Boolean).sort().pop()||"";
  const j=fin.janela(periodo,new Date(now)),B=fin.baldes(j),ponto=m=>B.map(b=>num(m[b.k]));
  const sDep=serieDe(j,[{id:"x.discord_id",v:"x.amount_cents",col:"COALESCE(x.approved_at,x.created_at)",de:"wallet_deposits x",onde:"x.status='approved'"}],id);
  const sSaq=serieDe(j,[{id:"x.discord_id",v:"x.amount_cents",col:"x.decided_at",de:"referral_withdrawals x",onde:"x.status='paid'"}],id);
  const sLuc=serieDe(j,RECEITA,id);for(const [k,v] of Object.entries(serieDe(j,CUSTO(),id)))sLuc[k]=(sLuc[k]||0)-v;
  const pai=u.referred_by?store.row("SELECT discord_id,display_name,username FROM user_accounts WHERE discord_id=?",u.referred_by):null;
  const d={id,name:u.display_name||u.username||id,username:u.username||"",avatar:community.avatarUrl(u),desde:u.created_at,diasDeConta:diasDesde(u.created_at,now)||0,login:u.last_login_at,
    ultima,semAtividade:diasDesde(ultima,now),cpf:referrals.maskCpf(referrals.boundCpf(id)),senhaSaque:require("./senha-saque").estado(id),
    convidadoPor:pai?{id:String(pai.discord_id),name:pai.display_name||pai.username}:null,codigo:u.invite_code||"",
    saldo,depositos:dep,saques:saq,saqueAberto:saques.find(s=>s.status==="requested")||null,listaDepositos:depositos,listaSaques:saques,
    box:require("./boxes").gastoDe(id),receita,custo,contribuiu,custos,lucro,posicao,ganhou,perdeu,resultado:ganhou-perdeu,emJogo,
    winRate:{geral:taxa(vPv+tit,pvs.length+done.length),v:vPv+tit,n:pvs.length+done.length},valendo:{n:pvs.length,v:vPv,pct:taxa(vPv,pvs.length)},camp:{n:done.length,v:tit,pct:taxa(tit,done.length),podios:done.filter(c=>c.placement&&c.placement<=3).length},
    modos:[...modo.values()].sort((a,b)=>b.n-a.n),recentes,partidas:[...pvs,...camps].sort((a,b)=>String(b.em||"").localeCompare(String(a.em||""))).slice(0,60),adversarios:adv.slice(0,5),
    convites,ligadas:lig,
    grafico:{periodo:{key:j.key,label:j.label,sub:j.sub,bucket:j.bucket},opcoes:Object.entries(fin.PERIODOS).map(([k,p])=>({key:k,label:p.label,sub:p.sub})),labels:B.map(b=>b.label),nomes:B.map(b=>b.nome),mensal:{depositado:ponto(sDep),sacado:ponto(sSaq),lucro:ponto(sLuc)}}};
  d.risco=sinais(id,{lig,convidados,pvs,adv,saldo},now);
  d.tags=[d.posicao&&d.posicao<=10&&d.lucro>=2000?["vip","VIP · "+d.posicao+"º em lucro"]:null,d.diasDeConta<7?["novo","Conta nova"]:null,
    dep.count&&d.semAtividade!=null&&d.semAtividade>=14?["sumido","Sumido há "+d.semAtividade+" dias"]:null,d.lucro+convites.resultado<0?["prejuizo","Dá prejuízo"]:null].filter(Boolean);
  d.ideias=oportunidades(d);
  return d;
}

/** Registra quem da staff abriu o perfil de quem (uma vez a cada 12 h por dupla): são dados de dinheiro de jogador. */
function registraVisita(adminId,discordId){
  const meta=JSON.stringify({jogador:String(discordId)});
  if(store.row("SELECT 1 x FROM audit_logs WHERE event='admin.jogador.visto' AND actor=? AND metadata=? AND created_at>datetime('now','-12 hours') LIMIT 1",String(adminId),meta))return false;
  store.audit("admin.jogador.visto",null,String(adminId),meta);
  return true;
}

module.exports={RECEITA,CUSTO,CONVITE,perfil,lista,FILTROS,registraVisita,sinais};

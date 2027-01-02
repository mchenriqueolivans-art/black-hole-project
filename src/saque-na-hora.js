"use strict";
/*
 * Saque sem espera (dono, 27 Dez 2026: "tira a limitação de 80 dias para sacar, coloca instantâneo"). Ligado por padrão:
 * todo o saldo pode ser pedido na hora, sem a espera de WALLET_HOLD_DAYS (ela continua valendo para outras travas,
 * como não repassar doação recebida, e para mostrar ao dono quanto do saque veio de Pix recente). SAQUE_NA_HORA=0
 * volta ao jeito antigo (depósito só sai depois da espera). O Pix sai sozinho só com o saque automático do Mercado Pago
 * pronto (automatico()); antes disso, o pedido vai para o Cofre e o dono paga, com os avisos abaixo à vista.
 *
 * Saque na hora (dono, 22 Dez 2026: "quero o Pix na hora, porém com algumas regras para evitar isso [o golpe do Pix
 * devolvido]: saques acima de R$ 50 no dia apenas com confirmação, avisos de comportamento estranho").
 *
 * Ligar: SAQUE_NA_HORA=1 (precisa do saque automático do Mercado Pago pronto: src/mp-saque.js).
 * Quando o jogador pede o saque, o site decide sozinho:
 *   - PAGA NA HORA (Pix automático, sem a senha do Cofre) se TUDO vale:
 *       · o total pedido hoje por essa conta (com este) fica em até R$ 50   (SAQUE_NA_HORA_LIMITE_DIA, em reais)
 *       · nenhum aviso de comportamento estranho (lista em avisos())
 *       · o site ainda não pagou sozinho mais que o teto do dia            (SAQUE_NA_HORA_TETO_SITE, em reais; 1.000)
 *       · nenhum depósito estornado (MED) recente na conta (cofre.payoutRisk)
 *   - SEGURA PARA O DONO CONFIRMAR no Cofre se qualquer regra falhar: grava os motivos (Cofre e Financeiro mostram)
 *     e avisa a equipe no Discord.
 * Com o saque na hora ligado, dinheiro ainda na espera de 7 dias (depósito, prêmio de partida, doação) pode ser
 * pedido: até R$ 50 no dia sai sozinho se não houver aviso; acima disso, você decide vendo de onde veio o dinheiro.
 * Comissão de venda e bônus de convite continuam na espera (são os prazos de reembolso das compras).
 */
const store=require("./store");

const reais=(env,padrao)=>{const n=Number(String(process.env[env]??"").replace(",","."));return Math.round((Number.isFinite(n)&&n>=0&&String(process.env[env]??"").trim()!==""?Math.min(n,100000):padrao)*100);};
const limiteDia=()=>reais("SAQUE_NA_HORA_LIMITE_DIA",50);
const tetoSite=()=>reais("SAQUE_NA_HORA_TETO_SITE",1000);
const money=c=>(Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const nome=id=>{const u=store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",String(id));return String(u&&(u.display_name||u.username)||"conta "+String(id).slice(-4));};
const HOJE="date(datetime('now','-3 hours'))";              // dia de Brasília

/** Saque sem a espera: ligado por padrão (dono, 27 Dez 2026); SAQUE_NA_HORA=0 desliga. */
function ligado(){return String(process.env.SAQUE_NA_HORA??"").trim()!=="0";}
/** Por onde o Pix sai sozinho: "asaas" (dono, 29 Dez 2026), "mercadopago" ou null (nenhum pronto). */
function meio(){
  try{if(require("./asaas").saqueLigado())return "asaas";}catch{/* sem Asaas */}
  try{if(require("./mp-saque").ready())return "mercadopago";}catch{/* sem Mercado Pago */}
  return null;
}
/** O Pix sai sozinho: ligado, com limite do dia e um meio automático pronto. */
function automatico(){return ligado()&&limiteDia()>0&&Boolean(meio());}
const ativo=ligado;
/** Quanto essa conta já pediu hoje (pedidos abertos e pagos). */
const pedidoHoje=discordId=>Number(store.row(`SELECT COALESCE(SUM(amount_cents),0) v FROM referral_withdrawals
  WHERE discord_id=? AND status IN ('requested','paid') AND date(datetime(created_at,'-3 hours'))=${HOJE}`,String(discordId)).v);
/** Quanto o site já mandou sozinho hoje. */
const pagoSozinhoHoje=()=>Number(store.row(`SELECT COALESCE(SUM(amount_cents),0) v FROM referral_withdrawals
  WHERE na_hora_em IS NOT NULL AND status IN ('requested','paid') AND date(datetime(na_hora_em,'-3 hours'))=${HOJE}`).v);

/*
 * Avisos de comportamento estranho (qualquer um segura o saque para você confirmar). Janela: últimos 7 dias.
 *  1. Depositou há pouco e pediu saque sem jogar nada (o dinheiro só "passou" pelo site).
 *  2. Conta nova no site (menos de 7 dias).
 *  3. Ganhou 3 ou mais partidas valendo do MESMO jogador (sinal de alguém perdendo de propósito).
 *  4. Recebeu dinheiro (partida valendo, doação, aluguel, prêmio ou sobra de campeonato de jogador) de conta nova.
 *     Vale também o colega de time que abriu mão da parte dele do prêmio no combinado.
 *  5. Ganhou de alguém que perdeu 3 ou mais partidas valendo em 24 h (sinal de alguém "entregando" dinheiro).
 */
function avisos(w){
  const id=String(w.discord_id),out=[];
  try{
    const s=require("./financeiro").sacouSemJogar(w);
    if(s)out.push({code:"sem-jogar",texto:`Depositou ${money(s.deposito_cents)} há pouco e pediu saque sem jogar nada`});
  }catch{/* sem financeiro */}
  const conta=store.row("SELECT created_at FROM user_accounts WHERE discord_id=?",id);
  if(conta&&store.row("SELECT 1 x WHERE ?>datetime('now','-7 days')",conta.created_at)){
    const dias=Math.max(0,Math.floor((Date.now()-Date.parse(String(conta.created_at).replace(" ","T")+"Z"))/864e5));
    out.push({code:"conta-nova",texto:`Conta nova: entrou no site há ${dias===0?"menos de 1 dia":dias===1?"1 dia":dias+" dias"}`});
  }
  // Partidas valendo que ESTA conta ganhou nos últimos 7 dias, com quem pagou do outro lado.
  const vitorias=store.all(`SELECT p.id,p.finalizada_em,o.discord_id x,o.pago_cents
    FROM pv_partidas p
    JOIN pv_jogadores me ON me.partida_id=p.id AND me.discord_id=? AND me.lado=p.vencedor AND me.saiu_em IS NULL
    JOIN pv_jogadores o ON o.partida_id=p.id AND o.lado!=p.vencedor AND o.pago_em IS NOT NULL AND o.devolvido_em IS NULL
    WHERE p.status='finalizada' AND p.finalizada_em>datetime('now','-7 days')`,id);
  const porAdversario=new Map();
  for(const v of vitorias)porAdversario.set(v.x,(porAdversario.get(v.x)||new Set()).add(v.id));
  for(const [x,ps] of porAdversario)if(ps.size>=3){out.push({code:"mesmo-adversario",texto:`Ganhou ${ps.size} partidas valendo de ${nome(x)} em 7 dias`});break;}
  // Prêmio que veio de adversário com vale-inscrição (2 Jan 2027): o dono confere antes, para dois amigos não trocarem vale por Pix.
  // Vale também para quem recebeu o prêmio por doação ou aluguel de alguém que ganhou assim.
  const ganhosComVale=x=>Number(store.row(`SELECT COUNT(DISTINCT p.id) n FROM pv_partidas p
    JOIN pv_jogadores me ON me.partida_id=p.id AND me.discord_id=? AND me.lado=p.vencedor AND me.saiu_em IS NULL
    JOIN pv_jogadores o ON o.partida_id=p.id AND o.vale_id IS NOT NULL AND o.devolvido_em IS NULL
    WHERE p.status='finalizada' AND p.finalizada_em>datetime('now','-30 days')`,x).n);
  const comVale=ganhosComVale(id);
  if(comVale>0)out.push({code:"vale",texto:`Ganhou ${comVale} partida${comVale>1?"s":""} com vale-inscrição no pote em 30 dias`});
  else for(const r of store.all(`SELECT from_id x FROM wallet_donations WHERE to_id=? AND status='approved' AND created_at>datetime('now','-30 days')
    UNION SELECT from_id FROM guild_rent_payments WHERE to_id=? AND status='approved' AND created_at>datetime('now','-30 days')`,id,id))
    if(ganhosComVale(r.x)>0){out.push({code:"vale",texto:`Recebeu dinheiro de ${nome(r.x)}, que ganhou partida com vale-inscrição no pote em 30 dias`});break;}
  const novos=new Map();
  // Capitão que pagou o time inteiro (27 Dez 2026) ou quem pagou por outro no combinado da fila (31 Dez 2026): quem jogou
  // de graça também recebeu do dinheiro dele.
  const patrocinado=store.all(`SELECT c.discord_id x,c.pago_cents FROM pv_partidas p
    JOIN pv_jogadores me ON me.partida_id=p.id AND me.discord_id=? AND me.lado=p.vencedor AND me.saiu_em IS NULL
    JOIN pv_jogadores c ON c.partida_id=p.id AND c.lado=p.vencedor AND ((c.capitao=1 AND p.paga='capitao') OR c.deve_cents>p.valor_cents) AND c.discord_id!=me.discord_id AND c.pago_em IS NOT NULL AND c.devolvido_em IS NULL
    WHERE p.status='finalizada' AND p.finalizada_em>datetime('now','-7 days')`,id);
  // Combinado em que o colega pagou a parte dele (ou menos) e abriu mão do prêmio: conta o que ele deixou de receber pelo
  // que pagou, quando foi esta conta que ficou com mais do que a parte dela.
  const cedeu=[];
  for(const p of store.all(`SELECT p.id,p.vencedor,p.valor_cents FROM pv_partidas p
    JOIN pv_jogadores me ON me.partida_id=p.id AND me.discord_id=? AND me.lado=p.vencedor AND me.saiu_em IS NULL AND me.deve_cents IS NOT NULL
    WHERE p.status='finalizada' AND p.finalizada_em>datetime('now','-7 days')`,id)){
    const time=store.all(`SELECT j.discord_id x,j.pago_cents pago,j.deve_cents deve,COALESCE((SELECT SUM(r.amount_cents) FROM pv_premios r WHERE r.partida_id=j.partida_id AND r.discord_id=j.discord_id AND r.revertido_em IS NULL),0) ganhou
      FROM pv_jogadores j WHERE j.partida_id=? AND j.lado=? AND j.saiu_em IS NULL AND j.pago_em IS NOT NULL AND j.devolvido_em IS NULL`,p.id,p.vencedor);
    const pagaram=time.reduce((t,j)=>t+Number(j.pago),0),premio=time.reduce((t,j)=>t+Number(j.ganhou),0);
    const falta=j=>pagaram?Math.floor(premio*Number(j.pago)/pagaram)-Number(j.ganhou):0,folga=premio/100;   // folga: arredondamento da %
    if(!time.some(j=>j.x===id&&falta(j)< -folga))continue;
    for(const j of time)if(j.x!==id&&Number(j.deve)<=Number(p.valor_cents)&&falta(j)>folga)cedeu.push({x:j.x,pago_cents:falta(j)});   // quem pagou a mais já está acima
  }
  for(const v of [...vitorias,...patrocinado,...cedeu])if(Number(v.pago_cents)>0&&store.row("SELECT 1 x FROM user_accounts WHERE discord_id=? AND created_at>datetime('now','-7 days')",v.x))
    novos.set(v.x,(novos.get(v.x)||0)+Number(v.pago_cents||0));
  for(const d of store.all(`SELECT d.from_id x,d.amount_cents v FROM wallet_donations d JOIN user_accounts u ON u.discord_id=d.from_id
    WHERE d.to_id=? AND d.status='approved' AND d.created_at>datetime('now','-7 days') AND u.created_at>datetime('now','-7 days')`,id))
    novos.set(d.x,(novos.get(d.x)||0)+Number(d.v||0));
  for(const d of store.all(`SELECT g.from_id x,g.amount_cents v FROM guild_rent_payments g JOIN user_accounts u ON u.discord_id=g.from_id
    WHERE g.to_id=? AND g.status='approved' AND g.created_at>datetime('now','-7 days') AND u.created_at>datetime('now','-7 days')`,id))
    novos.set(d.x,(novos.get(d.x)||0)+Number(d.v||0));
  // Prêmio e sobra de campeonato de jogador: conta quem pôs dinheiro no caixa e quem pagou inscrição, até o valor recebido.
  // A inscrição só paga prêmio nas formas com inscrições; na forma Pix ou carteira ela vai toda para a sobra.
  for(const d of store.all(`SELECT f.x,MIN(SUM(f.v),p.v) v
    FROM (SELECT d.tournament_id t,SUM(d.amount_cents) v,MAX(d.kind='sobra' OR COALESCE(c.pagar_com,'') NOT IN ('pix','carteira')) insc
      FROM camp_dinheiro d LEFT JOIN campeonato_jogador c ON c.tournament_id=d.tournament_id
      WHERE d.to_id=? AND d.kind IN ('premio','sobra') AND d.reverted_at IS NULL AND d.created_at>datetime('now','-7 days') GROUP BY d.tournament_id) p
    JOIN (SELECT tournament_id t,from_id x,amount_cents v,0 insc FROM camp_dinheiro WHERE kind='fundo' AND reverted_at IS NULL
      UNION ALL SELECT tournament_id,discord_id,amount_cents,1 FROM squad_payments WHERE status='approved') f ON f.t=p.t AND f.insc<=p.insc AND f.x!=?
    JOIN user_accounts u ON u.discord_id=f.x AND u.created_at>datetime('now','-7 days') GROUP BY p.t,f.x`,id,id))
    novos.set(d.x,(novos.get(d.x)||0)+Number(d.v||0));
  if(novos.size){const [x,v]=[...novos].sort((a,b)=>b[1]-a[1])[0];
    out.push({code:"de-conta-nova",texto:`Recebeu ${money(v)} de conta nova (${nome(x)}${novos.size>1?` e mais ${novos.size-1}`:""})`});}
  for(const v of vitorias){
    const perdas=Number(store.row(`SELECT COUNT(DISTINCT p.id) n FROM pv_partidas p
      JOIN pv_jogadores j ON j.partida_id=p.id AND j.discord_id=? AND j.lado!=p.vencedor AND j.pago_em IS NOT NULL AND j.devolvido_em IS NULL
      WHERE p.status='finalizada' AND p.finalizada_em BETWEEN datetime(?,'-24 hours') AND datetime(?,'+24 hours')`,v.x,v.finalizada_em,v.finalizada_em).n);
    if(perdas>=3){out.push({code:"perdedor-em-serie",texto:`Ganhou de ${nome(v.x)}, que perdeu ${perdas} partidas valendo em 24 h`});break;}
  }
  return out;
}

/** Quanto do pedido veio de dinheiro ainda dentro da janela de devolução do Pix (só informação para quem confirma). */
function emEspera(w){
  const b=require("./referrals").balance(w.discord_id);
  const antes=b.available+Number(w.amount_cents);      // saldo antes do pedido (o pedido já saiu do disponível)
  const livre=Math.max(0,antes-b.held);
  return Math.max(0,Math.min(Number(w.amount_cents),Number(w.amount_cents)-livre));
}

/** Decide: paga sozinho (motivos vazio) ou segura para confirmar (com os motivos). */
function decidir(w){
  const motivos=avisos(w).map(a=>a.texto);
  // Limite do dia e teto do site: só valem para o Pix automático (sem ele, todo saque já passa pelo dono).
  if(automatico()){
    const hoje=pedidoHoje(w.discord_id);
    if(hoje>limiteDia())motivos.push(`Passou de ${money(limiteDia())} no dia (${money(hoje)} pedidos hoje)`);
    const site=pagoSozinhoHoje();
    if(site+Number(w.amount_cents)>tetoSite())motivos.push(`O site já pagou ${money(site)} sozinho hoje (teto ${money(tetoSite())})`);
  }
  try{const r=require("./cofre").payoutRisk(w.discord_id);if(r)motivos.push(r.message);}catch{/* sem cofre */}
  const espera=emEspera(w);
  return {motivos,espera};
}

function avisar(result){
  try{const p=require("./discord").notifyPayment(result);if(p&&p.catch)p.catch(()=>{});}catch{/* bot fora do ar */}
}
const pedirConfirmacao=(w,motivos,espera)=>{
  store.run("UPDATE referral_withdrawals SET revisao=? WHERE id=?",JSON.stringify(motivos.slice(0,8)),w.id);
  store.audit("saque.na_hora.segurado",w.id,w.discord_id,JSON.stringify({motivos,espera_cents:espera}));
  avisar({kind:"saque-confirmar",id:Number(w.id),nome:nome(w.discord_id),valor:Number(w.amount_cents),motivos,espera});
};

/** Chamado logo depois de cada pedido de saque. Nunca lança (o pedido já foi gravado). */
async function aoPedir(withdrawalId,opts={}){
  if(!ligado())return {skipped:true};
  // Pelo Asaas: confere antes se há dinheiro na conta. Sem saldo, o pedido nem é travado: fica esperando no Cofre.
  const via=automatico()?meio():null;
  let semSaldo="",saldo=null;
  if(via==="asaas"){
    try{saldo=await require("./asaas").saldoCents(opts.fetcher?{fetcher:opts.fetcher}:{});}
    catch{semSaldo="O Asaas não respondeu na hora do pedido";}
  }
  const w=store.row("SELECT * FROM referral_withdrawals WHERE id=?",Number(withdrawalId));
  if(!w||w.status!=="requested"||w.paying_at)return {skipped:true};
  const {motivos,espera}=decidir(w);
  if(saldo!==null&&saldo<require("./referrals").payoutCents(w))semSaldo=`Falta saldo no Asaas: tem ${money(saldo)}`;
  if(semSaldo)motivos.push(semSaldo);
  if(motivos.length){pedirConfirmacao(w,motivos,espera);return {auto:false,motivos};}
  // Sem o Pix automático do Mercado Pago ainda: vai para o Cofre como sempre, e a equipe fica sabendo na hora.
  if(!automatico()){
    store.audit("saque.na_hora.manual",w.id,w.discord_id,JSON.stringify({espera_cents:espera}));
    avisar({kind:"saque-pedido",id:Number(w.id),nome:nome(w.discord_id),valor:Number(w.amount_cents),espera});
    return {auto:false,manual:true};
  }
  try{
    const out=await require("./cofre").pagarSozinho(w.id,{...opts,meio:via||"mercadopago"});
    // Conta do Asaas ainda pedindo aprovação manual: o Pix só sai depois do toque no app.
    if(out.authorized===false){avisar({kind:"saque-confirmar",id:Number(w.id),nome:nome(w.discord_id),valor:Number(w.amount_cents),motivos:["Aprove a transferência no app do Asaas"],espera});return {auto:true,aprovar:true,pid:out.tid};}
    avisar({kind:"saque-na-hora",id:Number(w.id),nome:nome(w.discord_id),valor:Number(w.amount_cents),espera});
    return {auto:true,pid:out.pid||out.tid};
  }catch(error){
    const msg=String(error&&error.message||error).slice(0,140);
    // Ficou incerto no Mercado Pago: o Cofre mostra "Tentar de novo"; não marca para confirmar por cima.
    if(error&&error.code==="asaas-incerto"){avisar({kind:"saque-confirmar",id:Number(w.id),nome:nome(w.discord_id),valor:Number(w.amount_cents),motivos:["O Asaas não confirmou o Pix: o site está procurando. Não pague de novo"],espera});return {auto:false,incerto:true};}
    if(error&&error.code==="mp-incerto"){avisar({kind:"saque-confirmar",id:Number(w.id),nome:nome(w.discord_id),valor:Number(w.amount_cents),motivos:["O Mercado Pago não confirmou o Pix automático: confira no Cofre"],espera});return {auto:false,incerto:true};}
    pedirConfirmacao(w,["O Pix automático não saiu: "+msg],espera);
    return {auto:false,erro:msg};
  }
}

module.exports={ativo,ligado,meio,automatico,limiteDia,tetoSite,pedidoHoje,pagoSozinhoHoje,avisos,decidir,emEspera,aoPedir};

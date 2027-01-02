"use strict";
/*
 * Aviso de prejuízo no campeonato oficial (dono, 22 Dez 2026: "se o prêmio passar do que as inscrições pagam, aparece
 * 'este campeonato pode dar prejuízo de R$ X'"). Prêmio em reais pela MESMA regra do pagamento pela carteira
 * (wallet.prizeCents: o primeiro valor do texto; "A definir" não conta). A inscrição é por time e as vagas são times.
 * O formulário calcula o mesmo ao vivo (web/ui/admin-campeonato.js); aqui é o aviso do Resumo e os testes.
 */
const store=require("./store");

const CAMPOS=["prize_first","prize_second","prize_third","prize_mvp"];
const money=c=>(Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});

function premioCents(textos){
  const {prizeCents}=require("./wallet");
  return textos.reduce((s,x)=>{const t=String(x||"").trim();if(!t||t==="-"||/^a definir$/i.test(t))return s;return s+(prizeCents(t)||0);},0);
}
/** Conta só campeonato oficial (do painel), fora do modo teste. */
function oficial(t){
  if(!t||Number(t.test_mode)===1)return false;
  try{return !store.row("SELECT 1 x FROM campeonato_jogador WHERE tournament_id=?",t.id);}catch{return true;}
}
/** Números do campeonato: prêmio, o máximo que as inscrições pagam, o que já entrou e o prejuízo. */
function calcular({premio,fee,vagas,entrou=0,pagos=0}){
  premio=Math.max(0,Number(premio)||0);fee=Math.max(0,Number(fee)||0);vagas=Math.max(0,Number(vagas)||0);
  const maximo=fee*vagas;
  return {premio,fee,vagas,maximo,entrou:Number(entrou)||0,pagos:Number(pagos)||0,
    prejuizo:Math.max(0,premio-maximo),minimo:fee>0?Math.ceil(premio/fee):null,faltaAgora:Math.max(0,premio-(Number(entrou)||0))};
}
function doCampeonato(t){
  const entrou=store.row(`SELECT COALESCE(SUM(amount_cents),0) v,COUNT(DISTINCT room_id) n FROM squad_payments WHERE tournament_id=? AND status='approved' AND vale_id IS NULL`,t.id)||{};
  const pagos=Number(store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=? AND status='confirmed'",t.id)?.n)||0;
  return calcular({premio:premioCents(CAMPOS.map(k=>t[k])),fee:t.fee_cents,vagas:t.capacity,entrou:Number(entrou.v)||0,pagos});
}
/** Texto do aviso, ou "" quando não há risco. Mesmas frases do formulário. */
function texto(r){
  if(!r.premio||!r.prejuizo)return "";
  return r.fee>0
    ?`Este campeonato pode dar prejuízo de ${money(r.prejuizo)}: os prêmios somam ${money(r.premio)} e, com as ${r.vagas} vagas pagas, as inscrições dão ${money(r.maximo)}.`
    :`Este campeonato pode dar prejuízo de ${money(r.premio)}: a inscrição é grátis e os prêmios em dinheiro somam ${money(r.premio)}.`;
}
/** Aviso para o Resumo do campeonato (painel). Com as inscrições encerradas, vale o que entrou de verdade. */
function aviso(t){
  if(!oficial(t)||t.status==="cancelled")return null;
  const r=doCampeonato(t);
  if(!r.premio)return null;
  if(r.prejuizo)return {tom:"warn",texto:texto(r),r};
  let pub=false;try{pub=!!store.officialState(t.id).published;}catch{/* sem estado oficial */}
  const fechado=pub||t.status==="closed"||t.status==="live";
  if(fechado&&r.fee>0&&r.entrou<r.premio)
    return {tom:"warn",texto:`Com as inscrições pagas (${money(r.entrou)}), este campeonato dá prejuízo de ${money(r.premio-r.entrou)}: os prêmios somam ${money(r.premio)}.`,r};
  if(!fechado&&r.fee>0&&r.minimo>1)
    return {tom:"info",texto:`Prêmios ${money(r.premio)}. Precisa de pelo menos ${r.minimo} inscrições pagas para não dar prejuízo (entraram ${money(r.entrou)} até agora).`,r};
  return null;
}

module.exports={premioCents,calcular,doCampeonato,texto,aviso,oficial};

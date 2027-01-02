"use strict";
/*
 * Bônus de convite (dono, 2 Jan 2027: "os elos estão diferentes agora… de uma forma que é impossível dar prejuízo para o
 * site"). Quem convidou ganha quando o convidado chega em cada elo de verdade (src/rank.js, que conta partidas).
 *
 * A trava: o elo sozinho não paga nada, porque dá para subir jogando de graça. O bônus só sai do LUCRO que o site já teve
 * com aquele convidado. Somando tudo que já foi pago por causa dele (para quem convidou e para ele, inclusive na regra
 * antiga), o total nunca passa de PARTE_PCT % desse lucro. Chegou no elo e o lucro ainda não cobre: fica "liberando".
 * Conta falsa não adianta: ela só devolveria uma parte do que a própria pessoa gastou.
 *
 * Lucro com o convidado, só com dinheiro que passou da espera (mínimo ESPERA_DIAS, contra estorno):
 *   loja (preço − taxa do pagamento − comissão de afiliado) + plano Pro + o que sobra do Passe Elite (60% cobre os
 *   vales; o que foi pago com vale-inscrição não é lucro) + a parte dele no que sobrou de cada campeonato oficial (inscrições − prêmios) + a parte dele na taxa da
 *   Partida Valendo − taxa dos depósitos dele − prêmios do Diário que ele ganhou.
 * Compra desfeita depois: o bônus que ela pagou sai do saldo (do elo mais alto para o mais baixo).
 */
const store=require("./store");
const rank=require("./rank");

const PARTE_PCT=30;      // no máximo 30% do lucro com o convidado; o site fica com 70% ou mais
const ESPERA_DIAS=7;
const ELOS=Object.freeze([["prata",200,100],["esmeralda",500,100],["diamante",1000,200],["imortal",2000,200],["radiante",10000,500]].map(([key,voce,ele])=>{
  const level=rank.RANKS.findIndex(r=>r.key===key);
  return Object.freeze({key,level,name:rank.RANKS[level].name,icone:`images/rank-${key}.webp`,voce,ele,custo:voce+ele});
}));

const v=(sql,...a)=>Number(store.row(sql,...a)?.v||0);
const espera=()=>`-${Math.max(ESPERA_DIAS,require("./referrals").holdDays())} days`;
const TAXA_SEM_INFO=.05; // pagamento direto sem a taxa real gravada: conta 5%, mais do que qualquer meio cobra no Pix

/** Quanto sobrou de um campeonato oficial: inscrições pagas − prêmios (o maior entre o prometido e o pago). Nunca negativo. */
function sobraDoCampeonato(t){
  const entrou=v("SELECT SUM(amount_cents) v FROM squad_payments WHERE tournament_id=? AND status='approved' AND vale_id IS NULL",t.id);
  const pago=v("SELECT SUM(amount_cents) v FROM prize_payouts WHERE tournament_id=? AND reverted_at IS NULL",t.id);
  const {prizeCents}=require("./wallet");let prometido=0;
  for(const texto of [t.prize_first,t.prize_second,t.prize_third,t.prize_mvp]){
    const x=String(texto||"").trim();if(!x||x==="-"||/^a definir$/i.test(x))continue;
    const c=prizeCents(x);if(!c)return {entrou,sobra:0};           // prêmio que não é em reais (skin, item): não dá para saber a sobra
    prometido+=c;
  }
  return {entrou,sobra:Math.max(0,entrou-Math.max(pago,prometido))};
}
/** {ganhos, custos, total} em centavos: o que o site lucrou com essa conta. */
function lucro(discordId){
  const id=String(discordId),ate=espera();
  let ganhos=v(`SELECT SUM(MAX(0,o.price_cents
      -CASE WHEN COALESCE(o.payment_id,'') LIKE 'carteira-%' THEN 0 ELSE COALESCE(o.taxa_cents,ROUND(o.price_cents*${TAXA_SEM_INFO})) END
      -COALESCE((SELECT SUM(c.amount_cents) FROM affiliate_commissions c WHERE c.order_id=o.id AND c.status IN ('a_liberar','liberada')),0))) v
    FROM orders o WHERE o.discord_id=? AND o.status='paid' AND COALESCE(o.paid_at,o.created_at)<=datetime('now',?)
      AND NOT EXISTS(SELECT 1 FROM campeonato_jogador cj JOIN camp_dinheiro cd ON cd.tournament_id=cj.tournament_id AND cd.kind='taxa' AND cd.reverted_at IS NULL WHERE cj.order_id=o.id)`,id,ate)
    +v("SELECT SUM(amount_cents) v FROM guild_plan_payments WHERE discord_id=? AND status='approved' AND created_at<=datetime('now',?)",id,ate)
    +Math.floor(v("SELECT SUM(amount_cents) v FROM passe_elite WHERE discord_id=? AND reverted_at IS NULL AND created_at<=datetime('now',?)",id,ate)*(100-require("./vales").FUNDO_PCT)/100);
  for(const t of store.all(`SELECT t.id,t.prize_first,t.prize_second,t.prize_third,t.prize_mvp,SUM(p.amount_cents) dele FROM squad_payments p JOIN tournaments t ON t.id=p.tournament_id
      WHERE p.discord_id=? AND p.status='approved' AND p.vale_id IS NULL AND p.created_at<=datetime('now',?) AND t.status!='cancelled' AND COALESCE(t.test_mode,0)=0
        AND EXISTS(SELECT 1 FROM official_tournaments o WHERE o.tournament_id=t.id) AND NOT EXISTS(SELECT 1 FROM campeonato_jogador c WHERE c.tournament_id=t.id)
      GROUP BY t.id`,id,ate)){
    const c=sobraDoCampeonato(t);if(c.entrou>0)ganhos+=Math.floor(c.sobra*Number(t.dele)/c.entrou);
  }
  for(const p of store.all(`SELECT p.taxa_cents,j.pago_cents dele,(SELECT SUM(x.pago_cents) FROM pv_jogadores x WHERE x.partida_id=p.id AND x.pago_em IS NOT NULL AND x.devolvido_em IS NULL) todos
      FROM pv_jogadores j JOIN pv_partidas p ON p.id=j.partida_id WHERE j.discord_id=? AND j.vale_id IS NULL AND j.pago_em IS NOT NULL AND j.devolvido_em IS NULL AND p.status='finalizada' AND p.taxa_cents>0 AND p.finalizada_em<=datetime('now',?)`,id,ate))
    if(Number(p.todos)>0)ganhos+=Math.floor(Number(p.taxa_cents)*Number(p.dele)/Number(p.todos));
  const custos=v(`SELECT SUM(COALESCE(taxa_cents,ROUND(amount_cents*${Number(require("./fin-taxas").mpBp())||99}/10000.0))) v FROM wallet_deposits WHERE discord_id=? AND status='approved'`,id)
    +require("./diario").premiosDe(id);
  return {ganhos,custos,total:ganhos-custos};
}
const teto=cents=>Math.floor(Math.max(0,cents)*PARTE_PCT/100);
const pagoPor=id=>v("SELECT SUM(amount_cents) v FROM referral_rewards WHERE source_discord_id=?",String(id));
const dadosDe=id=>new Set(store.all("SELECT level FROM referral_rewards WHERE kind='elo' AND source_discord_id=?",String(id)).map(r=>Number(r.level)));

/** Grava os bônus de elo que já cabem na trava e tira os que perderam o lucro que os pagava. Pode rodar quantas vezes quiser. */
function sync(discordId,quemConvidou){
  const id=String(discordId),l=lucro(id);let mudou=0;
  store.tx(()=>{
    const dados=dadosDe(id);let pago=pagoPor(id);
    // Estorno: só o que ENTROU conta aqui (gastar mais ou ganhar prêmio do Diário não tira bônus já pago).
    for(const e of [...ELOS].reverse()){
      if(pago<=teto(l.ganhos)||!dados.has(e.level))continue;
      const fora=v("SELECT SUM(amount_cents) v FROM referral_rewards WHERE kind IN ('elo','elo_ele') AND source_discord_id=? AND level=?",id,e.level);
      store.run("DELETE FROM referral_rewards WHERE kind IN ('elo','elo_ele') AND source_discord_id=? AND level=?",id,e.level);
      store.audit("convite.elo.desfeito",null,id,JSON.stringify({elo:e.key,cents:fora}));
      pago-=fora;dados.delete(e.level);mudou++;
    }
    let meu=null;
    for(const e of ELOS){
      if(dados.has(e.level))continue;
      if(pago+e.custo>teto(l.total))break;
      if(meu===null)meu=rank.de(id).level;
      if(meu<e.level)break;
      const ins="INSERT OR IGNORE INTO referral_rewards(discord_id,kind,source_discord_id,level,affiliate_level,amount_cents) VALUES(?,?,?,?,NULL,?)";
      mudou+=store.run(ins,String(quemConvidou),"elo",id,e.level,e.voce).changes+store.run(ins,id,"elo_ele",id,e.level,e.ele).changes;
      pago+=e.custo;
    }
  });
  return mudou;
}
/** O que a aba Convite mostra de cada convidado. Sem dizer quanto ele gastou: só uma porcentagem. */
function estado(discordId){
  const id=String(discordId),dados=dadosDe(id),r=rank.de(id),prox=ELOS.find(e=>!dados.has(e.level))||null;
  const livre=Math.max(0,teto(lucro(id).total)-pagoPor(id));
  return {rank:r,pagos:ELOS.map(e=>dados.has(e.level)),chegou:ELOS.map(e=>r.level>=e.level),prox,pct:prox?Math.min(100,Math.floor(livre*100/prox.custo)):100,noElo:Boolean(prox&&r.level>=prox.level)};
}
/** De hora em hora: a espera de 7 dias vence sem ninguém abrir página nenhuma. Em lotes, para não segurar o site. */
function passada(){
  const ids=store.all("SELECT discord_id d,referred_by p FROM user_accounts WHERE referred_by IS NOT NULL");
  const lote=()=>{for(const r of ids.splice(0,50))try{require("./referrals").syncPlayer(r.d);}catch(error){console.error("[convite]",String(error?.message||error).slice(0,160));}if(ids.length)setImmediate(lote);};
  lote();
}
function iniciar(ms=3600*1000){const t=setInterval(passada,ms);t.unref?.();return t;}

module.exports={PARTE_PCT,ESPERA_DIAS,ELOS,lucro,teto,pagoPor,sync,estado,passada,iniciar};
